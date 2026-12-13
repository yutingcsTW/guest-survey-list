'use strict';

// 部署好 Google Apps Script 後，可以把網址貼進這裡並推送到 GitHub，
// 這樣所有業務員打開網址就能直接使用，不用各自設定。
const DEFAULT_API_URL = 'https://script.google.com/macros/s/AKfycbzVsu2HUMZUrxvvoGDrQgdf41JK-CEL8hM0vgPB1uUGW4oezMs2NUqWVdrZnGv4kpYqMw/exec';

const OFFICES = [
  '北二直轄', '威力', '誠山', '昊陽', '玉山', '華山',
  '駿鋮', '駿山', '駿廷', '众山', '昕立', '博品',
  '凌山', '慶昇', '雙贏', '忠信', '展毓', '宏觀',
  '宏國', '東山', '鴻山', '崧峰', '洽山', '仁愛',
  '敦煌', '臻觀'
];

const OTHER_OFFICE_VALUE = '__OTHER__';
const STORAGE_KEYS = {
  apiUrl: 'survey_api_url',
  agentName: 'survey_saved_agent_name',
  agentOffice: 'survey_saved_agent_office',
  creatorName: 'survey_saved_creator_name',
  rememberAgent: 'survey_remember_agent',
  pin: 'survey_admin_pin'
};

const state = {
  rows: [],
  requiresPin: false,
  unlocked: false,
  isLoadingList: false,
  sortMode: 'newest'
};

// DOM helpers
const $ = (id) => document.getElementById(id);

function showToast(message, type = 'info') {
  const toast = $('toast');
  toast.textContent = message;
  toast.className = `toast ${type}`;
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3200);
}

function getApiUrl() {
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('api');
  if (fromQuery) {
    localStorage.setItem(STORAGE_KEYS.apiUrl, fromQuery.trim());
  }
  return (localStorage.getItem(STORAGE_KEYS.apiUrl) || DEFAULT_API_URL).trim();
}

function updateApiBanner() {
  const hasUrl = Boolean(getApiUrl());
  $('apiWarningBanner').classList.toggle('hidden', hasUrl);
}

function formatMoney(num) {
  const n = Number(num) || 0;
  return '$' + n.toLocaleString('zh-TW');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// 共用：先生 / 小姐 雙選按鈕
function setupSegmented(containerEl, hiddenInputEl) {
  const buttons = Array.from(containerEl.querySelectorAll('.seg-btn'));
  const setValue = (val) => {
    hiddenInputEl.value = val || '';
    buttons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.value === val);
    });
  };
  buttons.forEach((btn) => {
    btn.addEventListener('click', () => setValue(btn.dataset.value));
  });
  return { setValue };
}

// 共用：26 個通訊處 + 搜尋 + 其他自行輸入
function setupOfficePicker(selectEl, customInputEl, searchEl = null) {
  function renderOptions(keyword = '') {
    const current = selectEl.value;
    const kw = keyword.trim().toLowerCase();
    const matched = kw
      ? OFFICES.filter((o) => o.toLowerCase().includes(kw))
      : OFFICES;

    selectEl.innerHTML = '<option value="">請選擇通訊處</option>';
    matched.forEach((office) => {
      const opt = document.createElement('option');
      opt.value = office;
      opt.textContent = office;
      selectEl.appendChild(opt);
    });

    const otherOpt = document.createElement('option');
    otherOpt.value = OTHER_OFFICE_VALUE;
    otherOpt.textContent = '其他（不在表列，自行輸入）';
    selectEl.appendChild(otherOpt);

    if (current && (matched.includes(current) || current === OTHER_OFFICE_VALUE)) {
      selectEl.value = current;
    } else if (kw && matched.length === 1) {
      selectEl.value = matched[0];
    }
    toggleCustomInput();
  }

  function toggleCustomInput() {
    const isOther = selectEl.value === OTHER_OFFICE_VALUE;
    customInputEl.classList.toggle('hidden', !isOther);
    customInputEl.required = isOther;
    if (!isOther) customInputEl.value = '';
  }

  function setValue(officeName) {
    if (searchEl) searchEl.value = '';
    renderOptions('');
    if (!officeName) {
      selectEl.value = '';
      toggleCustomInput();
      return;
    }
    if (OFFICES.includes(officeName)) {
      selectEl.value = officeName;
      toggleCustomInput();
    } else {
      selectEl.value = OTHER_OFFICE_VALUE;
      toggleCustomInput();
      customInputEl.value = officeName;
    }
  }

  function getValue() {
    if (selectEl.value === OTHER_OFFICE_VALUE) {
      return customInputEl.value.trim();
    }
    return selectEl.value.trim();
  }

  selectEl.addEventListener('change', toggleCustomInput);
  if (searchEl) {
    searchEl.addEventListener('input', () => renderOptions(searchEl.value));
  }

  renderOptions('');
  return { setValue, getValue };
}

