import { google } from 'googleapis';

export const SHEET_TAB_NAME = 'Registrations';

export const SHEET_HEADERS = [
  'Registration ID',
  'Student Name',
  'Email',
  'Phone Number',
  'College Name',
  'Department',
  'Course Name',
  'Semester',
  'Academic Year',
  'Event Name',
  'Event ID',
  'Registration Date',
  'Registration Status',
];

export const EVENT_SPIN_SHEET_HEADERS = [
  'Spin Status',
  'Spin Date and Time',
  'Discount Percentage Won',
  'Discount Amount',
  'Original Course Fee',
  'Final Course Fee',
  'Amount Saved',
  'Coupon/Offer Code',
];

export const SPIN_SHEET_TAB_NAME = 'Spin & Win Leads';

export const SPIN_SHEET_HEADERS = [
  'Registration ID',
  'Student Name',
  'Phone Number',
  'Email',
  'Event Name',
  'Course Name',
  'Original Course Fee',
  'Discount Percentage Won',
  'Discount Amount',
  'Final Course Fee',
  'Amount Saved',
  'Spin Status',
  'Spin Date and Time',
  'Coupon/Offer Code',
  'Lead Status',
  'Assigned Marketing Executive',
  'Last Contacted Date',
  'Next Follow-up Date',
  'Marketing Remarks',
];

let customClientFactory = null;

/**
 * Allows automated tests to inject mock Google API clients or simulate API failures.
 */
export function setGoogleClientFactoryForTesting(factory) {
  customClientFactory = factory;
}

export function getGoogleConfig() {
  const rawJson = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  const folderId = (process.env.GOOGLE_DRIVE_FOLDER_ID || '').trim();
  const adminEmail = (process.env.GOOGLE_ADMIN_EMAIL || '').trim();
  const webhookUrl = (process.env.GOOGLE_SHEET_WEBHOOK_URL || '').trim();

  return {
    rawJson,
    folderId,
    adminEmail,
    webhookUrl,
    hasCredentials: Boolean(rawJson),
    hasWebhook: Boolean(webhookUrl),
  };
}

export function parseServiceAccountCredentials(rawJson) {
  if (!rawJson) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not configured.');
  }

  let jsonText = rawJson.trim();
  if (!jsonText.startsWith('{')) {
    try {
      const decoded = Buffer.from(jsonText, 'base64').toString('utf8').trim();
      if (decoded.startsWith('{')) {
        jsonText = decoded;
      }
    } catch {
      // Fall through to JSON.parse for clear error message
    }
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (err) {
    throw new Error(`Invalid GOOGLE_SERVICE_ACCOUNT_JSON format: ${err.message}`);
  }

  if (!parsed.client_email || !parsed.private_key) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON must contain client_email and private_key.');
  }

  parsed.private_key = String(parsed.private_key).replace(/\\n/g, '\n');
  return parsed;
}

export function isGoogleConfigured() {
  if (customClientFactory) return true;
  const { rawJson, webhookUrl } = getGoogleConfig();
  return Boolean(rawJson || webhookUrl);
}

export function hasServiceAccountCredentials() {
  if (customClientFactory) return true;
  const { rawJson } = getGoogleConfig();
  return Boolean(rawJson);
}

export function getWebhookUrl() {
  return getGoogleConfig().webhookUrl;
}

