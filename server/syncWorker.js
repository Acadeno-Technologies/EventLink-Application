import {
  appendRegistrationToSheet,
  createEventSpreadsheet,
  createSpinCampaignSpreadsheet,
  upsertSpinResultToSheet,
  isGoogleConfigured,
  hasServiceAccountCredentials,
  getWebhookUrl,
  sendRegistrationToWebhook,
  sendSpinResultToWebhook,
} from './googleSheets.js';
import { DEFAULT_ORG_ID, GLOBAL_SPIN_CONFIG_ID } from './seedDefaults.js';

const spreadsheetLocks = new Map();
const registrationLocks = new Map();
const spinResultLocks = new Map();
let spinSpreadsheetPromise = null;

let activeTimer = null;
let cycleInProgress = false;

/**
 * Ensures an event has exactly one Google Spreadsheet.
 * Uses an in-memory lock keyed by eventId to prevent duplicate spreadsheet creation.
 */
export async function ensureEventSpreadsheet(prisma, eventOrId) {
  const eventId = typeof eventOrId === 'string' ? eventOrId : eventOrId?.id;
  if (!eventId) {
    throw new Error('Event ID is required to ensure Google Spreadsheet.');
  }

  if (spreadsheetLocks.has(eventId)) {
    return spreadsheetLocks.get(eventId);
  }

  const task = (async () => {
    const event = await prisma.event.findUnique({
      where: { id: eventId },
      include: { form: true },
    });
    if (!event) {
      throw new Error(`Event ${eventId} not found in database.`);
    }

    if (event.google_sheet_id && event.google_sheet_url) {
      return {
        event,
        created: false,
        spreadsheetId: event.google_sheet_id,
        spreadsheetUrl: event.google_sheet_url,
      };
    }

    if (!isGoogleConfigured()) {
      const msg = 'Google Service Account credentials (GOOGLE_SERVICE_ACCOUNT_JSON) are not configured.';
      await prisma.event.update({
        where: { id: eventId },
        data: { google_sheet_error: msg },
      });
      return {
        event: { ...event, google_sheet_error: msg },
        created: false,
        error: msg,
      };
    }

    try {
      const { spreadsheetId, spreadsheetUrl } = await createEventSpreadsheet(event);
      const updated = await prisma.event.update({
        where: { id: eventId },
        data: {
          google_sheet_id: spreadsheetId,
          google_sheet_url: spreadsheetUrl,
          google_sheet_error: null,
        },
      });

      return {
        event: updated,
        created: true,
        spreadsheetId,
        spreadsheetUrl,
      };
    } catch (error) {
      const errMsg = error?.message || 'Failed to create Google Spreadsheet.';
      console.error(`[Google Sheets] Spreadsheet creation failed for event "${event.name}" (${event.id}):`, errMsg);
      await prisma.event.update({
        where: { id: eventId },
        data: { google_sheet_error: errMsg },
      }).catch(() => {});

      return {
        event: { ...event, google_sheet_error: errMsg },
        created: false,
        error: errMsg,
      };
    }
  })().finally(() => {
    spreadsheetLocks.delete(eventId);
  });

  spreadsheetLocks.set(eventId, task);
  return task;
}

/**
 * Synchronizes a single registration record to its event's Google Spreadsheet.
 * Never throws or deletes the registration on Google API failure; instead marks FAILED for retry.
 */
