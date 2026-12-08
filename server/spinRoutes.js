import crypto from 'crypto';
import { DEFAULT_ORG_ID, ensureSpinCampaignSeed } from './seedDefaults.js';
import { ensureSpinCampaignSpreadsheet, syncSpinResultToGoogleSheet } from './syncWorker.js';
import { isGoogleConfigured } from './googleSheets.js';

export const LEAD_STATUSES = [
  'New',
  'Pending Call',
  'Contacted',
  'Interested',
  'Not Interested',
  'Follow-up Required',
  'Admission Converted',
  'Closed',
];

function isValidUUID(str) {
  return typeof str === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
}

function toIso(value) {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toDateOnly(value) {
  if (!value) return '';
  return (value instanceof Date ? value.toISOString() : new Date(value).toISOString()).slice(0, 10);
}

export function mapCourse(row) {
  return {
    id: row.id,
    org_id: row.org_id,
    name: row.name,
    slug: row.slug,
    original_fee: Number(row.original_fee),
    is_active: Boolean(row.is_active),
    spin_enabled: Boolean(row.spin_enabled),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

export function mapSpinOption(row, winnerCount = 0) {
  return {
    id: row.id,
    org_id: row.org_id,
    event_id: row.event_id || null,
    course_id: row.course_id || null,
    label: row.label,
    discount_percentage: Number(row.discount_percentage),
    probability_weight: Number(row.probability_weight),
    is_enabled: Boolean(row.is_enabled),
    max_winners: row.max_winners != null ? Number(row.max_winners) : null,
    current_winners: winnerCount,
    color: row.color || '#2563EB',
    sort_order: Number(row.sort_order || 0),
  };
}

export function mapSpinResult(row) {
  const reg = row.registration;
  const resp = reg?.responses || {};
  const studentName = reg?.student_name || resp.name || resp.f_name || 'Participant';
  const email = reg?.email || resp.email || resp.f_email || '';
  const phone = reg?.phone_number || resp.phone || resp.f_phone || '';

  return {
    id: row.id,
    registration_id: row.registration_id,
    registration_code: reg?.registration_code || '',
    student_name: studentName,
    email,
    phone_number: phone,
    event_id: row.event_id,
    event_name: row.event?.name || '',
    user_id: row.user_id || null,
    course_id: row.course_id || null,
    course_name: row.course_name,
    original_course_fee: Number(row.original_course_fee),
    winning_discount_percentage: Number(row.winning_discount_percentage),
    discount_amount: Number(row.discount_amount),
    final_course_fee: Number(row.final_course_fee),
    amount_saved: Number(row.amount_saved),
    spin_status: row.spin_status || 'completed',
    spin_timestamp: toIso(row.spin_timestamp),
    coupon_code: row.coupon_code,
    offer_status: row.offer_status || 'active',
    lead_status: row.lead_status || 'New',
    assigned_executive: row.assigned_executive || '',
    last_contacted_date: toDateOnly(row.last_contacted_date),
    next_followup_date: toDateOnly(row.next_followup_date),
    marketing_remarks: row.marketing_remarks || '',
    google_sheet_sync_status: row.google_sheet_sync_status || 'PENDING',
    google_sheet_synced_at: toIso(row.google_sheet_synced_at),
    google_sheet_error: row.google_sheet_error || null,
  };
}

/**
 * Selects eligible enabled SpinDiscountOptions for an (event_id, course_id) scope.
 * Priority: event+course > course > event > global.
 */
async function resolveEligibleOptions(tx, { eventId, courseId }) {
  const allOptions = await tx.spinDiscountOption.findMany({
    where: { org_id: DEFAULT_ORG_ID, is_enabled: true },
    orderBy: [{ sort_order: 'asc' }, { discount_percentage: 'asc' }],
  });

  let scoped = [];
  if (eventId && courseId) {
    scoped = allOptions.filter((o) => o.event_id === eventId && o.course_id === courseId);
  }
  if (scoped.length === 0 && courseId) {
    scoped = allOptions.filter((o) => !o.event_id && o.course_id === courseId);
  }
  if (scoped.length === 0 && eventId) {
    scoped = allOptions.filter((o) => o.event_id === eventId && !o.course_id);
  }
  if (scoped.length === 0) {
    scoped = allOptions.filter((o) => !o.event_id && !o.course_id);
  }
  return scoped;
}

/**
 * Cryptographically secure weighted random draw.
 */
function pickWeightedOption(options) {
  const weights = options.map((o) => Math.max(0, Number(o.probability_weight) || 0));
  const totalWeight = weights.reduce((acc, w) => acc + w, 0);

  if (totalWeight <= 0) {
    const idx = crypto.randomInt(0, options.length);
    return { option: options[idx], index: idx };
  }

  // Scale to integer precision (x1000) for crypto.randomInt
  const scaledTotal = Math.max(1, Math.round(totalWeight * 1000));
  const roll = crypto.randomInt(0, scaledTotal);
  let cumulative = 0;

  for (let i = 0; i < options.length; i++) {
    cumulative += Math.round(weights[i] * 1000);
    if (roll < cumulative) {
      return { option: options[i], index: i };
    }
  }

  return { option: options[options.length - 1], index: options.length - 1 };
}

function generateCouponCode(discountPct) {
  const token = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ACAD-${discountPct}-${token}`;
}

export function registerSpinRoutes(app, prisma) {
  // 1. Public & Admin Courses list
  app.get('/api/courses', async (req, res) => {
    try {
      await ensureSpinCampaignSeed(prisma);
      const includeAll = req.query.all === 'true';
      const rows = await prisma.course.findMany({
        where: includeAll ? { org_id: DEFAULT_ORG_ID } : { org_id: DEFAULT_ORG_ID, is_active: true },
        orderBy: { name: 'asc' },
      });
      res.json(rows.map(mapCourse));
    } catch (error) {
      console.error('[GET /api/courses]', error);
      res.status(500).json({ error: error.message });
    }
  });

  // 2. Public Spin Config (used by registration form & spin wheel)
  app.get('/api/spin/config/public', async (req, res) => {
    try {
      await ensureSpinCampaignSeed(prisma);
      const config = await prisma.spinCampaignConfig.findFirst({
        where: { org_id: DEFAULT_ORG_ID, event_id: null },
      });
      const courses = await prisma.course.findMany({
        where: { org_id: DEFAULT_ORG_ID, is_active: true },
        orderBy: { name: 'asc' },
      });

      const eventId = isValidUUID(req.query.event_id) ? req.query.event_id : null;
      const courseId = isValidUUID(req.query.course_id) ? req.query.course_id : null;
      const [options, eventRow] = await Promise.all([
        resolveEligibleOptions(prisma, { eventId, courseId }),
        eventId ? prisma.event.findUnique({ where: { id: eventId }, select: { spin_enabled: true } }) : Promise.resolve(null),
      ]);

      res.json({
        isEnabled: Boolean((config ? config.is_enabled : true) && (eventRow ? eventRow.spin_enabled !== false : true)),
        courses: courses.map(mapCourse),
        options: options.map((o) => ({
          id: o.id,
          label: o.label,
          discount_percentage: Number(o.discount_percentage),
          color: o.color || '#2563EB',
          sort_order: Number(o.sort_order || 0),
        })),
      });
    } catch (error) {
      console.error('[GET /api/spin/config/public]', error);
      res.status(500).json({ error: error.message });
    }
  });

  // 3. Spin Session Validation (blocks direct URL access without valid registration)
  app.get('/api/spin/session/:key', async (req, res) => {
    try {
      await ensureSpinCampaignSeed(prisma);
      const key = decodeURIComponent(String(req.params.key || '')).trim();
      if (!key) {
        return res.status(400).json({ error: 'INVALID_REGISTRATION', message: 'Registration ID is required.' });
      }

      const reg = await prisma.registration.findFirst({
        where: {
          OR: [
            { registration_code: { equals: key, mode: 'insensitive' } },
            ...(isValidUUID(key) ? [{ id: key }] : []),
          ],
        },
        include: {
          event: true,
          course: true,
          spin_result: { include: { registration: true, event: true } },
        },
      });

      if (!reg) {
        return res.status(404).json({
          error: 'INVALID_REGISTRATION',
          message: 'No valid registration found. Please complete event registration before spinning.',
        });
      }

      const globalConfig = await prisma.spinCampaignConfig.findFirst({
        where: { org_id: DEFAULT_ORG_ID, event_id: null },
      });
      const isEnabled = (globalConfig ? globalConfig.is_enabled : true) && (reg.event?.spin_enabled !== false);

      const courses = await prisma.course.findMany({
        where: { org_id: DEFAULT_ORG_ID, is_active: true },
        orderBy: { name: 'asc' },
      });

      let matchedCourse = reg.course;
      if (!matchedCourse && reg.course_name) {
        matchedCourse = courses.find((c) => c.name.toLowerCase() === reg.course_name.toLowerCase()) || null;
      }

      const wheelOptionsRaw = await resolveEligibleOptions(prisma, {
        eventId: reg.event_id,
        courseId: matchedCourse?.id || reg.course_id || null,
      });

      const resp = reg.responses || {};
      res.json({
        isEnabled,
        alreadySpun: Boolean(reg.spin_result),
        registration: {
          id: reg.id,
          registration_code: reg.registration_code,
          student_name: reg.student_name || resp.name || resp.f_name || 'Participant',
          email: reg.email || resp.email || resp.f_email || '',
          phone_number: reg.phone_number || resp.phone || resp.f_phone || '',
          event_id: reg.event_id,
          event_name: reg.event?.name || '',
          after_registration: reg.event?.after_registration || 'ticket',
          redirect_url: reg.event?.redirect_url || '',
          course_id: matchedCourse?.id || reg.course_id || null,
          course_name: matchedCourse?.name || reg.course_name || '',
          submitted_at: toIso(reg.submitted_at),
        },
        course: matchedCourse ? mapCourse(matchedCourse) : null,
        courses: courses.map(mapCourse),
        spinResult: reg.spin_result ? mapSpinResult(reg.spin_result) : null,
        wheelOptions: wheelOptionsRaw.map((o) => ({
          id: o.id,
          label: o.label,
          discount_percentage: Number(o.discount_percentage),
          color: o.color || '#2563EB',
          sort_order: Number(o.sort_order || 0),
        })),
      });
    } catch (error) {
      console.error('[GET /api/spin/session/:key]', error);
      res.status(500).json({ error: error.message });
    }
  });

  // 4. Execute Spin (backend-only authoritative weighted draw + fee calculation + atomic DB lock)
  app.post('/api/spin/execute', async (req, res) => {
    try {
      await ensureSpinCampaignSeed(prisma);
      const { registration_id, registration_code, course_id } = req.body || {};
      const lookupKey = registration_id || registration_code;

      if (!lookupKey) {
        return res.status(400).json({
          error: 'INVALID_REGISTRATION',
          message: 'A valid registration is required before spinning.',
        });
      }

      let txOutcome;
      try {
        txOutcome = await prisma.$transaction(async (tx) => {
          const reg = await tx.registration.findFirst({
            where: {
              OR: [
                ...(isValidUUID(lookupKey) ? [{ id: lookupKey }] : []),
                { registration_code: { equals: String(lookupKey).trim(), mode: 'insensitive' } },
              ],
            },
            include: {
              event: true,
              course: true,
              spin_result: { include: { registration: true, event: true } },
            },
          });

          if (!reg) {
            const err = new Error('No valid registration found. Please complete event registration first.');
            err.statusCode = 404;
            err.code = 'INVALID_REGISTRATION';
            throw err;
          }

          if (reg.spin_result) {
            const err = new Error('Each registration can spin only once.');
            err.statusCode = 409;
            err.code = 'ALREADY_SPUN';
            err.existingSpinResult = mapSpinResult(reg.spin_result);
            throw err;
          }

          const globalConfig = await tx.spinCampaignConfig.findFirst({
            where: { org_id: DEFAULT_ORG_ID, event_id: null },
          });
          if ((globalConfig && !globalConfig.is_enabled) || reg.event?.spin_enabled === false) {
            const err = new Error('Spin & Win campaign is currently disabled.');
            err.statusCode = 403;
            err.code = 'SPIN_DISABLED';
            throw err;
          }

          // Resolve authoritative course & original fee from Neon database
          let course = reg.course;
          if (!course && course_id && isValidUUID(course_id)) {
            course = await tx.course.findUnique({ where: { id: course_id } });
          }
          if (!course && reg.course_name) {
            course = await tx.course.findFirst({
              where: { org_id: DEFAULT_ORG_ID, name: { equals: reg.course_name, mode: 'insensitive' } },
            });
          }
          if (!course) {
            course = await tx.course.findFirst({
              where: { org_id: DEFAULT_ORG_ID, is_active: true },
              orderBy: { created_at: 'asc' },
            });
          }

          if (!course) {
            const err = new Error('No active course is configured for discount calculation.');
            err.statusCode = 400;
            err.code = 'INVALID_COURSE';
            throw err;
          }

          if (!course.spin_enabled) {
            const err = new Error(`Spin & Win is currently disabled for ${course.name}.`);
            err.statusCode = 403;
            err.code = 'SPIN_DISABLED';
            throw err;
          }

          // Persist course_id on registration if newly bound
          if (reg.course_id !== course.id || reg.course_name !== course.name) {
            await tx.registration.update({
              where: { id: reg.id },
              data: { course_id: course.id, course_name: course.name },
            });
          }

          const wheelOptionsRaw = await resolveEligibleOptions(tx, {
            eventId: reg.event_id,
            courseId: course.id,
          });

          if (wheelOptionsRaw.length === 0) {
            const err = new Error('No enabled discount options are available for this course.');
            err.statusCode = 409;
            err.code = 'NO_DISCOUNT_SLOTS_AVAILABLE';
            throw err;
          }

          // Enforce max_winners limits inside transaction
          const winnerCountsRaw = await tx.spinResult.groupBy({
            by: ['winning_discount_percentage'],
            _count: { _all: true },
          });
          const winnerCountMap = new Map(
            winnerCountsRaw.map((w) => [Number(w.winning_discount_percentage), w._count?._all || 0])
          );

          const eligibleOptions = wheelOptionsRaw.filter((opt) => {
            if (opt.max_winners == null) return true;
            const currentCount = winnerCountMap.get(Number(opt.discount_percentage)) || 0;
            return currentCount < Number(opt.max_winners);
          });

          if (eligibleOptions.length === 0) {
            const err = new Error('All configured discount winner limits have been reached.');
            err.statusCode = 409;
            err.code = 'NO_DISCOUNT_SLOTS_AVAILABLE';
            throw err;
          }

          const { option: chosenOption } = pickWeightedOption(eligibleOptions);
          const wheelIndex = wheelOptionsRaw.findIndex((o) => o.id === chosenOption.id);

          const originalFee = Number(course.original_fee);
          const discountPct = Number(chosenOption.discount_percentage);
          const discountAmount = Math.round(((originalFee * discountPct) / 100) * 100) / 100;
          const finalFee = Math.max(0, Math.round((originalFee - discountAmount) * 100) / 100);
          const amountSaved = discountAmount;

          // Ensure unique coupon code
          let couponCode = generateCouponCode(discountPct);
          const existingCoupon = await tx.spinResult.findUnique({ where: { coupon_code: couponCode } });
          if (existingCoupon) {
            couponCode = generateCouponCode(discountPct);
          }

          const created = await tx.spinResult.create({
            data: {
              id: crypto.randomUUID(),
              registration_id: reg.id,
              event_id: reg.event_id,
              course_id: course.id,
              course_name: course.name,
              original_course_fee: originalFee,
              winning_discount_percentage: discountPct,
              discount_amount: discountAmount,
              final_course_fee: finalFee,
              amount_saved: amountSaved,
              spin_status: 'completed',
              coupon_code: couponCode,
              offer_status: 'active',
              lead_status: 'New',
              google_sheet_sync_status: 'PENDING',
            },
            include: { registration: true, event: true },
          });

          return {
            spinResult: created,
            wheelOptions: wheelOptionsRaw,
            selectedOptionIndex: wheelIndex >= 0 ? wheelIndex : 0,
          };
        }, { maxWait: 10000, timeout: 25000 });
      } catch (txErr) {
        if (txErr.code === 'P2002') {
          // Concurrent duplicate spin attempt caught by UNIQUE(registration_id)
          const existing = await prisma.spinResult.findFirst({
            where: {
              registration: {
                OR: [
                  ...(isValidUUID(lookupKey) ? [{ id: lookupKey }] : []),
                  { registration_code: { equals: String(lookupKey).trim(), mode: 'insensitive' } },
                ],
              },
            },
            include: { registration: true, event: true },
          });
          return res.status(409).json({
            error: 'ALREADY_SPUN',
            message: 'Each registration can spin only once.',
            spinResult: existing ? mapSpinResult(existing) : undefined,
          });
        }
        if (txErr.statusCode) {
          return res.status(txErr.statusCode).json({
            error: txErr.code || 'SPIN_ERROR',
            message: txErr.message,
            ...(txErr.existingSpinResult ? { spinResult: txErr.existingSpinResult } : {}),
          });
        }
        throw txErr;
      }

      // Synchronize saved spin result to the 19-column Spin & Win Google Sheet (never loses Neon record on failure)
      await syncSpinResultToGoogleSheet(prisma, txOutcome.spinResult.id).catch((err) => {
        console.warn('[Google Sheets] Non-fatal spin sync warning:', err.message);
      });

      const latest = await prisma.spinResult.findUnique({
        where: { id: txOutcome.spinResult.id },
        include: { registration: true, event: true },
      });

      res.json({
        ok: true,
        spinResult: mapSpinResult(latest || txOutcome.spinResult),
        wheelOptions: txOutcome.wheelOptions.map((o) => ({
          id: o.id,
          label: o.label,
          discount_percentage: Number(o.discount_percentage),
          color: o.color || '#2563EB',
          sort_order: Number(o.sort_order || 0),
        })),
        selectedOptionIndex: txOutcome.selectedOptionIndex,
      });
    } catch (error) {
      console.error('[POST /api/spin/execute]', error);
      res.status(500).json({ error: error.message });
    }
  });

  // 4b. Select/switch target course after winning a spin discount
  app.post('/api/spin/course', async (req, res) => {
    try {
      const { registration_id, registration_code, course_id } = req.body || {};
      const lookupKey = registration_id || registration_code;
      if (!lookupKey || !isValidUUID(course_id)) {
        return res.status(400).json({ error: 'INVALID_REQUEST', message: 'Valid registration and course ID are required.' });
      }

      const reg = await prisma.registration.findFirst({
        where: {
          OR: [
            ...(isValidUUID(lookupKey) ? [{ id: lookupKey }] : []),
            { registration_code: { equals: String(lookupKey).trim(), mode: 'insensitive' } },
          ],
        },
        include: { spin_result: true },
      });

      if (!reg || !reg.spin_result) {
        return res.status(404).json({ error: 'SPIN_NOT_FOUND', message: 'Completed spin record not found.' });
      }

      const course = await prisma.course.findUnique({ where: { id: course_id } });
      if (!course || !course.is_active) {
        return res.status(404).json({ error: 'COURSE_NOT_FOUND', message: 'Selected course not found.' });
      }

      const discountPct = Number(reg.spin_result.winning_discount_percentage);
      const originalFee = Number(course.original_fee);
      const discountAmount = Math.round(((originalFee * discountPct) / 100) * 100) / 100;
      const finalFee = Math.max(0, Math.round((originalFee - discountAmount) * 100) / 100);

      const [, updatedSpin] = await prisma.$transaction([
        prisma.registration.update({
          where: { id: reg.id },
          data: { course_id: course.id, course_name: course.name },
        }),
        prisma.spinResult.update({
          where: { id: reg.spin_result.id },
          data: {
            course_id: course.id,
            course_name: course.name,
            original_course_fee: originalFee,
            discount_amount: discountAmount,
            final_course_fee: finalFee,
            amount_saved: discountAmount,
          },
          include: { registration: true, event: true },
        }),
      ]);

      await syncSpinResultToGoogleSheet(prisma, updatedSpin.id).catch((err) => {
        console.warn('[Google Sheets] Non-fatal spin course update warning:', err.message);
      });

      res.json({ ok: true, spinResult: mapSpinResult(updatedSpin) });
    } catch (error) {
      console.error('[POST /api/spin/course]', error);
      res.status(500).json({ error: error.message });
    }
  });

  // 5. Admin Spin & Win Campaign Management Overview
  app.get('/api/spin/admin/overview', async (_req, res) => {
    try {
      await ensureSpinCampaignSeed(prisma);
      const [config, courses, options, results, winnerCountsRaw] = await Promise.all([
        prisma.spinCampaignConfig.findFirst({ where: { org_id: DEFAULT_ORG_ID, event_id: null } }),
        prisma.course.findMany({ where: { org_id: DEFAULT_ORG_ID }, orderBy: { name: 'asc' } }),
        prisma.spinDiscountOption.findMany({
          where: { org_id: DEFAULT_ORG_ID },
          orderBy: [{ sort_order: 'asc' }, { discount_percentage: 'asc' }],
        }),
        prisma.spinResult.findMany({
          include: { registration: true, event: true },
          orderBy: { spin_timestamp: 'desc' },
        }),
        prisma.spinResult.groupBy({
          by: ['winning_discount_percentage'],
          _count: { _all: true },
        }),
      ]);

      const winnerCountMap = new Map(
        winnerCountsRaw.map((w) => [Number(w.winning_discount_percentage), w._count?._all || 0])
      );

      const mappedResults = results.map(mapSpinResult);
      const stats = {
        totalSpins: mappedResults.length,
        totalOriginalValue: mappedResults.reduce((s, r) => s + r.original_course_fee, 0),
        totalDiscountGiven: mappedResults.reduce((s, r) => s + r.discount_amount, 0),
        totalFinalValue: mappedResults.reduce((s, r) => s + r.final_course_fee, 0),
        syncedCount: mappedResults.filter((r) => r.google_sheet_sync_status === 'SYNCED').length,
        pendingCount: mappedResults.filter((r) => r.google_sheet_sync_status === 'PENDING').length,
        failedCount: mappedResults.filter((r) => r.google_sheet_sync_status === 'FAILED').length,
        convertedCount: mappedResults.filter((r) => r.lead_status === 'Admission Converted').length,
      };

      res.json({
        config: {
          id: config?.id || null,
          is_enabled: config ? Boolean(config.is_enabled) : true,
          google_sheet_id: config?.google_sheet_id || null,
          google_sheet_url: config?.google_sheet_url || null,
          google_sheet_error: config?.google_sheet_error || null,
          googleConfigured: isGoogleConfigured(),
        },
        courses: courses.map(mapCourse),
        options: options.map((o) => mapSpinOption(o, winnerCountMap.get(Number(o.discount_percentage)) || 0)),
        results: mappedResults,
        stats,
      });
    } catch (error) {
      console.error('[GET /api/spin/admin/overview]', error);
      res.status(500).json({ error: error.message });
    }
  });

  // 6. Toggle Global Spin & Win Enable/Disable
  app.put('/api/spin/admin/config', async (req, res) => {
    try {
      await ensureSpinCampaignSeed(prisma);
      const { is_enabled } = req.body || {};
      const existing = await prisma.spinCampaignConfig.findFirst({
        where: { org_id: DEFAULT_ORG_ID, event_id: null },
      });

      const saved = existing
        ? await prisma.spinCampaignConfig.update({
            where: { id: existing.id },
            data: { is_enabled: Boolean(is_enabled) },
          })
        : await prisma.spinCampaignConfig.create({
            data: {
              id: crypto.randomUUID(),
              org_id: DEFAULT_ORG_ID,
              event_id: null,
              is_enabled: Boolean(is_enabled),
            },
          });

      res.json({
        id: saved.id,
        is_enabled: Boolean(saved.is_enabled),
        google_sheet_id: saved.google_sheet_id || null,
        google_sheet_url: saved.google_sheet_url || null,
        google_sheet_error: saved.google_sheet_error || null,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // 7. Course CRUD (Admin)
  app.post('/api/spin/admin/courses', async (req, res) => {
    try {
      const { name, original_fee, is_active = true, spin_enabled = true } = req.body || {};
      if (!name || Number(original_fee) < 0 || isNaN(Number(original_fee))) {
        return res.status(400).json({ error: 'Course name and valid original fee are required.' });
      }
      const slugBase = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'course';
      const clash = await prisma.course.findUnique({ where: { slug: slugBase } });
      const slug = clash ? `${slugBase}-${Date.now()}` : slugBase;

      const created = await prisma.course.create({
        data: {
          id: crypto.randomUUID(),
          org_id: DEFAULT_ORG_ID,
          name: String(name).trim(),
          slug,
          original_fee: Number(original_fee),
          is_active: Boolean(is_active),
          spin_enabled: Boolean(spin_enabled),
        },
      });
      res.json(mapCourse(created));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/spin/admin/courses/:id', async (req, res) => {
    try {
      if (!isValidUUID(req.params.id)) return res.status(400).json({ error: 'Invalid course ID.' });
      const { name, original_fee, is_active, spin_enabled } = req.body || {};
      const updated = await prisma.course.update({
        where: { id: req.params.id },
        data: {
          ...(name !== undefined ? { name: String(name).trim() } : {}),
          ...(original_fee !== undefined && !isNaN(Number(original_fee)) ? { original_fee: Number(original_fee) } : {}),
          ...(is_active !== undefined ? { is_active: Boolean(is_active) } : {}),
          ...(spin_enabled !== undefined ? { spin_enabled: Boolean(spin_enabled) } : {}),
        },
      });
      res.json(mapCourse(updated));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/spin/admin/courses/:id', async (req, res) => {
    try {
      if (!isValidUUID(req.params.id)) return res.json({ success: true });
      await prisma.course.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (error) {
      if (error.code === 'P2025') return res.json({ success: true });
      res.status(500).json({ error: error.message });
    }
  });

  // 8. Spin Discount Option CRUD (Admin)
  app.post('/api/spin/admin/options', async (req, res) => {
    try {
      const {
        label,
        discount_percentage,
        probability_weight = 10,
        is_enabled = true,
        max_winners = null,
        course_id = null,
        event_id = null,
        color = '#2563EB',
        sort_order = 0,
      } = req.body || {};

      const pct = Number(discount_percentage);
      if (isNaN(pct) || pct < 0 || pct > 100) {
        return res.status(400).json({ error: 'Discount percentage must be between 0 and 100.' });
      }
      const weight = Number(probability_weight);
      if (isNaN(weight) || weight < 0) {
        return res.status(400).json({ error: 'Probability weight must be 0 or greater.' });
      }

      const created = await prisma.spinDiscountOption.create({
        data: {
          id: crypto.randomUUID(),
          org_id: DEFAULT_ORG_ID,
          event_id: event_id && isValidUUID(event_id) ? event_id : null,
          course_id: course_id && isValidUUID(course_id) ? course_id : null,
          label: label ? String(label).trim() : `${pct}% OFF`,
          discount_percentage: Math.round(pct),
          probability_weight: weight,
          is_enabled: Boolean(is_enabled),
          max_winners: max_winners !== null && max_winners !== '' && !isNaN(Number(max_winners)) ? Number(max_winners) : null,
          color: color || '#2563EB',
          sort_order: Number(sort_order || 0),
        },
      });
      res.json(mapSpinOption(created, 0));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put('/api/spin/admin/options/:id', async (req, res) => {
    try {
      if (!isValidUUID(req.params.id)) return res.status(400).json({ error: 'Invalid option ID.' });
      const {
        label,
        discount_percentage,
        probability_weight,
        is_enabled,
        max_winners,
        course_id,
        event_id,
        color,
        sort_order,
      } = req.body || {};

      if (discount_percentage !== undefined) {
        const pct = Number(discount_percentage);
        if (isNaN(pct) || pct < 0 || pct > 100) {
          return res.status(400).json({ error: 'Discount percentage must be between 0 and 100.' });
        }
      }

      const updated = await prisma.spinDiscountOption.update({
        where: { id: req.params.id },
        data: {
          ...(label !== undefined ? { label: String(label).trim() } : {}),
          ...(discount_percentage !== undefined ? { discount_percentage: Math.round(Number(discount_percentage)) } : {}),
          ...(probability_weight !== undefined ? { probability_weight: Math.max(0, Number(probability_weight)) } : {}),
          ...(is_enabled !== undefined ? { is_enabled: Boolean(is_enabled) } : {}),
          ...(max_winners !== undefined
            ? {
                max_winners:
                  max_winners !== null && max_winners !== '' && !isNaN(Number(max_winners))
                    ? Number(max_winners)
                    : null,
              }
            : {}),
          ...(course_id !== undefined ? { course_id: course_id && isValidUUID(course_id) ? course_id : null } : {}),
          ...(event_id !== undefined ? { event_id: event_id && isValidUUID(event_id) ? event_id : null } : {}),
          ...(color !== undefined ? { color: String(color) } : {}),
          ...(sort_order !== undefined ? { sort_order: Number(sort_order) } : {}),
        },
      });
      res.json(mapSpinOption(updated, 0));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  app.delete('/api/spin/admin/options/:id', async (req, res) => {
    try {
      if (!isValidUUID(req.params.id)) return res.json({ success: true });
      await prisma.spinDiscountOption.delete({ where: { id: req.params.id } });
      res.json({ success: true });
    } catch (error) {
      if (error.code === 'P2025') return res.json({ success: true });
      res.status(500).json({ error: error.message });
    }
  });

  // 9. Retry Spin & Win Google Sheet Sync
  app.post('/api/spin/retry-sync', async (_req, res) => {
    try {
      if (!isGoogleConfigured()) {
        return res.json({
          ok: false,
          skipped: true,
          reason: 'Google Service Account credentials (GOOGLE_SERVICE_ACCOUNT_JSON) are not configured.',
        });
      }

      const sheetRes = await ensureSpinCampaignSpreadsheet(prisma);
      if (sheetRes.error) {
        return res.json({ ok: false, error: sheetRes.error });
      }

      const pendingSpins = await prisma.spinResult.findMany({
        where: { google_sheet_sync_status: { in: ['PENDING', 'FAILED'] } },
        orderBy: { spin_timestamp: 'asc' },
      });

      let synced = 0;
      let failed = 0;
      for (const s of pendingSpins) {
        const out = await syncSpinResultToGoogleSheet(prisma, s.id);
        if (out.status === 'SYNCED') synced += 1;
        else failed += 1;
      }

      res.json({
        ok: failed === 0,
        spreadsheetUrl: sheetRes.spreadsheetUrl || null,
        synced,
        failed,
      });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });

  // 10. Marketing Team Lead Management
  app.get('/api/marketing/leads', async (req, res) => {
    try {
      const { course_id, discount, lead_status, from, to, q } = req.query;
      const where = {};
      if (course_id && isValidUUID(String(course_id))) {
        where.course_id = String(course_id);
      }
      if (discount && !isNaN(Number(discount))) {
        where.winning_discount_percentage = Number(discount);
      }
      if (lead_status && LEAD_STATUSES.includes(String(lead_status))) {
        where.lead_status = String(lead_status);
      }
      if (from || to) {
        where.spin_timestamp = {};
        if (from) where.spin_timestamp.gte = new Date(String(from));
        if (to) {
          const toDate = new Date(String(to));
          toDate.setHours(23, 59, 59, 999);
          where.spin_timestamp.lte = toDate;
        }
      }

      const [rows, config, courses] = await Promise.all([
        prisma.spinResult.findMany({
          where,
          include: { registration: true, event: true },
          orderBy: { spin_timestamp: 'desc' },
        }),
        prisma.spinCampaignConfig.findFirst({ where: { org_id: DEFAULT_ORG_ID, event_id: null } }),
        prisma.course.findMany({ where: { org_id: DEFAULT_ORG_ID }, orderBy: { name: 'asc' } }),
      ]);

      let mapped = rows.map(mapSpinResult);
      if (q && String(q).trim()) {
        const needle = String(q).trim().toLowerCase();
        mapped = mapped.filter(
          (l) =>
            l.student_name.toLowerCase().includes(needle) ||
            l.email.toLowerCase().includes(needle) ||
            l.phone_number.toLowerCase().includes(needle) ||
            l.registration_code.toLowerCase().includes(needle) ||
            l.coupon_code.toLowerCase().includes(needle) ||
            l.course_name.toLowerCase().includes(needle)
        );
      }

      res.json({
        leads: mapped,
        courses: courses.map(mapCourse),
        sheetUrl: config?.google_sheet_url || null,
        leadStatuses: LEAD_STATUSES,
      });
    } catch (error) {
      console.error('[GET /api/marketing/leads]', error);
      res.status(500).json({ error: error.message });
    }
  });

  async function handleLeadUpdate(req, res) {
    try {
      if (!isValidUUID(req.params.id)) {
        return res.status(400).json({ error: 'Invalid lead ID.' });
      }
      const {
        lead_status,
        assigned_executive,
        last_contacted_date,
        next_followup_date,
        marketing_remarks,
        offer_status,
      } = req.body || {};

      if (lead_status !== undefined && !LEAD_STATUSES.includes(lead_status)) {
        return res.status(400).json({ error: `Invalid lead_status. Allowed: ${LEAD_STATUSES.join(', ')}` });
      }

      await prisma.spinResult.update({
        where: { id: req.params.id },
        data: {
          ...(lead_status !== undefined ? { lead_status } : {}),
          ...(assigned_executive !== undefined ? { assigned_executive: assigned_executive ? String(assigned_executive).trim() : null } : {}),
          ...(last_contacted_date !== undefined
            ? { last_contacted_date: last_contacted_date ? new Date(String(last_contacted_date).slice(0, 10)) : null }
            : {}),
          ...(next_followup_date !== undefined
            ? { next_followup_date: next_followup_date ? new Date(String(next_followup_date).slice(0, 10)) : null }
            : {}),
          ...(marketing_remarks !== undefined ? { marketing_remarks: marketing_remarks ? String(marketing_remarks).trim() : null } : {}),
          ...(offer_status !== undefined ? { offer_status: String(offer_status) } : {}),
        },
      });

      // Sync marketing updates to the corresponding row in Google Sheets
      await syncSpinResultToGoogleSheet(prisma, req.params.id, { forceUpdate: true }).catch((err) => {
        console.warn('[Google Sheets] Non-fatal marketing lead sync warning:', err.message);
      });

      const latest = await prisma.spinResult.findUnique({
        where: { id: req.params.id },
        include: { registration: true, event: true },
      });

      res.json(mapSpinResult(latest));
    } catch (error) {
      console.error('[PATCH /api/marketing/leads/:id]', error);
      res.status(500).json({ error: error.message });
    }
  }

  app.patch('/api/marketing/leads/:id', handleLeadUpdate);
  app.put('/api/marketing/leads/:id', handleLeadUpdate);
}
