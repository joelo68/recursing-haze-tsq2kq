'use strict';

// Inclusive dates; histories must be derived from trusted activity writes.
const validDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
const nextDay = (date, offset) => { const d=new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate()+offset); return d.toISOString().slice(0,10); };
function validateParticipation(periods) {
  if (!Array.isArray(periods) || periods.length === 0) throw new Error('participation_history_missing');
  const byStore = new Map();
  for (const item of periods) {
    if (!item || typeof item.storeId !== 'string' || !item.storeId.trim() || !validDate(item.startDate) || (item.endDate !== null && !validDate(item.endDate)) || (item.endDate && item.startDate > item.endDate)) throw new Error('participation_period_invalid');
    const list=byStore.get(item.storeId)||[];list.push({...item});byStore.set(item.storeId,list);
  }
  for(const list of byStore.values()) {
    list.sort((a,b)=>a.startDate.localeCompare(b.startDate));
    for(let i=1;i<list.length;i++) if(!list[i-1].endDate || list[i].startDate<=list[i-1].endDate) throw new Error('participation_period_overlap');
  }
  return [...byStore.values()].flat();
}
function updateParticipation(periods, { add = [], remove = [], effectiveDate } = {}) {
  if (!validDate(effectiveDate) || !Array.isArray(add) || !Array.isArray(remove) || [...add,...remove].some(x=>typeof x!=='string'||!x.trim()) || new Set(add).size!==add.length || new Set(remove).size!==remove.length || add.some(x=>remove.includes(x))) throw new Error('participation_change_invalid');
  const next=validateParticipation(periods);
  for(const id of remove) {
    const active=next.filter(x=>x.storeId===id && x.startDate<=effectiveDate && (!x.endDate||x.endDate>=effectiveDate));
    if(active.length!==1 || active[0].startDate>=effectiveDate) throw new Error('participation_remove_invalid');
    active[0].endDate=nextDay(effectiveDate,-1);
  }
  for(const id of add) {
    if(next.some(x=>x.storeId===id && (!x.endDate||x.endDate>=effectiveDate))) throw new Error('participation_add_invalid');
    next.push({storeId:id,startDate:effectiveDate,endDate:null});
  }
  return validateParticipation(next);
}
function expectedReportKeys({periods, startDate, endDate, isExpectedForDate}) {
  if (!validDate(startDate)||!validDate(endDate)||startDate>endDate||typeof isExpectedForDate!=='function') throw new Error('participation_basis_invalid');
  const valid=validateParticipation(periods); const keys=[]; let checked=0;
  for(const item of valid) {
    let day=item.startDate>startDate?item.startDate:startDate;
    const last=item.endDate && item.endDate<endDate?item.endDate:endDate;
    while(day<=last){ if(++checked>10000) throw new Error('participation_basis_too_large'); const eligible=isExpectedForDate(item.storeId,day); if(typeof eligible!=='boolean') throw new Error('participation_eligibility_unknown'); if(eligible) keys.push(`${item.storeId}|${day}`); day=nextDay(day,1); }
  }
  return keys.sort();
}
function isParticipating(periods, storeId, date) {
 if(!validDate(date) || typeof storeId!=='string' || !storeId) throw new Error('participation_basis_invalid');
 return validateParticipation(periods).some(p=>p.storeId===storeId && p.startDate<=date && (!p.endDate || date<=p.endDate));
}
module.exports={validDate,validateParticipation,updateParticipation,expectedReportKeys,isParticipating};