export async function syncRegistrationToGoogleSheet(prisma, registrationId) {
  if (!registrationId) return { status: 'FAILED', error: 'Registration ID is required.' };

  if (registrationLocks.has(registrationId)) {
    return registrationLocks.get(registrationId);
  }

  const task = (async () => {
    const reg = await prisma.registration.findUnique({
      where: { id: registrationId },
      include: {
        event: { include: { form: true } },
        spin_result: true,
      },
    });

    if (!reg) {
      return { status: 'FAILED', error: `Registration ${registrationId} not found.` };
    }

    if (reg.google_sheet_sync_status === 'SYNCED') {
      return {
        status: 'SYNCED',
        alreadySynced: true,
        spreadsheetId: reg.event?.google_sheet_id || null,
      };
    }

    if (!isGoogleConfigured()) {
      const msg = 'Google Sheets integration is not configured (set GOOGLE_SHEET_WEBHOOK_URL or GOOGLE_SERVICE_ACCOUNT_JSON).';
      await prisma.registration.update({
        where: { id: reg.id },
        data: {
          google_sheet_sync_status: 'PENDING',
          google_sheet_error: msg,
        },
      }).catch(() => {});
      return { status: 'PENDING', error: msg };
    }

    try {
      let appendRes = null;
      if (getWebhookUrl()) {
        await sendRegistrationToWebhook(reg.event, reg, reg.event?.form?.schema);
      }

      if (hasServiceAccountCredentials()) {
        let targetEvent = reg.event;
        if (!targetEvent?.google_sheet_id) {
          const sheetRes = await ensureEventSpreadsheet(prisma, reg.event_id);
          if (sheetRes.error || !sheetRes.event?.google_sheet_id) {
            throw new Error(sheetRes.error || 'Could not create event Google Spreadsheet.');
          }
          targetEvent = sheetRes.event;
        }
        appendRes = await appendRegistrationToSheet(targetEvent, reg);
      }

      const now = new Date();

      await prisma.registration.update({
        where: { id: reg.id },
        data: {
          google_sheet_sync_status: 'SYNCED',
          google_sheet_synced_at: now,
          google_sheet_error: null,
        },
      });

      return {
        status: 'SYNCED',
        alreadyPresent: appendRes?.alreadyPresent || false,
        spreadsheetId: appendRes?.spreadsheetId || null,
        syncedAt: now.toISOString(),
      };
    } catch (error) {
      const errMsg = error?.message || 'Google Sheets sync failed.';
      console.error(`[Google Sheets] Sync failed for registration ${reg.registration_code} (${reg.id}):`, errMsg);

      await prisma.registration.update({
        where: { id: reg.id },
        data: {
          google_sheet_sync_status: 'FAILED',
          google_sheet_error: errMsg,
        },
      }).catch(() => {});

      return {
        status: 'FAILED',
        error: errMsg,
      };
    }
  })().finally(() => {
    registrationLocks.delete(registrationId);
  });

  registrationLocks.set(registrationId, task);
  return task;
}

/**
 * Ensures the Spin & Win Leads Google Spreadsheet exists (single sheet for campaign leads).
 */
export async function ensureSpinCampaignSpreadsheet(prisma) {
  if (spinSpreadsheetPromise) return spinSpreadsheetPromise;

  spinSpreadsheetPromise = (async () => {
    let config = await prisma.spinCampaignConfig.findFirst({
      where: { org_id: DEFAULT_ORG_ID, event_id: null },
    });

    if (!config) {
      config = await prisma.spinCampaignConfig.create({
        data: {
          id: GLOBAL_SPIN_CONFIG_ID,
          org_id: DEFAULT_ORG_ID,
          event_id: null,
          is_enabled: true,
        },
      });
    }

    if (config.google_sheet_id && config.google_sheet_url) {
      return {
        config,
        created: false,
        spreadsheetId: config.google_sheet_id,
        spreadsheetUrl: config.google_sheet_url,
      };
    }

    if (!isGoogleConfigured()) {
      const msg = 'Google Service Account credentials (GOOGLE_SERVICE_ACCOUNT_JSON) are not configured.';
      await prisma.spinCampaignConfig.update({
        where: { id: config.id },
        data: { google_sheet_error: msg },
      });
      return {
        config: { ...config, google_sheet_error: msg },
        created: false,
        error: msg,
      };
    }

    try {
      const { spreadsheetId, spreadsheetUrl } = await createSpinCampaignSpreadsheet('Spin & Win Leads – Campaign');
      const updated = await prisma.spinCampaignConfig.update({
        where: { id: config.id },
        data: {
          google_sheet_id: spreadsheetId,
          google_sheet_url: spreadsheetUrl,
          google_sheet_error: null,
        },
      });
      return {
        config: updated,
        created: true,
        spreadsheetId,
        spreadsheetUrl,
      };
    } catch (error) {
      const errMsg = error?.message || 'Failed to create Spin & Win Google Spreadsheet.';
      console.error('[Google Sheets] Spin spreadsheet creation failed:', errMsg);
      await prisma.spinCampaignConfig.update({
        where: { id: config.id },
        data: { google_sheet_error: errMsg },
      }).catch(() => {});
      return {
        config: { ...config, google_sheet_error: errMsg },
        created: false,
        error: errMsg,
      };
    }
  })().finally(() => {
    spinSpreadsheetPromise = null;
  });

  return spinSpreadsheetPromise;
}

