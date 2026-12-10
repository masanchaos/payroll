// 出勤頁：選月份、員工，逐日填上下班時間
import { h, put, numInput, toast } from './dom.js';
import {
  state, getMonth, monthRecord, markDirty, holidaysOf, employeesInMonth, employee, payslipFor,
} from '../state.js';
import { computeDay, money, scheduleMin, fullDayLeave, isFullDayLeave } from '../calc/payroll.js';
import { monthDates, dow, DOW_LABEL, minToHours } from '../calc/time.js';
import { DAY_TYPES, LEAVE_TYPES } from '../calc/rules.js';

const TYPE_OPTS = ['work', 'rest', 'off', 'holiday'];

function monthPicker(onPick) {
  return h('input', {
    type: 'month',
    value: state.ym,
    onChange: (e) => { if (e.target.value) { state.ym = e.target.value; onPick(); } },
  });
}

export { monthPicker };

function isEmptyDay(d) {
  return !d.type && !d.in && !d.out && !d.leaveType && !d.holidayPaid && !d.note;
}

export async function renderAttendance(root) {
  const ym = state.ym;
  const rerender = () => renderAttendance(root);
  const month = await getMonth(ym);
  if (ym !== state.ym) return; // 載入途中換了月份
  const emps = employeesInMonth(ym);

  const top = h('div', { class: 'toolbar' }, h('h2', {}, '出勤'), monthPicker(rerender));
  if (!emps.length) {
    put(root, top, h('p', { class: 'muted' }, '這個月沒有在職的員工（到員工頁新增，或檢查到職日）。'));
    return;
  }
  if (!emps.some((e) => e.id === state.empId)) state.empId = emps[0].id;
  const emp = employee(state.empId);
  const rec = monthRecord(month, emp.id);
  const holidays = holidaysOf(ym);
  const locked = !!month.locked;
  const dirtyKey = `months/${ym}`;
  const summary = h('div', { class: 'summary' });

  const refreshSummary = async () => {
    const p = await payslipFor(ym, emp.id);
    if (!p) return put(summary, );
    put(summary, 
      h('div', { class: 'kpis' },
        kpi('應發', money(p.gross)),
        kpi('代扣', money(p.totalDeduct)),
        p.adjust ? kpi('其他調整', money(p.adjust)) : null,
        kpi('實發', money(p.net), 'big'),
        kpi('總工時', `${minToHours(p.totals.worked)} 小時`),
      ),
      p.warnings.length
        ? h('ul', { class: 'warns' }, p.warnings.map((w) => h('li', {}, w)))
        : h('p', { class: 'ok' }, '✔ 沒有需要注意的地方'),
    );
  };
  const changed = () => { markDirty(dirtyKey); refreshSummary(); };

  // ── 逐日表格 ──
  const rows = monthDates(ym).map((date) => dayRow(date));

  function dayRow(date) {
    const get = () => rec.days[date] || {};
    const upd = (fn) => {
      const d = { ...get() };
      fn(d);
      if (isEmptyDay(d)) delete rec.days[date]; else rec.days[date] = d;
      paint();
      changed();
    };
    const dis = locked;
    const d0 = get();
    const typeSel = h('select', { disabled: dis, onChange: (e) => upd((d) => { d.type = e.target.value || undefined; }) });
    const tIn = h('input', { type: 'time', value: d0.in || '', disabled: dis, onChange: (e) => upd((d) => {
      d.in = e.target.value || undefined;
      if (d.in && d.breakMin == null) d.breakMin = emp.schedule.breakMin || 0;
    }) });
    const tOut = h('input', { type: 'time', value: d0.out || '', disabled: dis, onChange: (e) => upd((d) => {
      d.out = e.target.value || undefined;
      if (d.out && d.breakMin == null) d.breakMin = emp.schedule.breakMin || 0;
    }) });
    const brk = numInput(d0.breakMin ?? '', (v) => upd((d) => { d.breakMin = v === '' ? undefined : Number(v); }), { min: 0, step: 5, disabled: dis, class: 'w4' });
    const leaveSel = h('select', { disabled: dis, onChange: (e) => upd((d) => {
      d.leaveType = e.target.value || undefined;
      if (d.leaveType && !d.leaveMin) d.leaveMin = scheduleMin(emp);
      if (!d.leaveType) delete d.leaveMin;
    }) },
      h('option', { value: '' }, '—'),
      Object.entries(LEAVE_TYPES).map(([k, L]) => h('option', { value: k, selected: d0.leaveType === k }, L.label)));
    const leaveH = numInput(d0.leaveMin ? minToHours(d0.leaveMin) : '', (v) => upd((d) => {
      d.leaveMin = v === '' ? undefined : Math.round(Number(v) * 60);
    }), { min: 0, max: 24, step: 0.5, disabled: dis, class: 'w4' });
    const fullBtn = h('button', {
      type: 'button',
      class: 'mini',
      title: '清掉上下班時間，請假時數填滿一天（假別沒選就用事假）',
      onClick: () => {
        const hadType = !!get().leaveType;
        upd((d) => {
          const n = fullDayLeave(emp, d);
          for (const k of Object.keys(d)) delete d[k];
          Object.assign(d, n);
        });
        const d = get();
        tIn.value = '';
        tOut.value = '';
        brk.value = '';
        leaveSel.value = d.leaveType;
        leaveH.value = minToHours(d.leaveMin);
        if (!hadType) toast(`已設成整天${LEAVE_TYPES[d.leaveType].label}；不是事假的話，在左邊改假別`);
      },
    }, '整天');
    const hpaid = h('input', { type: 'checkbox', checked: !!d0.holidayPaid, disabled: dis, onChange: (e) => upd((d) => { d.holidayPaid = e.target.checked || undefined; }) });
    const hpaidWrap = h('label', { class: 'check small', title: '打工人員：這天原本有排班，國定假日照給工資' }, hpaid, '原排班');
    const cWorked = h('td', { class: 'num' });
    const cOt = h('td', { class: 'num' });
    const cNote = h('td', { class: 'notes' });
    const cDate = h('td', {});
    const tr = h('tr', {}, cDate, h('td', {}, typeSel), h('td', {}, tIn), h('td', {}, tOut), h('td', {}, brk), h('td', {}, leaveSel, leaveH, fullBtn), cWorked, cOt, cNote);

    function paint() {
      const d = get();
      const r = computeDay(emp, date, d, holidays);
      const auto = computeDay(emp, date, { ...d, type: undefined }, holidays).type;
      const hName = holidays.get(date);
      tr.className = `t-${r.type}`;
      put(cDate, `${date.slice(5)}（${DOW_LABEL[dow(date)]}）`, hName ? h('span', { class: 'hname' }, hName) : null);
      put(typeSel, 
        h('option', { value: '', selected: !d.type }, `自動：${DAY_TYPES[auto]}`),
        ...TYPE_OPTS.map((t) => h('option', { value: t, selected: d.type === t }, DAY_TYPES[t])),
      );
      typeSel.disabled = dis || r.type === 'none';
      // 只有工作日要請假；已經是整天請假就不用再顯示
      fullBtn.hidden = dis || r.type !== 'work' || isFullDayLeave(emp, d);
      const s = r.split;
      cWorked.textContent = s.worked ? minToHours(s.worked) : '';
      const ot = s.ot1 + s.ot2 + s.ot3;
      const parts = [];
      if (s.dbl) parts.push(`加倍 ${minToHours(s.dbl)}`);
      if (ot) parts.push(`${r.type === 'rest' ? '休' : '加'} ${minToHours(ot)}`);
      cOt.textContent = parts.join('、');
      const showHp = emp.payType === 'hourly' && r.type === 'holiday';
      put(cNote, 
        showHp ? hpaidWrap : null,
        ...r.notes.map((n) => h('div', { class: `note ${n.level}` }, n.text)),
      );
    }
    paint();
    return tr;
  }

  // ── 工具列 ──
  const applySchedule = () => {
    let n = 0;
    for (const date of monthDates(ym)) {
      const d = rec.days[date] || {};
      const r = computeDay(emp, date, d, holidays);
      if (r.type !== 'work' || !emp.schedule.days.includes(dow(date))) continue;
      if (d.in || d.out || d.leaveType) continue;
      rec.days[date] = { ...d, in: emp.schedule.start, out: emp.schedule.end, breakMin: emp.schedule.breakMin || 0 };
      n++;
    }
    if (!n) return toast('沒有可以套用的空白工作日');
    markDirty(dirtyKey);
    toast(`已填入 ${n} 天，請再修改例外的日子`);
    rerender();
  };
  const clearMonth = () => {
    if (!confirm(`確定清空 ${emp.name} ${ym} 的全部出勤？`)) return;
    rec.days = {};
    markDirty(dirtyKey);
    rerender();
  };

  const pills = h('div', { class: 'pills' },
    emps.map((e) => h('button', {
      type: 'button',
      class: e.id === emp.id ? 'pill on' : 'pill',
      onClick: () => { state.empId = e.id; rerender(); },
    }, e.name || '（未命名）')));

  const monthFields = h('div', { class: 'card monthfields' },
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, '業績獎金'),
      numInput(rec.bonus || '', (v) => { rec.bonus = Number(v) || 0; changed(); }, { min: 0, step: 1, disabled: locked })),
    h('label', { class: 'field' }, h('span', { class: 'lbl' }, '其他調整（＋發給／－扣回）'),
      numInput(rec.adjust || '', (v) => { rec.adjust = Number(v) || 0; changed(); }, { step: 1, disabled: locked })),
    h('label', { class: 'field grow' }, h('span', { class: 'lbl' }, '調整說明（會印在薪資單上）'),
      h('input', { type: 'text', value: rec.adjustNote || '', disabled: locked, onChange: (e) => { rec.adjustNote = e.target.value; changed(); } })),
  );

  put(root, 
    top,
    pills,
    locked ? h('p', { class: 'banner' }, `🔒 ${ym} 已結算，出勤不能修改（要改請到「薪資」頁解除結算）`) : null,
    h('div', { class: 'toolbar sub' },
      h('span', {}, `${emp.name}｜${emp.kind === 'full' ? '全職' : '打工'}｜${emp.payType === 'monthly' ? `月薪 ${money(emp.monthly)}` : `時薪 ${money(emp.hourly)}`}｜預設 ${emp.schedule.start}–${emp.schedule.end}`),
      locked ? null : h('button', { type: 'button', class: 'primary', onClick: applySchedule }, '套用預設班表到空白工作日'),
      locked ? null : h('button', { type: 'button', onClick: clearMonth }, '清空這個月'),
    ),
    h('div', { class: 'tablewrap' },
      h('table', { class: 'grid att' },
        h('thead', {}, h('tr', {}, ['日期', '日別', '上班', '下班', '休息(分)', '請假（時數）', '工時', '加班', '說明'].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows),
      ),
    ),
    monthFields,
    summary,
  );
  refreshSummary();
}

function kpi(label, value, cls = '') {
  return h('div', { class: `kpi ${cls}` }, h('span', {}, label), h('b', {}, value));
}
