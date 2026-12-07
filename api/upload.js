// 사진 업로드 → DB(Neon)의 sb_photos 표에 저장하고 'db:<id>'를 돌려준다.
// (Vercel Blob 무료 한도 초과로 저장소가 정지돼서 2026-12-07부터 DB에 저장. 기존 Blob 사진 주소는 그대로 둠)
// DB 용량을 아끼려고 서버에서 긴 변 1280px JPEG로 줄여 저장한다. 썸네일(작은 사진)은 크기를 그대로 둔다.
import sharp from 'sharp';
import { sql, init, json, handle, HttpError } from './_lib.js';

const TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp']);
const MAX_PX = 1280;

export const POST = handle(async req => {
  const type = (req.headers.get('content-type') || '').split(';')[0].trim();
  if (!TYPES.has(type)) throw new HttpError(415, '이미지 파일(jpg, png, gif, webp)만 올릴 수 있습니다');
  const raw = Buffer.from(await req.arrayBuffer());
  if (!raw.length) throw new HttpError(400, '빈 파일입니다');
  if (raw.length > 4 * 1024 * 1024) throw new HttpError(413, '사진은 4MB 이하만 올릴 수 있습니다');

  let out;
  try {
    out = await sharp(raw, { animated: false }).rotate()
      .resize({ width: MAX_PX, height: MAX_PX, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 78, mozjpeg: true }).toBuffer();
  } catch { throw new HttpError(415, '이미지를 읽을 수 없습니다. 다른 사진으로 시도해 주세요.'); }

  await init();
  const id = crypto.randomUUID();
  await sql`insert into sb_photos (id, type, data, size) values (${id}, 'image/jpeg', decode(${out.toString('base64')}, 'base64'), ${out.length})`;
  return json({ id: 'db:' + id, url: '/api/img?id=' + id, size: out.length }, 201);
});