function buildDynamicRegistrationFields(event, registration, formSchema) {
  const resp = registration.responses || {};
  const registrationId = String(registration.registration_code || registration.id || '');
  const studentName = String(registration.student_name || resp.name || resp.f_name || 'Participant');
  const email = String(registration.email || resp.email || resp.f_email || '');
  const phoneNumber = String(registration.phone_number || resp.phone || resp.f_phone || '');
  const collegeName = String(registration.college_name || resp.college_name || resp.college || resp.f_college || resp.f_org || '');
  const department = String(registration.department || resp.department || resp.dept || resp.f_dept || '');
  const academicYear = String(registration.academic_year || resp.academic_year || resp.year || resp.f_year || '');

  const findByPattern = (regex) => {
    if (Array.isArray(formSchema)) {
      for (const f of formSchema) {
        if (f?.label && regex.test(f.label)) {
          const val = resp[f.id] ?? resp[f.label];
          if (val !== undefined && val !== null && String(val).trim() !== '') return String(val).trim();
        }
      }
    }
    for (const [k, v] of Object.entries(resp)) {
      if (regex.test(k) && v !== undefined && v !== null && String(v).trim() !== '') {
        return String(v).trim();
      }
    }
    return '';
  };

  const courseVal = String(
    registration.course_name || resp.course_name || resp.course || findByPattern(/course|program|stream/i) || ''
  ).trim();
  const semesterVal = String(
    resp.semester || resp.sem || academicYear || findByPattern(/semester|\bsem\b/i) || ''
  ).trim();

  const fields = {
    'Registration ID': registrationId,
    'Name': studentName,
    'Email ID': email,
    'Phone Number': phoneNumber,
    ...(courseVal ? { 'Course': courseVal } : {}),
    ...(semesterVal ? { 'Semester': semesterVal } : {}),
    ...(collegeName ? { 'College Name': collegeName } : {}),
    ...(department ? { 'Department': department } : {}),
    'Event Name': String(event?.name || ''),
    'Registration Date': registration.submitted_at
      ? new Date(registration.submitted_at).toISOString()
      : new Date().toISOString(),
    'Registration Status': String(registration.status || 'confirmed'),
  };

  // Append all custom form builder fields using their human-readable labels
  const schemaMap = new Map(
    Array.isArray(formSchema) ? formSchema.map((f) => [f.id, f.label || f.id]) : []
  );
  for (const [k, v] of Object.entries(resp)) {
    if (v === undefined || v === null || String(v).trim() === '') continue;
    const label = schemaMap.get(k) || k;
    if (/^(f_)?(name|full_?name|email|f_email|phone|f_phone|course_name)$/i.test(k)) continue;
    if (!Object.prototype.hasOwnProperty.call(fields, label)) {
      fields[label] = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
  }

  return fields;
}

async function postToGoogleSheetWebhook(payload) {
  const webhookUrl = getWebhookUrl();
  if (!webhookUrl) {
    throw new Error('GOOGLE_SHEET_WEBHOOK_URL is not configured.');
  }

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });

  const text = await response.text();
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Non-JSON HTML indicates Apps Script permissions issue
  }

  if (!response.ok || (parsed && parsed.ok === false)) {
    throw new Error(parsed?.error || `Webhook sync failed with status ${response.status}`);
  }

  if (!parsed && /accounts\.google\.com|ServiceLogin/i.test(text)) {
    throw new Error('Google Apps Script Web App requires "Who has access: Anyone".');
  }

  return parsed || { ok: true };
}

export async function sendRegistrationToWebhook(event, registration, formSchema) {
  const fields = buildDynamicRegistrationFields(event, registration, formSchema);
  return postToGoogleSheetWebhook({
    type: 'registration',
    registrationId: fields['Registration ID'],
    fields,
  });
}

export async function sendSpinResultToWebhook(spinResult, registration, event) {
  const baseFields = registration
    ? buildDynamicRegistrationFields(event, registration, event?.form?.schema)
    : {
        'Registration ID': String(spinResult.registration_id || ''),
        'Event Name': String(event?.name || ''),
      };

  const fields = {
    ...baseFields,
    'Spin Discount %': `${Number(spinResult.winning_discount_percentage || 0)}%`,
    'Coupon Code': String(spinResult.coupon_code || ''),
    'Spin Status': String(spinResult.spin_status || 'completed'),
    'Spin Date and Time': spinResult.spin_timestamp
      ? new Date(spinResult.spin_timestamp).toISOString()
      : new Date().toISOString(),
  };

  return postToGoogleSheetWebhook({
    type: 'spin',
    registrationId: fields['Registration ID'],
    fields,
  });
}

export async function getGoogleClients() {
  if (customClientFactory) {
    return customClientFactory();
  }

  const { rawJson } = getGoogleConfig();
  const credentials = parseServiceAccountCredentials(rawJson);

  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive',
    ],
  });

  const sheets = google.sheets({ version: 'v4', auth });
  const drive = google.drive({ version: 'v3', auth });

  return { sheets, drive, credentials };
}

