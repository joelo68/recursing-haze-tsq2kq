import test from 'node:test';
import assert from 'node:assert/strict';
import { clearAppUpdateCaches, updateTargetKey } from '../src/utils/appUpdateCleanup.js';
test('等待本系統 worker 解除後只清理本系統 Workbox 快取', async () => {
  const events = []; let finish; const pending = new Promise(r => { finish = r; });
  const nav = {serviceWorker:{getRegistrations:async()=>[{scope:'https://example.test/app/',unregister:async()=>{events.push('unregister');await pending;events.push('done');return true}},{scope:'https://example.test/other/',unregister:async()=>{throw Error('wrong scope')}}]}};
  const cache = {keys:async()=>{events.push('keys');return ['workbox-precache-v2-https://example.test/app/','workbox-precache-v2-https://example.test/other/','user-data']},delete:async name=>events.push(name)};
  const promise=clearAppUpdateCaches({navigatorRef:nav,cachesRef:cache,origin:'https://example.test',basePath:'/app/'});await new Promise(r=>setTimeout(r,0));assert.deepEqual(events,['unregister']);finish();await promise;assert.deepEqual(events,['unregister','done','keys','workbox-precache-v2-https://example.test/app/']);
});
test('解除失敗不應假裝完成',async()=>{await assert.rejects(clearAppUpdateCaches({navigatorRef:{serviceWorker:{getRegistrations:async()=>[{scope:'https://example.test/app/',unregister:async()=>false}]}},cachesRef:null,origin:'https://example.test',basePath:'/app/'}),/worker_unregister_failed/)});
test('不同更新目標的重試次數應分開',()=>{assert.notEqual(updateTargetKey({version:'3.7.2',entryAsset:'assets/index-a.js',revision:1}),updateTargetKey({version:'3.7.2',entryAsset:'assets/index-b.js',revision:2}))});

test('重複通知不會將同一次更新計為多次重載', async () => {
  const fs = await import('node:fs');
  const source = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const begin = source.indexOf('    const checkAndExecuteUpdate = async (marker) => {');
  const end = source.indexOf('\n\n    const applySystemVersionSnapshot', begin);
  assert(begin > 0 && end > begin);
  const body = source.slice(begin, end);
  const values = new Map(); const sessionStorage = {getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  let finish; const wait = new Promise(resolve=>{finish=resolve}); const redirects=[]; let cleanups=0;
  const check = new Function('sessionStorage','clearAppUpdateCaches','updateTargetKey','window','setIsUpdating','setUpdateFailed','getLoadedEntryAsset','isOlderVersion','fetchPublishedReleaseIdentity','CURRENT_APP_VERSION','updateInFlightRef','pendingUpdateMarkerRef', `${body}\nreturn checkAndExecuteUpdate;`)(sessionStorage,async()=>{cleanups++;await wait},updateTargetKey,{location:{href:'https://example.test/app/',replace:url=>redirects.push(url)}},()=>{},()=>{},()=>'',()=>true,async()=>null,'3.7.1',{current:false},{current:null});
  const marker={version:'3.7.2',entryAsset:'assets/index-test.js',revision:1};const first=check(marker);for(let n=0;n<5;n++) await check(marker);assert.equal(values.get('cyj_update_attempts'),undefined);finish();await first;assert.equal(cleanups,1);assert.equal(values.get('cyj_update_attempts'),'1');assert.equal(redirects.length,1);
});
test('快取 API 卡住會回報失敗而不無限等待',async()=>{await assert.rejects(clearAppUpdateCaches({navigatorRef:{serviceWorker:{getRegistrations:()=>new Promise(()=>{})}},cachesRef:null,origin:'https://example.test',basePath:'/app/',timeoutMs:5}),/update_cleanup_timeout/)});
test('三次導向完成前不顯示失敗，下一次確認仍舊版才停止', async () => {
 const fs=await import('node:fs');const s=fs.readFileSync(new URL('../src/App.jsx',import.meta.url),'utf8');const begin=s.indexOf('    const checkAndExecuteUpdate = async (marker) => {');const end=s.indexOf('\n\n    const applySystemVersionSnapshot',begin);const code=s.slice(begin,end);const data=new Map();const storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};let failed=false,redirects=0;
 const run=()=>new Function('sessionStorage','clearAppUpdateCaches','updateTargetKey','window','setIsUpdating','setUpdateFailed','getLoadedEntryAsset','isOlderVersion','fetchPublishedReleaseIdentity','CURRENT_APP_VERSION','updateInFlightRef','pendingUpdateMarkerRef',`${code}\nreturn checkAndExecuteUpdate;`)(storage,async()=>{},updateTargetKey,{location:{href:'https://example.test/app/',replace:()=>redirects++}},()=>{},v=>{failed=v},()=>'',()=>true,async()=>null,'3.7.1',{current:false},{current:null});
 const marker={version:'3.7.2',entryAsset:'assets/index-test.js',revision:1};for(let n=1;n<=3;n++){await run()(marker);assert.equal(redirects,n);assert.equal(failed,false)}await run()(marker);assert.equal(redirects,3);assert.equal(failed,true);
});