// 後端 API 呼叫（text/plain 避免 Google Apps Script CORS preflight 問題）
async function apiPost(payload) {
  const url = getApiUrl();
  if (!url) {
    throw new Error('尚未設定 Google 試算表連線網址');
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  if (!res.ok) {
    throw new Error(`連線失敗（HTTP ${res.status}）`);
  }
  const json = await res.json();
  if (!json.ok) {
    throw new Error(json.error || '操作失敗');
  }
  return json;
}

async function apiPing(urlOverride = null) {
  const url = (urlOverride || getApiUrl()).trim();
  if (!url) return { ok: false };
  const sep = url.includes('?') ? '&' : '?';
  const res = await fetch(`${url}${sep}action=ping`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// 分頁切換
function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === tabId);
  });

  if (tabId === 'listTab') {
    loadList();
  }
}

// Modal 開關
function openModal(id) {
  $(id).classList.remove('hidden');
}

function closeModal(id) {
  $(id).classList.add('hidden');
}

// 渲染清單（桌面表格 + 手機卡片）
function getFilteredRows() {
  const kw = $('listSearch').value.trim().toLowerCase();
  const officeFilter = $('listOfficeFilter').value;
  const sortMode = state.sortMode;

  const filtered = state.rows.filter((row) => {
    if (officeFilter === OTHER_OFFICE_VALUE) {
      if (OFFICES.includes(row.office)) return false;
    } else if (officeFilter && row.office !== officeFilter) {
      return false;
    }
    if (!kw) return true;
    const haystack = `${row.guestName} ${row.title} ${row.office} ${row.agentName} ${row.creator || ''}`.toLowerCase();
    return haystack.includes(kw);
  });

  if (sortMode === 'amountDesc') {
    return [...filtered].sort((a, b) => (Number(b.amount) || 0) - (Number(a.amount) || 0));
  }
  if (sortMode === 'officeAsc') {
    return [...filtered].sort((a, b) => {
      const cmp = a.office.localeCompare(b.office, 'zh-Hant');
      if (cmp !== 0) return cmp;
      return (Number(b.amount) || 0) - (Number(a.amount) || 0);
    });
  }
  return filtered;
}