function isRetryableGoogleError(error) {
  const status = error?.code || error?.status || error?.response?.status;
  if ([429, 500, 502, 503, 504].includes(Number(status))) {
    return true;
  }
  const msg = String(error?.message || '').toLowerCase();
  return (
    msg.includes('etimedout') ||
    msg.includes('econnreset') ||
    msg.includes('enotfound') ||
    msg.includes('eai_again') ||
    msg.includes('socket hang up') ||
    msg.includes('rate limit') ||
    msg.includes('quota')
  );
}

export function formatGoogleApiError(error, context = 'Google API') {
  const status = error?.code || error?.status || error?.response?.status;
  const apiMessage =
    error?.response?.data?.error?.message ||
    error?.errors?.[0]?.message ||
    error?.message ||
    'Unknown Google API error';

  if (Number(status) === 401 || apiMessage.toLowerCase().includes('invalid_grant')) {
    return `${context}: Authentication failed (check GOOGLE_SERVICE_ACCOUNT_JSON). ${apiMessage}`;
  }
  if (Number(status) === 403) {
    return `${context}: Permission denied or Google Sheets/Drive API not enabled. ${apiMessage}`;
  }
  if (Number(status) === 404) {
    return `${context}: Target Drive folder or Spreadsheet not found / not shared with service account. ${apiMessage}`;
  }
  if (Number(status) === 429) {
    return `${context}: Google API quota exceeded. ${apiMessage}`;
  }
  return `${context}: ${apiMessage}`;
}

export async function withExponentialBackoff(fn, { maxRetries = 3, baseDelayMs = 500, context = 'Google API' } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt >= maxRetries || !isRetryableGoogleError(error)) {
        break;
      }
      const jitter = Math.floor(Math.random() * 150);
      const delayMs = baseDelayMs * Math.pow(2, attempt) + jitter;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw new Error(formatGoogleApiError(lastError, context));
}

export function buildSpreadsheetTitle(eventName) {
  const cleanName = String(eventName || 'Untitled Event').trim();
  return `${cleanName} – Registrations`;
}

/**
 * Shared helper that creates a spreadsheet inside GOOGLE_DRIVE_FOLDER_ID (if configured),
 * renames the first tab, writes headers into Row 1, and grants private writer access to GOOGLE_ADMIN_EMAIL.
 */
async function createStructuredSpreadsheet({ title, tabName, headers, lastColumnLetter }) {
  const { folderId, adminEmail } = getGoogleConfig();
  const { sheets, drive } = await getGoogleClients();

  let spreadsheetId = null;
  let spreadsheetUrl = null;

  if (folderId) {
    await withExponentialBackoff(
      () =>
        drive.files.get({
          fileId: folderId,
          fields: 'id, name, mimeType',
          supportsAllDrives: true,
        }),
      { context: 'Google Drive Folder Access' }
    );

    const createdFile = await withExponentialBackoff(
      () =>
        drive.files.create({
          requestBody: {
            name: title,
            mimeType: 'application/vnd.google-apps.spreadsheet',
            parents: [folderId],
          },
          fields: 'id, webViewLink',
          supportsAllDrives: true,
        }),
      { context: 'Google Drive Spreadsheet Creation' }
    );

    spreadsheetId = createdFile.data.id;
    spreadsheetUrl = createdFile.data.webViewLink || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  } else {
    const createdSheet = await withExponentialBackoff(
      () =>
        sheets.spreadsheets.create({
          requestBody: {
            properties: { title },
            sheets: [{ properties: { title: tabName } }],
          },
          fields: 'spreadsheetId, spreadsheetUrl',
        }),
      { context: 'Google Sheets Creation' }
    );

    spreadsheetId = createdSheet.data.spreadsheetId;
    spreadsheetUrl = createdSheet.data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  }

  try {
    const meta = await withExponentialBackoff(
      () =>
        sheets.spreadsheets.get({
          spreadsheetId,
          fields: 'sheets.properties(sheetId,title)',
        }),
      { context: 'Read Spreadsheet Metadata' }
    );

    const firstSheet = meta?.data?.sheets?.[0]?.properties;
    if (firstSheet && firstSheet.title !== tabName) {
      await withExponentialBackoff(
        () =>
          sheets.spreadsheets.batchUpdate({
            spreadsheetId,
            requestBody: {
              requests: [
                {
                  updateSheetProperties: {
                    properties: {
                      sheetId: firstSheet.sheetId,
                      title: tabName,
                      gridProperties: { frozenRowCount: 1 },
                    },
                    fields: 'title,gridProperties.frozenRowCount',
                  },
                },
              ],
            },
          }),
        { context: 'Rename Sheet Tab' }
      );
    }
  } catch (metaErr) {
    console.warn('[Google Sheets] Non-fatal sheet tab formatting notice:', metaErr.message);
  }

  await withExponentialBackoff(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `'${tabName}'!A1:${lastColumnLetter}1`,
        valueInputOption: 'RAW',
        requestBody: {
          values: [headers],
        },
      }),
    { context: 'Initialize Spreadsheet Headers' }
  );

  try {
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties(sheetId,title)',
    });
    const targetSheet = meta?.data?.sheets?.find((s) => s.properties?.title === tabName) || meta?.data?.sheets?.[0];
    if (targetSheet?.properties?.sheetId !== undefined) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: [
            {
              repeatCell: {
                range: {
                  sheetId: targetSheet.properties.sheetId,
                  startRowIndex: 0,
                  endRowIndex: 1,
                },
                cell: {
                  userEnteredFormat: {
                    textFormat: { bold: true },
                  },
                },
                fields: 'userEnteredFormat.textFormat.bold',
              },
            },
          ],
        },
      });
    }
  } catch {
    // Non-fatal styling error
  }

  if (adminEmail) {
    try {
      await withExponentialBackoff(
        () =>
          drive.permissions.create({
            fileId: spreadsheetId,
            sendNotificationEmail: false,
            supportsAllDrives: true,
            requestBody: {
              type: 'user',
              role: 'writer',
              emailAddress: adminEmail,
            },
          }),
        { context: 'Grant Admin Spreadsheet Access' }
      );
    } catch (permErr) {
      console.warn('[Google Drive] Failed to grant admin permission (non-fatal):', permErr.message);
    }
  }

  return {
    spreadsheetId,
    spreadsheetUrl,
  };
}

