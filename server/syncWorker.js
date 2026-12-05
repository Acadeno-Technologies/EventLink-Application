import {
  appendRegistrationToSheet,
  createEventSpreadsheet,
  isGoogleConfigured,
} from './googleSheets.js';

const spreadsheetLocks = new Map();
const registrationLocks = new Map();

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
    const event = await prisma.event.findUnique({ where: { id: eventId } });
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
      include: { event: true },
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
      const msg = 'Google Service Account credentials (GOOGLE_SERVICE_ACCOUNT_JSON) are not configured.';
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
      let targetEvent = reg.event;
      if (!targetEvent?.google_sheet_id) {
        const sheetRes = await ensureEventSpreadsheet(prisma, reg.event_id);
        if (sheetRes.error || !sheetRes.event?.google_sheet_id) {
          throw new Error(sheetRes.error || 'Could not create event Google Spreadsheet.');
        }
        targetEvent = sheetRes.event;
      }

      const appendRes = await appendRegistrationToSheet(targetEvent, reg);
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
        alreadyPresent: appendRes.alreadyPresent,
        spreadsheetId: appendRes.spreadsheetId,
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
  };

  try {
    // 1. Ensure spreadsheets exist for active/draft/closed events missing one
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
