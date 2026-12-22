// Calendar selection follows a month transition only while displaying the previous current month.
export function calendarPeriod(now = new Date()) {
  return { year: String(now.getFullYear()), month: String(now.getMonth() + 1) };
}
export function shouldFollowCalendar(selected, previous, next) {
  return !!selected && !!previous && !!next && (previous.year !== next.year || previous.month !== next.month) && selected.year === previous.year && selected.month === previous.month;
}
export function calendarYearOptions(startYear = 2024, now = new Date()) {
  const last = Math.max(2027, now.getFullYear() + 1);
  return Array.from({ length: Math.max(0, last - startYear + 1) }, (_, i) => startYear + i);
}
