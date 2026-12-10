import { test, eq, ok } from './harness.js';
import { toMin, workedMinutes, daysInMonth, dow, earlierYmsSameYear } from '../src/calc/time.js';
import { splitDay } from '../src/calc/hours.js';
import { dayType, holidayOverlap } from '../src/calc/daytype.js';
import {
  gradeFor, laborGrades, insuredDays, laborFee, healthFee, healthCharged, pensionSelf, nhiSupplement,
} from '../src/calc/insurance.js';
import { computePayslip, fullDayLeave, isFullDayLeave } from '../src/calc/payroll.js';

// 測試用費率（刻意跟官方表分開，官方表另外測）
const R = {
  year: 2027,
  fallbackFrom: null,
  minWage: { monthly: 30900, hourly: 205 },
  labor: {
    ordinaryRate: 0.12, employmentRate: 0.01, employeeShare: 0.2,
    grades: [30900, 31800, 33300, 34800, 36300, 38200], partTimeGrades: [11100, 12540],
  },
  health: { rate: 0.0517, employeeShare: 0.3, grades: [30900, 31800, 33300, 34800, 36300, 38200] },
  pension: { grades: [1500, 3000, 30900, 31800, 33300, 34800, 36300] },
  nhiSuppRate: 0.0211,
};

const BASE = {
  id: 'e1', name: '王小明', kind: 'full', payType: 'monthly', monthly: 36000, hourly: 0,
  hireDate: '2026-01-01', leaveDate: '', offDow: 0, restDow: 6,
  schedule: { start: '09:00', end: '18:00', breakMin: 60, days: [1, 2, 3, 4, 5] },
  ins: { labor: true, laborWage: 36300, employment: true, health: true, healthWage: 36300, dependents: 0, pensionWage: 36300, pensionPct: 0 },
  bank: {},
};
const emp = (o = {}) => ({ ...BASE, ...o, ins: { ...BASE.ins, ...(o.ins || {}) } });
const day = (i, o, b = 0) => ({ in: i, out: o, breakMin: b });
const amt = (p, key, list = 'earnings') => (p[list].find((x) => x.key === key) || { amount: 0 }).amount;

// ── 時間 ──
test('時間：上下班扣休息、跨夜、格式錯', () => {
  eq(workedMinutes('09:00', '18:00', 60), 480);
  eq(workedMinutes('22:00', '06:00', 60), 420);
  eq(toMin('25:00'), null);
  eq(toMin('7:05'), 425);
  eq(workedMinutes('', '18:00', 0), 0);
});

test('日期：月份天數、星期、同年較早月份', () => {
  eq(daysInMonth('2027-02'), 28);
  eq(daysInMonth('2028-02'), 29);
  eq(dow('2027-01-01'), 5);
  eq(dow('2027-03-01'), 1);
  eq(earlierYmsSameYear('2027-03'), ['2027-01', '2027-02']);
  eq(earlierYmsSameYear('2027-01'), []);
});

// ── 工時拆段 ──
test('平日：8 小時正常、前 2 小時 4/3、再來 5/3', () => {
  const s = splitDay('work', 630);
  eq([s.regular, s.ot1, s.ot2, s.ot3, s.dbl], [480, 120, 30, 0, 0]);
});

test('休息日：前 2 小時、3–8 小時、第 9 小時起', () => {
  const s = splitDay('rest', 540);
  eq([s.regular, s.ot1, s.ot2, s.ot3], [0, 120, 360, 60]);
});

test('國定假日：8 小時內加倍，超過照平日延長', () => {
  const s = splitDay('holiday', 540);
  eq([s.dbl, s.ot1, s.ot2], [480, 60, 0]);
});

test('超過 12 小時要標出來', () => {
  eq(splitDay('work', 780).over12, 60);
  eq(splitDay('work', 700).over12, 0);
});

// ── 日別 ──
test('日別：例假、休息日、國定假日、未在職、手動指定', () => {
  const hol = new Map([['2027-01-01', '開國紀念日'], ['2027-01-02', '測試假日']]);
  const e = emp({ hireDate: '2027-01-01' });
  eq(dayType(e, '2027-01-01', hol), 'holiday');
  eq(dayType(e, '2027-01-02', hol), 'rest');
  eq(holidayOverlap(e, '2027-01-02', hol), '測試假日');
  eq(dayType(e, '2027-01-03', hol), 'off');
  eq(dayType(e, '2027-01-04', hol), 'work');
  eq(dayType(e, '2026-12-31', hol), 'none');
  eq(dayType(e, '2027-01-04', hol, 'holiday'), 'holiday');
});

