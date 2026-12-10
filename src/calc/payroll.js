// 組合：一個員工一個月的出勤 → 薪資單
import { monthDates, workedMinutes, fmtMin, minToHours, DOW_LABEL, dow } from './time.js';
import { dayType, holidayOverlap, employedOn } from './daytype.js';
import { splitDay } from './hours.js';
import { LEAVE_TYPES, OT_MULT, MONTH_HOURS, REG_DAY_MIN, DAY_TYPES } from './rules.js';
import {
  gradeFor,
  laborGrades,
  insuredDays,
  laborFee,
  healthCharged,
  healthFee,
  pensionSelf,
  nhiSupplement,
} from './insurance.js';

export const money = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const hrs = (min) => minToHours(min);
const pctText = (r) => `${Math.round(r * 10000) / 100}%`;

/** 員工預設班表一天幾分鐘（沒設就 8 小時） */
export function scheduleMin(emp) {
  const s = emp.schedule || {};
  return workedMinutes(s.start, s.end, s.breakMin) || REG_DAY_MIN;
}

/** 整天請假：清掉上下班與休息，請假時數＝班表一天的時數；假別沒選就用事假 */
export function fullDayLeave(emp, d = {}, fallbackType = 'personal') {
  const { in: _in, out: _out, breakMin: _brk, ...rest } = d;
  return { ...rest, leaveType: rest.leaveType || fallbackType, leaveMin: scheduleMin(emp) };
}

export function isFullDayLeave(emp, d = {}) {
  return !!d.leaveType && !d.in && !d.out && (Number(d.leaveMin) || 0) >= scheduleMin(emp);
}

export function employedInMonth(emp, ym) {
  return monthDates(ym).some((d) => employedOn(emp, d));
}

/** 單日計算（出勤頁每一列顯示用，也給月結算累加） */
export function computeDay(emp, date, day, holidays) {
  day = day || {};
  const type = dayType(emp, date, holidays, day.type);
  const worked = type === 'none' ? 0 : workedMinutes(day.in, day.out, day.breakMin);
  const split = splitDay(type, worked);
  const rawLeave = day.leaveType && LEAVE_TYPES[day.leaveType] ? Math.max(0, Number(day.leaveMin) || 0) : 0;
  const leaveMin = type === 'work' ? rawLeave : 0;
  const notes = [];

  const overlap = holidayOverlap(emp, date, holidays, day.type);
  if (overlap) {
    notes.push({ level: 'info', text: `${overlap}遇${DAY_TYPES[type]}，應另給補假（補假那天把日別改成國定假日）` });
  }
  if (split.over12) notes.push({ level: 'warn', text: `單日工時超過 12 小時（${fmtMin(worked)}）` });
  if (type === 'off' && worked > 0) {
    notes.push({ level: 'warn', text: '例假原則上不得出勤（天災、事變等例外），工資加倍並應補假' });
  }
  if (rawLeave && type !== 'work' && type !== 'none') {
    notes.push({ level: 'warn', text: `${DAY_TYPES[type]}不用請假，這天的請假不計` });
  }
  if (type === 'work' && worked > 0 && leaveMin > 0 && worked + leaveMin > scheduleMin(emp)) {
    // 常見填法錯誤：套用班表後再選整天請假，上下班時間沒清掉 → 時薪會照付、出勤也不對
    notes.push({
      level: 'warn',
      text: `上班 ${fmtMin(worked)}＋請假 ${fmtMin(leaveMin)}，超過班表 ${fmtMin(scheduleMin(emp))}；整天請假要把上下班時間清空`,
    });
  }
  if (emp.payType === 'monthly' && type === 'work') {
    const expected = scheduleMin(emp);
    if (worked === 0 && leaveMin === 0) notes.push({ level: 'miss', text: '未填出勤' });
    else if (worked + leaveMin < expected) {
      notes.push({
        level: 'warn',
        text: `比預設班表少 ${fmtMin(expected - worked - leaveMin)}（不會自動扣薪，要扣請補請假）`,
      });
    }
  }
  return {
    date,
    type,
    worked,
    leaveMin,
    leaveType: leaveMin ? day.leaveType : null,
    holidayPaid: type === 'holiday' && !!day.holidayPaid,
    split,
    notes,
  };
}

