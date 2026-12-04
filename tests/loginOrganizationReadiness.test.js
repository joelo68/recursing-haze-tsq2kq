import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveLoginDirectorySummaryStatus as resolve } from '../src/utils/loginOrganizationReadiness.js';

test('account summary cannot make an unavailable organization ready', () => {
  assert.equal(resolve({brandId:'cyj',readyBrandId:'',previous:{brandId:'cyj',status:'error'}}),'error');
  assert.equal(resolve({brandId:'cyj',readyBrandId:'',previous:{brandId:'cyj',status:'loading'}}),'loading');
});
test('a previous brand cannot supply readiness to a new brand', () => {
  assert.equal(resolve({brandId:'anniu',readyBrandId:'cyj',previous:{brandId:'cyj',status:'ready'}}),'loading');
  assert.equal(resolve({brandId:'anniu',readyBrandId:'anniu',previous:{brandId:'anniu',status:'loading'},bootstrapStillRunning:false}),'ready');
  assert.equal(resolve({brandId:'cyj',readyBrandId:'cyj',previous:{brandId:'cyj',status:'refreshing'},bootstrapStillRunning:true}),'refreshing');
});
