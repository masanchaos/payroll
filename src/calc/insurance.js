// 勞保、健保、勞退自提、二代健保補充保費（員工自付部分）
import { dayOf, firstDate, lastDate } from './time.js';
import { employedOn } from './daytype.js';

/** 依薪資找級距：第一個 ≥ 薪資的級距；超過上限用最高級 */
export function gradeFor(grades, wage) {
  if (!grades || !grades.length) return 0;
  const w = Number(wage) || 0;
  for (const g of grades) if (g >= w) return g;
  return grades[grades.length - 1];
}

/** 勞保級距：打工（部分工時）可用部分工時專用的低級距 */
export function laborGrades(rates, kind) {
  const base = rates.labor.grades || [];
  if (kind !== 'part') return base;
  return [...new Set([...(rates.labor.partTimeGrades || []), ...base])].sort((a, b) => a - b);
}

/**
 * 勞保／勞退當月的投保日數（每月以 30 日計）。
 * 整月在職＝30；到職或離職的月份按實際日數，最多 30。
 */
export function insuredDays(emp, ym) {
  const first = firstDate(ym);
  const last = lastDate(ym);
  const start = emp.hireDate && emp.hireDate > first ? emp.hireDate : first;
  const end = emp.leaveDate && emp.leaveDate < last ? emp.leaveDate : last;
  if (start > end) return 0;
  if (start === first && end === last) return 30;
  return Math.min(30, dayOf(end) - dayOf(start) + 1);
}

/** 勞保員工自付＝普通事故＋就業保險，各自四捨五入後相加 */
export function laborFee(wage, rates, days = 30, withEmployment = true) {
  if (!wage || !days) return { total: 0, ordinary: 0, employment: 0 };
  const share = rates.labor.employeeShare;
  const ordinary = Math.round((wage * rates.labor.ordinaryRate * share * days) / 30);
  const employment = withEmployment
    ? Math.round((wage * rates.labor.employmentRate * share * days) / 30)
    : 0;
  return { total: ordinary + employment, ordinary, employment };
}

/** 健保：月底仍在職才收當月；本人一份 ×（1＋眷屬，眷屬最多算 3 人） */
export function healthCharged(emp, ym) {
  return employedOn(emp, lastDate(ym));
}

export function healthFee(wage, rates, dependents = 0) {
  if (!wage) return { total: 0, perPerson: 0, persons: 0 };
  const perPerson = Math.round(wage * rates.health.rate * rates.health.employeeShare);
  const persons = 1 + Math.min(3, Math.max(0, Number(dependents) || 0));
  return { total: perPerson * persons, perPerson, persons };
}

/** 勞退自提：提繳工資 × 自提% × 日數/30 */
export function pensionSelf(wage, pct, days = 30) {
  if (!wage || !pct || !days) return 0;
  return Math.round((wage * (pct / 100) * days) / 30);
}

/**
 * 二代健保補充保費（員工自付）
 * - 健保在本公司投保：當年度獎金累計超過「當月投保金額 × 4」的部分 × 費率
 * - 健保不在本公司投保（兼職）：當月給付 ≥ 基本工資 → 整筆 × 費率
 */
export function nhiSupplement({ insuredHere, healthWage, bonus, bonusCumBefore, gross, rates }) {
  const rate = rates.nhiSuppRate;
  if (insuredHere) {
    if (!bonus || bonus <= 0) return { amount: 0, base: 0, rule: 'bonus' };
    const threshold = (Number(healthWage) || 0) * 4;
    const base = Math.max(0, Math.min(bonus, (bonusCumBefore || 0) + bonus - threshold));
    return { amount: Math.round(base * rate), base, rule: 'bonus', threshold };
  }
  if (gross >= rates.minWage.monthly) {
    return { amount: Math.round(gross * rate), base: gross, rule: 'parttime' };
  }
  return { amount: 0, base: 0, rule: 'parttime' };
}