// ── 勞健保 ──
test('級距：取第一個 ≥ 薪資的級距，超過用最高級', () => {
  eq(gradeFor(R.labor.grades, 36000), 36300);
  eq(gradeFor(R.labor.grades, 30900), 30900);
  eq(gradeFor(R.labor.grades, 99999), 38200);
  eq(laborGrades(R, 'part').slice(0, 3), [11100, 12540, 30900]);
  eq(laborGrades(R, 'full')[0], 30900);
});

test('投保日數：每月以 30 日計（勞保局 FAQ 的例子）', () => {
  eq(insuredDays(emp(), '2027-03'), 30);
  eq(insuredDays(emp(), '2027-02'), 30);
  eq(insuredDays(emp({ hireDate: '2027-03-01' }), '2027-03'), 30);
  eq(insuredDays(emp({ hireDate: '2027-03-15' }), '2027-03'), 16);
  eq(insuredDays(emp({ hireDate: '2027-02-15' }), '2027-02'), 16);
  eq(insuredDays(emp({ hireDate: '2027-02-28' }), '2027-02'), 3);
  eq(insuredDays(emp({ hireDate: '2027-01-30' }), '2027-01'), 1);
  eq(insuredDays(emp({ hireDate: '2027-01-31' }), '2027-01'), 1);
  eq(insuredDays(emp({ leaveDate: '2027-03-10' }), '2027-03'), 10);
  eq(insuredDays(emp({ leaveDate: '2027-01-31' }), '2027-01'), 30);
  eq(insuredDays(emp({ hireDate: '2027-03-05', leaveDate: '2027-03-20' }), '2027-03'), 16);
  eq(insuredDays(emp({ hireDate: '2027-04-01' }), '2027-03'), 0);
  eq(insuredDays(emp({ leaveDate: '2027-02-27' }), '2027-03'), 0);
});

test('投保日數：二月底離職，勞保 28 天、勞退 30 天（閏年 2/28 不是月底）', () => {
  eq(insuredDays(emp({ leaveDate: '2027-02-28' }), '2027-02', 'labor'), 28);
  eq(insuredDays(emp({ leaveDate: '2027-02-28' }), '2027-02', 'pension'), 30);
  eq(insuredDays(emp({ leaveDate: '2028-02-28' }), '2028-02', 'pension'), 28);
  eq(insuredDays(emp({ leaveDate: '2028-02-29' }), '2028-02', 'pension'), 30);
  eq(insuredDays(emp({ leaveDate: '2027-03-31' }), '2027-03', 'pension'), 30);
});

test('勞保：普通事故與就保各自四捨五入', () => {
  eq(laborFee(36300, R), { total: 944, ordinary: 871, employment: 73 });
  eq(laborFee(36300, R, 30, false).total, 871);
  eq(laborFee(36300, R, 17).total, 494 + 41);
});

test('健保：每人一份 × 人數，眷屬最多 3 人；月底在職才收', () => {
  eq(healthFee(36300, R), { total: 563, perPerson: 563, persons: 1 });
  eq(healthFee(36300, R, 5).persons, 4);
  eq(healthCharged(emp({ leaveDate: '2027-03-10' }), '2027-03'), false);
  eq(healthCharged(emp({ leaveDate: '2027-03-31' }), '2027-03'), true);
  eq(healthCharged(emp({ hireDate: '2027-03-31' }), '2027-03'), true);
});

test('勞退自提', () => {
  eq(pensionSelf(36300, 6), 2178);
  eq(pensionSelf(36300, 6, 15), 1089);
  eq(pensionSelf(36300, 0), 0);
});

test('補充保費：獎金累計超過 4 倍才扣超過的部分', () => {
  eq(nhiSupplement({ insuredHere: true, healthWage: 30000, bonus: 50000, bonusCumBefore: 100000, gross: 0, rates: R }).amount, 633);
  eq(nhiSupplement({ insuredHere: true, healthWage: 30000, bonus: 50000, bonusCumBefore: 0, gross: 0, rates: R }).amount, 0);
  eq(nhiSupplement({ insuredHere: true, healthWage: 30000, bonus: 10000, bonusCumBefore: 200000, gross: 0, rates: R }).amount, 211);
});

