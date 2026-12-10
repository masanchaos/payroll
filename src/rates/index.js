// 年度費率表與國定假日：程式內建官方數字，設定頁可以覆寫單一數值或增減假日
import r2026 from './2026.js';
import r2027 from './2027.js';

export const TABLES = { 2026: r2026, 2027: r2027 };

export function knownYears() {
  return Object.keys(TABLES).map(Number).sort((a, b) => a - b);
}

/**
 * 取某年的費率。沒有該年就用最接近的較早年度（再沒有就最早的），並標 fallbackFrom。
 * overrides: { [year]: { minWageMonthly, minWageHourly, ordinaryRate, employmentRate, healthRate, nhiSuppRate } }
 */
export function ratesFor(year, overrides = {}) {
  year = Number(year);
  const years = knownYears();
  let src = TABLES[year];
  let fallbackFrom = null;
  if (!src) {
    const earlier = years.filter((y) => y < year);
    const pick = earlier.length ? earlier[earlier.length - 1] : years[0];
    src = TABLES[pick];
    fallbackFrom = pick;
  }
  const o = (overrides && overrides[year]) || {};
  const num = (v, d) => (v === '' || v == null || isNaN(Number(v)) ? d : Number(v));
  return {
    year,
    fallbackFrom,
    minWage: {
      monthly: num(o.minWageMonthly, src.minWage.monthly),
      hourly: num(o.minWageHourly, src.minWage.hourly),
    },
    labor: {
      ordinaryRate: num(o.ordinaryRate, src.labor.ordinaryRate),
      employmentRate: num(o.employmentRate, src.labor.employmentRate),
      employeeShare: src.labor.employeeShare,
      grades: src.labor.grades,
      partTimeGrades: src.labor.partTimeGrades || [],
    },
    health: {
      rate: num(o.healthRate, src.health.rate),
      employeeShare: src.health.employeeShare,
      grades: src.health.grades,
    },
    pension: { grades: src.pension.grades },
    nhiSuppRate: num(o.nhiSuppRate, src.nhiSuppRate),
    sources: src.sources || [],
    notes: src.notes || [],
  };
}

/**
 * 國定假日 Map<date, name>
 * overrides: { [year]: { add: [{date, name}], remove: [date] } }
 */
export function holidaysFor(year, overrides = {}) {
  const src = TABLES[Number(year)];
  const map = new Map();
  for (const h of (src && src.holidays) || []) map.set(h.date, h.name);
  const o = (overrides && overrides[year]) || {};
  for (const d of o.remove || []) map.delete(d);
  for (const h of o.add || []) if (h && h.date) map.set(h.date, h.name || '公司假日');
  return new Map([...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
}
