import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {verifyPersonalActivityActor}=require('../functions/deviceApproval');
function env({roles=['director','manager'],mode='enforce',status='new',source='new_device_detected',blocked=false,password='1234',active=true}={}){
 const root='artifacts/default-app-id/public/data';
 const records=new Map([
  [`${root}/global_settings/security_config`,{deviceApprovalMode:mode,deviceApprovalRoles:roles}],
  [`${root}/account_devices/cyj_therapist_person`,{devices:{device:{status,source,trusted:false}}}],
  [`${root}/therapists/person`,{id:'person',name:'Staff',credentialStorageMode:'separated_v1',isActive:active}],
  [`${root}/therapist_credentials/person`,{schemaVersion:'therapist-credential-v1',brandId:'cyj',therapistId:'person',password:'1234'}],
 ]);
 if(blocked) records.set(`${root}/global_blocked_devices/therapist_person_device`,{active:true,status:'blocked'});
 const ref=path=>({get:async()=>({exists:records.has(path),data:()=>records.get(path)}),doc:id=>ref(`${path}/${id}`)});
 const db={doc:ref,collection:ref};
 return ()=>verifyPersonalActivityActor({db,brandId:'cyj',actor:{roleId:'therapist',accountId:'person',deviceId:'device',credentialPassword:password},allowedRoles:['director','manager','store','therapist']});
}
test('excluded therapist with legacy new device can report',async()=>assert.equal((await env()()).ok,true));
test('excluded therapist with reverify status may report without clearing the status',async()=>{
 for(const mode of ['off','monitor','enforce']) assert.equal((await env({mode,status:'reverify_required',source:'manual_reverify_required'})()).ok,true);
});
test('enrolled role, other risk states, blocked device and bad credential are denied',async()=>{
 for(const opt of [{roles:['therapist']},{status:'blocked'},{status:'suspicious'},{status:'reverify_required',source:'manual_blocked'},{status:'reverify_required',source:'manual_suspicious'},{status:'reverify_required',source:'manual_reverify_required',roles:['therapist']},{status:'reverify_required',source:'manual_reverify_required',blocked:true},{status:'reverify_required',source:'manual_reverify_required',password:'bad'},{source:'manual_observing'},{blocked:true},{password:'bad'},{active:false}]) assert.equal((await env(opt)()).ok,false,JSON.stringify(opt));
});
