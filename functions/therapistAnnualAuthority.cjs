'use strict';
const { annualPageAllowed, authorizedPeople } = require('./therapistAnnualScope.cjs');
const { readAnnualWithFallback } = require('./therapistAnnualSummaryGate.cjs');
const { buildRanking } = require('./therapistRanking.cjs');
const { normalizeDelegationStoreCore, normalizeComparableDelegation, normalizeStoreAccounts, resolveDelegationStores } = require('./managementDelegationAuthority');

// Missing legacy dates are accepted; archived status always takes precedence.
function isCurrentlyActiveTherapist(profile, today) {
  if (!profile || profile.isResigned === true || profile.resigned === true || profile.isActive === false || profile.isDeleted === true || ['resigned', 'archived', 'deleted', '離職', '封存'].includes(String(profile.status || '').trim().toLowerCase())) return false;
  const date = value => {
    const raw = String(value || '').trim();
    const parts = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(raw);
    if (!parts) return raw;
    const y=Number(parts[1]), m=Number(parts[2]), d=Number(parts[3]);
    const parsed=new Date(Date.UTC(y,m-1,d));
    return parsed.getUTCFullYear()===y && parsed.getUTCMonth()===m-1 && parsed.getUTCDate()===d
      ? `${parts[1]}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}` : raw;
  };
  const start = date(profile.onboardDate || profile.startDate);
  const end = date(profile.resignDate || profile.inactiveDate || profile.offboardDate);
  return (!start || start <= today) && (!end || end > today);
}

