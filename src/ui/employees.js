// 員工頁：清單＋編輯
import { h, put, field, selectEl, numInput, textInput, toast } from './dom.js';
import { state, markDirty, ratesOf } from '../state.js';
import { gradeFor, laborGrades } from '../calc/insurance.js';
import { scheduleMin, money } from '../calc/payroll.js';
import { DOW_LABEL } from '../calc/time.js';

const KIND = { full: '全職', part: '打工' };
const PAY = { monthly: '月薪', hourly: '時薪' };
const DOW_OPTS = DOW_LABEL.map((l, i) => [i, `星期${l}`]);

function newId() {
  return Math.random().toString(36).slice(2, 10);
}

export function newEmployee(kind) {
  return {
    id: newId(),
    name: '',
    kind,
    payType: kind === 'full' ? 'monthly' : 'hourly',
    monthly: '',
    hourly: '',
    hireDate: '',
    leaveDate: '',
    offDow: 0,
    restDow: 6,
    schedule: { start: '09:00', end: '18:00', breakMin: 60, days: [1, 2, 3, 4, 5] },
    ins: {
      labor: true,
      laborWage: '',
      employment: true,
      health: kind === 'full',
      healthWage: '',
      dependents: 0,
      pensionWage: '',
      pensionPct: 0,
    },
    bank: { code: '', branch: '', account: '', holder: '' },
    note: '',
  };
}

/** 估算月薪（給級距用）：月薪直接用；時薪用預設班表推一個月 */
export function estMonthly(emp) {
  if (emp.payType === 'monthly') return Number(emp.monthly) || 0;
  const perWeek = (scheduleMin(emp) / 60) * ((emp.schedule && emp.schedule.days.length) || 0);
  return Math.round((Number(emp.hourly) || 0) * perWeek * (52 / 12));
}

export function suggestGrades(emp, rates) {
  const wage = estMonthly(emp);
  return {
    wage,
    laborWage: gradeFor(laborGrades(rates, emp.kind), wage),
    healthWage: gradeFor(rates.health.grades, wage),
    pensionWage: gradeFor(rates.pension.grades, wage),
  };
}

function isActive(emp) {
  const today = new Date().toISOString().slice(0, 10);
  return !emp.leaveDate || emp.leaveDate >= today;
}

let editingId = null;
let showLeft = false;

export function renderEmployees(root) {
  const changed = () => markDirty('employees');
  const list = state.employees.filter((e) => showLeft || isActive(e));

  const add = (kind) => {
    const e = newEmployee(kind);
    state.employees.push(e);
    editingId = e.id;
    changed();
    renderEmployees(root);
  };

  const table = h('table', { class: 'grid' },
    h('thead', {}, h('tr', {}, ['姓名', '性質', '薪資', '勞保', '健保', '勞退自提', '到職', '狀態', ''].map((t) => h('th', {}, t)))),
    h('tbody', {},
      list.length
        ? list.map((e) =>
            h('tr', { class: e.id === editingId ? 'sel' : '' },
              h('td', {}, e.name || '（未命名）'),
              h('td', {}, KIND[e.kind]),
              h('td', { class: 'num' }, `${PAY[e.payType]} ${money(e.payType === 'monthly' ? e.monthly : e.hourly)}`),
              h('td', { class: 'num' }, e.ins.labor ? money(e.ins.laborWage) : '—'),
              h('td', { class: 'num' }, e.ins.health ? `${money(e.ins.healthWage)}${e.ins.dependents ? `＋眷${e.ins.dependents}` : ''}` : '不在本公司'),
              h('td', { class: 'num' }, Number(e.ins.pensionPct) ? `${e.ins.pensionPct}%` : '—'),
              h('td', {}, e.hireDate || ''),
              h('td', {}, isActive(e) ? '在職' : `離職 ${e.leaveDate}`),
              h('td', {}, h('button', { type: 'button', onClick: () => { editingId = editingId === e.id ? null : e.id; renderEmployees(root); } }, editingId === e.id ? '收起' : '編輯')),
            ),
          )
        : h('tr', {}, h('td', { colspan: 9, class: 'muted' }, '還沒有員工，先按上面的「新增」。')),
    ),
  );

  const editing = state.employees.find((e) => e.id === editingId);
  put(root, 
    h('div', { class: 'toolbar' },
      h('h2', {}, '員工'),
      h('button', { type: 'button', class: 'primary', onClick: () => add('full') }, '＋ 新增全職'),
      h('button', { type: 'button', class: 'primary', onClick: () => add('part') }, '＋ 新增打工'),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: showLeft, onChange: (e) => { showLeft = e.target.checked; renderEmployees(root); } }),
        '顯示已離職'),
    ),
    table,
    editing ? editForm(editing, root, changed) : null,
  );
}

