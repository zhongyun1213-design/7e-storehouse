// Blackboard's private iCal feed stays in a Worker secret, never in browser storage.
const DAY = 86400000;
const HKT = 8 * 3600000;

function unescapeText(value = '') {
  return value.replace(/\\([nN,;\\])/g, (_, c) => /n/i.test(c) ? '\n' : c);
}

function readEvents(text) {
  const lines = String(text).replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  if (!lines.some(line => line.trim() === 'BEGIN:VCALENDAR') ||
      !lines.some(line => line.trim() === 'END:VCALENDAR')) {
    throw new Error('Blackboard 返回的不是完整日历，请重新获取外部日历链接（不能使用登录页地址）');
  }
  const events = [];
  let event = null;
  let nested = 0;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { event = {}; nested = 0; continue; }
    if (line === 'END:VEVENT') { if (event) events.push(event); event = null; continue; }
    if (!event) continue;
    if (line.startsWith('BEGIN:')) { nested++; continue; }
    if (line.startsWith('END:')) { nested--; continue; }
    if (nested) continue; // VALARM has its own DTSTART / DESCRIPTION.
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const [name, ...params] = line.slice(0, colon).split(';');
    event[name.toUpperCase()] = { value: line.slice(colon + 1).trim(), params: params.join(';') };
  }
  if (event) throw new Error('Blackboard 日历不完整，请稍后重试');
  return events;
}

function partsAt(timestamp, zone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
  }).formatToParts(timestamp);
  const p = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
}

function deadline(property) {
  if (!property) return null;
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z|[+-]\d{2}:?\d{2})?)?$/.exec(property.value);
  if (!m) return null;
  const [, y, mo, d, h = '00', mi = '00', s = '00', suffix] = m;
  const wall = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s);
  const check = new Date(wall);
  if (check.getUTCFullYear() !== +y || check.getUTCMonth() !== +mo - 1 || check.getUTCDate() !== +d || +h > 23 || +mi > 59 || +s > 59) return null;
  if (!m[4]) return { date: `${y}-${mo}-${d}`, time: '', timestamp: wall - HKT };
  let timestamp = wall;
  if (suffix && suffix !== 'Z') {
    const digits = suffix.slice(1).replace(':', '');
    if (+digits.slice(0, 2) > 23 || +digits.slice(2) > 59) return null;
    timestamp -= (suffix[0] === '-' ? -1 : 1) * (+digits.slice(0, 2) * 60 + +digits.slice(2)) * 60000;
  } else if (!suffix) {
    const zone = /(?:^|;)TZID="?([^";]+)"?/.exec(property.params)?.[1] || 'Asia/Hong_Kong';
    try {
      for (let i = 0; i < 4; i++) timestamp += wall - partsAt(timestamp, zone);
      if (partsAt(timestamp, zone) !== wall) return null;
    } catch { return null; } // Unknown/custom TZIDs must not silently shift a deadline.
  }
  const local = new Date(timestamp + HKT).toISOString();
  return { timestamp, date: local.slice(0, 10), time: local.slice(11, 16) };
}

export function blackboardItemsFromIcs(text, now = Date.now()) {
  const items = new Map();
  const warnings = { invalid: 0, recurring: 0, cancelled: 0, old: 0 };
  for (const event of readEvents(text)) {
    if (event.STATUS?.value === 'CANCELLED') { warnings.cancelled++; continue; }
    // Don't invent a single deadline for a repeating event or its exceptions.
    if (event.RRULE || event.RDATE || event['RECURRENCE-ID']) { warnings.recurring++; continue; }
    const uid = unescapeText(event.UID?.value);
    const title = unescapeText(event.SUMMARY?.value);
    const due = deadline(event.DUE || event.DTSTART);
    if (!uid || uid.length > 1024 || !title || !due) { warnings.invalid++; continue; }
    if (due.timestamp < now - 7 * DAY) { warnings.old++; continue; }
    const id = `bb-${encodeURIComponent(uid)}`;
    items.set(id, {
      id, blackboardUid: uid, title: title.slice(0, 80), date: due.date, time: due.time,
      category: 'study', lead: 30, done: false,
      note: ['来自 Blackboard 日历', unescapeText(event.DESCRIPTION?.value)].filter(Boolean).join('\n').slice(0, 300),
      createdAt: now, updatedAt: now
    });
  }
  return { items: [...items.values()], warnings };
}

export function mergeBlackboardItems(state, incoming, now = Date.now()) {
  const items = Array.isArray(state.items) ? state.items : [];
  const tombstones = state.tombstones?.items || {};
  const byId = new Map(items.map(item => [item.id, item]));
  const byUid = new Map(items.filter(item => item.blackboardUid).map(item => [item.blackboardUid, item]));
  const result = { created: 0, updated: 0, skipped: 0, total: incoming.length };
  for (const fresh of incoming) {
    const existing = byId.get(fresh.id) || byUid.get(fresh.blackboardUid);
    // A regenerated feed has a new fetched timestamp; a deletion must still win.
    if (Object.hasOwn(tombstones, fresh.id) || (existing && Object.hasOwn(tombstones, existing.id))) {
      result.skipped++; continue;
    }
    if (existing) {
      if (existing.done || (existing.date === fresh.date && (existing.time || '') === fresh.time && existing.blackboardUid === fresh.blackboardUid)) {
        result.skipped++; continue;
      }
      Object.assign(existing, { date: fresh.date, time: fresh.time, blackboardUid: fresh.blackboardUid, updatedAt: now });
      result.updated++;
    } else {
      const item = { ...fresh };
      items.push(item);
      byId.set(item.id, item);
      byUid.set(item.blackboardUid, item);
      result.created++;
    }
  }
  state.items = items;
  return result;
}
