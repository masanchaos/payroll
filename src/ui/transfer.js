// 匯款清單＋薪資單列印
import { h, put, downloadText, printWith } from './dom.js';
import { state, getMonth, payrollFor, employee } from '../state.js';
import { money } from '../calc/payroll.js';
import { monthPicker } from './attendance.js';
import { payslipView } from './payslip.js';

function bankOf(p, month) {
  if (month.locked && p.bank) return p.bank;
  const e = employee(p.empId);
  return (e && e.bank) || {};
}

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
/** Excel 會吃掉開頭的 0，用 ="0123" 保住 */
const csvText = (v) => (v ? `="${String(v).replace(/"/g, '')}"` : '');

export async function renderTransfer(root) {
  const ym = state.ym;
  const rerender = () => renderTransfer(root);
  const month = await getMonth(ym);
  const all = await payrollFor(ym);
  if (ym !== state.ym) return;
  const slips = all.filter((p) => p.net > 0);
  const negative = all.filter((p) => p.net < 0);

  const rows = slips.map((p) => {
    const b = bankOf(p, month);
    return { p, holder: b.holder || p.name, code: b.code || '', branch: b.branch || '', account: b.account || '' };
  });
  const missing = rows.filter((r) => !r.code || !r.account);
  const total = rows.reduce((s, r) => s + r.p.net, 0);
  const [y, m] = ym.split('-');

  const csv = () => {
    const head = ['戶名', '銀行代碼', '分行', '帳號', '金額', '員工', '說明'];
    const lines = rows.map((r) =>
      [csvCell(r.holder), csvText(r.code), csvCell(r.branch), csvText(r.account), r.p.net, csvCell(r.p.name), csvCell(`${y}年${Number(m)}月薪資`)].join(','));
    downloadText(`匯款清單_${ym}.csv`, `\uFEFF${head.join(',')}\r\n${lines.join('\r\n')}\r\n`);
  };

  const list = h('section', { class: 'transfer printable-list' },
    h('h3', {}, `${state.settings.company || ''} ${y} 年 ${Number(m)} 月 薪資匯款清單`),
    h('table', { class: 'grid' },
      h('thead', {}, h('tr', {}, ['戶名', '銀行代碼', '分行', '帳號', '金額'].map((t) => h('th', { class: t === '金額' ? 'num' : '' }, t)))),
      h('tbody', {},
        rows.map((r) => h('tr', { class: !r.code || !r.account ? 'bad' : '' },
          h('td', {}, r.holder), h('td', {}, r.code), h('td', {}, r.branch), h('td', { class: 'mono' }, r.account),
          h('td', { class: 'num strong' }, money(r.p.net))))),
      h('tfoot', {}, h('tr', {}, h('td', { colspan: 4 }, `合計 ${rows.length} 人`), h('td', { class: 'num strong' }, money(total)))),
    ),
  );

  put(root, 
    h('div', { class: 'toolbar' }, h('h2', {}, '匯款與薪資單'), monthPicker(rerender)),
    month.locked ? null : h('p', { class: 'banner soft' }, '這個月還沒結算，金額會隨出勤修改而變動；匯款前建議先到「薪資」頁結算。'),
    missing.length ? h('p', { class: 'banner' }, `⚠ ${missing.map((r) => r.p.name).join('、')} 缺銀行代碼或帳號（員工頁補）`) : null,
    negative.length
      ? h('p', { class: 'banner' }, `⚠ ${negative.map((p) => `${p.name}（${money(p.net)}）`).join('、')} 實發是負數，沒有列入匯款，請到「薪資」頁檢查`)
      : null,
    h('div', { class: 'toolbar sub' },
      h('button', { type: 'button', class: 'primary', onClick: csv }, '下載匯款清單（Excel 可開的 CSV）'),
      h('button', { type: 'button', onClick: () => printWith('print-list') }, '列印匯款清單'),
      h('button', { type: 'button', onClick: () => printWith('print-slips') }, '列印全部薪資單'),
    ),
    list,
    h('h3', { class: 'noprint' }, '薪資單預覽（列印時一人一頁）'),
    h('div', { class: 'slips' }, slips.map((p) => payslipView(p, { company: state.settings.company, printable: true }))),
  );
}