test('補充保費：健保不在本公司，薪資達最低工資整筆扣', () => {
  eq(nhiSupplement({ insuredHere: false, bonus: 0, gross: 31000, rates: R }).amount, 654);
  eq(nhiSupplement({ insuredHere: false, bonus: 0, gross: 30000, rates: R }).amount, 0);
});

// ── 整月薪資單 ──
test('月薪整月沒加班：本薪 − 勞保 − 健保', () => {
  const p = computePayslip({ emp: emp(), ym: '2027-03', record: {}, rates: R, holidays: new Map() });
  eq(p.gross, 36000);
  eq(amt(p, 'labor', 'deductions'), 944);
  eq(amt(p, 'health', 'deductions'), 563);
  eq(p.net, 34493);
  eq(p.warnings[0], '23 個工作日未填出勤');
});

test('月薪：加班、事假、病假、國定假日出勤', () => {
  const record = {
    days: {
      '2027-03-01': day('09:00', '20:30', 60),
      '2027-03-02': { leaveType: 'personal', leaveMin: 480 },
      '2027-03-03': { ...day('09:00', '13:00'), leaveType: 'sick', leaveMin: 240 },
      '2027-03-10': day('09:00', '13:00'),
    },
  };
  const holidays = new Map([['2027-03-10', '測試假日']]);
  const p = computePayslip({ emp: emp(), ym: '2027-03', record, rates: R, holidays });
  eq(amt(p, 'base'), 36000);
  eq(amt(p, 'ot'), 525);
  eq(amt(p, 'holiday'), 1200);
  eq(amt(p, 'leave'), -1500);
  eq(p.gross, 36225);
  eq(p.net, 36225 - 944 - 563);
  eq(p.warnings[0], '19 個工作日未填出勤');
});

test('月薪：常用小數倍率', () => {
  const record = { days: { '2027-03-01': day('09:00', '20:30', 60) } };
  const p = computePayslip({ emp: emp(), ym: '2027-03', record, rates: R, holidays: new Map(), settings: { otMode: 'decimal' } });
  eq(amt(p, 'ot'), Math.round(150 * 2 * 1.34 + 150 * 0.5 * 1.67));
});

test('月薪：月中到職按日計薪，勞保按日、健保整月', () => {
  const p = computePayslip({ emp: emp({ hireDate: '2027-03-15' }), ym: '2027-03', record: {}, rates: R, holidays: new Map() });
  eq(amt(p, 'base'), 20400);
  eq(amt(p, 'labor', 'deductions'), 465 + 39);
  eq(amt(p, 'health', 'deductions'), 563);
});

test('月薪：月中離職不收健保', () => {
  const p = computePayslip({ emp: emp({ leaveDate: '2027-03-10' }), ym: '2027-03', record: {}, rates: R, holidays: new Map() });
  eq(amt(p, 'base'), 12000);
  eq(amt(p, 'health', 'deductions'), 0);
});

test('月薪：業績獎金、補充保費、其他調整', () => {
  const e = emp({ ins: { healthWage: 30900 } });
  const p = computePayslip({ emp: e, ym: '2027-03', record: { bonus: 50000, adjust: -2000, adjustNote: '借支' }, rates: R, holidays: new Map(), bonusCumBefore: 100000 });
  eq(p.gross, 86000);
  eq(amt(p, 'nhiSupp', 'deductions'), 557);
  eq(amt(p, 'health', 'deductions'), 479);
  eq(p.net, 86000 - 944 - 479 - 557 - 2000);
  ok(p.warnings.some((w) => w.includes('健保投保金額 30,900 低於月薪對應級距 36,300')), '應提醒健保級距偏低');
});

test('時薪：工時、休息日、國定假日（沒排班加倍／有排班照給）', () => {
  const e = emp({ kind: 'part', payType: 'hourly', hourly: 205, ins: { labor: false, health: false, pensionPct: 0 } });
  const record = {
    days: {
      '2027-03-01': day('09:00', '18:00', 60),
      '2027-03-02': day('09:00', '18:00', 60),
      '2027-03-03': day('09:00', '18:00', 60),
      '2027-03-06': day('09:00', '12:00'),
      '2027-03-10': day('13:00', '17:00'),
      '2027-03-11': { holidayPaid: true },
    },
  };
  const holidays = new Map([['2027-03-10', '假日A'], ['2027-03-11', '假日B']]);
  const p = computePayslip({ emp: e, ym: '2027-03', record, rates: R, holidays });
  eq(amt(p, 'base'), 4920);
  eq(amt(p, 'ot'), 888);
  eq(amt(p, 'holiday'), 3280);
  eq(p.deductions, []);
  eq(p.net, 9088);
});