/**
 * Creates a dedicated Google Spreadsheet for an event inside GOOGLE_DRIVE_FOLDER_ID,
 * writes the required A-K header row, and grants access to GOOGLE_ADMIN_EMAIL if configured.
 */
export async function createEventSpreadsheet(event) {
  const customFieldHeaders = Array.isArray(event?.form?.schema)
    ? event.form.schema
        .map((field) => String(field?.label || '').trim())
        .filter(Boolean)
    : [];

  const headers = [
    ...SHEET_HEADERS,
    ...(event?.spin_enabled ? EVENT_SPIN_SHEET_HEADERS : []),
    ...customFieldHeaders.filter((header) => ![...SHEET_HEADERS, ...(event?.spin_enabled ? EVENT_SPIN_SHEET_HEADERS : [])].includes(header)),
  ];

  return createStructuredSpreadsheet({
    title: buildSpreadsheetTitle(event.name),
    tabName: SHEET_TAB_NAME,
    headers,
    lastColumnLetter: columnLetterForIndex(headers.length),
  });
}

function columnLetterForIndex(columnCount) {
  let result = '';
  let index = Math.max(1, Number(columnCount));
  while (index > 0) {
    const remainder = (index - 1) % 26;
    result = String.fromCharCode(65 + remainder) + result;
    index = Math.floor((index - 1) / 26);
  }
  return result;
}

function normalizeHeader(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');
}

function findResponseValue(resp, registration, fieldOrHeader) {
  const normalizedHeader = normalizeHeader(fieldOrHeader);
  const directKeys = [
    String(fieldOrHeader || '').trim(),
    normalizedHeader.replace(/ /g, '_'),
  ];

  for (const key of directKeys) {
    if (key && resp?.[key] !== undefined && resp[key] !== null && resp[key] !== '') {
      return resp[key];
    }
  }

  const entries = Object.entries(resp || {});
  const matchingEntry = entries.find(([key]) => {
    const normalizedKey = normalizeHeader(key);
    return normalizedKey === normalizedHeader
      || normalizedKey.includes(normalizedHeader)
      || normalizedHeader.includes(normalizedKey);
  });

  return matchingEntry?.[1] ?? '';
}

