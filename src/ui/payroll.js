// 薪資頁：全員當月薪資＋明細＋結算鎖定
import { h, put, actionBtn, toast } from './dom.js';
import { state, getMonth, payrollFor, lockMonth, unlockMonth } from '../state.js';
import { money } from '../calc/payroll.js';
import { monthPicker } from './attendance.js';
import { payslipView } from './payslip.js';

const ded = (p, key) => {
  const d = p.deductions.find((x) => x.key === key);
  return d ? d.amount : 0;
};

let selected = null;

export async function renderPayroll(root) {
  const ym = state.ym;
  const rerender = () => renderPayroll(root);
  const month = await getMonth(ym);
  const slips = await payrollFor(ym);
  if (ym !== state.ym) return;

  const top = h('div', { class: 'toolbar' }, h('h2', {}, '薪資'), monthPicker(rerender));
  if (!slips.length) {
    put(root, top, h('p', { class: 'muted' }, '這個月沒有在職的員工。'));
    return;
  }
  if (!slips.some((p) => p.empId === selected)) selected = slips[0].empId;
  const sum = (f) => slips.reduce((s, p) => s + f(p), 0);
  const cols = [
    ['應發', (p) => p.gross],
    ['勞保', (p) => ded(p, 'labor')],
    ['健保', (p) => ded(p, 'health')],
    ['勞退自提', (p) => ded(p, 'pension')],
    ['補充保費', (p) => ded(p, 'nhiSupp')],
    ['其他調整', (p) => p.adjust],
    ['實發', (p) => p.net],
  ];

  const table = h('table', { class: 'grid' },
    h('thead', {}, h('tr', {}, h('th', {}, '姓名'), cols.map(([l]) => h('th', { class: 'num' }, l)), h('th', {}, '注意'))),
    h('tbody', {},
      slips.map((p) =>
        h('tr', {
          class: `click ${p.empId === selected ? 'sel' : ''}`,
          onClick: () => { selected = p.empId; rerender(); },
        },
          h('td', {}, p.name),
          cols.map(([l, f]) => h('td', { class: `num ${l === '實發' ? 'strong' : ''}` }, money(f(p)))),
          h('td', {}, p.warnings && p.warnings.length ? h('span', { class: 'badge warn' }, `⚠ ${p.warnings.length}`) : '✔'),
        ),
      ),
    ),
    h('tfoot', {}, h('tr', {}, h('td', {}, '合計'), cols.map(([, f]) => h('td', { class: 'num' }, money(sum(f)))), h('td', {}))),
  );

  const p = slips.find((x) => x.empId === selected);
  const lockBar = month.locked
    ? h('p', { class: 'banner' },
        `🔒 已於 ${new Date(month.lockedAt).toLocaleString('zh-TW')} 結算，這裡顯示的是結算當下的金額。`,
        actionBtn('解除結算', async () => {
          if (!confirm(`解除 ${ym} 的結算？解除後會用目前的資料重新計算。`)) return;
          await unlockMonth(ym);
          toast('已解除結算');
          rerender();
        }))
    : h('div', { class: 'toolbar sub' },
        h('span', { class: 'muted' }, '確認金額、匯完款後按結算：這個月的金額會凍結，之後改員工資料或費率都不會影響它。'),
        actionBtn('結算這個月', async () => {
          const warn = slips.filter((x) => x.warnings.length).length;
          if (!confirm(`結算 ${ym}？${warn ? `\n（有 ${warn} 位員工有注意事項）` : ''}`)) return;
          await lockMonth(ym);
          toast('已結算並存檔');
          rerender();
        }, { class: 'primary' }));

  put(root, 
    top,
    lockBar,
    table,
    p
      ? h('div', { class: 'detail' },
          p.warnings.length ? h('ul', { class: 'warns' }, p.warnings.map((w) => h('li', {}, w))) : null,
          payslipView(p, { company: state.settings.company }),
        )
      : null,
  );
}
