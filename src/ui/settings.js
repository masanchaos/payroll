// 設定頁：公司、計算規則、年度費率、國定假日、安全
import { h, put, field, selectEl, numInput, textInput, actionBtn, toast } from './dom.js';
import { state, markDirty, saveDirty } from '../state.js';
import { TABLES, knownYears, ratesFor, holidaysFor } from '../rates/index.js';
import { OT_MULT } from '../calc/rules.js';
import { money } from '../calc/payroll.js';
import { parseYm } from '../calc/time.js';
import { getConn, afterPasswordChange, updateToken, clearDemoData, forgetConn } from '../session.js';

let rateYear = null;

export function renderSettings(root) {
  const s = state.settings;
  const changed = () => markDirty('settings');
  const rerender = () => renderSettings(root);
  const years = [...new Set([...knownYears(), parseYm(state.ym).y])].sort();
  if (!rateYear) rateYear = parseYm(state.ym).y;

  // ── 年度費率 ──
  const ov = (s.rateOverrides[rateYear] ||= {});
  const r = ratesFor(rateYear, s.rateOverrides);
  const official = TABLES[rateYear] || TABLES[r.fallbackFrom];
  const ovField = (label, key, officialVal, fmt = (v) => v, step = 'any') =>
    field(label,
      numInput(ov[key] ?? '', (v) => { if (v === '') delete ov[key]; else ov[key] = v; changed(); }, { step, placeholder: String(officialVal) }),
      `官方：${fmt(officialVal)}${ov[key] !== undefined && ov[key] !== '' ? '（目前用你填的數字）' : ''}`);
  const pct = (v) => `${Math.round(v * 100000) / 1000}%`;
  const gradeList = (label, grades) =>
    h('details', {}, h('summary', {}, `${label}（${grades.length} 級）`), h('p', { class: 'grades' }, grades.map(money).join('、')));

  const ratesCard = h('div', { class: 'card' },
    h('h3', {}, '年度費率'),
    field('年度', selectEl(years.map((y) => [y, `${y} 年`]), rateYear, (v) => { rateYear = Number(v); rerender(); })),
    r.fallbackFrom ? h('p', { class: 'banner' }, `程式裡還沒有 ${rateYear} 年的官方表，暫用 ${r.fallbackFrom} 年；政府公告後請更新程式或在下面覆寫。`) : null,
    h('p', { class: 'muted' }, '空白＝用官方數字。只有政府公告改了、程式還沒更新時才需要填。'),
    h('div', { class: 'cols' },
      ovField('基本工資（月）', 'minWageMonthly', official.minWage.monthly, money, 1),
      ovField('基本工資（時）', 'minWageHourly', official.minWage.hourly, money, 1),
      ovField('勞保普通事故費率', 'ordinaryRate', official.labor.ordinaryRate, pct),
      ovField('就業保險費率', 'employmentRate', official.labor.employmentRate, pct),
      ovField('健保費率', 'healthRate', official.health.rate, pct),
      ovField('二代健保補充保費率', 'nhiSuppRate', official.nhiSuppRate, pct),
    ),
    gradeList('勞保投保薪資分級表', r.labor.grades),
    r.labor.partTimeGrades.length ? gradeList('勞保部分工時專用級距', r.labor.partTimeGrades) : null,
    gradeList('健保投保金額分級表', r.health.grades),
    gradeList('勞退月提繳工資分級表', r.pension.grades),
    official.notes && official.notes.length ? h('ul', { class: 'muted' }, official.notes.map((n) => h('li', {}, n))) : null,
    official.sources && official.sources.length
      ? h('p', { class: 'muted' }, '出處：', official.sources.map((u, i) => [i ? '、' : '', h('a', { href: u, target: '_blank', rel: 'noopener noreferrer' }, new URL(u).hostname)]))
      : null,
  );

  // ── 國定假日 ──
  const hov = (s.holidayOverrides[rateYear] ||= { add: [], remove: [] });
  const hol = holidaysFor(rateYear, s.holidayOverrides);
  const newDate = h('input', { type: 'date' });
  const newName = h('input', { type: 'text', placeholder: '名稱，例如：補假、公司旅遊' });
  const holCard = h('div', { class: 'card' },
    h('h3', {}, `${rateYear} 年國定假日（民營企業，依勞基法）`),
    h('p', { class: 'muted' }, '民營企業不跟公務員的調整放假和補班。國定假日遇到例假或休息日要另給補假：直接在這裡加補假日，或在出勤頁把那天改成國定假日。'),
    h('table', { class: 'grid compact' },
      h('tbody', {},
        [...hol.entries()].map(([date, name]) =>
          h('tr', {}, h('td', {}, date), h('td', {}, name),
            h('td', {}, h('button', {
              type: 'button',
              class: 'link',
              onClick: () => {
                hov.add = hov.add.filter((x) => x.date !== date);
                if (TABLES[rateYear] && TABLES[rateYear].holidays.some((x) => x.date === date)) hov.remove.push(date);
                changed();
                rerender();
              },
            }, '移除')))),
      ),
    ),
    h('div', { class: 'row' }, newDate, newName,
      h('button', {
        type: 'button',
        onClick: () => {
          if (!newDate.value) return toast('請選日期', 'err');
          if (!newDate.value.startsWith(String(rateYear))) return toast(`日期要在 ${rateYear} 年`, 'err');
          hov.remove = hov.remove.filter((d) => d !== newDate.value);
          hov.add = hov.add.filter((x) => x.date !== newDate.value);
          hov.add.push({ date: newDate.value, name: newName.value.trim() || '公司假日' });
          changed();
          rerender();
        },
      }, '加入')),
    hov.add.length || hov.remove.length
      ? h('button', { type: 'button', class: 'link', onClick: () => { s.holidayOverrides[rateYear] = { add: [], remove: [] }; changed(); rerender(); } }, '還原成官方清單')
      : null,
  );

  // ── 安全 ──
  const conn = getConn() || {};
  const pw1 = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '至少 8 個字' });
  const pw2 = h('input', { type: 'password', autocomplete: 'new-password', placeholder: '再輸入一次' });
  const tok = h('input', { type: 'password', placeholder: 'github_pat_…', autocomplete: 'off' });
  const secCard = h('div', { class: 'card' },
    h('h3', {}, '安全與連線'),
    h('p', {}, conn.mode === 'github' ? `資料存在 GitHub 私有 repo：${conn.owner}/${conn.repo}` : '試用模式：資料只在這個瀏覽器'),
    h('div', { class: 'cols' },
      h('div', {},
        h('h4', {}, '變更主密碼'),
        field('新主密碼', pw1), field('確認', pw2),
        actionBtn('變更', async () => {
          if (pw1.value.length < 8) throw new Error('主密碼至少要 8 個字');
          if (pw1.value !== pw2.value) throw new Error('兩次輸入不一樣');
          await state.vault.changePassword(pw1.value);
          afterPasswordChange(state.vault);
          pw1.value = pw2.value = '';
          toast('主密碼已變更（復原碼不變）');
        }),
      ),
      conn.mode === 'github'
        ? h('div', {},
            h('h4', {}, '更新 GitHub token'),
            h('p', { class: 'muted' }, 'token 過期時，在 GitHub 重新產生一把貼在這裡。'),
            field('新 token', tok),
            actionBtn('更新', async () => {
              await updateToken(state.vault, tok.value.trim());
              tok.value = '';
              toast('token 已更新');
            }))
        : h('div', {},
            h('h4', {}, '試用資料'),
            h('button', {
              type: 'button',
              class: 'danger',
              onClick: () => {
                if (!confirm('刪除這個瀏覽器裡的全部試用資料？刪了不能復原。')) return;
                clearDemoData();
                forgetConn();
                location.reload();
              },
            }, '刪除試用資料並登出')),
    ),
  );

  put(root, 
    h('div', { class: 'toolbar' }, h('h2', {}, '設定')),
    h('div', { class: 'card' },
      h('h3', {}, '一般'),
      h('div', { class: 'cols' },
        field('公司名稱（印在薪資單上）', textInput(s.company, (v) => { s.company = v.trim(); changed(); })),
        field('加班倍率', selectEl(Object.entries(OT_MULT).map(([k, v]) => [k, v.label]), s.otMode, (v) => { s.otMode = v; changed(); })),
        field('月薪人員國定假日出勤', selectEl([
          ['day', '加發一日工資（8 小時內不論時數）'],
          ['hours', '依出勤時數加倍'],
        ], s.holidayRule, (v) => { s.holidayRule = v; changed(); })),
        field('閒置幾分鐘自動上鎖', numInput(s.idleLockMin, (v) => { s.idleLockMin = Math.max(1, Number(v) || 15); changed(); }, { min: 1, step: 1 })),
      ),
    ),
    ratesCard,
    holCard,
    secCard,
    h('p', { class: 'muted' }, '設定改完記得按右上角「儲存」。'),
    actionBtn('立即儲存', () => saveDirty().then(() => toast('已儲存')), { class: 'primary' }),
  );
}
