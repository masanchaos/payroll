// 勞保、健保、勞退自提、二代健保補充保費（員工自付部分）
import { dayOf, firstDate, lastDate } from './time.js';
import { employedOn } from './daytype.js';

/** 四捨五入到元（先消掉浮點誤差，避免 678.5 變成 678.4999…） */
export const roundYuan = (x) => Math.round(Math.round(x * 1e6) / 1e6);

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
 * 當月投保日數，不分大小月、每月以 30 日計。
 * - 到職當月（d 日加保）：31 − min(d, 30)（2/28 加保＝3 天、1/31 加保＝1 天）
 * - 離職當月（離職日＝退保日，當天算在保）：
 *   勞保 kind='labor'：min(d, 30)（1/31＝30 天、平年 2/28＝28 天）— 勞保條例施行細則 §14、§28-1
 *   勞退 kind='pension'：離職日是當月最後一天算 30 天，否則 min(d, 30) — 勞退條例施行細則 §22
 */
export function insuredDays(emp, ym, kind = 'labor') {
  const first = firstDate(ym);
  const last = lastDate(ym);
  if (emp.hireDate && emp.hireDate > last) return 0;
  if (emp.leaveDate && emp.leaveDate < first) return 0;
  const start = emp.hireDate && emp.hireDate >= first ? Math.min(dayOf(emp.hireDate), 30) : 1;
  let end = 30;
  if (emp.leaveDate && emp.leaveDate <= last) {
    end = kind === 'pension' && emp.leaveDate === last ? 30 : Math.min(dayOf(emp.leaveDate), 30);
  }
  return Math.max(0, end - start + 1);
}

/** 勞保員工自付＝普通事故＋就業保險，各自四捨五入後相加 */
export function laborFee(wage, rates, days = 30, withEmployment = true) {
  if (!wage || !days) return { total: 0, ordinary: 0, employment: 0 };
  const share = rates.labor.employeeShare;
  const ordinary = roundYuan((wage * rates.labor.ordinaryRate * share * days) / 30);
  const employment = withEmployment
    ? roundYuan((wage * rates.labor.employmentRate * share * days) / 30)
    : 0;
  return { total: ordinary + employment, ordinary, employment };
}

/** 健保：月底仍在職才收當月；本人一份 ×（1＋眷屬，眷屬最多算 3 人） */
export function healthCharged(emp, ym) {
  return employedOn(emp, lastDate(ym));
}

export function healthFee(wage, rates, dependents = 0) {
  if (!wage) return { total: 0, perPerson: 0, persons: 0 };
  const perPerson = roundYuan(wage * rates.health.rate * rates.health.employeeShare);
  const persons = 1 + Math.min(3, Math.max(0, Number(dependents) || 0));
  return { total: perPerson * persons, perPerson, persons };
}

/** 勞退自提：提繳工資 × 自提% × 日數/30 */
export function pensionSelf(wage, pct, days = 30) {
  if (!wage || !pct || !days) return 0;
  return roundYuan((wage * (pct / 100) * days) / 30);
}

/**
 * 二代健保補充保費（員工自付）
 * - 健保在本公司投保：當年度獎金累計超過「當月投保金額 × 4」的部分 × 費率
 * - 健保不在本公司投保（兼職）：當月給付 ≥ 最低工資 → 整筆 × 費率
 */
export function nhiSupplement({ insuredHere, healthWage, bonus, bonusCumBefore, gross, rates }) {
  const rate = rates.nhiSuppRate;
  if (insuredHere) {
    if (!bonus || bonus <= 0) return { amount: 0, base: 0, rule: 'bonus' };
    const threshold = (Number(healthWage) || 0) * 4;
    const base = Math.max(0, Math.min(bonus, (bonusCumBefore || 0) + bonus - threshold));
    return { amount: roundYuan(base * rate), base, rule: 'bonus', threshold };
  }
  if (gross >= rates.minWage.monthly) {
    return { amount: roundYuan(gross * rate), base: gross, rule: 'parttime' };
  }
  return { amount: 0, base: 0, rule: 'parttime' };
}
