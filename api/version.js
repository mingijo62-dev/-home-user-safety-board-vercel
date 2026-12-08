// 바뀐 게 있는지만 알려주는 아주 작은 응답. 화면은 이 값이 바뀔 때만 전체 목록(/api/items)을 다시 받는다.
// (예전에는 열어 둔 화면마다 15초마다 전체 목록을 DB에서 읽어 DB 무료 한도를 빨리 소모했음)
import { sql, init, json, handle } from './_lib.js';

export const GET = handle(async () => {
  await init();
  const [r] = await sql`select
      (select count(*) from sb_items)::int as n,
      (select coalesce(max(updated_at), 'epoch') from sb_items)::text as t,
      (select coalesce(md5(string_agg(value::text, '|' order by key)), '') from sb_settings where key in ('parts', 'lastBackup')) as s`;
  return json({ v: `${r.n}|${r.t}|${r.s}` });
});