/**
 * Synchronizes a SpinResult (and any marketing lead updates) to the 19-column Spin & Win Google Sheet.
 */
export async function syncSpinResultToGoogleSheet(prisma, spinResultId, { forceUpdate = false } = {}) {
  if (!spinResultId) return { status: 'FAILED', error: 'SpinResult ID is required.' };

  if (spinResultLocks.has(spinResultId)) {
    return spinResultLocks.get(spinResultId);
  }

  const task = (async () => {
    const spinResult = await prisma.spinResult.findUnique({
      where: { id: spinResultId },
      include: { registration: true, event: { include: { form: true } } },
    });

    if (!spinResult) {
      return { status: 'FAILED', error: `SpinResult ${spinResultId} not found.` };
    }

    if (spinResult.google_sheet_sync_status === 'SYNCED' && !forceUpdate) {
      return { status: 'SYNCED', alreadySynced: true };
    }

    if (!isGoogleConfigured()) {
      const msg = 'Google Sheets integration is not configured (set GOOGLE_SHEET_WEBHOOK_URL or GOOGLE_SERVICE_ACCOUNT_JSON).';
      await prisma.spinResult.update({
        where: { id: spinResult.id },
        data: {
          google_sheet_sync_status: 'PENDING',
          google_sheet_error: msg,
        },
      }).catch(() => {});
      return { status: 'PENDING', error: msg };
    }

    try {
      let upsertRes = null;
      if (getWebhookUrl()) {
        await sendSpinResultToWebhook(spinResult, spinResult.registration, spinResult.event);
      }

      if (hasServiceAccountCredentials()) {
        const sheetRes = await ensureSpinCampaignSpreadsheet(prisma);
        if (sheetRes.error || !sheetRes.spreadsheetId) {
          throw new Error(sheetRes.error || 'Could not create Spin & Win Google Spreadsheet.');
        }

        upsertRes = await upsertSpinResultToSheet(
          sheetRes.spreadsheetId,
          spinResult,
          spinResult.registration,
          spinResult.event
        );
      }
      const now = new Date();

      await prisma.spinResult.update({
        where: { id: spinResult.id },
        data: {
          google_sheet_sync_status: 'SYNCED',
          google_sheet_synced_at: now,
          google_sheet_error: null,
        },
      });

      return {
        status: 'SYNCED',
        updated: upsertRes?.updated || false,
        spreadsheetId: upsertRes?.spreadsheetId || null,
        syncedAt: now.toISOString(),
      };
    } catch (error) {
      const errMsg = error?.message || 'Spin & Win Google Sheets sync failed.';
      console.error(`[Google Sheets] Spin sync failed (${spinResult.coupon_code}):`, errMsg);
      await prisma.spinResult.update({
        where: { id: spinResult.id },
        data: {
          google_sheet_sync_status: 'FAILED',
          google_sheet_error: errMsg,
        },
      }).catch(() => {});

      return {
        status: 'FAILED',
        error: errMsg,
      };
    }
  })().finally(() => {
    spinResultLocks.delete(spinResultId);
  });

  spinResultLocks.set(spinResultId, task);
  return task;
}

