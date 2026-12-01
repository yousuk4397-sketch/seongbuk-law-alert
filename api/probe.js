// 임시 시험용(개발 중에만): 법제처 OPEN API 응답 모양 확인. 실제 사이트(production)에서는 동작하지 않는다. main 에 합치기 전에 지운다.
import { scrub, getQuery } from './_util.js';

const ALLOWED = new Set(['lawSearch', 'lawService', 'ordinSearch', 'ordinService']);

export default async function handler(req, res) {
  if (process.env.VERCEL_ENV === 'production') { res.writeHead(404); return res.end(); }
  const q = { ...getQuery(req) };
  const svc = q.svc; delete q.svc;
  const max = Number(q.max || 20000); delete q.max;
  if (!ALLOWED.has(svc)) { res.writeHead(400); return res.end('svc?'); }
  const file = svc.startsWith('ordin') ? svc.replace('ordin', 'law') : svc; // 자치법규도 lawSearch/lawService 를 target=ordin 으로 쓴다
  const p = new URLSearchParams({ OC: process.env.LAW_OC || '', type: 'JSON', ...q });
  try {
    const r = await fetch(`https://www.law.go.kr/DRF/${file}.do?${p}`, { signal: AbortSignal.timeout(20000) });
    const text = scrub(await r.text());
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`HTTP ${r.status} len=${text.length}\n${text.slice(0, max)}`);
  } catch (e) {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`ERR ${scrub(e.message)}`);
  }
}
