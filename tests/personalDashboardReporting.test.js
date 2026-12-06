import test from 'node:test';
import assert from 'node:assert/strict';
import { resolvePersonalDashboardReporting } from '../src/utils/personalDashboardReporting.js';
const base = {role:'therapist', currentUser:{id:'person-a'},brandId:'cyj',yearMonth:'2026-12'};
const result = status => ({...base,personalReportStatus:{sessionKey:'cyj:therapist:person-a',yearMonth:'2026-12',status}});
test('個人已回報、缺報、讀取失敗各自保留狀態',()=>{for(const state of ['complete','incomplete','loading','error']) assert.equal(resolvePersonalDashboardReporting(result(state)),state)});
test('跨帳號、品牌、月份或尚未讀取不沿用其他狀態',()=>{for(const patch of [{currentUser:{id:'person-b'}},{brandId:'anniu'},{yearMonth:'2026-11'},{personalReportStatus:null}])assert.equal(resolvePersonalDashboardReporting({...result('complete'),...patch}),'unavailable')});
test('其他職務不使用個人判定',()=>assert.equal(resolvePersonalDashboardReporting({...result('incomplete'),role:'manager'}),null));
