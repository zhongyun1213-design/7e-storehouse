import test from 'node:test';
import assert from 'node:assert/strict';
import { blackboardItemsFromIcs, mergeBlackboardItems } from '../worker/src/blackboard.js';
import worker, { syncBlackboard, maybeSyncBlackboard } from '../worker/src/index.js';
import { mergeCollection } from '../sync-core.js';

const now = Date.parse('2026-12-01T23:00:00Z'); // 07:00 HKT
const feed = (...events) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\n${events.map(e => `BEGIN:VEVENT\r\n${e}\r\nEND:VEVENT`).join('\r\n')}\r\nEND:VCALENDAR`;
const event = (extra = '') => `UID:assignment-1\r\nSUMMARY:COMP2021 Assignment\r\nDTSTART:20261210T160000Z\r\n${extra}`;
const parse = (text) => blackboardItemsFromIcs(text, now);

test('UTC crosses midnight in Hong Kong; escaped and folded text and nested alarms', () => {
  const { items } = parse(feed(event('DESCRIPTION:line one\\nline two\\, yes\r\nSUMMARY:Assignment long\r\n title\\; done\r\nBEGIN:VALARM\r\nDESCRIPTION:alarm\r\nEND:VALARM')));
  assert.equal(items[0].date, '2026-12-11');
  assert.equal(items[0].time, '00:00');
  assert.equal(items[0].title, 'Assignment longtitle; done');
  assert.match(items[0].note, /line one\nline two, yes/);
});

test('all day, Hong Kong, explicit offset and America New York convert correctly', () => {
  for (const [value, time, date = '2026-12-10'] of [
    [';VALUE=DATE:20261210', ''], [';TZID=Asia/Hong_Kong:20261210T140000', '14:00'],
    [':20261210T140000+0800', '14:00'], [';TZID="America/New_York":20261210T140000', '03:00', '2026-12-11'],
    [':20261210T140000', '14:00']
  ]) {
    const item = parse(feed(`UID:a\r\nSUMMARY:a\r\nDTSTART${value}`)).items[0];
    assert.equal(item.time, time); assert.equal(item.date, date);
  }
});

test('login HTML is an error; malformed dates, unsupported zone, recurring and cancelled counted', () => {
  assert.throws(() => parse('<html>Sign in</html>'), /日历/);
  assert.throws(() => parse('BEGIN:VCALENDAR\nBEGIN:VEVENT\nEND:VCALENDAR'), /不完整/);
  const result = parse(feed(
    event('STATUS:CANCELLED'), event('RRULE:FREQ=WEEKLY'),
    event('DTSTART;TZID=Unknown/Zone:20261210T140000'),
    event('DTSTART:20260230T140000Z'), event('DTSTART:20250101T000000Z')
  ));
  assert.equal(result.items.length, 0);
  assert.deepEqual(result.warnings, { invalid: 2, recurring: 1, cancelled: 1, old: 1 });
});

test('repeat import is idempotent and independent of Canvas; preserves edits and clears removed time', () => {
  const incoming = parse(feed(event(), event())).items;
  assert.equal(incoming.length, 1);
  const state = { items: [{ id: 'cv-assignment-1', title: incoming[0].title, canvasUid: 'assignment-1' }] };
  assert.equal(mergeBlackboardItems(state, incoming, now).created, 1);
  assert.equal(mergeBlackboardItems(state, incoming, now + 100).created, 0);
  state.items[1].title = 'my title'; state.items[1].note = 'my note'; state.items[1].lead = 60;
  const changed = [{ ...incoming[0], date: '2026-12-15', time: '' }];
  assert.equal(mergeBlackboardItems(state, changed, now + 200).updated, 1);
  assert.equal(state.items[1].title, 'my title'); assert.equal(state.items[1].note, 'my note');
  assert.equal(state.items[1].lead, 60); assert.equal(state.items[1].time, '');
});

test('completed and deleted items stay that way after a fresh parse days later', () => {
  const incoming = parse(feed(event())).items;
  const state = { items: [{ ...incoming[0], done: true }] };
  assert.equal(mergeBlackboardItems(state, [{ ...incoming[0], date: '2026-12-20' }], now + 1).updated, 0);
  assert.equal(state.items[0].done, true);
  const removed = { items: [], tombstones: { items: { [incoming[0].id]: now } } };
  const later = blackboardItemsFromIcs(feed(event()), now + 86400000).items;
  assert.equal(mergeBlackboardItems(removed, later, now + 86400000).created, 0);
});

test('device sync retains Blackboard deletion markers older than 90 days', () => {
  const deleted = now - 120 * 86400000;
  assert.equal(mergeCollection([], [], { 'bb-course-1': deleted }, {}, now).tombstones['bb-course-1'], deleted);
});

function mockNetwork(t, text = feed(event())) {
  let state = { items: [], memos: [{ id: 'memo', title: 'keep' }], tombstones: { items: {} } };
  let writes = 0;
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    requests.push(String(url));
    if (String(url).startsWith('https://learn.polyu.edu.hk/')) return new Response(text);
    assert.equal(String(url), 'https://api.github.com/gists/test-gist');
    if (options.method === 'PATCH') {
      writes++; state = JSON.parse(JSON.parse(options.body).files['polyu-memo.json'].content);
      return new Response('{}');
    }
    return Response.json({ files: { 'polyu-memo.json': { content: JSON.stringify(state) } } });
  });
  return { state: () => state, writes: () => writes, requests };
}
const env = { BLACKBOARD_ICS_URL: 'https://learn.polyu.edu.hk/webapps/calendar/test.ics', GH_GIST: 'test-gist', GH_TOKEN: 'fake' };

test('Worker persists one import, no-op on repeat, keeps other data', async t => {
  const mock = mockNetwork(t);
  assert.equal((await syncBlackboard(env, now)).created, 1);
  assert.equal((await syncBlackboard(env, now)).created, 0);
  assert.equal(mock.writes(), 1); assert.equal(mock.state().memos.length, 1);
});

test('missing feed and invalid feed do not touch Gist', async t => {
  const mock = mockNetwork(t, '<html>login</html>');
  assert.equal((await syncBlackboard({})).reason, 'no-feed');
  await assert.rejects(syncBlackboard(env, now), /日历/);
  await assert.rejects(syncBlackboard({ ...env, BLACKBOARD_ICS_URL: 'http://localhost/feed' }, now), /HTTPS/);
  assert.equal(mock.writes(), 0); assert.equal(mock.requests.length, 1);
});

test('manual route reports missing configuration', async () => {
  const response = await worker.fetch(new Request('https://worker.test/blackboard', { method: 'POST' }), {});
  assert.deepEqual(await response.json(), { ok: false, reason: 'no-feed' });
});

test('Hong Kong 07:00 cron is once per successful day, separate from Canvas marker', async t => {
  const mock = mockNetwork(t);
  const markers = new Map([['canvas:2026-12-02', 'done']]);
  const configured = { ...env, SENT: { get: async k => markers.get(k), put: async (k, v) => markers.set(k, v) } };
  await maybeSyncBlackboard(configured, now - 3600000);
  assert.equal(mock.requests.length, 0);
  await maybeSyncBlackboard(configured, now); await maybeSyncBlackboard(configured, now + 60000);
  assert.equal(mock.writes(), 1); assert.ok(markers.has('blackboard:2026-12-02'));
});
