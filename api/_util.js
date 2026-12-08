// 공통 도구: 키 값 가리기, 응답 보내기, 요청 본문 읽기
const SECRET_NAMES = [
  'CLAUDE_API_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY',
  'LAW_OC', 'LAWMAKING_OC', 'NA_OPEN_LEGIS_NOTICE', 'NA_CLOSED_LEGIS_NOTICE',
];

// 응답에 키·OC 값이 섞여 나가지 않도록 문자열에서 지운다
export function scrub(text) {
  let s = String(text ?? '');
  for (const name of SECRET_NAMES) {
    const v = process.env[name];
    if (v && v.length >= 4) s = s.split(v).join('***');
  }
  return s;
}

export function scrubDeep(value) {
  return JSON.parse(scrub(JSON.stringify(value)));
}

// cache: Vercel 캐시에 둘 초(예: 3600). 주지 않으면 저장하지 않는다(no-store).
export function send(res, code, obj, cache = 0) {
  const body = JSON.stringify(scrubDeep(obj));
  const cc = cache && code === 200 ? `public, max-age=0, s-maxage=${cache}, stale-while-revalidate=${cache * 4}` : 'no-store';
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': cc });
  res.end(body);
}

export async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { return {}; }
}

export function getQuery(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  return Object.fromEntries(new URL(req.url, 'http://x').searchParams);
}

export function keyState(name) {
  return process.env[name] ? '있음' : '비어 있음';
}

// 긴 글 줄이기: 글자 수 한도에서 낱말(띄어쓰기) 중간을 자르지 않고, 가능하면 「…하고,」「…하며,」 같은 구절 끝에서 끊는다.
export function clip(text, k) {
  const s = String(text ?? '');
  if (s.length <= k) return s;
  let t = s.slice(0, k + 1);
  const clause = [...t.matchAll(/[가-힣](?:고|며|여|서|면|나|데),\s/g)].pop();
  if (clause && clause.index > k * 0.6) t = t.slice(0, clause.index + 2);
  else { const i = t.lastIndexOf(' '); t = i > k * 0.6 ? t.slice(0, i) : s.slice(0, k); }
  return `${t.replace(/[\s,·ㆍ(「『[‘“]+$/u, '')}…`;
}
