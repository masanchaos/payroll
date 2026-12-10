// 一天的工時拆段：正常工時、各倍率加班、假日加倍
import { REG_DAY_MIN, MAX_DAY_MIN } from './rules.js';

const seg = (x, lo, hi) => Math.max(0, Math.min(x, hi) - lo);

/**
 * @param type 'work'|'rest'|'off'|'holiday'
 * @param worked 實際工時（分鐘）
 * @returns 分鐘數：
 *   regular 正常工時（工作日 8 小時內）
 *   ot1 ×r1（4/3）、ot2 ×r2（5/3）、ot3 ×r3（8/3，只有休息日第 9 小時起）
 *   dbl 例假／國定假日 8 小時內（工資加倍的部分）
 *   over12 超過 12 小時的部分（違法，只拿來警告；錢照算）
 */
export function splitDay(type, worked) {
  const r = { worked: worked || 0, regular: 0, ot1: 0, ot2: 0, ot3: 0, dbl: 0, over12: 0 };
  if (!worked || worked <= 0 || type === 'none') return r;
  switch (type) {
    case 'work':
      // 平日：8 小時內正常；延長前 2 小時 ×4/3，再 2 小時 ×5/3
      r.regular = Math.min(worked, REG_DAY_MIN);
      r.ot1 = seg(worked, REG_DAY_MIN, REG_DAY_MIN + 120);
      r.ot2 = Math.max(0, worked - REG_DAY_MIN - 120);
      break;
    case 'rest':
      // 休息日：前 2 小時 ×4/3、第 3–8 小時 ×5/3、第 9 小時起 ×8/3
      r.ot1 = seg(worked, 0, 120);
      r.ot2 = seg(worked, 120, REG_DAY_MIN);
      r.ot3 = Math.max(0, worked - REG_DAY_MIN);
      break;
    case 'holiday':
    case 'off':
      // 國定假日／例假：8 小時內工資加倍；超過 8 小時照平日延長工時倍率
      r.dbl = Math.min(worked, REG_DAY_MIN);
      r.ot1 = seg(worked, REG_DAY_MIN, REG_DAY_MIN + 120);
      r.ot2 = Math.max(0, worked - REG_DAY_MIN - 120);
      break;
    default:
      break;
  }
  r.over12 = Math.max(0, worked - MAX_DAY_MIN);
  return r;
}
