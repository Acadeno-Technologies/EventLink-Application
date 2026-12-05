import { google } from 'googleapis';

export const SHEET_TAB_NAME = 'Registrations';

export const SHEET_HEADERS = [
  'Registration ID',
  'Student Name',
  'Email',
  'Phone Number',
  'College Name',
  'Department',
  'Academic Year',
  'Event Name',
  'Event ID',
  'Registration Date',
  'Registration Status',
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

  return {
    rawJson,
    folderId,
    adminEmail,
    hasCredentials: Boolean(rawJson),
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
  const { rawJson } = getGoogleConfig();
  return Boolean(rawJson);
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
 * Creates a dedicated Google Spreadsheet for an event inside GOOGLE_DRIVE_FOLDER_ID,
 * writes the required A-K header row, and grants access to GOOGLE_ADMIN_EMAIL if configured.
 */
export async function createEventSpreadsheet(event) {
  const { folderId, adminEmail } = getGoogleConfig();
  const { sheets, drive } = await getGoogleClients();
  const title = buildSpreadsheetTitle(event.name);

  let spreadsheetId = null;
  let spreadsheetUrl = null;

  if (folderId) {
    // Verify the designated folder is accessible to the service account first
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
            sheets: [{ properties: { title: SHEET_TAB_NAME } }],
          },
          fields: 'spreadsheetId, spreadsheetUrl',
        }),
      { context: 'Google Sheets Creation' }
    );

    spreadsheetId = createdSheet.data.spreadsheetId;
    spreadsheetUrl = createdSheet.data.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  }

  // Ensure first sheet is named SHEET_TAB_NAME and formatted cleanly (best-effort)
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
    if (firstSheet && firstSheet.title !== SHEET_TAB_NAME) {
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
                      title: SHEET_TAB_NAME,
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

  // Write the A-K column headers into Row 1
  await withExponentialBackoff(
    () =>
      sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `'${SHEET_TAB_NAME}'!A1:K1`,
        valueInputOption: 'RAW',
        requestBody: {
          values: [SHEET_HEADERS],
        },
      }),
    { context: 'Initialize Spreadsheet Headers' }
  );

  // Bold header row (best-effort)
  try {
    const meta = await sheets.spreadsheets.get({
      spreadsheetId,
      fields: 'sheets.properties(sheetId,title)',
    });
    const targetSheet = meta?.data?.sheets?.find((s) => s.properties?.title === SHEET_TAB_NAME) || meta?.data?.sheets?.[0];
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

  // Grant access to designated admin email (never public)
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

function formatRegistrationRow(event, registration) {
  const resp = registration.responses || {};
  const registrationId = registration.registration_code || registration.id;
  const studentName = registration.student_name || resp.name || resp.f_name || 'Participant';
  const email = registration.email || resp.email || resp.f_email || '';
  const phoneNumber = registration.phone_number || resp.phone || resp.f_phone || '';
  const collegeName = registration.college_name || resp.college_name || resp.college || resp.f_college || resp.f_org || '';
  const department = registration.department || resp.department || resp.dept || resp.f_dept || '';
  const academicYear = registration.academic_year || resp.academic_year || resp.year || resp.f_year || '';
  const eventName = event?.name || '';
  const eventId = event?.id || registration.event_id || '';
  const submittedAt = registration.submitted_at
    ? new Date(registration.submitted_at).toISOString()
    : new Date().toISOString();
  const registrationStatus = registration.status || 'confirmed';

  return [
    String(registrationId),
    String(studentName),
    String(email),
    String(phoneNumber),
    String(collegeName),
    String(department),
    String(academicYear),
    String(eventName),
    String(eventId),
    String(submittedAt),
    String(registrationStatus),
  ];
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
  const rowValues = formatRegistrationRow(event, registration);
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
        range: `'${SHEET_TAB_NAME}'!A:K`,
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: {
          values: [rowValues],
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
