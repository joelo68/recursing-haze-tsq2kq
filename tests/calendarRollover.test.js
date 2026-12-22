import test from 'node:test';
import assert from 'node:assert/strict';
import {calendarPeriod,calendarYearOptions,shouldFollowCalendar} from '../src/utils/calendarRollover.js';

test('month changes across the year and follows only the previously current period',()=>{
 const before=calendarPeriod(new Date(2026,11,31,23,59));const after=calendarPeriod(new Date(2027,0,1,0,1));
 assert.deepEqual(before,{year:'2026',month:'12'});assert.deepEqual(after,{year:'2027',month:'1'});
 assert.equal(shouldFollowCalendar(before,before,after),true);
 assert.equal(shouldFollowCalendar({year:'2025',month:'12'},before,after),false);
 assert.equal(shouldFollowCalendar({year:'2026',month:'11'},before,after),false);
 assert.equal(shouldFollowCalendar(before,before,before),false);
});
test('year selectors include upcoming year and do not expire in 2028',()=>{
 assert.ok(calendarYearOptions(2024,new Date(2026,11,1)).includes(2027));
 assert.ok(calendarYearOptions(2024,new Date(2027,0,1)).includes(2028));
 assert.ok(calendarYearOptions(2024,new Date(2028,0,1)).includes(2029));
 assert.equal(calendarYearOptions(2024,new Date(2026,11,1))[0],2024);
});
