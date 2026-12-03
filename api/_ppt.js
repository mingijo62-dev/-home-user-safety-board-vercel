// 서버에서 점검 양식 PPT 만들기 (사이트의 [PPT 다운로드]와 같은 모양)
import PptxGenJS from 'pptxgenjs';

const STATUS = { open: '미조치', doing: '조치중', done: '완료' };
const bulletText = t => String(t || '').split('\n').map(l => l.trim()).filter(Boolean)
  .map(l => /^[○●•◦\-※]/.test(l) ? l : '○ ' + l).join('\n');
const fsFor = t => { const n = String(t || '').length; return n > 260 ? 9.5 : n > 180 ? 10.5 : n > 110 ? 11.5 : 12.5; };
const kstDate = iso => { const d = new Date(iso); return isNaN(d) ? '' : new Date(d.getTime() + 9 * 3600e3).toISOString().slice(0, 10); };

// photos: Map(url -> {data: 'data:image/jpeg;base64,...', w, h}) / logo: 같은 모양 또는 null
export async function buildPpt({ items, title, subtitle, logo, photos }) {
  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'A4P', width: 8.27, height: 11.69 }); pptx.layout = 'A4P';
  const F = '맑은 고딕', PW = 8.27, X = 0.35, W = PW - 0.7;
  const now = new Date(Date.now() + 9 * 3600e3);
  const dateStr = `${now.getUTCFullYear()}년 ${now.getUTCMonth() + 1}월 ${now.getUTCDate()}일`;

  // 표지
  const c = pptx.addSlide();
  c.addText('Strictly Private & Confidential', { x: 4.0, y: 0.35, w: 3.9, h: 0.3, align: 'right', fontFace: 'Times New Roman', italic: true, bold: true, color: 'C00000', fontSize: 11 });
  c.addText([{ text: '자체안전점검 재해분석 및 방지대책', options: { breakLine: true } }, { text: `(${title})` }],
    { x: 0.5, y: 3.6, w: PW - 1, h: 1.4, align: 'center', valign: 'middle', fontFace: F, bold: true, color: '0070C0', fontSize: 26 });
  c.addText(subtitle, { x: 0.5, y: 5.05, w: PW - 1, h: 0.4, align: 'center', fontFace: F, color: '595959', fontSize: 13 });
  c.addText([{ text: '한솔제지/장항공장', options: { breakLine: true } }, { text: dateStr }],
    { x: 3.4, y: 7.2, w: 4.5, h: 1.0, align: 'right', fontFace: F, bold: true, color: '1F2937', fontSize: 17, charSpacing: 2 });
  if (logo) { const h = 0.45, w = h * logo.w / logo.h; c.addImage({ data: logo.data, x: 0.45, y: 10.85, w, h }); }

  const B = { type: 'solid', pt: 1, color: '000000' };
  const cell = (t, o = {}) => ({ text: t, options: Object.assign({ border: [B, B, B, B], fontFace: F, fontSize: 12, valign: 'middle', margin: 0.08 }, o) });

  for (const it of items) {
    const s = pptx.addSlide();
    s.addText(`■ 자체안전점검_재해분석 및 방지대책 (${it.part || ''})`, { x: X, y: 0.28, w: 6.0, h: 0.42, fontFace: F, bold: true, fontSize: 15, color: '000000' });
    if (logo) { const h = 0.36, w = h * logo.w / logo.h; s.addImage({ data: logo.data, x: PW - X - w, y: 0.3, w, h }); }
    s.addShape(pptx.ShapeType.rect, { x: X, y: 0.8, w: W, h: 0.07, fill: { color: 'A6A6A6' }, line: { color: 'A6A6A6', width: 0 } });
    s.addShape(pptx.ShapeType.rect, { x: X, y: 0.8, w: 2.4, h: 0.07, fill: { color: '404040' }, line: { color: '404040', width: 0 } });
    s.addTable([[cell(it.no || '', { align: 'center', bold: true, fill: { color: 'F2F2F2' } }), cell(it.title || '', { bold: true, fontSize: fsFor(it.title) > 12 ? 13 : 11 })]], { x: X, y: 1.05, w: W, colW: [1.6, W - 1.6], rowH: [0.45] });
    s.addTable([[cell('대   상 – ' + (it.target || ''), { bold: true, fill: { color: 'F2F2F2' } })]], { x: X, y: 1.7, w: W, rowH: [0.42] });
    s.addTable([[cell('현황\n및\n문제점', { align: 'center', bold: true, fontSize: 13 }), cell(bulletText(it.issue), { fontSize: fsFor(it.issue) })]], { x: X, y: 2.32, w: W, colW: [1.3, W - 1.3], rowH: [1.2] });
    s.addTable([[cell('개선\n결과', { align: 'center', bold: true, fontSize: 13 }), cell(it.action ? bulletText(it.action) : '(조치 전)', { fontSize: fsFor(it.action), color: it.action ? '000000' : 'A6A6A6' })]], { x: X, y: 3.72, w: W, colW: [1.3, W - 1.3], rowH: [1.0] });
    const py = 4.95, half = W / 2, boxH = 5.0;
    s.addTable([[cell('개선 결과 내용', { align: 'center', bold: true, colspan: 2, fill: { color: 'F2F2F2' } })], [cell('개선 전', { align: 'center', bold: true }), cell('개선 후', { align: 'center', bold: true })], [cell(''), cell('')]], { x: X, y: py, w: W, colW: [half, half], rowH: [0.42, 0.42, boxH] });
    for (const [url, x0] of [[it.beforeId, X], [it.afterId, X + half]]) {
      const bx = x0 + 0.12, by = py + 0.84 + 0.12, bw = half - 0.24, bh = boxH - 0.24;
      const img = url && photos.get(url);
      if (!img) { s.addText(url ? '사진을 불러오지 못함' : '사진 없음', { x: bx, y: by, w: bw, h: bh, align: 'center', valign: 'middle', fontFace: F, fontSize: 12, color: 'A6A6A6' }); continue; }
      const r = Math.min(bw / img.w, bh / img.h), w = img.w * r, h = img.h * r;
      s.addImage({ data: img.data, x: bx + (bw - w) / 2, y: by + (bh - h) / 2, w, h });
    }
    const foot = ['상태 ' + (STATUS[it.status] || it.status || ''), it.external && '외부작업', kstDate(it.createdAt || it.updatedAt) && ('등록일 ' + kstDate(it.createdAt || it.updatedAt)),
      it.due && it.status !== 'done' && ('조치기한 ' + it.due), it.doneAt && it.status === 'done' && ('완료일 ' + it.doneAt), it.owner && ('담당 ' + it.owner), it.round && ('점검월 ' + it.round)].filter(Boolean).join('  ·  ');
    if (foot) s.addText(foot, { x: X, y: 10.95, w: W, h: 0.3, align: 'right', fontFace: F, fontSize: 9, color: '7F7F7F' });
  }
  return pptx.write({ outputType: 'nodebuffer', compression: true });
}
