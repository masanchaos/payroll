// 暫定（待官方核對後覆蓋）
export default {
  minWage: { monthly: 30900, hourly: 205 },
  labor: { ordinaryRate: 0.12, employmentRate: 0.01, employeeShare: 0.2, grades: [30900, 31800, 33300, 34800, 36300, 38200, 40100, 42000, 43900, 45800], partTimeGrades: [11100, 12540] },
  health: { rate: 0.0517, employeeShare: 0.3, grades: [30900, 31800, 33300, 34800, 36300, 38200, 40100, 42000, 43900, 45800] },
  pension: { grades: [1500, 3000, 30900, 31800, 33300, 34800, 36300] },
  nhiSuppRate: 0.0211,
  holidays: [{ date: '2027-01-01', name: '開國紀念日' }],
  notes: ['暫定數字'],
  sources: [],
};
