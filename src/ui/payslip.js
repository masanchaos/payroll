// 薪資單（畫面明細與列印共用）
import { h } from './dom.js';
import { money } from '../calc/payroll.js';
import { minToHours } from '../calc/time.js';
import { LEAVE_TYPES } from '../calc/rules.js';

export function payslipView(p, { company = '', printable = false } = {}) {
  const [y, m] = p.ym.split('-');
  const t = p.totals || {};
  const leave = Object.entries(t.leave || {})
    .map(([k, min]) => `${(LEAVE_TYPES[k] || {}).label || k} ${minToHours(min)} 小時`)
    .join('、');
  const ot = (t.ot1 || 0) + (t.ot2 || 0) + (t.ot3 || 0);
  const line = (e, sign = '') =>
    h('tr', {}, h('td', {}, e.label), h('td', { class: 'num' }, sign + money(Math.abs(e.amount))), h('td', { class: 'muted' }, e.note || ''));

  return h('section', { class: printable ? 'payslip printable' : 'payslip' },
    h('header', {},
      h('div', {}, h('div', { class: 'co' }, company || ''), h('h3', {}, `${y} 年 ${Number(m)} 月 薪資單`)),
      h('div', { class: 'who' }, h('b', {}, p.name), h('span', {}, `${p.kind === 'full' ? '全職' : '打工'}・${p.payType === 'monthly' ? '月薪' : `時薪 ${money(p.rate)}`}`)),
    ),
    h('table', { class: 'slip' },
      h('thead', {}, h('tr', {}, h('th', {}, '應發項目'), h('th', { class: 'num' }, '金額'), h('th', {}, '說明'))),
      h('tbody', {}, p.earnings.map((e) => line(e, e.amount < 0 ? '－' : ''))),
      h('tfoot', {}, h('tr', {}, h('td', {}, '應發合計'), h('td', { class: 'num' }, money(p.gross)), h('td', {}))),
    ),
    h('table', { class: 'slip' },
      h('thead', {}, h('tr', {}, h('th', {}, '代扣項目'), h('th', { class: 'num' }, '金額'), h('th', {}, '說明'))),
      h('tbody', {}, p.deductions.length ? p.deductions.map((d) => line(d)) : h('tr', {}, h('td', { colspan: 3, class: 'muted' }, '無'))),
      h('tfoot', {}, h('tr', {}, h('td', {}, '代扣合計'), h('td', { class: 'num' }, money(p.totalDeduct)), h('td', {}))),
    ),
    p.adjust
      ? h('table', { class: 'slip' }, h('tbody', {},
          h('tr', {}, h('td', {}, '其他調整'), h('td', { class: 'num' }, (p.adjust < 0 ? '－' : '＋') + money(Math.abs(p.adjust))), h('td', { class: 'muted' }, p.adjustNote || ''))))
      : null,
    h('div', { class: 'net' }, h('span', {}, '實發金額'), h('b', {}, `NT$ ${money(p.net)}`)),
    h('p', { class: 'muted att-sum' },
      `出勤：總工時 ${minToHours(t.worked)} 小時`,
      ot ? `，加班 ${minToHours(ot)} 小時` : '',
      t.dbl ? `，假日出勤 ${minToHours(t.dbl)} 小時` : '',
      leave ? `，請假：${leave}` : '',
    ),
  );
}
