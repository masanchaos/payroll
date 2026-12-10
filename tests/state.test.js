import { test, eq, ok } from './harness.js';
import { MemoryBackend } from '../src/store/backends.js';
import { Vault } from '../src/store/vault.js';
import {
  state, loadAll, getMonth, monthRecord, markDirty, saveDirty, payrollFor, lockMonth, unlockMonth,
} from '../src/state.js';

const FAST = 1000;

function emp(o = {}) {
  return {
    id: 'a1', name: '王小明', kind: 'full', payType: 'monthly', monthly: 36000, hourly: 0,
    hireDate: '2026-01-01', leaveDate: '', offDow: 0, restDow: 6,
    schedule: { start: '09:00', end: '18:00', breakMin: 60, days: [1, 2, 3, 4, 5] },
    ins: { labor: true, laborWage: 36300, employment: true, health: true, healthWage: 36300, dependents: 0, pensionWage: 36300, pensionPct: 0 },
    bank: { code: '812', account: '0012345' },
    ...o,
  };
}

async function fresh() {
  const b = new MemoryBackend();
  const { vault } = await Vault.create(b, 'pw12345678', { iterations: FAST });
  await loadAll(vault);
  return b;
}

test('狀態：存檔只寫有改的，重開讀得回來', async () => {
  const b = await fresh();
  state.employees.push(emp());
  markDirty('employees');
  const m = await getMonth('2027-03');
  monthRecord(m, 'a1').bonus = 5000;
  markDirty('months/2027-03');
  await saveDirty();
  eq(state.dirty.size, 0);
  ok(b.files.has('data/employees.enc.json') && b.files.has('data/months/2027-03.enc.json'));
  ok(!b.files.has('data/settings.enc.json'), '沒改的設定不該寫');
  await loadAll(await Vault.open(b, 'pw12345678'));
  eq(state.employees[0].name, '王小明');
  eq((await getMonth('2027-03')).records.a1.bonus, 5000);
});

test('狀態：今年前幾個月的獎金會累計進補充保費', async () => {
  await fresh();
  state.employees.push(emp({ ins: { ...emp().ins, healthWage: 30000 } }));
  monthRecord(await getMonth('2027-01'), 'a1').bonus = 100000;
  monthRecord(await getMonth('2027-03'), 'a1').bonus = 50000;
  const [p] = await payrollFor('2027-03');
  const supp = p.deductions.find((d) => d.key === 'nhiSupp');
  eq(supp && supp.amount, 633);
});

test('狀態：結算後凍結金額，改員工資料不影響；解除後重算', async () => {
  const b = await fresh();
  state.employees.push(emp());
  markDirty('employees');
  await saveDirty();
  const before = (await payrollFor('2027-03'))[0].net;
  await lockMonth('2027-03');
  ok(b.files.has('data/months/2027-03.enc.json'), '結算要立刻存檔');
  state.employees[0].monthly = 50000;
  state.employees[0].bank.account = '999';
  const locked = (await payrollFor('2027-03'))[0];
  eq(locked.net, before);
  eq(locked.bank.account, '0012345');
  eq(locked.dayRows, undefined);
  await unlockMonth('2027-03');
  ok((await payrollFor('2027-03'))[0].net > before, '解除後用新月薪重算');
});
