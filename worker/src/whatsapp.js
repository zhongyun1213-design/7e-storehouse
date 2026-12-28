// Single-user receiver: only the paired Windows helper has the write capability.
// Keep the inbox in a separate file so importing cannot overwrite the personal plan.
const file = 'polyu-whatsapp.json';

export async function receiveNotices(request, env, send = fetch) {
  const reply = (status, ok=false) => Response.json({ok}, {status, headers:{'cache-control':'no-store'}});
  const auth = request.headers.get('Authorization') || '';
  if (!env.WA_INGEST || auth !== 'Bearer ' + env.WA_INGEST) return reply(403);
  if (Number(request.headers.get('content-length')) > 32768) return reply(413);
  let rows;
  try { rows = await request.json(); } catch { return reply(400); }
  if (!Array.isArray(rows) || rows.length > 12) return reply(400);
  const batch = [];
  for (const r of rows) {
    if (!r || !/^[a-f0-9]{32}$/.test(r.id) || typeof r.title !== 'string' || !r.title.trim()) return reply(400);
    if (batch.some(x=>x.id===r.id)) continue;
    batch.push({id:r.id, title:r.title.slice(0,80), reason:String(r.reason||'').slice(0,100),
      date:/^\d{4}-\d\d-\d\d$/.test(r.date)?r.date:'',time:/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)?r.time:'',
      at:Date.now()});
  }
  const url = 'https://api.github.com/gists/' + env.GH_GIST;
  const headers = {Authorization:'Bearer '+env.GH_TOKEN, 'User-Agent':'polyu-memo-push', 'Content-Type':'application/json'};
  try {
    const res = await send(url, {headers,cache:'no-store'});
    if (!res.ok) return reply(502);
    const gist = await res.json();
    if (gist.public !== false || !gist.files?.['polyu-memo.json'] || gist.files[file]?.truncated) return reply(409);
    const current = JSON.parse(gist.files[file]?.content || '[]');
    const fresh = batch.filter(r=>!current.some(x=>x.id===r.id));
    if (!fresh.length) return reply(200,true);
    const content = JSON.stringify([...fresh,...current].filter(x=>Date.now()-x.at<30*86400000).slice(0,300));
    const saved = await send(url, {method:'PATCH',headers,body:JSON.stringify({files:{[file]:{content}}})});
    return saved.ok?reply(200,true):reply(502);
  } catch { return reply(502); }
}
