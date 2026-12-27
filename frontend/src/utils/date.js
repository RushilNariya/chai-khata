export function getTodayIST() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

export function getCurrentMonthIST() {
  return getTodayIST().slice(0, 7);
}

export function formatTimeIST(iso) {
  if (!iso) return '';
  try {
    const normalized = String(iso).includes('T')
      ? String(iso)
      : `${String(iso).replace(' ', 'T')}Z`;
    const dt = new Date(normalized);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return '';
  }
}
