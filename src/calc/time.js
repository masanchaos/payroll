// 時間與日期工具（純函式，不碰時區：日期一律用 'YYYY-MM-DD' 字串）

/** 'HH:MM' → 分鐘；格式不對回 null */
export function toMin(hhmm) {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

/** 上下班時間扣掉休息分鐘＝實際工時（分鐘）。下班早於上班視為跨夜。 */
export function workedMinutes(inT, outT, breakMin = 0) {
  const a = toMin(inT);
  const b = toMin(outT);
  if (a == null || b == null) return 0;
  let span = b - a;
  if (span <= 0) span += 1440;
  return Math.max(0, span - (Number(breakMin) || 0));
}

/** 分鐘 → '8 小時 30 分' */
export function fmtMin(min) {
  min = Math.round(min || 0);
  if (!min) return '0';
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m} 分`;
  return m ? `${h} 小時 ${m} 分` : `${h} 小時`;
}

/** 分鐘 → '8.5'（小時，最多兩位小數） */
export function minToHours(min) {
  return Math.round(((min || 0) / 60) * 100) / 100;
}

export function parseYm(ym) {
  const [y, m] = String(ym).split('-').map(Number);
  return { y, m };
}

export function daysInMonth(ym) {
  const { y, m } = parseYm(ym);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function monthDates(ym) {
  const n = daysInMonth(ym);
  return Array.from({ length: n }, (_, i) => `${ym}-${pad2(i + 1)}`);
}

export function firstDate(ym) {
  return `${ym}-01`;
}

export function lastDate(ym) {
  return `${ym}-${pad2(daysInMonth(ym))}`;
}

/** 星期幾：0=日 … 6=六 */
export function dow(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const DOW_LABEL = ['日', '一', '二', '三', '四', '五', '六'];

export function dayOf(date) {
  return Number(date.slice(8, 10));
}

export function currentYm(now = new Date()) {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}`;
}

export function prevYm(ym) {
  const { y, m } = parseYm(ym);
  return m === 1 ? `${y - 1}-12` : `${y}-${pad2(m - 1)}`;
}

/** 同一年、早於 ym 的月份（1 月到上個月） */
export function earlierYmsSameYear(ym) {
  const { y, m } = parseYm(ym);
  return Array.from({ length: m - 1 }, (_, i) => `${y}-${pad2(i + 1)}`);
}