/**
 * Creates the dedicated Spin & Win Leads Google Spreadsheet with 19 columns (A-S).
 */
export async function createSpinCampaignSpreadsheet(title = 'Spin & Win Leads – Campaign') {
  return createStructuredSpreadsheet({
    title,
    tabName: SPIN_SHEET_TAB_NAME,
    headers: SPIN_SHEET_HEADERS,
    lastColumnLetter: 'S',
  });
}

function formatRegistrationRow(event, registration) {
  const resp = registration.responses || {};
  const customFields = Array.isArray(event?.form?.schema)
    ? event.form.schema
    : [];
  const registrationId = registration.registration_code || registration.id;
  const studentName = registration.student_name || resp.name || resp.f_name || 'Participant';
  const email = registration.email || resp.email || resp.f_email || '';
  const phoneNumber = registration.phone_number || resp.phone || resp.f_phone || '';
  const collegeName = registration.college_name || resp.college_name || resp.college || resp.f_college || resp.f_org || '';
  const department = registration.department || resp.department || resp.dept || resp.f_dept || '';
  const courseName = registration.course_name || resp.course_name || resp.course || resp.f_course || '';
  const semester = registration.academic_year || resp.semester || resp.semester_name || resp.f_semester || '';
  const academicYear = registration.academic_year || resp.academic_year || resp.year || resp.f_year || semester;
  const eventName = event?.name || '';
  const eventId = event?.id || registration.event_id || '';
  const submittedAt = registration.submitted_at
    ? new Date(registration.submitted_at).toISOString()
    : new Date().toISOString();
  const registrationStatus = registration.status || 'confirmed';
  const spin = registration.spin_result || null;

  const coreValues = {
    'Registration ID': String(registrationId),
    'Student Name': String(studentName),
    'Email': String(email),
    'Phone Number': String(phoneNumber),
    'College Name': String(collegeName),
    'Department': String(department),
    'Course Name': String(courseName),
    'Semester': String(semester),
    'Academic Year': String(academicYear),
    'Event Name': String(eventName),
    'Event ID': String(eventId),
    'Registration Date': String(submittedAt),
    'Registration Status': String(registrationStatus),
    'Spin Status': String(spin?.spin_status || ''),
    'Spin Date and Time': String(spin?.spin_timestamp ? new Date(spin.spin_timestamp).toISOString() : ''),
    'Discount Percentage Won': String(spin?.winning_discount_percentage != null ? `${spin.winning_discount_percentage}%` : ''),
    'Discount Amount': String(spin?.discount_amount != null ? spin.discount_amount : ''),
    'Original Course Fee': String(spin?.original_course_fee != null ? spin.original_course_fee : ''),
    'Final Course Fee': String(spin?.final_course_fee != null ? spin.final_course_fee : ''),
    'Amount Saved': String(spin?.amount_saved != null ? spin.amount_saved : ''),
    'Coupon/Offer Code': String(spin?.coupon_code || ''),
  };

  const legacyRow = [
    String(registrationId),
    String(studentName),
    String(email),
    String(phoneNumber),
    String(collegeName),
    String(department),
    String(courseName),
    String(semester),
    String(academicYear),
    String(eventName),
    String(eventId),
    String(submittedAt),
    String(registrationStatus),
  ];

  if (!Array.isArray(event?.form?.schema) && !event?.spin_enabled) {
    return legacyRow;
  }

  const headers = [
    ...SHEET_HEADERS,
    ...(event?.spin_enabled ? EVENT_SPIN_SHEET_HEADERS : []),
  ];

  for (const field of customFields) {
    const header = String(field?.label || '').trim();
    if (header && !headers.includes(header)) headers.push(header);
  }

  return headers.map((header) => {
    if (coreValues[header] !== undefined) return coreValues[header];
    const field = customFields.find((item) => String(item?.label || '').trim() === header);
    const value = findResponseValue(resp, registration, field?.id || header);
    if (Array.isArray(value)) return value.join(', ');
    if (value && typeof value === 'object') return JSON.stringify(value);
    return String(value ?? '');
  });
}

/**
 * Checks whether a Registration ID already exists in Column A of the event's Google Sheet.
 */
