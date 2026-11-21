/**
 * Revue Blog Automation — Google Apps Script Web App
 * ===================================================
 * Paste this into your Google Sheet → Extensions → Apps Script, then deploy
 * as a Web App (Execute as: Me · Who has access: Anyone with the link).
 * Copy the deployment URL into GOOGLE_SHEETS_WEBHOOK_URL in your app env.
 *
 * SHEET SETUP
 * -----------
 * 1. Name the tab (default expected: "Articles").
 * 2. Row 1 must contain these headers (exact, lowercase):
 *      id | title | keywords | category | tags | notes | prompt | image_url | status | post_url | error | processed_at
 *    The CEO fills: title (required), image_url (required before publish), prompt (optional per-article instructions),
 *    keywords, category, tags, notes, optional id.
 *    Leave image_url empty while drafting — the row is ignored until the link is added.
 *    The system writes: status, post_url, error, processed_at.
 *
 * SECURITY
 * --------
 * Set SECRET below to a long random string and put the SAME value in your app
 * env as GOOGLE_SHEETS_SECRET. Every request must include it.
 */

// ----- CONFIG (edit these three) -----
var SHEET_NAME = 'Articles';
var SECRET = 'CHANGE_ME_TO_A_LONG_RANDOM_STRING';
var ALERT_EMAIL = 'ceo@example.com';
// -------------------------------------

function doGet(e) {
  try {
    if (str(e.parameter.secret) !== SECRET) return json({ success: false, error: 'unauthorized' });
    var action = e.parameter.action || 'pending';
    if (action === 'pending') {
      var limit = Number(e.parameter.limit) || 50;
      return json({ success: true, rows: getPendingRows(limit) });
    }
    return json({ success: false, error: 'unknown action: ' + action });
  } catch (err) {
    return json({ success: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    var body = e.postData && e.postData.contents ? JSON.parse(e.postData.contents) : {};
    if (str(body.secret) !== SECRET) return json({ success: false, error: 'unauthorized' });

    if (body.action === 'update') {
      updateRow(body);
      return json({ success: true });
    }
    if (body.action === 'alert') {
      sendAlert(body.failures || []);
      return json({ success: true });
    }
    return json({ success: false, error: 'unknown action: ' + body.action });
  } catch (err) {
    return json({ success: false, error: String(err) });
  }
}

// ---------- helpers ----------

function getSheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) throw new Error('Sheet tab "' + SHEET_NAME + '" not found');
  return sheet;
}

/** Map header name -> 0-based column index. */
function headerMap(sheet) {
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var map = {};
  for (var i = 0; i < headers.length; i++) {
    map[String(headers[i]).trim().toLowerCase()] = i;
  }
  return map;
}

function getPendingRows(limit) {
  var sheet = getSheet();
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];

  var cols = headerMap(sheet);
  var values = sheet.getRange(2, 1, lastRow, sheet.getLastColumn()).getValues();
  var out = [];

  for (var r = 0; r < values.length; r++) {
    var row = values[r];
    var title = cols.title != null ? String(row[cols.title]).trim() : '';
    if (!title) continue;

    var status = cols.status != null ? String(row[cols.status]).trim().toLowerCase() : '';
    // Only hand out rows the CEO has not started yet (empty status).
    if (status === 'published' || status === 'failed' || status === 'processing' || status === 'pending') continue;

    var imageUrl = readImageUrl(sheet, r + 2, cols, row);
    // Skip half-finished rows — CEO may still be adding the Drive link.
    if (!imageUrl) continue;

    out.push({
      row: r + 2, // 1-based sheet row (header is row 1)
      id: cols.id != null ? String(row[cols.id]).trim() : '',
      title: title,
      keywords: cols.keywords != null ? String(row[cols.keywords]).trim() : '',
      category: cols.category != null ? String(row[cols.category]).trim() : '',
      tags: cols.tags != null ? String(row[cols.tags]).trim() : '',
      notes: cols.notes != null ? String(row[cols.notes]).trim() : '',
      prompt: cols.prompt != null ? String(row[cols.prompt]).trim() : '',
      image_url: imageUrl
    });

    if (out.length >= limit) break;
  }
  return out;
}

/** Read image_url cell text, or extract URL from =IMAGE("...") formula. */
function readImageUrl(sheet, rowNum, cols, rowValues) {
  if (cols.image_url == null) return '';
  var col = cols.image_url + 1;
  var cell = sheet.getRange(rowNum, col);
  var text = String(cell.getDisplayValue() || rowValues[cols.image_url] || '').trim();
  if (text) return text;
  var formula = String(cell.getFormula() || '').trim();
  var m = formula.match(/^=IMAGE\s*\(\s*"([^"]+)"/i);
  return m ? m[1] : '';
}

function updateRow(body) {
  var sheet = getSheet();
  var rowNum = Number(body.row);
  if (!rowNum || rowNum < 2) throw new Error('invalid row: ' + body.row);

  var cols = headerMap(sheet);
  if (cols.status != null && body.status != null) {
    sheet.getRange(rowNum, cols.status + 1).setValue(body.status);
  }
  if (cols.post_url != null && body.post_url != null) {
    sheet.getRange(rowNum, cols.post_url + 1).setValue(body.post_url);
  }
  if (cols.error != null && body.error != null) {
    sheet.getRange(rowNum, cols.error + 1).setValue(body.error);
  }
  if (cols.processed_at != null && body.processed_at != null) {
    sheet.getRange(rowNum, cols.processed_at + 1).setValue(body.processed_at);
  }
}

function sendAlert(failures) {
  if (!failures || !failures.length) return;
  var lines = failures.map(function (f) {
    return '• ' + String(f.title || '(no title)') + '\n   ↳ ' + String(f.error || 'unknown error');
  });
  var subject = '[Revue Blog] ' + failures.length + ' article(s) failed to publish';
  var body =
    'The blog automation marked the following article(s) as FAILED after exhausting retries:\n\n' +
    lines.join('\n\n') +
    '\n\nThey are flagged in the sheet (status = failed). Check and re-trigger as needed.';
  MailApp.sendEmail(ALERT_EMAIL, subject, body);
}

function json(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function str(v) {
  return v == null ? '' : String(v);
}
