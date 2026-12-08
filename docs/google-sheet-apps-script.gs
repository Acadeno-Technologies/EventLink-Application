/**
 * ACADENO EventLink — Google Sheets Auto-Sync Web App (Apps Script)
 *
 * Setup in your existing Google Sheet (2 minutes):
 * 1. Open your Google Sheet -> click "Extensions" -> "Apps Script".
 * 2. Delete any existing code in Code.gs and paste this entire script.
 * 3. Click "Save" (Ctrl+S), then click "Deploy" -> "New deployment".
 * 4. Click the gear icon next to "Select type" -> choose "Web app".
 *    - Description: EventLink Sync
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Click "Deploy", authorize access, and copy the Web App URL:
 *    https://script.google.com/macros/s/.../exec
 * 6. Share that URL here or add it as GOOGLE_SHEET_WEBHOOK_URL in .env & Vercel!
 */

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);

  try {
    var payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var fields = payload.fields || {};
    var regId = String(payload.registrationId || fields['Registration ID'] || '').trim();

    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheets()[0];

    // Ensure Row 1 exists with at least basic headers if sheet is completely empty
    var lastCol = sheet.getLastColumn();
    var headers = [];
    if (lastCol > 0 && sheet.getLastRow() > 0) {
      headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
        return String(h || '').trim();
      });
    }

    // Aliases so existing sheet columns (e.g. "Name", "Email ID", "Phone Number", "Course", "Semester") match cleanly
    var aliasGroups = [
      ['registration id', 'reg id', 'id'],
      ['name', 'student name', 'full name'],
      ['email', 'email id', 'email address', 'e-mail'],
      ['phone number', 'phone', 'mobile', 'mobile number', 'contact', 'whatsapp'],
      ['course', 'course name', 'interested course'],
      ['semester', 'sem'],
      ['event name', 'event'],
      ['registration date', 'submitted at', 'date'],
      ['registration status', 'status'],
      ['spin discount %', 'discount percentage won', 'winning discount', 'discount %', 'spin discount'],
      ['coupon code', 'offer / coupon code', 'coupon/offer code', 'offer code'],
      ['spin status'],
      ['spin date and time', 'spin timestamp'],
    ];

    function normalizeKey(str) {
      return String(str || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    }

    function findMatchingHeaderIndex(keyName) {
      var target = normalizeKey(keyName);
      for (var i = 0; i < headers.length; i++) {
        if (normalizeKey(headers[i]) === target) return i;
      }
      for (var g = 0; g < aliasGroups.length; g++) {
        var group = aliasGroups[g];
        if (group.indexOf(target) !== -1) {
          for (var j = 0; j < headers.length; j++) {
            if (group.indexOf(normalizeKey(headers[j])) !== -1) return j;
          }
        }
      }
      return -1;
    }

    // Add any missing columns (including Spin columns when Spin data arrives!) automatically to Row 1
    var keys = Object.keys(fields);
    var newHeadersAdded = false;
    for (var k = 0; k < keys.length; k++) {
      var fieldKey = keys[k];
      var val = fields[fieldKey];
      if (val === undefined || val === null || String(val).trim() === '') {
        // Still ensure Registration ID / core headers exist on empty sheet
        if (headers.length > 0) continue;
      }
      if (findMatchingHeaderIndex(fieldKey) === -1) {
        headers.push(fieldKey);
        newHeadersAdded = true;
      }
    }

    if (headers.length === 0) {
      headers = ['Registration ID', 'Name', 'Course', 'Semester', 'Phone Number', 'Email ID'];
      newHeadersAdded = true;
    }

    if (newHeadersAdded || sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    }

    // Build full row array matching current headers
    var regIdColIdx = findMatchingHeaderIndex('Registration ID');
    var existingRowNumber = -1;
    var lastRow = sheet.getLastRow();

    if (regId && regIdColIdx !== -1 && lastRow > 1) {
      var idColValues = sheet.getRange(2, regIdColIdx + 1, lastRow - 1, 1).getValues();
      for (var r = 0; r < idColValues.length; r++) {
        if (String(idColValues[r][0] || '').trim().toLowerCase() === regId.toLowerCase()) {
          existingRowNumber = r + 2;
          break;
        }
      }
    }

    var rowValues;
    if (existingRowNumber !== -1) {
      rowValues = sheet.getRange(existingRowNumber, 1, 1, headers.length).getValues()[0];
    } else {
      rowValues = new Array(headers.length).join('.').split('.').map(function () { return ''; });
      while (rowValues.length < headers.length) rowValues.push('');
    }

    for (var m = 0; m < keys.length; m++) {
      var key = keys[m];
      var colIdx = findMatchingHeaderIndex(key);
      if (colIdx !== -1 && fields[key] !== undefined && fields[key] !== null) {
        var strVal = String(fields[key]);
        if (strVal !== '' || existingRowNumber === -1) {
          rowValues[colIdx] = strVal;
        }
      }
    }

    if (existingRowNumber !== -1) {
      sheet.getRange(existingRowNumber, 1, 1, headers.length).setValues([rowValues]);
    } else {
      sheet.appendRow(rowValues);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, registrationId: regId, updated: existingRowNumber !== -1 }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: err && err.message ? err.message : String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  } finally {
    lock.releaseLock();
  }
}
