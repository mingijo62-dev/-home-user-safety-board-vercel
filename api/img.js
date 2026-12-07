// DB에 저장된 사진 보여주기. 한 번 저장된 사진은 바뀌지 않으므로 브라우저·Vercel CDN에 오래 캐시한다.
import { sql, init, handle, HttpError } from './_lib.js';

export const GET = handle(async req => {
  const id = new URL(req.url).searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(400, '잘못된 사진 주소입니다');
  await init();
  const row = (await sql`select type, encode(data, 'base64') as b64 from sb_photos where id = ${id}`)[0];
  if (!row) throw new HttpError(404, '사진이 없습니다');
  return new Response(Buffer.from(row.b64, 'base64'), { headers: {
    'content-type': row.type || 'image/jpeg',
    'cache-control': 'public, max-age=31536000, s-maxage=31536000, immutable',
  } });
});
