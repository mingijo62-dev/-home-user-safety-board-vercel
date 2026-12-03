// 되살리기: 백업에 있던 시정요구 중 지금 없는 건만 원래 id 그대로 다시 넣는다. (있는 건은 건드리지 않음)
import { sql, init, json, handle, cleanItem, HttpError } from './_lib.js';

export const POST = handle(async req => {
  await init();
  const body = await req.json();
  const list = Array.isArray(body?.items) ? body.items : null;
  if (!list) throw new HttpError(400, '되살릴 시정요구가 없습니다');
  if (list.length > 5000) throw new HttpError(413, '한 번에 5,000건까지 되살릴 수 있습니다');
  let added = 0, skipped = 0;
  for (const raw of list) {
    const id = String(raw?.id || '');
    if (!/^[A-Za-z0-9_.:-]{1,100}$/.test(id)) { skipped++; continue; }
    let data;
    try { data = cleanItem(raw); } catch { skipped++; continue; }
    if (!data.part || !data.title) { skipped++; continue; }
    const r = await sql`insert into sb_items (id, data) values (${id}, ${JSON.stringify(data)}::jsonb) on conflict (id) do nothing returning id`;
    if (r.length) added++; else skipped++;
  }
  return json({ added, skipped });
});
