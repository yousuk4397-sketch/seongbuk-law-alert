// 법제처에서 조문을 받아 답변 근거 조각(.md)을 만든다. HWP 원본 없이 새 법령·조례 사례를 더할 때 쓴다.
// 법제처는 등록된 서버(Vercel)에서 온 요청만 받으므로 Vercel 미리보기 배포의 /api/lawtext 를 거친다.
//
// 실행 예 (VERCEL_BYPASS: 미리보기 보호 우회 키, scripts/README.md 참고)
//   node scripts/fetch_chunks.mjs <미리보기 주소> <출력 폴더> law 지방세법 200182 제115조 "개정 후" reason
//   node scripts/fetch_chunks.mjs <미리보기 주소> <출력 폴더> ordin 1234059 all "현행"
// - law <법령명> <판 번호(법령일련번호)> <조문들(쉼표) | all> <버전 설명> [reason: 제개정이유도 조각으로]
// - ordin <자치법규일련번호> <조문들 | all> <버전 설명>
import fs from 'node:fs';
import path from 'node:path';

const [base, out, kind, ...rest] = process.argv.slice(2);
if (!/^https:\/\//.test(base || '') || !out || !['law', 'ordin'].includes(kind)) {
  console.error('사용법: node scripts/fetch_chunks.mjs <미리보기 주소> <출력 폴더> law|ordin ...');
  process.exit(1);
}
const headers = process.env.VERCEL_BYPASS ? { 'x-vercel-protection-bypass': process.env.VERCEL_BYPASS } : {};
const get = async (params) => {
  const r = await fetch(`${base.replace(/\/$/, '')}/api/lawtext?${new URLSearchParams(params)}`, { headers });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (j.error) { console.error(j.error); process.exit(1); }
  return j;
};

const dot = (d) => (d && d.length === 8 ? `${d.slice(0, 4)}. ${Number(d.slice(4, 6))}. ${Number(d.slice(6))}.` : '-');
const noZero = (n) => String(n).replace(/^0+(?=\d)/, '');
const squash = (s) => String(s).replace(/\s+/g, '');
// 법제처 본문의 표 그림 표시(<img …>…</img>)는 걷어 내고 안의 글자만 남긴다
const clean = (t) => String(t).replace(/<img[^>]*>/g, '').replace(/<\/img>/g, '').replace(/,(?=[│┌├└])/g, '\n');
// 본문 첫머리의 「제8조(납기)」는 조각 제목과 겹치므로 뺀다
const dropHead = (t, no, title) => String(t).replace(new RegExp(`^\\s*${no}\\s*(?:\\(${title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\))?\\s*`), '');

function chunk({ name, typeLabel, number, promulgated, enforced, version, article, title, link, docType, keywords, body }) {
  const art = article === '-' ? '-' : `${article}${title ? `(${title})` : ''}`;
  const shown = `${name} (${number}, 시행 ${dot(enforced)})${art === '-' ? ` ${docType}` : ` ${art}`}`;
  return [
    `출처: # ${name} · ## ${art === '-' ? docType : art}`,
    `키워드: ${keywords.join(', ')}`,
    '---',
    `문서 종류: ${docType}`,
    `법령명: ${name}`,
    `종류: ${typeLabel}`,
    `번호: ${number}`,
    `공포일: ${dot(promulgated)}`,
    `시행일: ${dot(enforced)}`,
    `버전: ${version}`,
    `조문: ${art}`,
    `화면용 출처: ${shown}`,
    `원문 링크: ${link}`,
    '---',
    '',
    `【${name} · ${art === '-' ? docType : art}】`,
    '',
    `### ${art === '-' ? docType : art}`,
    '',
    body,
    '',
  ].join('\n');
}

fs.mkdirSync(out, { recursive: true });
const written = [];
const save = (file, text) => { fs.writeFileSync(path.join(out, file), text); written.push(file); };

if (kind === 'law') {
  const [name, mst, arts = 'all', version = '-', withReason] = rest;
  const j = await get({ name, mst, ...(arts === 'all' ? {} : { articles: arts }), ...(withReason ? { reason: '1' } : {}) });
  const typeLabel = j.version.kind || j.kind;
  const no = noZero(j.promulgationNo);
  const number = `${typeLabel} 제${no}호`;
  const prefix = `${name}(${typeLabel})(제${no}호)(${j.enforced})`;
  const link = `https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=${mst}`;
  const common = { name, typeLabel, number, promulgated: j.promulgated, enforced: j.enforced, version, link };
  j.articles.forEach((a, i) => {
    const body = clean(dropHead(a.text, a.no, a.title)).split('\n').map((l) => l.trim()).filter(Boolean).join('\n\n');
    save(`${prefix}_${String(i + 1).padStart(3, '0')}_${a.no}(${squash(a.title)}).md`,
      chunk({ ...common, article: a.no, title: a.title, docType: '법령', keywords: [a.title, `${name} ${a.no}`, name], body }));
  });
  if (withReason && j.reason) {
    save(`${prefix}_000_제개정이유.md`, chunk({ ...common, article: '-', title: '', docType: '제개정이유', keywords: ['제개정이유', '개정이유', name], body: j.reason.trim() }));
  }
} else {
  const [mst, arts = 'all', version = '-'] = rest;
  const j = await get({ ordin: mst, ...(arts === 'all' ? {} : { articles: arts }) });
  const no = noZero(j.promulgationNo);
  const number = `성북구 조례 제${no}호`;
  const prefix = `${j.name}(서울특별시 성북구조례)(제${no}호)(${j.enforced})`;
  const link = `https://www.law.go.kr/LSW/ordinInfoP.do?ordinSeq=${mst}`;
  j.articles.forEach((a, i) => {
    const body = dropHead(a.text, a.no, a.title).replace(/\s*([①-⑳])/g, '\n\n$1').replace(/(\S)\s*(\d+\.\s)/g, (m, p, q) => (/[가-힣.)]/.test(p) ? `${p}\n\n${q}` : m)).trim();
    save(`${prefix}_${String(i + 1).padStart(2, '0')}_${a.no}(${squash(a.title)}).md`,
      chunk({ name: j.name, typeLabel: '조례', number, promulgated: j.promulgated, enforced: j.enforced, version, link, article: a.no, title: a.title, docType: '조례', keywords: [a.title, `${j.name} ${a.no}`], body }));
  });
}
console.log(`${out} 에 ${written.length}개 저장`);
for (const f of written) console.log(`  ${f}`);
