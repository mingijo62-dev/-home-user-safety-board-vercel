// 자동 백업용 PPT: 전체 시정요구를 점검 양식 PPT(사진 포함)로 만들어 사진 저장소에 잠시 올리고 주소를 돌려준다.
// (사진이 들어가 응답 크기 제한을 넘으므로 파일을 직접 보내지 않음) 회사 PC가 그 주소에서 받아 공용폴더에 저장한다.
import sharp from 'sharp';
import { put, list, del } from '@vercel/blob';
import { sql, init, json, handle, HttpError, envLike } from './_lib.js';
import { checkKey } from './backup.js';
import { buildPpt } from './_ppt.js';

const MAX_PX = 1000;          // PPT에 넣는 사진의 긴 변 (용량 절약, A4 반쪽 크기에 충분)
const CONCURRENCY = 8;
const WEEK_MS = 7 * 864e5;

async function loadPhoto(url) {
  try {
    let buf;
    if (url.startsWith('db:')) {
      const row = (await sql`select encode(data, 'base64') as b64 from sb_photos where id = ${url.slice(3)}`)[0];
      if (!row) return null; buf = Buffer.from(row.b64, 'base64');
    } else { const r = await fetch(url); if (!r.ok) return null; buf = Buffer.from(await r.arrayBuffer()); }
    const { data, info } = await sharp(buf).rotate()
      .resize({ width: MAX_PX, height: MAX_PX, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 72, mozjpeg: true }).toBuffer({ resolveWithObject: true });
    return { data: 'data:image/jpeg;base64,' + data.toString('base64'), w: info.width, h: info.height };
  } catch { return null; }
}

async function mapLimit(list, n, fn) {
  const out = new Map(); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => {
    while (i < list.length) { const u = list[i++]; out.set(u, await fn(u)); }
  }));
  return out;
}

export const GET = handle(async req => {
  checkKey(req);
  await init();

  // 주 1회만: 마지막 PPT 백업 후 7일이 안 됐으면 건너뜀 (사진 저장소 사용량 절약). ?force=1 이면 무조건 생성
  const lastRow = (await sql`select value from sb_settings where key = 'lastPptBackup'`)[0]?.value;
  const force = new URL(req.url).searchParams.get('force') === '1';
  // 금요일(한국 시간)이면 만들고, 그 외 요일은 마지막 PPT 후 7일이 지났을 때만 만든다 (금요일을 놓친 주 보완)
  const kstDay = new Date(Date.now() + 9 * 3600e3).getUTCDay(); // 5 = 금요일
  const sameDay = lastRow?.at && new Date(Date.parse(lastRow.at) + 9 * 3600e3).toISOString().slice(0, 10) === new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const recent = lastRow?.at && Date.now() - Date.parse(lastRow.at) < WEEK_MS - 12 * 3600e3;
  if (!force && (sameDay || (kstDay !== 5 && recent))) {
    return json({ skipped: true, last: lastRow.at, next: new Date(Date.parse(lastRow.at) + WEEK_MS).toISOString() });
  }

  const token = envLike('BLOB_READ_WRITE_TOKEN');
  if (!token) throw new HttpError(500, 'BLOB_READ_WRITE_TOKEN 환경변수가 없습니다.');

  // 지난번 백업 PPT 정리 (하루 지난 것)
  try {
    const old = await list({ prefix: 'backups/', token });
    const stale = old.blobs.filter(b => Date.now() - new Date(b.uploadedAt).getTime() > 20 * 3600e3).map(b => b.url);
    if (stale.length) await del(stale, { token });
  } catch {}

  const rows = await sql`select id, data from sb_items`;
  const parts = (await sql`select value from sb_settings where key = 'parts'`)[0]?.value?.list || [];
  const order = p => { const i = parts.indexOf(p); return i < 0 ? 999 : i; };
  const items = rows.map(r => ({ ...r.data, id: r.id })).sort((a, b) => order(a.part) - order(b.part)
    || String(a.round || '').localeCompare(String(b.round || '')) || String(a.no || '').localeCompare(String(b.no || ''), 'ko', { numeric: true }));

  const urls = [...new Set(items.flatMap(i => [i.beforeId, i.afterId]).filter(u => /^(https:\/\/|db:)/.test(u || '')))];
  const photos = await mapLimit(urls, CONCURRENCY, loadPhoto);
  let logo = null;
  try {
    const r = await fetch(new URL('/hansol-logo.png', req.url));
    if (r.ok) { const buf = Buffer.from(await r.arrayBuffer()); const m = await sharp(buf).metadata(); logo = { data: 'data:image/png;base64,' + buf.toString('base64'), w: m.width, h: m.height }; }
  } catch {}

  const cnt = { open: 0, doing: 0, done: 0 }; items.forEach(i => { cnt[i.status] = (cnt[i.status] || 0) + 1; });
  const ext = items.filter(i => i.external).length;
  const pptBuf = await buildPpt({ items, title: '전체 파트', logo, photos,
    subtitle: `총 ${items.length}건 · 완료 ${cnt.done} · 조치중 ${cnt.doing} · 미조치 ${cnt.open} · 외부작업 ${ext}` });

  const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const blob = await put(`backups/backup-${day}.pptx`, pptBuf, { access: 'public', addRandomSuffix: true, token,
    contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
  const missing = urls.filter(u => !photos.get(u)).length;
  await sql`insert into sb_settings (key, value) values ('lastPptBackup', ${JSON.stringify({ at: new Date().toISOString(), count: items.length })}::jsonb)
            on conflict (key) do update set value = excluded.value`;
  return json({ url: blob.url, size: pptBuf.length, count: items.length, photos: urls.length - missing, missingPhotos: missing });
});
