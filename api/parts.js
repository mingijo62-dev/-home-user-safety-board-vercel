import { sql, init, json, handle, HttpError } from './_lib.js';

export const GET = handle(async () => {
  await init();
  const rows = await sql`select key, value from sb_settings where key in ('parts', 'lastBackup')`;
  const get = k => rows.find(r => r.key === k)?.value;
  return json({ list: get('parts')?.list || [], lastBackup: get('lastBackup') || null });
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
