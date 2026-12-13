/**
 * 2分鐘透析問卷 — 多人填寫與清單管理後端 (Google Apps Script)
 *
 * 使用方式：
 * 1. 建立一份新的 Google 試算表。
 * 2. 點選上方選單「擴充功能」>「Apps Script」。
 * 3. 將此檔案內容完整覆蓋貼上，按下儲存（Ctrl+S / Cmd+S）。
 * 4. 點選右上角「部署」>「新增部署作業」> 類型選「網頁應用程式」。
 *    - 執行身分：我
 *    - 誰可以存取：任何人
 * 5. 複製部署後的「網頁應用程式網址」，貼回網頁工具即可使用。
 */

const SHEET_NAME = '問卷清單';

// 若想保護「總清單與匯出」不被一般填寫者看到或誤刪，請在下方引號內填入密碼（例如 '8888'）。
// 留空字串 '' 則代表不設密碼，所有人都能查看與編輯清單。
const ADMIN_PIN = '';

const HEADERS = [
  'ID',
  '登記時間',
  '來賓姓名',
  '稱謂',
  '每年規劃金額(美元)',
  '通訊處',
  '業務姓名',
  '建檔者'
];

function getOrCreateSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
  }
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifyPin_(pin) {
  if (!ADMIN_PIN) return true;
  return String(pin || '') === String(ADMIN_PIN);
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'ping') {
    return jsonResponse_({
      ok: true,
      requiresPin: Boolean(ADMIN_PIN)
    });
  }
  return jsonResponse_({ ok: false, error: 'Unsupported GET action' });
}

function doPost(e) {
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const action = body.action;

    if (action === 'add') {
      return handleAdd_(body.data || {});
    }
    if (action === 'list') {
      if (!verifyPin_(body.pin)) {
        return jsonResponse_({ ok: false, error: 'INVALID_PIN' });
      }
      return handleList_();
    }
    if (action === 'update') {
      if (!verifyPin_(body.pin)) {
        return jsonResponse_({ ok: false, error: 'INVALID_PIN' });
      }
      return handleUpdate_(body.id, body.data || {});
    }
    if (action === 'delete') {
      if (!verifyPin_(body.pin)) {
        return jsonResponse_({ ok: false, error: 'INVALID_PIN' });
      }
      return handleDelete_(body.id);
    }

    return jsonResponse_({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err.message || String(err) });
  }
}

function handleAdd_(data) {
  const guestName = String(data.guestName || '').trim();
  const title = String(data.title || '').trim();
  const amount = Number(data.amount);
  const office = String(data.office || '').trim();
  const agentName = String(data.agentName || '').trim();
  const creator = String(data.creator || '').trim();

  if (!guestName || !title || !Number.isFinite(amount) || amount < 0 || !office || !agentName || !creator) {
    return jsonResponse_({ ok: false, error: '請完整填寫所有必填欄位' });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sheet = getOrCreateSheet_();
    const id = Utilities.getUuid();
    const createdAt = Utilities.formatDate(new Date(), 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss');

    sheet.appendRow([id, createdAt, guestName, title, amount, office, agentName, creator]);

    return jsonResponse_({
      ok: true,
      row: { id, createdAt, guestName, title, amount, office, agentName, creator }
    });
  } finally {
    lock.releaseLock();
  }
}

function handleList_() {
  const sheet = getOrCreateSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return jsonResponse_({ ok: true, rows: [], requiresPin: Boolean(ADMIN_PIN) });
  }

  const values = sheet.getRange(2, 1, lastRow - 1, HEADERS.length).getValues();
  const rows = values
    .filter(r => r[0] !== '')
    .map(r => ({
      id: String(r[0]),
      createdAt: r[1] instanceof Date
        ? Utilities.formatDate(r[1], 'Asia/Taipei', 'yyyy-MM-dd HH:mm:ss')
        : String(r[1]),
      guestName: String(r[2]),
      title: String(r[3]),
      amount: Number(r[4]) || 0,
      office: String(r[5]),
      agentName: String(r[6]),
      creator: String(r[7] || '')
    }))
    .reverse();

  return jsonResponse_({ ok: true, rows, requiresPin: Boolean(ADMIN_PIN) });
}

function findRowIndexById_(sheet, id) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return -1;
  const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) {
      return i + 2;
    }
  }
  return -1;
}

function handleUpdate_(id, data) {
  if (!id) return jsonResponse_({ ok: false, error: '缺少資料 ID' });

  const guestName = String(data.guestName || '').trim();
  const title = String(data.title || '').trim();
  const amount = Number(data.amount);
  const office = String(data.office || '').trim();
  const agentName = String(data.agentName || '').trim();
  const creator = String(data.creator || '').trim();

  if (!guestName || !title || !Number.isFinite(amount) || amount < 0 || !office || !agentName || !creator) {
    return jsonResponse_({ ok: false, error: '請完整填寫所有必填欄位' });
  }

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sheet = getOrCreateSheet_();
    const rowIndex = findRowIndexById_(sheet, id);
    if (rowIndex === -1) {
      return jsonResponse_({ ok: false, error: '找不到該筆資料，可能已被刪除' });
    }

    sheet.getRange(rowIndex, 3, 1, 6).setValues([[
      guestName,
      title,
      amount,
      office,
      agentName,
      creator
    ]]);

    return jsonResponse_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}

function handleDelete_(id) {
  if (!id) return jsonResponse_({ ok: false, error: '缺少資料 ID' });

  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    const sheet = getOrCreateSheet_();
    const rowIndex = findRowIndexById_(sheet, id);
    if (rowIndex === -1) {
      return jsonResponse_({ ok: false, error: '找不到該筆資料，可能已被刪除' });
    }

    sheet.deleteRow(rowIndex);
    return jsonResponse_({ ok: true });
  } finally {
    lock.releaseLock();
  }
}
