// 畫面共用的狀態：解鎖後的資料都在記憶體裡，改了標成「未儲存」，按儲存才寫回
import { ratesFor, holidaysFor } from './rates/index.js';
import { computePayslip, employedInMonth } from './calc/payroll.js';
import { earlierYmsSameYear, parseYm, currentYm } from './calc/time.js';

export const DEFAULT_SETTINGS = {
  company: '',
  otMode: 'fraction',
  holidayRule: 'day',
  idleLockMin: 15,
  rateOverrides: {},
  holidayOverrides: {},
};

export const state = {
  vault: null,
  settings: { ...DEFAULT_SETTINGS },
  employees: [],
  months: new Map(),
  dirty: new Set(),
  ym: currentYm(),
  empId: null,
};

const listeners = new Set();
export function onChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function emit() {
  for (const fn of listeners) fn();
}

export async function loadAll(vault) {
  state.vault = vault;
  state.settings = { ...DEFAULT_SETTINGS, ...((await vault.load('settings')) || {}) };
  const emps = await vault.load('employees');
  state.employees = (emps && emps.list) || [];
  state.months.clear();
  state.dirty.clear();
  emit();
}

export function emptyMonth(ym) {
  return { ym, records: {}, locked: false };
}

export async function getMonth(ym) {
  if (!state.months.has(ym)) {
    const m = await state.vault.load(`months/${ym}`);
    if (!state.months.has(ym)) state.months.set(ym, m || emptyMonth(ym));
  }
  return state.months.get(ym);
}

export function monthRecord(month, empId) {
  if (!month.records[empId]) month.records[empId] = { days: {}, bonus: 0, adjust: 0, adjustNote: '' };
  if (!month.records[empId].days) month.records[empId].days = {};
  return month.records[empId];
}

export function markDirty(name) {
  state.dirty.add(name);
  emit();
}

function objFor(name) {
  if (name === 'settings') return state.settings;
  if (name === 'employees') return { list: state.employees };
  if (name.startsWith('months/')) return state.months.get(name.slice(7));
  throw new Error(`不認得的資料 ${name}`);
}

function messageFor(name) {
  if (name === 'settings') return '更新設定';
  if (name === 'employees') return '更新員工資料';
  return `更新 ${name.slice(7)} 出勤`;
}

let saving = null;
export function isSaving() {
  return !!saving;
}

/** 把所有未儲存的寫回；一次只跑一輪 */
export async function saveDirty() {
  if (saving) return saving;
  saving = (async () => {
    try {
      for (const name of [...state.dirty]) {
        await state.vault.save(name, objFor(name), messageFor(name));
        state.dirty.delete(name);
      }
    } finally {
      saving = null;
      emit();
    }
  })();
  emit();
  return saving;
}

export function ratesOf(ym) {
  return ratesFor(parseYm(ym).y, state.settings.rateOverrides);
}

export function holidaysOf(ym) {
  return holidaysFor(parseYm(ym).y, state.settings.holidayOverrides);
}

export function employee(id) {
  return state.employees.find((e) => e.id === id);
}

export function employeesInMonth(ym) {
  return state.employees.filter((e) => employedInMonth(e, ym));
}

function bonusOf(month, empId) {
  if (month.locked && month.snapshot) {
    const p = month.snapshot.find((x) => x.empId === empId);
    return p ? p.bonus || 0 : 0;
  }
  const r = month.records && month.records[empId];
  return Math.max(0, Math.round(Number(r && r.bonus) || 0));
}

/** 算一個月全部員工的薪資單；已結算的月份直接回快照 */
export async function payrollFor(ym) {
  const month = await getMonth(ym);
  if (month.locked && month.snapshot) return month.snapshot;
  const prev = await Promise.all(earlierYmsSameYear(ym).map(getMonth));
  const rates = ratesOf(ym);
  const holidays = holidaysOf(ym);
  return employeesInMonth(ym).map((emp) =>
    computePayslip({
      emp,
      ym,
      record: month.records[emp.id],
      rates,
      holidays,
      settings: state.settings,
      bonusCumBefore: prev.reduce((s, m) => s + bonusOf(m, emp.id), 0),
    }),
  );
}

export async function payslipFor(ym, empId) {
  const all = await payrollFor(ym);
  return all.find((p) => p.empId === empId) || null;
}

/** 結算：把當下的計算結果（含當時的銀行資料）凍結進月份檔 */
export async function lockMonth(ym) {
  const month = await getMonth(ym);
  const slips = await payrollFor(ym);
  month.snapshot = slips.map((p) => {
    const emp = employee(p.empId) || {};
    const { dayRows, ...rest } = p;
    return { ...rest, bank: { ...(emp.bank || {}) } };
  });
  month.locked = true;
  month.lockedAt = new Date().toISOString();
  markDirty(`months/${ym}`);
  await saveDirty();
}

export async function unlockMonth(ym) {
  const month = await getMonth(ym);
  month.locked = false;
  delete month.snapshot;
  delete month.lockedAt;
  markDirty(`months/${ym}`);
  await saveDirty();
}
