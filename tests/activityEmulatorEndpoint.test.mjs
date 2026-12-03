import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('explicit local emulator mode takes priority over 5173 development proxies',async()=>{
 const source=await readFile(new URL('../src/App.jsx',import.meta.url),'utf8');
 for(const name of ['ACTIVITY_PLAN_ENDPOINT','ACTIVITY_QUANTITY_ENDPOINT','ACTIVITY_PERFORMANCE_ENDPOINT','ACTIVITY_PERSONAL_ENDPOINT']){
  const fragment=source.slice(source.indexOf(`const ${name}`),source.indexOf(';',source.indexOf(`const ${name}`)));
  assert.match(fragment,/!isLocalEmulatorMode/);
  assert.match(fragment,/resolveFunctionsEndpoint/);
 }
});