function createTherapistAnnualHandler({ db, admin, requireAuth, validateClaims, verifyTrusted, verifyTherapist, brandSetting, brandCollection, annualSummaryReader, annualMonthlyReader, now = () => new Date() }) {
  return async (req, res) => {
    if (req.method !== 'POST') return res.status(405).json({ ok:false, code:'method_not_allowed' });
    try {
      const body = req.body || {};
      if (Object.keys(body).some(k => !['brandId','year','actor','ranking'].includes(k)) || !/^\d{4}$/.test(String(body.year))) throw new Error('invalid_request');
      if (body.ranking !== undefined && (!body.ranking || typeof body.ranking !== 'object' || Array.isArray(body.ranking) || Object.keys(body.ranking).some(k=>!['startMonth','endMonth'].includes(k)))) throw new Error('invalid_request');
      if (body.ranking !== undefined && (!Number.isInteger(body.ranking.startMonth) || !Number.isInteger(body.ranking.endMonth) || body.ranking.startMonth < 1 || body.ranking.endMonth > 12 || body.ranking.startMonth > body.ranking.endMonth)) throw new Error('invalid_period');
      const auth = await requireAuth(req, admin);
      const identity = auth?.decoded || {};
      const { brandId, roleId, accountId } = identity;
      const claims = validateClaims(auth, { brandId, roleId, accountId });
      if (!auth?.ok || !['cyj','anniu','yibo'].includes(brandId) || brandId !== body.brandId || !['director','trainer','manager','store','therapist'].includes(roleId) || !accountId || identity.drcyjIdentity !== true || !claims?.ok || claims.mode !== 'application_identity') throw new Error('identity_invalid');
      const verified = await (roleId === 'therapist' ? verifyTherapist : verifyTrusted)({ db, brandId, actor: { roleId, accountId, deviceId: body.actor?.deviceId, credentialPassword: body.actor?.credentialPassword }, allowedRoles:[roleId] });
      if (!verified?.ok || verified.actorRole !== roleId || verified.actorAccountId !== accountId) throw new Error('identity_invalid');
      const permSnap = await brandSetting(db,brandId,'permissions').get();
      const permissions = permSnap.exists ? permSnap.data() : {};
      const directorLevel = verified.credential?.isMasterCredential ? 'super_admin' : verified.credential?.directorLevel;
      if (!annualPageAllowed({ roleId, directorLevel, permissions })) throw new Error('annual_permission_denied');
      const today = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(now());
      let allowedTherapistIds = roleId === 'therapist' ? new Set([accountId]) : null;
      let profiles = [];
      if (['manager','store'].includes(roleId)) {
        const [org, accounts, delegationSnap, therapistSnap] = await Promise.all([
          brandSetting(db,brandId,'org_structure').get(), brandSetting(db,brandId,'store_account_data').get(),
          brandCollection(db,brandId,'management_delegations').where('status','in',['active','scheduled']).get(),
          brandCollection(db,brandId,'therapists').get(),
        ]);
        if (!org.exists || !accounts.exists) throw new Error('scope_unavailable');
        profiles = therapistSnap.docs.map(d=>({...d.data(),id:d.id}));
        allowedTherapistIds = authorizedPeople({ roleId, accountId, actorName: verified.actorName, directorLevel, permissions, managers:org.data()?.managers, storeAccounts:normalizeStoreAccounts(accounts.data()), delegations:delegationSnap.docs.map(d=>normalizeComparableDelegation(d.data(),d.id)), therapists:profiles, today, normalizeStore:normalizeDelegationStoreCore, resolveDelegationStores });
      }
      if (['director','trainer'].includes(roleId)) {
        const snap=await brandCollection(db,brandId,'therapists').get();
        profiles=snap.docs.map(d=>({...d.data(),id:d.id}));
      }
      if (roleId === 'therapist') {
        if (body.ranking !== undefined) {
          const snap = await brandCollection(db,brandId,'therapists').get();
          profiles = snap.docs.map(d=>({...d.data(),id:d.id}));
        } else profiles=[{id:accountId,name:verified.actorName || ''}];
      }
      const activeIds = new Set(profiles.filter(p => isCurrentlyActiveTherapist(p, today)).map(p => String(p.id)));

      if (body.ranking !== undefined) {
        if (typeof annualMonthlyReader !== 'function') throw new Error('ranking_unavailable');
        const allRows = await annualMonthlyReader({db,brandId,year:String(body.year),roleId:'director',accountId,allowedTherapistIds:null});
        const ranking = buildRanking({rows:allRows.filter(row=>activeIds.has(String(row.therapistId))),startMonth:body.ranking.startMonth,endMonth:body.ranking.endMonth,roleId,accountId,allowedTherapistIds});
        if (ranking.entries) ranking.entries = ranking.entries.map(entry=>{
          const profile=profiles.find(p=>String(p.id)===entry.therapistId);
          return {...entry,store:String(profile?.store || profile?.storeName || profile?.primaryStore || '')};
        });
        return res.status(200).json({ok:true,brandId,year:String(body.year),startMonth:body.ranking.startMonth,endMonth:body.ranking.endMonth,ranking});
      }
      const start = `${body.year}-01-01`, end = `${body.year}-12-31`;
      const reports = brandCollection(db,brandId,'therapist_daily_reports');
      // The personal lookup uses the existing single-field index. The annual
      // aggregator below filters the year after the server has scoped the person.
      const query = roleId === 'therapist'
        ? reports.where('therapistId','==',accountId)
        : reports.where('date','>=',start).where('date','<=',end);
      const loadReports = async () => {
        const snapshot = await query.limit(20001).get();
        if (snapshot.docs.length > 20000) throw new Error('annual_data_too_large');
        return snapshot.docs.map(d=>d.data());
      };
      let bundle = null;
      // A reader is deliberately not enabled until the source revision is
      // atomically tied to all report writers and historic coverage is proven.
      if (typeof annualSummaryReader === 'function') {
        try { bundle = await annualSummaryReader({db, brandId, year:String(body.year)}); } catch (_) { bundle = null; }
      }
      const result = typeof annualMonthlyReader === 'function'
        ? {rows:await annualMonthlyReader({db,brandId,year:String(body.year),roleId,accountId,allowedTherapistIds})}
        : await readAnnualWithFallback({year:body.year, roleId, accountId, allowedTherapistIds, loadReports, summaries:bundle?.summaries, manifest:bundle?.manifest, sourceRevision:bundle?.sourceRevision, trackingEnforced:bundle?.trackingEnforced});
      const rows = result.rows.filter(row => activeIds.has(String(row.therapistId)));
      if (Array.isArray(result.rows.monthStatuses)) rows.monthStatuses = result.rows.monthStatuses;
      const candidates = new Map(rows.map(row=>[row.therapistId,{id:row.therapistId,name:row.therapistName}]));
      profiles.filter(p=>p.id && activeIds.has(String(p.id)) && (allowedTherapistIds === null || allowedTherapistIds.has(String(p.id)))).forEach(p=>{if(!candidates.has(String(p.id))) candidates.set(String(p.id),{id:String(p.id),name:String(p.name||'')});});
      if(candidates.size>500) throw new Error('annual_scope_too_large');
      const people=[...candidates.values()];
      const targets = await Promise.all(people.map(person => brandCollection(db,brandId,'therapist_targets').doc(`${person.id}_${body.year}`).get()));
      people.forEach((person,index) => {
        const monthly = targets[index].exists ? targets[index].data()?.monthlyTargets || {} : {};
        let row=rows.find(item=>item.therapistId===person.id);
        if(!row && Object.values(monthly).some(value=>value!==null && value!==undefined && value!=='')) {
          row={therapistId:person.id,therapistName:person.name,months:Array.from({length:12},(_,i)=>({month:i+1,revenue:0,reportCount:0})),totalRevenue:0};
          rows.push(row);
        }
        if(!row) return;
        row.months = row.months.map(month => {
          const raw = monthly[String(month.month)];
          const target = raw === undefined || raw === null || raw === '' ? null : Number(raw);
          if (target !== null && (!Number.isFinite(target) || target < 0)) throw new Error('invalid_target');
          return { ...month, target };
        });
      });
      return res.status(200).json({ok:true,brandId,year:String(body.year),rows,monthStatuses:Array.isArray(rows.monthStatuses)?rows.monthStatuses:null});
    } catch (error) {
      const code = String(error?.message || 'annual_read_failed');
      return res.status(['identity_invalid','annual_permission_denied','scope_unavailable'].includes(code)?403:400).json({ok:false,code});
    }
  };
}
module.exports = { createTherapistAnnualHandler, isCurrentlyActiveTherapist };
