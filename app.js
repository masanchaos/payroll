// 進入點：解鎖 → 載入資料 → 路由
import { h, put, toast, errText } from './src/ui/dom.js';
import { renderSetup } from './src/ui/setup.js';
import { renderEmployees } from './src/ui/employees.js';
import { renderAttendance } from './src/ui/attendance.js';
import { renderPayroll } from './src/ui/payroll.js';
import { renderTransfer } from './src/ui/transfer.js';
import { renderSettings } from './src/ui/settings.js';
import { state, loadAll, saveDirty, onChange, isSaving } from './src/state.js';
import { getConn } from './src/session.js';

const ROUTES = {
  employees: ['員工', renderEmployees],
  attendance: ['出勤', renderAttendance],
  payroll: ['薪資', renderPayroll],
  transfer: ['匯款與薪資單', renderTransfer],
  settings: ['設定', renderSettings],
};

const app = document.getElementById('app');
const header = document.getElementById('top');

function start() {
  header.hidden = true;
  renderSetup(app, onUnlocked);
}

async function onUnlocked(vault) {
  put(app, h('p', { class: 'muted pad' }, '載入中…'));
  try {
    await loadAll(vault);
  } catch (e) {
    console.error(e);
    toast(`載入失敗：${errText(e)}`, 'err');
    return start();
  }
  header.hidden = false;
  if (!ROUTES[location.hash.replace(/^#\/?/, '')]) {
    location.hash = state.employees.length ? '#/attendance' : '#/employees';
  }
  route();
  armIdle();
}

function currentRoute() {
  const k = location.hash.replace(/^#\/?/, '');
  return ROUTES[k] ? k : 'attendance';
}

function renderHeader() {
  const cur = currentRoute();
  const conn = getConn() || {};
  put(header, 
    h('div', { class: 'brand' }, state.settings.company || '出勤薪資',
      conn.mode === 'demo' ? h('span', { class: 'badge' }, '試用模式') : null),
    h('nav', {}, Object.entries(ROUTES).map(([k, [label]]) => h('a', { href: `#/${k}`, class: k === cur ? 'on' : '' }, label))),
    h('div', { class: 'right' }, saveStatus(), h('button', { type: 'button', onClick: lock }, '🔒 上鎖')),
  );
}

function saveStatus() {
  if (isSaving()) return h('span', { class: 'saving' }, '儲存中…');
  if (state.dirty.size) return h('button', { type: 'button', class: 'primary', onClick: doSave }, `儲存（${state.dirty.size}）`);
  return h('span', { class: 'saved' }, '✔ 已儲存');
}

async function doSave() {
  try {
    await saveDirty();
    toast('已儲存');
  } catch (e) {
    console.error(e);
    toast(`儲存失敗：${errText(e)}`, 'err');
  }
}

async function route() {
  renderHeader();
  const [, render] = ROUTES[currentRoute()];
  try {
    await render(app);
  } catch (e) {
    console.error(e);
    put(app, h('p', { class: 'err pad' }, `畫面出錯：${errText(e)}`));
  }
}

onChange(() => {
  if (!header.hidden) renderHeader();
});
window.addEventListener('hashchange', () => {
  if (state.vault) route();
});
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
    e.preventDefault();
    if (state.vault && state.dirty.size) doSave();
  }
});
window.addEventListener('beforeunload', (e) => {
  if (state.dirty.size) {
    e.preventDefault();
    e.returnValue = '';
  }
});

async function lock() {
  if (state.dirty.size) {
    if (!confirm('有未儲存的變更，要先儲存再上鎖嗎？（按取消就不上鎖）')) return;
    try {
      await saveDirty();
    } catch (e) {
      toast(`儲存失敗，沒有上鎖：${errText(e)}`, 'err');
      return;
    }
  }
  location.reload();
}

// ── 閒置自動上鎖 ──
let idleTimer = null;
let idleArmed = false;
function resetIdle() {
  clearTimeout(idleTimer);
  idleTimer = setTimeout(idleLock, (Number(state.settings.idleLockMin) || 15) * 60000);
}
function armIdle() {
  if (!idleArmed) {
    for (const ev of ['mousemove', 'keydown', 'click', 'scroll', 'touchstart']) {
      document.addEventListener(ev, resetIdle, { passive: true });
    }
    idleArmed = true;
  }
  resetIdle();
}
async function idleLock() {
  if (state.dirty.size) {
    try {
      await saveDirty();
    } catch (e) {
      toast(`自動上鎖前儲存失敗，先不上鎖：${errText(e)}`, 'err');
      resetIdle();
      return;
    }
  }
  location.reload();
}

start();