/**
 * Retries all events without a spreadsheet and all registrations with PENDING or FAILED sync status.
 */
export async function runSyncCycle(prisma, { eventId } = {}) {
  if (cycleInProgress) {
    return { skipped: true, reason: 'Sync cycle already running' };
  }

  if (!isGoogleConfigured()) {
    return {
      skipped: true,
      reason: 'Google Service Account credentials not configured',
      eventsProcessed: 0,
      registrationsSynced: 0,
      registrationsFailed: 0,
    };
  }

  cycleInProgress = true;
  const summary = {
    skipped: false,
    eventsCreated: 0,
    eventsFailed: 0,
    registrationsSynced: 0,
    registrationsFailed: 0,
    spinLeadsSynced: 0,
    spinLeadsFailed: 0,
  };

  try {
    // 1. Ensure spreadsheets exist for active/draft/closed events missing one (Service Account mode)
    if (hasServiceAccountCredentials()) {
      const missingSheetEvents = await prisma.event.findMany({
        where: {
          ...(eventId ? { id: eventId } : {}),
          google_sheet_id: null,
          status: { not: 'archived' },
        },
        orderBy: { created_at: 'asc' },
      });

      for (const evt of missingSheetEvents) {
        const res = await ensureEventSpreadsheet(prisma, evt.id);
        if (res.created) summary.eventsCreated += 1;
        else if (res.error) summary.eventsFailed += 1;
      }
    }

    // 2. Retry unsynchronized registrations (PENDING or FAILED)
    const pendingRegs = await prisma.registration.findMany({
      where: {
        ...(eventId ? { event_id: eventId } : {}),
        google_sheet_sync_status: { in: ['PENDING', 'FAILED'] },
      },
      orderBy: { submitted_at: 'asc' },
      take: 100,
    });

    for (const reg of pendingRegs) {
      const res = await syncRegistrationToGoogleSheet(prisma, reg.id);
      if (res.status === 'SYNCED') summary.registrationsSynced += 1;
      else summary.registrationsFailed += 1;
    }

    // 3. Retry unsynchronized Spin & Win leads (PENDING or FAILED)
    const pendingSpins = await prisma.spinResult.findMany({
      where: {
        ...(eventId ? { event_id: eventId } : {}),
        google_sheet_sync_status: { in: ['PENDING', 'FAILED'] },
      },
      orderBy: { spin_timestamp: 'asc' },
      take: 100,
    });

    for (const spin of pendingSpins) {
      const res = await syncSpinResultToGoogleSheet(prisma, spin.id);
      if (res.status === 'SYNCED') summary.spinLeadsSynced += 1;
      else summary.spinLeadsFailed += 1;
    }

    return summary;
  } finally {
    cycleInProgress = false;
  }
}

export function startBackgroundSyncWorker(prisma, intervalMs = Number(process.env.SYNC_INTERVAL_MS) || 30000) {
  if (activeTimer) return activeTimer;

  // Run an initial cycle shortly after startup, then periodically
  setTimeout(() => {
    runSyncCycle(prisma).catch((err) => {
      console.warn('[Background Sync] Initial cycle warning:', err.message);
    });
  }, 3000);

  activeTimer = setInterval(() => {
    runSyncCycle(prisma).catch((err) => {
      console.warn('[Background Sync] Periodic cycle warning:', err.message);
    });
  }, intervalMs);

  // Allow Node process to exit cleanly in scripts/tests
  if (typeof activeTimer.unref === 'function') {
    activeTimer.unref();
  }

  return activeTimer;
}

export function stopBackgroundSyncWorker() {
  if (activeTimer) {
    clearInterval(activeTimer);
    activeTimer = null;
  }
}
