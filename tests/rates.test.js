import { test, eq, ok } from './harness.js';
import { TABLES, ratesFor, holidaysFor, knownYears } from '../src/rates/index.js';
import { dow } from '../src/calc/time.js';
import { laborFee, healthFee, gradeFor, laborGrades } from '../src/calc/insurance.js';

const ascending = (arr) => arr.every((v, i) => i === 0 || v > arr[i - 1]);

for (const y of knownYears()) {
  const t = TABLES[y];
  test(`${y} 年費率表格式`, () => {
    ok(t.minWage.monthly > 20000 && t.minWage.hourly > 100, '最低工資');
    ok(t.labor.ordinaryRate > 0.1 && t.labor.ordinaryRate < 0.13, '勞保普通事故費率');
    eq(t.labor.employmentRate, 0.01);
    eq(t.labor.employeeShare, 0.2);
    eq(t.health.employeeShare, 0.3);
    ok(ascending(t.labor.grades), '勞保級距要遞增');
    ok(ascending(t.labor.partTimeGrades || []), '部分工時級距要遞增');
    ok(ascending(t.health.grades), '健保級距要遞增');
    ok(ascending(t.pension.grades), '勞退級距要遞增');
    eq(t.labor.grades[0], t.minWage.monthly, '勞保第一級＝最低工資');
    eq(t.health.grades[0], t.minWage.monthly, '健保第一級＝最低工資');
    ok((t.labor.partTimeGrades || []).every((g) => g < t.minWage.monthly), '部分工時級距都低於最低工資');
    ok(t.holidays.every((h) => h.date.startsWith(String(y)) && h.name), '假日都在當年、有名稱');
  });
}

test('2026 第 1 級保費：勞保 679＋59、健保 458（.5 要進位，不被浮點誤差吃掉）', () => {
  const r = ratesFor(2026);
  eq(laborFee(29500, r), { total: 738, ordinary: 679, employment: 59 });
  eq(healthFee(29500, r).total, 458);
});

test('部分工時勞保級距：介於兩級取上一級、超過專用級距但未達最低工資報第 1 級', () => {
  const r = ratesFor(2027);
  eq(gradeFor(laborGrades(r, 'part'), 13000), 13500);
  eq(gradeFor(laborGrades(r, 'part'), 30000), 30900);
  eq(gradeFor(laborGrades(r, 'full'), 13000), 30900);
});

test('沒有的年度用較早的表並標示', () => {
  const years = knownYears();
  const last = years[years.length - 1];
  const r = ratesFor(last + 3);
  eq(r.fallbackFrom, last);
  eq(ratesFor(last).fallbackFrom, null);
});

test('覆寫單一數值', () => {
  const y = knownYears()[0];
  const r = ratesFor(y, { [y]: { minWageMonthly: 99999, ordinaryRate: '' } });
  eq(r.minWage.monthly, 99999);
  eq(r.labor.ordinaryRate, TABLES[y].labor.ordinaryRate);
});

test('國定假日：增減', () => {
  const y = knownYears()[0];
  const first = TABLES[y].holidays[0].date;
  const m = holidaysFor(y, { [y]: { add: [{ date: `${y}-06-15`, name: '補假' }], remove: [first] } });
  ok(!m.has(first), '移除');
  eq(m.get(`${y}-06-15`), '補假');
  ok(dow(`${y}-06-15`) >= 0);
});
