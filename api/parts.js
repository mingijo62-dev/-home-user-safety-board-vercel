import { sql, init, json, handle, HttpError } from './_lib.js';

// DB 저장공간 사용량 (Neon 무료 한도 0.5GB 기준). 15초마다 호출되므로 5분 동안 기억해 둔다.
const DB_LIMIT = 512 * 1024 * 1024;
let usageCache = null;
async function getUsage() {
  if (usageCache && Date.now() - usageCache.t < 5 * 60e3) return usageCache.v;
  const [db] = await sql`select pg_database_size(current_database())::bigint as bytes`;
  const [ph] = await sql`select count(*)::int as n, coalesce(sum(size), 0)::bigint as bytes,
    count(*) filter (where size > 20000)::int as originals from sb_photos`;
  const used = Number(db.bytes), photoBytes = Number(ph.bytes);
  const avgOriginal = ph.originals ? photoBytes / ph.originals : 250 * 1024;
  const v = { dbBytes: used, limitBytes: DB_LIMIT, pct: Math.round(used / DB_LIMIT * 1000) / 10,
    photos: ph.n, photoBytes, photosLeft: Math.max(0, Math.floor((DB_LIMIT - used) / Math.max(avgOriginal, 1))) };
  usageCache = { t: Date.now(), v };
  return v;
}

export const GET = handle(async () => {
  await init();
  const rows = await sql`select key, value from sb_settings where key in ('parts', 'lastBackup')`;
  const get = k => rows.find(r => r.key === k)?.value;
  let usage = null; try { usage = await getUsage(); } catch {}
  return json({ list: get('parts')?.list || [], lastBackup: get('lastBackup') || null, usage });
});

export const PUT = handle(async req => {
  await init();
  const body = await req.json();
  if (!Array.isArray(body?.list)) throw new HttpError(400, '파트 목록이 필요합니다');
  const list = [...new Set(body.list.map(s => String(s).trim().slice(0, 60)).filter(Boolean))].slice(0, 100);
  await sql`insert into sb_settings (key, value) values ('parts', ${JSON.stringify({ list })}::jsonb)
            on conflict (key) do update set value = excluded.value`;
  return json({ list });
});
