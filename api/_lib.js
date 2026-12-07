// 공용: DB 연결, 테이블 자동 생성, 응답 헬퍼
import { neon } from '@neondatabase/serverless';

const DEFAULT_PARTS = ['조성파트','PM21파트','PM22파트','PM23파트','CM21파트','CM22파트','완정파트','품관파트','환경파트','보전팀','보전팀-기계파트','보전팀-계전파트','보전팀-롤연마파트'];

// 한 번만 적용되는 파트 추가 작업. 적용 기록은 sb_settings의 'migrations'에 남는다.
// (화면의 '파트 설정'에서 나중에 지운 파트는 다시 살아나지 않음)
const MIGRATIONS = [
  { id: '2026-11-27-maint-subparts', after: '보전팀', add: ['보전팀-기계파트', '보전팀-계전파트', '보전팀-롤연마파트'] },
];
async function runMigrations() {
  const done = (await sql`select value from sb_settings where key = 'migrations'`)[0]?.value?.done || [];
  for (const m of MIGRATIONS) {
    if (done.includes(m.id)) continue;
    const list = (await sql`select value from sb_settings where key = 'parts'`)[0]?.value?.list || [];
    const missing = m.add.filter(p => !list.includes(p));
    if (missing.length) {
      const at = list.indexOf(m.after);
      if (at >= 0) list.splice(at + 1, 0, ...missing); else list.push(...missing);
      await sql`update sb_settings set value = ${JSON.stringify({ list })}::jsonb where key = 'parts'`;
    }
    done.push(m.id);
    await sql`insert into sb_settings (key, value) values ('migrations', ${JSON.stringify({ done })}::jsonb)
              on conflict (key) do update set value = excluded.value`;
  }
}
// Vercel이 연결 시 접두어를 붙이는 경우(예: STORAGE_DATABASE_URL)도 찾는다
export const envLike = (...names) => {
  for (const n of names) if (process.env[n]) return process.env[n];
  for (const n of names) { const k = Object.keys(process.env).find(k => k.endsWith('_' + n) && process.env[k]); if (k) return process.env[k]; }
  return '';
};
const url = envLike('DATABASE_URL', 'POSTGRES_URL');
export const sql = url ? neon(url) : null;

let ready = null;
export async function init() {
  if (!sql) throw new HttpError(500, 'DATABASE_URL 환경변수가 없습니다. Vercel 프로젝트의 Storage에서 Neon(Postgres)을 연결한 뒤 다시 배포하세요.');
  ready ??= (async () => {
    await sql`create table if not exists sb_items (id text primary key, data jsonb not null, updated_at timestamptz not null default now())`;
    await sql`create table if not exists sb_settings (key text primary key, value jsonb not null)`;
    await sql`create table if not exists sb_photos (id text primary key, type text not null, data bytea not null, size int, created_at timestamptz not null default now())`;
    await sql`insert into sb_settings (key, value) values ('parts', ${JSON.stringify({ list: DEFAULT_PARTS })}::jsonb) on conflict (key) do nothing`;
    await runMigrations();
  })().catch(e => { ready = null; throw e; });
  return ready;
}

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
export const json = (data, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
export const handle = fn => async req => {
  try { return await fn(req); }
  catch (e) { console.error(e); return json({ error: e.message || '서버 오류' }, e.status || 500); }
};

const STR = { part: 60, round: 7, status: 10, due: 10, owner: 60, doneAt: 10, no: 40, title: 300, target: 300, issue: 5000, action: 5000, beforeId: 1000, afterId: 1000, beforeThumb: 1000, afterThumb: 1000, updatedAt: 40, createdAt: 40, source: 300 };
const STATUSES = ['open', 'doing', 'done'];
// 허용된 필드만 저장
export function cleanItem(body) {
  if (!body || typeof body !== 'object') throw new HttpError(400, '잘못된 요청입니다');
  const out = {};
  for (const [k, max] of Object.entries(STR)) {
    if (!(k in body)) continue;
    const v = body[k];
    out[k] = v == null ? null : String(v).slice(0, max);
  }
  if ('external' in body) out.external = body.external === true;
  if ('status' in out && !STATUSES.includes(out.status)) throw new HttpError(400, '상태 값이 올바르지 않습니다');
  // 사진 주소: Blob 공개 URL(https://...) 또는 DB 사진(db:<uuid>)만 허용
  for (const k of ['beforeId', 'afterId', 'beforeThumb', 'afterThumb']) if (out[k] && !/^(https:\/\/|db:[0-9a-f-]{36}$)/i.test(out[k])) out[k] = null;
  return out;
}