test('時薪：特休全薪、病假半薪、事假不給', () => {
  const e = emp({ kind: 'part', payType: 'hourly', hourly: 205, ins: { labor: false, health: false } });
  const record = {
    days: {
      '2027-03-01': { leaveType: 'annual', leaveMin: 480 },
      '2027-03-02': { leaveType: 'sick', leaveMin: 240 },
      '2027-03-03': { leaveType: 'personal', leaveMin: 480 },
    },
  };
  const p = computePayslip({ emp: e, ym: '2027-03', record, rates: R, holidays: new Map() });
  eq(amt(p, 'leave'), 1640 + 410);
});

test('時薪：健保不在本公司、當月達最低工資 → 扣補充保費', () => {
  const e = emp({ kind: 'part', payType: 'hourly', hourly: 205, ins: { labor: false, health: false } });
  const days = {};
  for (let d = 1; d <= 31; d++) {
    const date = `2027-03-${String(d).padStart(2, '0')}`;
    if (![0, 6].includes(dow(date))) days[date] = day('09:00', '18:00', 60);
  }
  const p = computePayslip({ emp: e, ym: '2027-03', record: { days }, rates: R, holidays: new Map() });
  eq(p.gross, 23 * 8 * 205);
  eq(amt(p, 'nhiSupp', 'deductions'), Math.round(23 * 8 * 205 * 0.0211));
});

test('提醒：低於最低工資、例假出勤、超時、休息日請假', () => {
  const record = {
    days: {
      '2027-03-07': day('09:00', '13:00'),
      '2027-03-08': day('08:00', '22:00', 60),
      '2027-03-13': { leaveType: 'personal', leaveMin: 480 },
    },
  };
  const p = computePayslip({ emp: emp({ monthly: 30000 }), ym: '2027-03', record, rates: R, holidays: new Map() });
  const w = p.warnings.join('\n');
  ok(w.includes('低於 2027 年最低工資'), '最低工資');
  ok(w.includes('例假原則上不得出勤'), '例假');
  ok(w.includes('超過 12 小時'), '超時');
  ok(w.includes('休息日不用請假'), '休息日請假');
  eq(amt(p, 'leave'), 0);
});

test('整天請假按鍵：清掉上下班、時數照班表，月薪扣一天＝月薪 ÷ 30', () => {
  const filled = { ...day('09:00', '18:00', 60), note: '留著' };
  const d = fullDayLeave(emp(), filled);
  eq(d, { note: '留著', leaveType: 'personal', leaveMin: 480 });
  ok(isFullDayLeave(emp(), d), '認得出是整天請假');
  ok(!isFullDayLeave(emp(), filled), '有上下班時間不是整天請假');
  eq(fullDayLeave(emp(), { leaveType: 'sick', leaveMin: 240 }).leaveType, 'sick', '已選的假別不動');

  const p = computePayslip({ emp: emp(), ym: '2027-03', record: { days: { '2027-03-02': d } }, rates: R, holidays: new Map() });
  eq(amt(p, 'leave'), -1200);
  ok(!p.warnings.some((w) => w.includes('03-02')), '那天不會有提醒');

  const part = emp({ payType: 'hourly', kind: 'part', hourly: 200, schedule: { start: '13:00', end: '18:00', breakMin: 0, days: [1, 3, 5] } });
  eq(fullDayLeave(part, {}).leaveMin, 300, '打工的一天＝班表 5 小時');
});

test('提醒：整天請假卻沒清掉上下班時間；半天請假不提醒', () => {
  const record = {
    days: {
      '2027-03-09': { ...day('09:00', '18:00', 60), leaveType: 'personal', leaveMin: 480 },
      '2027-03-10': { ...day('09:00', '13:00'), leaveType: 'personal', leaveMin: 240 },
    },
  };
  const p = computePayslip({ emp: emp(), ym: '2027-03', record, rates: R, holidays: new Map() });
  const hits = p.warnings.filter((w) => w.includes('整天請假要把上下班時間清空'));
  eq(hits.length, 1);
  ok(hits[0].includes('03-09'), '標在 3/9');
});
