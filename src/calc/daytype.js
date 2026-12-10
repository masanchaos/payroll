// 每天是哪種日子：工作日／休息日／例假／國定假日／未在職
import { dow } from './time.js';

export function employedOn(emp, date) {
  if (emp.hireDate && date < emp.hireDate) return false;
  if (emp.leaveDate && date > emp.leaveDate) return false;
  return true;
}

/**
 * @param emp 員工（offDow＝例假的星期、restDow＝休息日的星期）
 * @param date 'YYYY-MM-DD'
 * @param holidays Map<date, name>
 * @param override 這天手動指定的日別（'work'|'rest'|'off'|'holiday'），沒有就自動判定
 *
 * 國定假日剛好落在例假或休息日：仍算例假／休息日，畫面會提示「應另給補假」，
 * 補假那天請手動把日別改成國定假日。
 */
export function dayType(emp, date, holidays, override) {
  if (!employedOn(emp, date)) return 'none';
  if (override) return override;
  const d = dow(date);
  if (d === Number(emp.offDow)) return 'off';
  if (d === Number(emp.restDow)) return 'rest';
  if (holidays && holidays.has(date)) return 'holiday';
  return 'work';
}

/** 國定假日落在例假／休息日（且沒有手動改日別）→ 回傳假日名稱，否則 null */
export function holidayOverlap(emp, date, holidays, override) {
  if (override || !holidays || !holidays.has(date)) return null;
  if (!employedOn(emp, date)) return null;
  const d = dow(date);
  if (d === Number(emp.offDow) || d === Number(emp.restDow)) return holidays.get(date);
  return null;
}