export async function isRegistrationInSheet(sheets, spreadsheetId, registrationId) {
  const res = await withExponentialBackoff(
    () =>
      sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_TAB_NAME}'!A:A`,
      }),
    { context: 'Check Duplicate Row in Sheet' }
  );

  const values = res?.data?.values || [];
  const target = String(registrationId).trim().toLowerCase();
  return values.some((row) => String(row?.[0] || '').trim().toLowerCase() === target);
}

/**
 * Idempotently appends a student registration row to the event's dedicated Google Spreadsheet.
 */
export async function appendRegistrationToSheet(event, registration) {
  if (!event?.google_sheet_id) {
    throw new Error(`Event "${event?.name || event?.id}" does not have a Google Spreadsheet ID yet.`);
  }

  const { sheets } = await getGoogleClients();
  const spreadsheetId = event.google_sheet_id;

  const customHeaders = Array.isArray(event?.form?.schema)
    ? event.form.schema.map((field) => String(field?.label || '').trim()).filter(Boolean)
    : [];
  const desiredHeaders = [
    ...SHEET_HEADERS,
    ...(event?.spin_enabled ? EVENT_SPIN_SHEET_HEADERS : []),
    ...customHeaders.filter((header) => ![
      ...SHEET_HEADERS,
      ...(event?.spin_enabled ? EVENT_SPIN_SHEET_HEADERS : []),
    ].includes(header)),
  ];

  const headerRes = await withExponentialBackoff(
    () =>
      sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SHEET_TAB_NAME}'!A1:ZZ1`,
      }),
    { context: 'Read Event Sheet Headers' }
  );

  const existingHeaders = headerRes?.data?.values?.[0] || [];
  const updatedHeaders = [...existingHeaders];
  for (const header of desiredHeaders) {
    const alreadyPresent = updatedHeaders.some(
      (existing) => normalizeHeader(existing) === normalizeHeader(header)
    );
    if (!alreadyPresent) updatedHeaders.push(header);
  }

  if (updatedHeaders.length !== existingHeaders.length
    || updatedHeaders.some((header, index) => normalizeHeader(header) !== normalizeHeader(existingHeaders[index]))) {
    const lastHeaderLetter = columnLetterForIndex(updatedHeaders.length);
    await withExponentialBackoff(
      () =>
        sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `'${SHEET_TAB_NAME}'!A1:${lastHeaderLetter}1`,
          valueInputOption: 'RAW',
          requestBody: { values: [updatedHeaders] },
        }),
      { context: 'Add Missing Event Sheet Headers' }
    );
  }

  const rowValues = formatRegistrationRow(event, registration);
  const rowByHeader = new Map();
  const standardHeaders = [
    ...SHEET_HEADERS,
    ...(event?.spin_enabled ? EVENT_SPIN_SHEET_HEADERS : []),
  ];

  standardHeaders.forEach((header, index) => {
    if (rowValues[index] !== undefined) rowByHeader.set(normalizeHeader(header), rowValues[index]);
  });

  const customFields = Array.isArray(event?.form?.schema) ? event.form.schema : [];
  customFields.forEach((field) => {
    const header = String(field?.label || '').trim();
    if (!header) return;
    const fieldValue = findResponseValue(registration.responses || {}, registration, field.id || header);
    if (Array.isArray(fieldValue)) {
      rowByHeader.set(normalizeHeader(header), fieldValue.join(', '));
    } else if (fieldValue && typeof fieldValue === 'object') {
      rowByHeader.set(normalizeHeader(header), JSON.stringify(fieldValue));
    } else {
      rowByHeader.set(normalizeHeader(header), String(fieldValue ?? ''));
    }
  });

  const alignedRow = updatedHeaders.map((header) => rowByHeader.get(normalizeHeader(header)) ?? '');
  const registrationId = rowValues[0];

  const alreadyPresent = await isRegistrationInSheet(sheets, spreadsheetId, registrationId);
  if (alreadyPresent) {
    return {
      alreadyPresent: true,
      spreadsheetId,
      registrationId,
    };
  }

  await withExponentialBackoff(
    () =>
      sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `'${SHEET_TAB_NAME}'!A:${columnLetterForIndex(updatedHeaders.length)}`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
          values: [alignedRow],
        },
      }),
    { context: 'Append Registration Row to Sheet' }
  );

  return {
    alreadyPresent: false,
    spreadsheetId,
    registrationId,
  };
}

