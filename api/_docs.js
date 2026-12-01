// 근거 조각(docs/답변참고문서/청킹)과 서비스 데이터(docs/서비스데이터) 읽기
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CHUNK_DIR = path.join(ROOT, 'docs', '답변참고문서', '청킹');
const DATA_DIR = path.join(ROOT, 'docs', '서비스데이터');

let chunkCache = null;

function parseChunk(file, text) {
  const lines = text.split(/\r?\n/);
  const sep = [];
  lines.forEach((l, i) => { if (l.trim() === '---') sep.push(i); });
  const head = lines.slice(0, sep[0] ?? 0);
  const metaLines = lines.slice((sep[0] ?? -1) + 1, sep[1] ?? 0);
  const body = lines.slice((sep[1] ?? -1) + 1).join('\n').trim();
  const field = (arr, key) => {
    const l = arr.find((x) => x.startsWith(key + ':'));
    return l ? l.slice(key.length + 1).trim() : '';
  };
  const meta = {};
  for (const l of metaLines) {
    const i = l.indexOf(':');
    if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim();
  }
  return {
    id: file.replace(/\.md$/, ''),
    keywords: field(head, '키워드').split(',').map((s) => s.trim()).filter(Boolean),
    meta,
    body,
  };
}

// 사례에 필요한 조각만 읽는다
// - 폐기물 사례: 청킹 폴더 바로 아래의 폐기물관리법·성북구 폐기물 관리 조례
// - 지방세 사례: 청킹/지방세기본법 폴더 전체(시행령·구세 기본 조례·납세자보호 조례·사례 해설)
// - 지방세법 사례: 청킹/지방세법 폴더 전체(지방세법 제115조 개정 전후·제개정이유·성북구 구세 조례, scripts/fetch_chunks.mjs 로 법제처에서 받음)
const TOP_PREFIXES = ['폐기물관리법', '서울특별시 성북구 폐기물 관리 조례'];
const SUB_DIRS = ['지방세기본법', '지방세법'];

export function loadChunks() {
  if (chunkCache) return chunkCache;
  const read = (dir, filter) => fs.readdirSync(dir)
    .filter((f) => f.endsWith('.md') && filter(f))
    .sort()
    .map((f) => parseChunk(f, fs.readFileSync(path.join(dir, f), 'utf8')));
  chunkCache = [
    ...read(CHUNK_DIR, (f) => TOP_PREFIXES.some((p) => f.startsWith(p))),
    ...SUB_DIRS.flatMap((d) => (fs.existsSync(path.join(CHUNK_DIR, d)) ? read(path.join(CHUNK_DIR, d), () => true) : [])),
  ];
  return chunkCache;
}

// 「제8조」가 「제8조의2」에 걸리지 않게 조문 번호를 정확히 맞춘다
const sameArticle = (c, article) => (c.meta['조문'] || '') === article || (c.meta['조문'] || '').startsWith(`${article}(`);

// 긴 조문은 조각 여러 개로 나뉘어 있다(예: 지방세기본법 시행령 제62조의2 ①~⑥ / ⑦). 같은 조문 조각을 모두 이어 붙여 하나로 돌려준다.
export function findChunk({ number, article }) {
  const parts = loadChunks().filter((c) => c.meta['번호'] === number && sameArticle(c, article));
  if (parts.length <= 1) return parts[0] || null;
  return { ...parts[0], keywords: [...new Set(parts.flatMap((p) => p.keywords))], body: parts.map((p) => p.body).join('\n\n') };
}

// 조례 한 판의 본문 조문(부칙 제외) 조각 목록. 같은 조문이 나뉘어 있으면 합친다.
export function articleChunks(number) {
  const seen = new Set();
  const out = [];
  for (const c of loadChunks()) {
    const art = (c.meta['조문'] || '').match(/^제\d+조(?:의\d+)?/)?.[0];
    if (c.meta['번호'] !== number || !art || seen.has(art)) continue;
    seen.add(art);
    out.push(findChunk({ number, article: art }));
  }
  return out;
}

// 시연 기준일(이 서비스가 되돌아간 날). 이보다 뒤에 시행된 판은 「대체 자료」로 표시한다.
export const BASE_DATE = '2019-12-31';

// 화면에 보일 본문: 마크다운 기호(#)와 머리 표시(【…】)를 뺀다
export function cleanBody(body) {
  return String(body)
    .split(/\r?\n/)
    .filter((l) => !/^\s*【.*】\s*$/.test(l))
    .map((l) => l.replace(/^\s*#{1,6}\s*/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// '2020. 12. 31.' → '2020-12-31'
function toIso(s) {
  const m = String(s).match(/(\d{4})\.\s*(\d{1,2})\.\s*(\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : '';
}

// baseDate: 고른 장면의 기준일. 이보다 뒤에 시행된 판이면 「기준일보다 뒤 판」으로 표시한다.
export function publicChunk(c, maxChars, baseDate = BASE_DATE) {
  if (!c) return null;
  const clean = cleanBody(c.body);
  const body = maxChars && clean.length > maxChars ? clean.slice(0, maxChars) + ' …(이하 생략)' : clean;
  const enforced = c.meta['시행일'] || '';
  const iso = toIso(enforced);
  return {
    id: c.id,
    docType: c.meta['문서 종류'] || '',
    source: c.meta['화면용 출처'] || '',
    link: c.meta['원문 링크'] || '',
    articleTitle: c.meta['조문'] || '',
    enforced,
    afterBase: !!iso && iso > baseDate, // 기준일보다 뒤에 시행된 판인가
    body,
  };
}

// 해설·개정이유처럼 조문 번호가 없는 조각은 파일 이름(앞부분)으로 찾는다
export function findChunkById(prefix) {
  return loadChunks().find((c) => c.id.startsWith(prefix)) || null;
}

// 서비스 데이터(JSON) 읽기: 예) 현행 조례 전체 조문 목록
export function loadData(file) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, file), 'utf8'));
}

// 조례 조문 목록(AI가 없는 조문 번호를 지어내지 않도록 알려 준다)
export function articleList(number) {
  return [...new Set(loadChunks()
    .filter((c) => c.meta['번호'] === number && c.meta['조문'] && c.meta['조문'] !== '-')
    .map((c) => c.meta['조문']))];
}

// 검색어 확장 사전: 이용자 말 → 법령 용어
export function expandQuery(q) {
  let extra = [];
  try {
    const t = fs.readFileSync(path.join(DATA_DIR, '검색어확장사전.md'), 'utf8');
    for (const line of t.split(/\r?\n/)) {
      if (!line.startsWith('|')) continue;
      const cells = line.split('|').map((s) => s.trim()).filter(Boolean);
      if (cells.length === 2 && cells[0] !== '이용자 말' && !/^-+$/.test(cells[0]) && q.includes(cells[0])) extra.push(cells[1]);
    }
  } catch { /* 사전이 없으면 확장 없이 검색 */ }
  return [q, ...extra].join(' ');
}

// 조각 검색: 키워드·출처·본문에 검색어가 얼마나 들어 있는지로 점수
export function searchChunks(query, { ordinanceNumber, limit = 4 } = {}) {
  const terms = expandQuery(query).split(/\s+/).filter((t) => t.length >= 2);
  return loadChunks()
    .filter((c) => !ordinanceNumber || c.meta['번호'] === ordinanceNumber)
    .map((c) => {
      let score = 0;
      for (const t of terms) {
        if (c.keywords.some((k) => k.includes(t))) score += 3;
        if ((c.meta['조문'] || '').includes(t)) score += 2;
        if (c.body.includes(t)) score += 1;
      }
      return { c, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.c);
}