function renderList() {
  const filtered = getFilteredRows();
  const totalAmount = filtered.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);

  $('totalCount').textContent = `${filtered.length} 筆`;
  $('totalAmount').textContent = formatMoney(totalAmount);

  const isEmpty = filtered.length === 0;
  $('listEmpty').classList.toggle('hidden', !isEmpty || state.isLoadingList);
  $('desktopTableWrap').classList.toggle('hidden', isEmpty);
  $('mobileCardList').classList.toggle('hidden', isEmpty);

  if (isEmpty) {
    $('tableBody').innerHTML = '';
    $('mobileCardList').innerHTML = '';
    return;
  }

  $('tableBody').innerHTML = filtered.map((row) => `
    <tr>
      <td>${escapeHtml(row.createdAt)}</td>
      <td><strong>${escapeHtml(row.guestName)}</strong></td>
      <td>${escapeHtml(row.title)}</td>
      <td class="num">${formatMoney(row.amount)}</td>
      <td>${escapeHtml(row.office)}</td>
      <td>${escapeHtml(row.agentName)}</td>
      <td>${escapeHtml(row.creator || '')}</td>
      <td>
        <div class="row-actions">
          <button type="button" class="btn btn-sm btn-outline" data-edit="${escapeHtml(row.id)}">編輯</button>
          <button type="button" class="btn btn-sm btn-danger-outline" data-delete="${escapeHtml(row.id)}">刪除</button>
        </div>
      </td>
    </tr>
  `).join('');

  $('mobileCardList').innerHTML = filtered.map((row) => `
    <article class="entry-card">
      <div class="entry-top">
        <span class="entry-guest">${escapeHtml(row.guestName)} ${escapeHtml(row.title)}</span>
        <span class="entry-amount">${formatMoney(row.amount)} 美元</span>
      </div>
      <div class="entry-meta">
        <span>🏢 ${escapeHtml(row.office)}</span>
        <span>👤 業務：${escapeHtml(row.agentName)}</span>
        <span>📝 建檔：${escapeHtml(row.creator || '')}</span>
        <span>🕒 ${escapeHtml(row.createdAt)}</span>
      </div>
      <div class="entry-actions">
        <button type="button" class="btn btn-sm btn-outline" data-edit="${escapeHtml(row.id)}">✏️ 編輯</button>
        <button type="button" class="btn btn-sm btn-danger-outline" data-delete="${escapeHtml(row.id)}">🗑️ 刪除</button>
      </div>
    </article>
  `).join('');
}

async function loadList() {
  if (!getApiUrl()) {
    state.rows = [];
    renderList();
    return;
  }

  state.isLoadingList = true;
  $('listLoading').classList.remove('hidden');
  $('listEmpty').classList.add('hidden');

  try {
    const savedPin = sessionStorage.getItem(STORAGE_KEYS.pin) || '';
    const res = await apiPost({ action: 'list', pin: savedPin });
    state.rows = res.rows || [];
    state.requiresPin = Boolean(res.requiresPin);
    state.unlocked = true;
    $('pinLockCard').classList.add('hidden');
    $('listContent').classList.remove('hidden');
  } catch (err) {
    if (err.message === 'INVALID_PIN') {
      state.requiresPin = true;
      state.unlocked = false;
      $('pinLockCard').classList.remove('hidden');
      $('listContent').classList.add('hidden');
      if (sessionStorage.getItem(STORAGE_KEYS.pin)) {
        $('pinError').classList.remove('hidden');
        sessionStorage.removeItem(STORAGE_KEYS.pin);
      }
    } else {
      showToast(err.message, 'error');
    }
  } finally {
    state.isLoadingList = false;
    $('listLoading').classList.add('hidden');
    renderList();
  }
}

function exportToExcel() {
  const filtered = getFilteredRows();
  if (filtered.length === 0) {
    showToast('目前沒有可匯出的資料', 'error');
    return;
  }
  if (typeof XLSX === 'undefined') {
    showToast('Excel 匯出元件尚未載入完成，請稍後再試', 'error');
    return;
  }

  const sheetData = filtered.map((r) => ({
    '登記時間': r.createdAt,
    '來賓姓名': r.guestName,
    '稱謂': r.title,
    '每年規劃金額(美元)': Number(r.amount) || 0,
    '通訊處': r.office,
    '業務姓名': r.agentName,
    '建檔者': r.creator || ''
  }));

  const ws = XLSX.utils.json_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 20 },
    { wch: 14 },
    { wch: 8 },
    { wch: 20 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 }
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '問卷清單');

  const today = new Date();
  const y = today.getFullYear();
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const d = String(today.getDate()).padStart(2, '0');
  XLSX.writeFile(wb, `2分鐘透析問卷清單_${y}${m}${d}.xlsx`);
  showToast('已下載 Excel 檔案！', 'success');
}

