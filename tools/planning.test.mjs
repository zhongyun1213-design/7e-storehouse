import test from 'node:test';
import assert from 'node:assert/strict';
import { notices, week } from '../planning.js';
import { mergeStates } from '../sync-core.js';

const now = new Date(2026,11,29,18,10);
const scan = (s, order) => notices(s,order,now);
const task = (id, time, minutes, fixed=false) => ({id,time,minutes,fixed,date:'2026-12-29'});

test('WhatsApp: dates are relative to sender timestamp, not import day',()=>{
  const rows=scan('[31/12/2026, 18:20:45] Alice: AF2111 明晚9点提交\n[31/12/2026, 18:21:00] B: hello');
  assert.equal(rows.length,1);
  assert.deepEqual([rows[0].date,rows[0].time],['2027-01-01','21:00']);
  assert.ok(!rows[0].title.includes('Alice'));
  assert.equal(scan('12/31/26, 9:15 PM - Bob: quiz tomorrow at 6pm','mdy')[0].date,'2027-01-01');
});

test('Dates, Hong Kong day first, US, English and rollover',()=>{
  assert.equal(scan('考试 2026年12月31日')[0].date,'2026-12-31');
  assert.equal(scan('due 04/01/27')[0].date,'2027-01-04');
  assert.equal(scan('due 04/01/27','mdy')[0].date,'2027-04-01');
  assert.equal(scan('Due Jan 4 at 11:59 PM')[0].date,'2027-01-04');
  assert.equal(scan('Due 4 Jan 2027 11:59 PM')[0].time,'23:59');
  assert.equal(scan('下周一交作业')[0].date,'2027-01-04');
  assert.equal(scan('31/02/27 quiz')[0].date,'');
  assert.equal(scan('明天提交\n明天提交').length,1);
  assert.equal(scan('报名')[0].date,'');
});

test('Priority, no past slots, no overlap, explicit shortfall',()=>{
  const [d]=week([task('later','22:00',140),task('earlier','19:00',60),task('live','19:00',60,true)],{},now);
  assert.deepEqual(d.blocks.map(b=>[b.id,b.start,b.end]),[['earlier',1090,1140],['live',1140,1200],['later',1200,1320]]);
  assert.equal(d.missing,30);
  assert.ok(d.risk);
});

test('Overlaps, closed hours, completed and out-of-range tasks',()=>{
  const days=week([task('a','19:00',90,true),task('b','19:30',60,true),task('c','22:00',30),
    {...task('done','22:00',180),done:true},{...task('late','22:00',90),date:'2027-01-05'}],{2:['00:00','00:00']},now);
  assert.equal(days.length,7);
  assert.equal(days[0].blocks.length,2);
  assert.ok(days[0].blocks.every(b=>b.conflict));
  assert.equal(days[0].missing,30);
  assert.ok(days.slice(1).every(d=>!d.blocks.length));
});

test('Saved blocks survive the existing device merge; deletions still win',()=>{
  const item={...task('wa-test','21:00',60),updatedAt:100,slots:[{date:'2026-12-29',start:1100,end:1160}]};
  assert.deepEqual(mergeStates({}, {items:[item]}).items,[item]);
  assert.equal(mergeStates({tombstones:{items:{'wa-test':101}}},{items:[item]},102).items.length,0);
});
