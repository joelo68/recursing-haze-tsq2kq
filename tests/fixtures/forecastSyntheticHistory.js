// Fabricated values exclusively for automated tests.
const metric = () => Object.fromEntries(['effective','shadowV1','currentPace'].map((key,index)=>[key,{eligible:true,actualWeight:100,errorWeight:(index+1)*5,absErrorWeight:(index+1)*5}]));
export function syntheticHistoryMonth(yearMonth) {
  const checkpoints=Object.fromEntries([5,7,10,15,20,25].map(day=>{const suffix=String(day).padStart(2,'0');return [`day${suffix}`,{cutoffDay:day,cutoffDate:`${yearMonth}-${suffix}`,phaseApplied:{cash:true,accrual:true},cash:metric(),accrual:metric()}]}));
  return {brandId:'cyj',yearMonth,evidenceType:'live_checkpoint',complete:true,comparisonMode:'v2_vs_v1_vs_pace',statisticsVersion:'normalized-wape-components-v1',scoreSemanticVersion:'projection-accuracy-score-v1',scoreRevision:1,inputSignature:'synthetic',checkpoints};
}
export function syntheticHistory(yearMonths) {
  return {schemaVersion:'projection-accuracy-history-v1',comparisonMode:'v2_vs_v1_vs_pace',statisticsVersion:'normalized-wape-components-v1',brandId:'cyj',year:'2026',months:Object.fromEntries(yearMonths.map(month=>[month,syntheticHistoryMonth(month)]))};
}
