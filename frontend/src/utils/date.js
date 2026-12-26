export function getTodayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function getCurrentMonthIST() {
  return getTodayIST().slice(0, 7);
}