// 初始化
document.addEventListener('DOMContentLoaded', () => {
  updateApiBanner();

  const mainTitleSeg = setupSegmented($('titleSegmented'), $('guestTitle'));
  const editTitleSeg = setupSegmented($('editTitleSegmented'), $('editGuestTitle'));

  const mainOfficePicker = setupOfficePicker($('officeSelect'), $('officeCustom'), $('officeSearch'));
  const editOfficePicker = setupOfficePicker($('editOfficeSelect'), $('editOfficeCustom'));

  // 清單頁通訊處篩選選單
  const filterSelect = $('listOfficeFilter');
  OFFICES.forEach((office) => {
    const opt = document.createElement('option');
    opt.value = office;
    opt.textContent = office;
    filterSelect.appendChild(opt);
  });
  const otherFilterOpt = document.createElement('option');
  otherFilterOpt.value = OTHER_OFFICE_VALUE;
  otherFilterOpt.textContent = '其他（非表列通訊處）';
  filterSelect.appendChild(otherFilterOpt);

  // 還原記住的業務姓名、通訊處與建檔者
  const remember = localStorage.getItem(STORAGE_KEYS.rememberAgent) !== 'false';
  $('rememberAgent').checked = remember;
  if (remember) {
    const savedAgent = localStorage.getItem(STORAGE_KEYS.agentName) || '';
    const savedOffice = localStorage.getItem(STORAGE_KEYS.agentOffice) || '';
    const savedCreator = localStorage.getItem(STORAGE_KEYS.creatorName) || '';
    if (savedAgent) $('agentName').value = savedAgent;
    if (savedOffice) mainOfficePicker.setValue(savedOffice);
    if (savedCreator) $('creatorName').value = savedCreator;
  }

  // 分頁按鈕
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // 常見金額快選
  document.querySelectorAll('.chip[data-amount]').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('plannedAmount').value = chip.dataset.amount;
    });
  });

  // 關閉 Modal
  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.dataset.close));
  });

  // 設定視窗
  const openSettings = () => {
    $('apiUrlInput').value = getApiUrl();
    openModal('settingsModal');
  };
  $('openSettingsBtn').addEventListener('click', openSettings);
  $('bannerConfigBtn').addEventListener('click', openSettings);

  $('saveSettingsBtn').addEventListener('click', async () => {
    const url = $('apiUrlInput').value.trim();
    if (!url) {
      localStorage.removeItem(STORAGE_KEYS.apiUrl);
      updateApiBanner();
      closeModal('settingsModal');
      showToast('已清除設定網址');
      return;
    }

    const btn = $('saveSettingsBtn');
    btn.disabled = true;
    btn.textContent = '測試連線中…';
    try {
      const res = await apiPing(url);
      if (!res.ok) throw new Error('測試失敗');
      localStorage.setItem(STORAGE_KEYS.apiUrl, url);
      updateApiBanner();
      closeModal('settingsModal');
      showToast('連線成功！已儲存設定', 'success');
      if ($('listTab').classList.contains('active')) {
        loadList();
      }
    } catch (err) {
      showToast(`連線測試失敗：${err.message}`, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '儲存並測試連線';
    }
  });

  // 送出問卷表單
  $('surveyForm').addEventListener('submit', async (e) => {
    e.preventDefault();

    const guestName = $('guestName').value.trim();
    const title = $('guestTitle').value.trim();
    const amountRaw = $('plannedAmount').value.trim();
    const amount = Number(amountRaw);
    const office = mainOfficePicker.getValue();
    const agentName = $('agentName').value.trim();
    const creator = $('creatorName').value.trim();

    if (!guestName) return showToast('請輸入來賓姓名', 'error');
    if (!title) return showToast('請選擇稱謂（先生 / 小姐）', 'error');
    if (!amountRaw || !Number.isFinite(amount) || amount < 0) {
      return showToast('請輸入正確的每年規劃金額', 'error');
    }
    if (!office) return showToast('請選擇或輸入通訊處', 'error');
    if (!agentName) return showToast('請輸入業務姓名', 'error');
    if (!creator) return showToast('請輸入建檔者', 'error');

    const submitBtn = $('submitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = '上傳登記中…';

    try {
      await apiPost({
        action: 'add',
        data: { guestName, title, amount, office, agentName, creator }
      });

      const shouldRemember = $('rememberAgent').checked;
      localStorage.setItem(STORAGE_KEYS.rememberAgent, String(shouldRemember));
      if (shouldRemember) {
        localStorage.setItem(STORAGE_KEYS.agentName, agentName);
        localStorage.setItem(STORAGE_KEYS.agentOffice, office);
        localStorage.setItem(STORAGE_KEYS.creatorName, creator);
      } else {
        localStorage.removeItem(STORAGE_KEYS.agentName);
        localStorage.removeItem(STORAGE_KEYS.agentOffice);
        localStorage.removeItem(STORAGE_KEYS.creatorName);
        mainOfficePicker.setValue('');
        $('agentName').value = '';
        $('creatorName').value = '';
      }

      $('guestName').value = '';
      mainTitleSeg.setValue('');
      $('plannedAmount').value = '';
      $('guestName').focus();

      showToast(`已成功登記「${guestName} ${title}」！`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = '送出並加入清單';
    }
  });

  // 密碼鎖解鎖
  $('unlockPinBtn').addEventListener('click', () => {
    const pin = $('pinInput').value.trim();
    if (!pin) return;
    $('pinError').classList.add('hidden');
    sessionStorage.setItem(STORAGE_KEYS.pin, pin);
    loadList();
  });

  $('pinInput').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $('unlockPinBtn').click();
    }
  });

  // 清單搜尋、篩選、排序按鈕、重整、匯出
  $('listSearch').addEventListener('input', renderList);
  $('listOfficeFilter').addEventListener('change', renderList);
  document.querySelectorAll('.sort-btn[data-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.sortMode = btn.dataset.sort;
      document.querySelectorAll('.sort-btn[data-sort]').forEach((b) => {
        b.classList.toggle('active', b === btn);
      });
      renderList();
    });
  });
  $('refreshListBtn').addEventListener('click', loadList);
  $('exportExcelBtn').addEventListener('click', exportToExcel);

  // 清單列操作（編輯 / 刪除）
  $('listContent').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const id = editBtn.dataset.edit;
      const row = state.rows.find((r) => r.id === id);
      if (!row) return;
      $('editId').value = row.id;
      $('editGuestName').value = row.guestName;
      editTitleSeg.setValue(row.title);
      $('editAmount').value = row.amount;
      editOfficePicker.setValue(row.office);
      $('editAgentName').value = row.agentName;
      $('editCreatorName').value = row.creator || '';
      openModal('editModal');
      return;
    }

    const delBtn = e.target.closest('[data-delete]');
    if (delBtn) {
      const id = delBtn.dataset.delete;
      const row = state.rows.find((r) => r.id === id);
      if (!row) return;
      if (!confirm(`確定要刪除「${row.guestName} ${row.title}」這筆資料嗎？`)) {
        return;
      }
      delBtn.disabled = true;
      try {
        const pin = sessionStorage.getItem(STORAGE_KEYS.pin) || '';
        await apiPost({ action: 'delete', id, pin });
        state.rows = state.rows.filter((r) => r.id !== id);
        renderList();
        showToast('已刪除該筆資料', 'success');
      } catch (err) {
        showToast(err.message, 'error');
        delBtn.disabled = false;
      }
    }
  });

  // 儲存編輯
  $('editForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('editId').value;
    const guestName = $('editGuestName').value.trim();
    const title = $('editGuestTitle').value.trim();
    const amountRaw = $('editAmount').value.trim();
    const amount = Number(amountRaw);
    const office = editOfficePicker.getValue();
    const agentName = $('editAgentName').value.trim();
    const creator = $('editCreatorName').value.trim();

    if (!guestName || !title || !amountRaw || !Number.isFinite(amount) || amount < 0 || !office || !agentName || !creator) {
      return showToast('請完整填寫所有欄位', 'error');
    }

    const btn = $('saveEditBtn');
    btn.disabled = true;
    btn.textContent = '儲存中…';

    try {
      const pin = sessionStorage.getItem(STORAGE_KEYS.pin) || '';
      await apiPost({
        action: 'update',
        id,
        pin,
        data: { guestName, title, amount, office, agentName, creator }
      });

      const idx = state.rows.findIndex((r) => r.id === id);
      if (idx !== -1) {
        state.rows[idx] = { ...state.rows[idx], guestName, title, amount, office, agentName, creator };
      }
      renderList();
      closeModal('editModal');
      showToast('已更新資料！', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = '儲存修改';
    }
  });
});
