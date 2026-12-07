// 법제처 OPEN API(국가법령정보센터) 읽기: 법령 판 이력, 법령·자치법규 본문.
// 법제처는 등록된 서버(Vercel 도메인)에서 온 요청만 받는다. 키(LAW_OC)는 응답·오류에 섞이지 않게 scrub 한다.
import { scrub } from './_util.js';

const DRF = 'https://www.law.go.kr/DRF';
const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';

// 감시하는 법령(분야별). 이름은 법제처 「법령명한글」과 똑같이 쓴다.
export const FIELDS = [
  { id: 'waste', label: '폐기물', base: '폐기물관리법' },
  { id: 'localtax-basic', label: '지방세기본법', base: '지방세기본법' },
  { id: 'localtax', label: '지방세법', base: '지방세법' },
];
export const WATCH = FIELDS.flatMap((f) => [f.base, `${f.base} 시행령`, `${f.base} 시행규칙`].map((name) => ({ name, field: f.id, base: f.base })));
export const WATCH_NAMES = new Set(WATCH.map((w) => w.name));
export const fieldOf = (name) => WATCH.find((w) => w.name === name)?.field || '';

export const hasKey = () => !!process.env.LAW_OC;

async function drf(file, params, timeoutMs = 20000) {
  const key = process.env.LAW_OC;
  if (!key) throw Object.assign(new Error('LAW_OC 키 비어 있음'), { reasonText: '키 비어 있음' });
  const p = new URLSearchParams({ OC: key, type: 'JSON', ...params });
  let r;
  try {
    r = await fetch(`${DRF}/${file}.do?${p}`, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const t = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? '법제처 응답 시간 초과' : `법제처 연결 오류: ${scrub(e?.message).slice(0, 80)}`;
    throw Object.assign(new Error(t), { reasonText: t });
  }
  const text = await r.text();
  if (!r.ok) throw Object.assign(new Error(`HTTP ${r.status}`), { reasonText: `법제처 HTTP ${r.status}` });
  try { return JSON.parse(text); } catch {
    const t = /검증|인증|미신청|승인|IP|도메인/.test(text) ? '법제처 승인 안 됨 (사용자 정보 검증 실패)' : '법제처 응답을 읽지 못함';
    throw Object.assign(new Error(t), { reasonText: t });
  }
}

const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const ymd = (s) => String(s || '').replace(/\D/g, '').slice(0, 8);
export const dotDate = (s) => { const d = ymd(s); return d.length === 8 ? `${d.slice(0, 4)}. ${Number(d.slice(4, 6))}. ${Number(d.slice(6, 8))}.` : ''; };

// ---------- 판 이력 ----------
// 한 법령의 모든 판(현행·연혁·시행예정). 최신(시행일 늦은 것)부터. 같은 이름만 남긴다.
export async function listVersions(name) {
  const rows = [];
  for (let page = 1; page <= 5; page++) {
    const j = await drf('lawSearch', { target: 'eflaw', query: name, nw: '1,2,3', display: '100', page: String(page) });
    const s = j.LawSearch || Object.values(j)[0] || {};
    const list = arr(s.law);
    rows.push(...list);
    if (rows.length >= Number(s.totalCnt || 0) || list.length < 100) break;
  }
  const seen = new Set();
  return rows
    .filter((r) => r['법령명한글'] === name)
    .map((r) => ({
      name,
      mst: String(r['법령일련번호']),
      lawId: String(r['법령ID'] || ''),
      kind: r['법령구분명'] || '',
      promulgationNo: r['공포번호'] || '',
      promulgated: ymd(r['공포일자']),
      enforced: ymd(r['시행일자']),
      changeType: r['제개정구분명'] || '',
      state: r['현행연혁코드'] || '',
    }))
    .filter((v) => (seen.has(v.mst) ? false : seen.add(v.mst)))
    .sort((a, b) => b.enforced.localeCompare(a.enforced) || b.promulgated.localeCompare(a.promulgated) || Number(b.mst) - Number(a.mst));
}

// ---------- 날짜별 변경 법령 ----------
// 법제처 「법령 변경이력」: 그날 법제처에 등록된 모든 법령 변경(제정·개정·폐지). 하루 수백 건이라 여러 쪽을 받는다.
export async function listChangesByDate(ymd) {
  const page = async (n) => {
    const j = await drf('lawSearch', { target: 'lsHstInf', regDt: String(ymd), display: '100', page: String(n) }, 25000);
    const s = Object.values(j)[0] || {};
    return { list: arr(s.law), total: Number(s.totalCnt || 0) };
  };
  // 첫 쪽에서 전체 수를 보고, 나머지 쪽은 4개씩 동시에 받는다(하루 700건이면 8쪽)
  const first = await page(1);
  const pages = Math.min(Math.ceil(first.total / 100), 20);
  const rows = [...first.list];
  for (let p = 2; p <= pages; p += 4) {
    const batch = await Promise.all(Array.from({ length: Math.min(4, pages - p + 1) }, (_, i) => page(p + i)));
    for (const b of batch) rows.push(...b.list);
  }
  return rows;
}

// ---------- 법령 본문 ----------
export const articleNo = (n, g) => `제${Number(n)}조${g && Number(g) ? `의${Number(g)}` : ''}`;

// 「①」→1. 항 번호 칸이 없으면 0
const paraIndex = (s) => { const i = CIRCLED.indexOf(String(s || '').trim()[0]); return i >= 0 ? i + 1 : 0; };

// 법령 본문 JSON → { name, mst, ..., articles: [{ no, title, text, paras:{1:'…'}, changed, movedFrom }] }
export function parseLaw(j, mst = '') {
  const L = j['법령'] || {};
  const info = L['기본정보'] || {};
  const units = arr(L['조문']?.['조문단위']).filter((u) => u['조문여부'] === '조문');
  const articles = units.map((u) => {
    const paras = {};
    const lines = [];
    const head = String(u['조문내용'] || '').trim();
    if (head) lines.push(head);
    for (const h of arr(u['항'])) {
      const pl = [];
      if (h['항내용']) pl.push(String(arr(h['항내용']).join('\n')).trim());
      for (const ho of arr(h['호'])) {
        if (ho['호내용']) pl.push(String(arr(ho['호내용']).join('\n')).trim());
        for (const mok of arr(ho['목'])) if (mok['목내용']) pl.push(String(arr(mok['목내용']).join('\n')).trim());
      }
      const n = paraIndex(h['항번호']);
      if (n) paras[n] = pl.join('\n');
      lines.push(...pl);
    }
    const moved = String(u['조문이동이전'] || '').replace(/^0+$/, '');
    return {
      no: articleNo(u['조문번호'], u['조문가지번호']),
      title: u['조문제목'] || '',
      text: lines.join('\n'),
      paras,
      changed: u['조문변경여부'] === 'Y',
      movedFrom: moved ? articleNo(moved.slice(0, 4), moved.slice(4, 6)) : '',
    };
  });
  return {
    name: info['법령명_한글'] || '',
    lawId: info['법령ID'] || '',
    mst: String(mst || ''),
    promulgationNo: info['공포번호'] || '',
    promulgated: ymd(info['공포일자']),
    enforced: ymd(info['시행일자']),
    changeType: info['제개정구분'] || '',
    kind: info['법종구분']?.content || '',
    reason: arr(L['제개정이유']?.['제개정이유내용']).flat(3).join('\n').trim(),
    articles,
  };
}

const lawCache = new Map(); // 판(MST)은 바뀌지 않으므로 함수가 살아 있는 동안 기억한다
export async function getLaw(mst) {
  if (lawCache.has(mst)) return lawCache.get(mst);
  const p = drf('lawService', { target: 'law', MST: String(mst) }, 30000).then((j) => parseLaw(j, mst));
  lawCache.set(mst, p);
  p.catch(() => lawCache.delete(mst));
  return p;
}

// ---------- 자치법규(성북구 조례) ----------
// 조례 본문은 조마다 글 한 줄이다(①②…가 붙어 있음). 항으로 나눈다.
export function splitOrdParas(text) {
  const out = {};
  const re = new RegExp(`[${CIRCLED}]`, 'g');
  const idx = [...String(text).matchAll(re)].map((m) => m.index);
  idx.forEach((start, k) => { out[CIRCLED.indexOf(text[start]) + 1] = text.slice(start, idx[k + 1] ?? text.length).trim(); });
  return out;
}

export function parseOrdinance(j, mst = '') {
  const L = j.LawService || Object.values(j)[0] || {};
  const info = L['자치법규기본정보'] || {};
  const articles = arr(L['조문']?.['조']).filter((a) => a['조문여부'] === 'Y').map((a) => {
    const code = String(arr(a['조문번호'])[0] || '');
    const no = code.length >= 6 ? articleNo(code.slice(0, 4), code.slice(4, 6)) : (String(a['조내용']).match(/^제\d+조(?:의\d+)?/) || [''])[0];
    const text = String(a['조내용'] || '').trim();
    return { no, title: a['조제목'] || '', text, paras: splitOrdParas(text) };
  });
  return {
    name: info['자치법규명'] || '',
    id: String(info['자치법규ID'] || ''),
    reason: arr(L['제개정이유']?.['제개정이유내용'] ?? L['제개정이유']).flat(3).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join('\n').trim(), // 조례 제개정이유(있으면)
    mst: String(info['자치법규일련번호'] || mst),
    promulgationNo: info['공포번호'] || '',
    promulgated: ymd(info['공포일자']),
    enforced: ymd(info['시행일자']),
    articles,
  };
}

export async function getOrdinance(mst) {
  return parseOrdinance(await drf('lawService', { target: 'ordin', MST: String(mst) }, 20000), mst);
}

// 성북구 조례 목록(현행). 규칙·훈령은 빼고 조례만.
export async function listSeongbukOrdinances() {
  const rows = [];
  for (let page = 1; page <= 10; page++) {
    const j = await drf('lawSearch', { target: 'ordin', query: '성북구', display: '100', page: String(page) });
    const s = Object.values(j)[0] || {};
    const list = arr(s.law);
    rows.push(...list);
    if (rows.length >= Number(s.totalCnt || 0) || list.length < 100) break;
  }
  return rows
    .filter((r) => r['지자체기관명'] === '서울특별시 성북구' && r['자치법규종류'] === '조례')
    .map((r) => ({ id: String(r['자치법규ID']), mst: String(r['자치법규일련번호']), name: r['자치법규명'], promulgated: ymd(r['공포일자']), enforced: ymd(r['시행일자']), promulgationNo: r['공포번호'] || '' }));
}

export const lawLink = (mst) => `https://www.law.go.kr/LSW/lsInfoP.do?lsiSeq=${encodeURIComponent(mst)}`;
export const ordinLink = (mst) => `https://www.law.go.kr/LSW/ordinInfoP.do?ordinSeq=${encodeURIComponent(mst)}`;