function editForm(emp, root, changed) {
  const rates = ratesOf(state.ym);
  const set = (fn) => (v) => { fn(v); changed(); };
  const rerender = () => renderEmployees(root);
  const sug = suggestGrades(emp, rates);

  const wageInput = emp.payType === 'monthly'
    ? field('月薪', numInput(emp.monthly, set((v) => (emp.monthly = v)), { min: 0, step: 1 }),
        `${rates.year} 年最低工資 ${money(rates.minWage.monthly)}`)
    : field('時薪', numInput(emp.hourly, set((v) => (emp.hourly = v)), { min: 0, step: 1 }),
        `${rates.year} 年最低工資時薪 ${money(rates.minWage.hourly)}`);

  const dayChecks = h('div', { class: 'days' },
    DOW_LABEL.map((l, i) =>
      h('label', { class: 'check' },
        h('input', {
          type: 'checkbox',
          checked: emp.schedule.days.includes(i),
          onChange: (e) => {
            const s = new Set(emp.schedule.days);
            if (e.target.checked) s.add(i); else s.delete(i);
            emp.schedule.days = [...s].sort();
            changed();
          },
        }), l)));

  const applyGrades = () => {
    const g = suggestGrades(emp, rates);
    if (emp.ins.labor) emp.ins.laborWage = g.laborWage;
    if (emp.ins.health) emp.ins.healthWage = g.healthWage;
    emp.ins.pensionWage = g.pensionWage;
    changed();
    toast(`已依${emp.payType === 'monthly' ? '月薪' : '估計月薪'} ${money(g.wage)} 帶入級距`);
    rerender();
  };

  const del = () => {
    if (!confirm(`確定要刪除「${emp.name || '未命名'}」？\n（已存的出勤紀錄不會一起刪；一般離職請填離職日就好）`)) return;
    state.employees = state.employees.filter((e) => e.id !== emp.id);
    editingId = null;
    changed();
    rerender();
  };

  return h('div', { class: 'card form' },
    h('h3', {}, `編輯：${emp.name || '（未命名）'}`),
    h('div', { class: 'cols' },
      h('fieldset', {},
        h('legend', {}, '基本資料'),
        field('姓名', textInput(emp.name, set((v) => (emp.name = v.trim())))),
        field('性質', selectEl(Object.entries(KIND), emp.kind, (v) => { emp.kind = v; changed(); rerender(); })),
        field('計薪方式', selectEl(Object.entries(PAY), emp.payType, (v) => { emp.payType = v; changed(); rerender(); })),
        wageInput,
        field('到職日', h('input', { type: 'date', value: emp.hireDate, onChange: (e) => { emp.hireDate = e.target.value; changed(); } })),
        field('離職日', h('input', { type: 'date', value: emp.leaveDate, onChange: (e) => { emp.leaveDate = e.target.value; changed(); } }), '最後一天上班日；在職就留空'),
        field('備註', textInput(emp.note, set((v) => (emp.note = v)))),
      ),
      h('fieldset', {},
        h('legend', {}, '班表與例休'),
        field('預設上班', h('input', { type: 'time', value: emp.schedule.start, onChange: (e) => { emp.schedule.start = e.target.value; changed(); } })),
        field('預設下班', h('input', { type: 'time', value: emp.schedule.end, onChange: (e) => { emp.schedule.end = e.target.value; changed(); } })),
        field('休息（分鐘）', numInput(emp.schedule.breakMin, set((v) => (emp.schedule.breakMin = Number(v) || 0)), { min: 0, step: 5 })),
        field('上班的星期', dayChecks, '出勤頁「套用預設班表」會填這幾天'),
        field('例假（每週）', selectEl(DOW_OPTS, emp.offDow, (v) => { emp.offDow = Number(v); changed(); })),
        field('休息日（每週）', selectEl(DOW_OPTS, emp.restDow, (v) => { emp.restDow = Number(v); changed(); })),
      ),
      h('fieldset', {},
        h('legend', {}, '勞健保、勞退'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: emp.ins.labor, onChange: (e) => { emp.ins.labor = e.target.checked; changed(); rerender(); } }), '在本公司投保勞保'),
        emp.ins.labor ? field('勞保投保薪資', numInput(emp.ins.laborWage, set((v) => (emp.ins.laborWage = v))), `建議 ${money(sug.laborWage)}`) : null,
        emp.ins.labor ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: emp.ins.employment !== false, onChange: (e) => { emp.ins.employment = e.target.checked; changed(); } }), '含就業保險（65 歲以上、已領老年給付者不含）') : null,
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: emp.ins.health, onChange: (e) => { emp.ins.health = e.target.checked; changed(); rerender(); } }), '健保在本公司投保'),
        emp.ins.health
          ? [
              field('健保投保金額', numInput(emp.ins.healthWage, set((v) => (emp.ins.healthWage = v))), `建議 ${money(sug.healthWage)}`),
              field('健保眷屬人數', numInput(emp.ins.dependents, set((v) => (emp.ins.dependents = Number(v) || 0)), { min: 0, max: 10, step: 1 }), '超過 3 人也只算 3 人'),
            ]
          : h('p', { class: 'hint' }, '健保不在本公司：當月薪資達最低工資時，會扣二代健保補充保費 2.11%'),
        field('勞退提繳工資', numInput(emp.ins.pensionWage, set((v) => (emp.ins.pensionWage = v))), `建議 ${money(sug.pensionWage)}`),
        field('勞退自提 %', numInput(emp.ins.pensionPct, set((v) => (emp.ins.pensionPct = Math.min(6, Math.max(0, Number(v) || 0)))), { min: 0, max: 6, step: 1 }), '0–6%，員工自願才填'),
        h('button', { type: 'button', onClick: applyGrades }, `依${emp.payType === 'monthly' ? '月薪' : '班表估計月薪'}帶入建議級距`),
      ),
      h('fieldset', {},
        h('legend', {}, '匯款帳戶'),
        field('銀行代碼', textInput(emp.bank.code, set((v) => (emp.bank.code = v.trim())), { placeholder: '例如 812', maxlength: 3, inputmode: 'numeric' })),
        field('分行', textInput(emp.bank.branch, set((v) => (emp.bank.branch = v.trim())))),
        field('帳號', textInput(emp.bank.account, set((v) => (emp.bank.account = v.replace(/\s/g, ''))), { inputmode: 'numeric' })),
        field('戶名', textInput(emp.bank.holder, set((v) => (emp.bank.holder = v.trim())), { placeholder: '空白＝同姓名' })),
      ),
    ),
    h('div', { class: 'row' },
      h('button', { type: 'button', onClick: () => { editingId = null; rerender(); } }, '收起'),
      h('button', { type: 'button', class: 'danger', onClick: del }, '刪除這位員工'),
    ),
  );
}