function gradeWarnings(emp, rates, warnings) {
  const ins = emp.ins || {};
  const isTable = (grades, v) => grades.includes(Number(v));
  if (ins.labor) {
    const grades = laborGrades(rates, emp.kind);
    if (!Number(ins.laborWage)) warnings.push('勞保投保薪資沒填');
    else if (!isTable(grades, ins.laborWage)) warnings.push(`勞保投保薪資 ${money(ins.laborWage)} 不在分級表上`);
    else if (emp.payType === 'monthly') {
      const g = gradeFor(grades, emp.monthly);
      if (Number(ins.laborWage) < g) warnings.push(`勞保投保薪資 ${money(ins.laborWage)} 低於月薪對應級距 ${money(g)}`);
    }
  }
  if (ins.health) {
    const grades = rates.health.grades;
    if (!Number(ins.healthWage)) warnings.push('健保投保金額沒填');
    else if (!isTable(grades, ins.healthWage)) warnings.push(`健保投保金額 ${money(ins.healthWage)} 不在分級表上`);
    else if (emp.payType === 'monthly') {
      const g = gradeFor(grades, emp.monthly);
      if (Number(ins.healthWage) < g) warnings.push(`健保投保金額 ${money(ins.healthWage)} 低於月薪對應級距 ${money(g)}`);
    }
  }
  if (Number(ins.pensionPct) > 0) {
    if (!Number(ins.pensionWage)) warnings.push('勞退提繳工資沒填（自提算不出來）');
    else if (!isTable(rates.pension.grades, ins.pensionWage)) {
      warnings.push(`勞退提繳工資 ${money(ins.pensionWage)} 不在分級表上`);
    }
  }
}

/**
 * @param emp 員工
 * @param ym 'YYYY-MM'
 * @param record 當月這個員工的紀錄 { days: {date: {...}}, bonus, adjust, adjustNote }
 * @param rates 當年度費率（ratesFor 的結果）
 * @param holidays Map<date, name>
 * @param settings { otMode }
 * @param bonusCumBefore 今年 1 月到上個月的業績獎金累計（補充保費用）
 */
