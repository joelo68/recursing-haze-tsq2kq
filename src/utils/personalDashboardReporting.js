export function resolvePersonalDashboardReporting({ role, currentUser, brandId, yearMonth, personalReportStatus }) {
  if (role !== 'therapist') return null;
  const sessionKey = `${brandId}:${role}:${currentUser?.id || currentUser?.accountId || ''}`;
  if (!currentUser || personalReportStatus?.sessionKey !== sessionKey || personalReportStatus?.yearMonth !== yearMonth) return 'unavailable';
  return ['loading', 'complete', 'incomplete', 'error'].includes(personalReportStatus?.status) ? personalReportStatus.status : 'unavailable';
}