function formatSpinLeadRow(spinResult, registration, event) {
  const resp = registration?.responses || {};
  const registrationId = registration?.registration_code || registration?.id || spinResult.registration_id;
  const studentName = registration?.student_name || resp.name || resp.f_name || 'Participant';
  const phoneNumber = registration?.phone_number || resp.phone || resp.f_phone || '';
  const email = registration?.email || resp.email || resp.f_email || '';
  const eventName = event?.name || '';
  const courseName = spinResult.course_name || registration?.course_name || '';
  const originalFee = Number(spinResult.original_course_fee || 0);
  const discountPct = Number(spinResult.winning_discount_percentage || 0);
  const discountAmount = Number(spinResult.discount_amount || 0);
  const finalFee = Number(spinResult.final_course_fee || 0);
  const amountSaved = Number(spinResult.amount_saved ?? discountAmount);
  const spinStatus = spinResult.spin_status || 'completed';
  const spinTimestamp = spinResult.spin_timestamp
    ? new Date(spinResult.spin_timestamp).toISOString()
    : new Date().toISOString();
  const couponCode = spinResult.coupon_code || '';
  const leadStatus = spinResult.lead_status || 'New';
  const assignedExec = spinResult.assigned_executive || '';
  const lastContacted = spinResult.last_contacted_date
    ? new Date(spinResult.last_contacted_date).toISOString().slice(0, 10)
    : '';
  const nextFollowup = spinResult.next_followup_date
    ? new Date(spinResult.next_followup_date).toISOString().slice(0, 10)
    : '';
  const remarks = spinResult.marketing_remarks || '';

  return [
    String(registrationId),
    String(studentName),
    String(phoneNumber),
    String(email),
    String(eventName),
    String(courseName),
    String(originalFee),
    `${discountPct}%`,
    String(discountAmount),
    String(finalFee),
    String(amountSaved),
    String(spinStatus),
    String(spinTimestamp),
    String(couponCode),
    String(leadStatus),
    String(assignedExec),
    String(lastContacted),
    String(nextFollowup),
    String(remarks),
  ];
}

/**
 * Idempotently inserts or updates a Spin & Win lead row in the Spin & Win Google Sheet.
 * Matches existing rows by Registration ID in Column A so retries never create duplicates
 * and marketing lead updates automatically update the existing spreadsheet row.
 */
export async function upsertSpinResultToSheet(spreadsheetId, spinResult, registration, event) {
  if (!spreadsheetId) {
    throw new Error('Spin & Win Google Spreadsheet ID is not configured.');
  }

  const { sheets } = await getGoogleClients();
  const rowValues = formatSpinLeadRow(spinResult, registration, event);
  const registrationId = rowValues[0];

  const colRes = await withExponentialBackoff(
    () =>
      sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `'${SPIN_SHEET_TAB_NAME}'!A:A`,
      }),
    { context: 'Check Spin Lead Row in Sheet' }
  );

  const values = colRes?.data?.values || [];
  const target = String(registrationId).trim().toLowerCase();
  const existingRowIndex = values.findIndex((r, idx) => idx > 0 && String(r?.[0] || '').trim().toLowerCase() === target);

  if (existingRowIndex >= 1) {
    const rowNumber = existingRowIndex + 1;
    await withExponentialBackoff(
      () =>
        sheets.spreadsheets.values.update({
          spreadsheetId,
          range: `'${SPIN_SHEET_TAB_NAME}'!A${rowNumber}:S${rowNumber}`,
          valueInputOption: 'USER_ENTERED',
          requestBody: {
            values: [rowValues],
          },
        }),
      { context: 'Update Spin Lead Row in Sheet' }
    );

    return {
      updated: true,
      rowNumber,
      spreadsheetId,
      registrationId,
    };
  }

  await withExponentialBackoff(
    () =>
      sheets.spreadsheets.values.append({
        spreadsheetId,
        range: `'${SPIN_SHEET_TAB_NAME}'!A:S`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
          values: [rowValues],
        },
      }),
    { context: 'Append Spin Lead Row to Sheet' }
  );

  return {
    updated: false,
    spreadsheetId,
    registrationId,
  };
}