export function computePayslip({ emp, ym, record, rates, holidays, settings = {}, bonusCumBefore = 0 }) {
  record = record || {};
  const days = record.days || {};
  const mult = OT_MULT[settings.otMode] || OT_MULT.fraction;
  const monthly = emp.payType === 'monthly';
  const monthlyWage = Number(emp.monthly) || 0;
  const rate = monthly ? monthlyWage / MONTH_HOURS : Number(emp.hourly) || 0;
  const perMin = rate / 60;
  const dates = monthDates(ym);

  const t = {
    worked: 0, regular: 0, ot1: 0, ot2: 0, ot3: 0, dbl: 0,
    employedDays: 0, holidayWorkDays: 0, holidayPaidMin: 0, dblPayMin: 0, leave: {},
  };
  const dayRows = [];
  const warnings = [];
  let missDays = 0;

  for (const date of dates) {
    const r = computeDay(emp, date, days[date], holidays);
    dayRows.push(r);
    if (r.type === 'none') continue;
    t.employedDays++;
    const s = r.split;
    t.worked += s.worked;
    t.regular += s.regular;
    t.ot1 += s.ot1;
    t.ot2 += s.ot2;
    t.ot3 += s.ot3;
    t.dbl += s.dbl;
    if (s.dbl > 0) t.holidayWorkDays++;
    if (!monthly) {
      if (r.type === 'holiday' && r.holidayPaid) {
        // 原本就排班的國定假日：照給排班時數，有出勤再加發出勤時數
        t.holidayPaidMin += scheduleMin(emp);
        t.dblPayMin += s.dbl;
      } else {
        t.dblPayMin += 2 * s.dbl;
      }
    }
    if (r.leaveMin) t.leave[r.leaveType] = (t.leave[r.leaveType] || 0) + r.leaveMin;
    for (const n of r.notes) {
      if (n.level === 'miss') missDays++;
      else if (n.level === 'warn') warnings.push(`${date.slice(5)}（${DOW_LABEL[dow(date)]}）${n.text}`);
    }
  }
  if (missDays) warnings.unshift(`${missDays} 個工作日未填出勤`);

  // ── 應發 ──
  const earnings = [];
  if (monthly) {
    const full = t.employedDays === dates.length;
    const base = full ? monthlyWage : Math.round((monthlyWage / 30) * Math.min(30, t.employedDays));
    earnings.push({
      key: 'base',
      label: '本薪',
      amount: base,
      note: full ? `月薪 ${money(monthlyWage)}` : `月薪 ${money(monthlyWage)} ÷ 30 × 在職 ${t.employedDays} 天`,
    });
  } else {
    earnings.push({
      key: 'base',
      label: '工時薪資',
      amount: Math.round(t.regular * perMin),
      note: `${hrs(t.regular)} 小時 × 時薪 ${money(rate)}`,
    });
  }

  if (t.ot1 + t.ot2 + t.ot3 > 0) {
    const amount = Math.round(perMin * (t.ot1 * mult.r1 + t.ot2 * mult.r2 + t.ot3 * mult.r3));
    const parts = [];
    if (t.ot1) parts.push(`${hrs(t.ot1)} 小時 ×${mult.show[0]}`);
    if (t.ot2) parts.push(`${hrs(t.ot2)} 小時 ×${mult.show[1]}`);
    if (t.ot3) parts.push(`${hrs(t.ot3)} 小時 ×${mult.show[2]}`);
    earnings.push({
      key: 'ot',
      label: '加班費',
      amount,
      note: `${parts.join('、')}，時薪基準 ${round2(rate)}`,
    });
  }

  if (monthly && t.dbl > 0) {
    // 勞委會 87.9.14 台87勞動2字第039675號函：8 小時內即使未滿 8 小時，也加發一日工資
    earnings.push({
      key: 'holiday',
      label: '國定假日／例假出勤加給',
      amount: Math.round((monthlyWage / 30) * t.holidayWorkDays),
      note: `出勤 ${t.holidayWorkDays} 天，每天加發一日工資 ${money(monthlyWage / 30)}（未滿 8 小時也一樣）`,
    });
  }
  if (!monthly && t.dblPayMin + t.holidayPaidMin > 0) {
    const notes = [];
    if (t.dbl) notes.push(`出勤 ${hrs(t.dbl)} 小時工資加倍`);
    if (t.holidayPaidMin) notes.push(`原排班照給 ${hrs(t.holidayPaidMin)} 小時`);
    earnings.push({
      key: 'holiday',
      label: '國定假日／例假工資',
      amount: Math.round(perMin * (t.dblPayMin + t.holidayPaidMin)),
      note: notes.join('；'),
    });
  }

  const leaveList = Object.entries(t.leave);
  if (leaveList.length) {
    if (monthly) {
      let ded = 0;
      const parts = [];
      for (const [type, min] of leaveList) {
        const L = LEAVE_TYPES[type];
        ded += perMin * min * (1 - L.pay);
        parts.push(`${L.label} ${hrs(min)} 小時${L.pay === 1 ? '（不扣）' : L.pay === 0 ? '（全扣）' : '（扣半）'}`);
      }
      ded = Math.round(ded);
      earnings.push({
        key: 'leave',
        label: '請假扣薪',
        amount: -ded,
        note: `${parts.join('、')}，時薪基準 ${round2(rate)}`,
      });
    } else {
      let pay = 0;
      const parts = [];
      for (const [type, min] of leaveList) {
        const L = LEAVE_TYPES[type];
        pay += perMin * min * L.pay;
        parts.push(`${L.label} ${hrs(min)} 小時${L.pay === 1 ? '（全薪）' : L.pay === 0 ? '（不給薪）' : '（半薪）'}`);
      }
      earnings.push({ key: 'leave', label: '請假工資', amount: Math.round(pay), note: parts.join('、') });
    }
  }

  const bonus = Math.max(0, Math.round(Number(record.bonus) || 0));
  if (bonus) earnings.push({ key: 'bonus', label: '業績獎金', amount: bonus, note: '' });

  const gross = earnings.reduce((s, e) => s + e.amount, 0);

  // ── 代扣 ──
  const ins = emp.ins || {};
  const insDays = insuredDays(emp, ym, 'labor');
  const penDays = insuredDays(emp, ym, 'pension');
  const deductions = [];
  if (ins.labor && insDays) {
    const withEmp = ins.employment !== false;
    const f = laborFee(Number(ins.laborWage), rates, insDays, withEmp);
    deductions.push({
      key: 'labor',
      label: '勞保費',
      amount: f.total,
      note:
        `投保薪資 ${money(ins.laborWage)}${insDays < 30 ? `，投保 ${insDays}/30 日` : ''}：普通事故 ${f.ordinary}` +
        (withEmp ? ` ＋ 就業保險 ${f.employment}` : ''),
    });
  }
  if (ins.health && healthCharged(emp, ym)) {
    const f = healthFee(Number(ins.healthWage), rates, ins.dependents);
    deductions.push({
      key: 'health',
      label: '健保費',
      amount: f.total,
      note: `投保金額 ${money(ins.healthWage)}：每人 ${f.perPerson} × ${f.persons} 人`,
    });
  }
  if (Number(ins.pensionPct) > 0 && penDays) {
    deductions.push({
      key: 'pension',
      label: '勞退自提',
      amount: pensionSelf(Number(ins.pensionWage), Number(ins.pensionPct), penDays),
      note: `提繳工資 ${money(ins.pensionWage)} × ${ins.pensionPct}%${penDays < 30 ? ` × ${penDays}/30 日` : ''}`,
    });
  }
  const supp = nhiSupplement({
    insuredHere: !!ins.health,
    healthWage: Number(ins.healthWage),
    bonus,
    bonusCumBefore,
    gross,
    rates,
  });
  if (supp.amount) {
    deductions.push({
      key: 'nhiSupp',
      label: '二代健保補充保費',
      amount: supp.amount,
      note:
        supp.rule === 'bonus'
          ? `今年獎金累計 ${money(bonusCumBefore + bonus)} 超過投保金額 4 倍 ${money(supp.threshold)}，超過的 ${money(supp.base)} × ${pctText(rates.nhiSuppRate)}`
          : `健保不在本公司投保、當月薪資 ${money(gross)} 達最低工資，× ${pctText(rates.nhiSuppRate)}`,
    });
  }
  const totalDeduct = deductions.reduce((s, d) => s + d.amount, 0);
  const adjust = Math.round(Number(record.adjust) || 0);
  const net = gross - totalDeduct + adjust;

  // ── 檢查 ──
  if (rates.fallbackFrom) warnings.unshift(`沒有 ${rates.year} 年的費率表，暫用 ${rates.fallbackFrom} 年的`);
  if (monthly && emp.kind !== 'part' && monthlyWage < rates.minWage.monthly) {
    warnings.push(`月薪 ${money(monthlyWage)} 低於 ${rates.year} 年最低工資 ${money(rates.minWage.monthly)}`);
  }
  if (!monthly && rate < rates.minWage.hourly) {
    warnings.push(`時薪 ${money(rate)} 低於 ${rates.year} 年最低工資時薪 ${money(rates.minWage.hourly)}`);
  }
  gradeWarnings(emp, rates, warnings);
  if (net < 0) warnings.push('實發是負數，請檢查');

  return {
    empId: emp.id,
    name: emp.name,
    kind: emp.kind,
    payType: emp.payType,
    ym,
    rate: round2(rate),
    totals: t,
    earnings,
    gross,
    deductions,
    totalDeduct,
    adjust,
    adjustNote: record.adjustNote || '',
    bonus,
    net,
    warnings,
    dayRows,
  };
}

function round2(x) {
  return Math.round((Number(x) || 0) * 100) / 100;
}
