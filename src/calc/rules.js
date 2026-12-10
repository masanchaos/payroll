// 勞基法相關常數（法定規則，不放費率；費率在 src/rates/）

export const DAY_TYPES = {
  work: '工作日',
  rest: '休息日',
  off: '例假',
  holiday: '國定假日',
  none: '未在職',
};

/**
 * 假別。pay＝這種假給多少比例的工資（1 全薪、0.5 半薪、0 不給）。
 * 月薪：扣薪＝請假時數 × 時薪基準 ×（1 − pay）
 * 時薪：給薪＝請假時數 × 時薪 × pay
 */
export const LEAVE_TYPES = {
  annual: { label: '特休', pay: 1 },
  personal: { label: '事假', pay: 0 },
  sick: { label: '病假', pay: 0.5 },
  menstrual: { label: '生理假', pay: 0.5 },
  family: { label: '家庭照顧假', pay: 0 },
  marriage: { label: '婚假', pay: 1 },
  funeral: { label: '喪假', pay: 1 },
  official: { label: '公假', pay: 1 },
  injury: { label: '公傷病假', pay: 1 },
  prenatal: { label: '產檢假', pay: 1 },
  paternity: { label: '陪產檢及陪產假', pay: 1 },
  absent: { label: '曠職', pay: 0 },
};

/** 加班倍率：法定最低（分數）或業界常用小數 */
export const OT_MULT = {
  fraction: { r1: 4 / 3, r2: 5 / 3, r3: 8 / 3, show: ['4/3', '5/3', '8/3'], label: '法定分數（4/3、5/3、8/3）' },
  decimal: { r1: 1.34, r2: 1.67, r3: 2.67, show: ['1.34', '1.67', '2.67'], label: '常用小數（1.34、1.67、2.67）' },
};

/** 每日正常工時上限（分鐘） */
export const REG_DAY_MIN = 480;
/** 每日總工時上限（含加班，分鐘） */
export const MAX_DAY_MIN = 720;
/** 月薪換算時薪的分母：月薪 ÷ 30 ÷ 8 */
export const MONTH_HOURS = 240;
