// 자동 백업용: 전체 데이터를 ZIP(데이터 JSON + 엑셀 정리본)으로 돌려준다.
// 회사 PC의 예약 작업이 비밀 키(BACKUP_KEY)를 x-backup-key 헤더로 보내야 받을 수 있다.
import JSZip from 'jszip';
import { timingSafeEqual } from 'node:crypto';
import { sql, init, handle, HttpError, envLike } from './_lib.js';
import { buildXlsx } from './_xlsx.js';

const STATUS = { open: '미조치', doing: '조치중', done: '완료' };
const kstNow = () => new Date(Date.now() + 9 * 3600e3);
const kstDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10); };

export function checkKey(req) {
  const want = envLike('BACKUP_KEY');
  if (!want) throw new HttpError(503, 'BACKUP_KEY 환경변수가 없습니다. Vercel 프로젝트의 환경 변수에 BACKUP_KEY를 추가하고 다시 배포하세요.');
  const got = req.headers.get('x-backup-key') || '';
  const a = Buffer.from(got), b = Buffer.from(want);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(401, '백업 키가 맞지 않습니다');
}

export const GET = handle(async req => {
  checkKey(req);
  await init();
  const rows = await sql`select id, data, updated_at from sb_items order by updated_at desc`;
  const parts = (await sql`select value from sb_settings where key = 'parts'`)[0]?.value?.list || [];
  const items = rows.map(r => ({ ...r.data, id: r.id }));
  const now = kstNow(), stamp = now.toISOString().slice(0, 16).replace('T', ' ');

  const order = p => { const i = parts.indexOf(p); return i < 0 ? 999 : i; };
  const sorted = [...items].sort((a, b) => order(a.part) - order(b.part) || String(a.round).localeCompare(String(b.round))
    || String(a.no || '').localeCompare(String(b.no || ''), 'ko', { numeric: true }));
  const xlsx = await buildXlsx({
    sheetName: '시정요구 전체',
    headers: ['파트', '점검월', '번호', '제목', '대상', '현황 및 문제점', '개선 결과', '상태', '외부작업', '담당자', '조치기한', '완료일', '등록일', '개선 전 사진', '개선 후 사진'],
    widths: [14, 9, 12, 30, 24, 45, 40, 8, 8, 10, 11, 11, 11, 18, 18],
    rows: sorted.map(i => [i.part, i.round, i.no, i.title, i.target, i.issue, i.action, STATUS[i.status] || i.status,
      i.external ? 'Y' : '', i.owner, i.due, i.doneAt, kstDate(i.createdAt || i.updatedAt), i.beforeId || '', i.afterId || '']),
  });

  const zdate = new Date(Date.now() + 9 * 3600e3); // ZIP 안 파일 시각을 한국 시간으로 (ZIP은 시간대 정보가 없음)
  const zip = new JSZip();
  zip.file('data.json', JSON.stringify({ app: 'safety-correction-board', version: 1, exportedAt: new Date().toISOString(), parts, count: items.length, items }, null, 1), { date: zdate });
  zip.file(`시정요구_전체_${stamp.slice(0, 10)}.xlsx`, xlsx, { date: zdate });
  zip.file('읽어주세요.txt',
    `자체안전점검 시정조치 현황판 백업 (${stamp} 기준, ${items.length}건)\r\n\r\n` +
    `- 시정요구_전체_*.xlsx : 엑셀로 바로 볼 수 있는 정리본\r\n` +
    `- data.json : 사이트의 [백업] > [되살리기]에 이 ZIP 파일을 그대로 올리면 지워진 건을 다시 추가합니다\r\n` +
    `- 사진은 사이트 사진 저장소에 그대로 남아 있으며, 되살리면 다시 연결됩니다\r\n` +
    `- 같은 폴더의 *_시정조치_백업.pptx : 사진이 들어간 점검 양식 PPT (사이트 [PPT 다운로드]와 같은 모양)\r\n`, { date: zdate });
  const body = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

  const who = (req.headers.get('x-backup-from') || '').slice(0, 60);
  await sql`insert into sb_settings (key, value) values ('lastBackup', ${JSON.stringify({ at: new Date().toISOString(), count: items.length, from: who })}::jsonb)
            on conflict (key) do update set value = excluded.value`;

  return new Response(body, { headers: {
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="backup-${stamp.slice(0, 10)}.zip"`,
    'cache-control': 'no-store',
  } });
});
