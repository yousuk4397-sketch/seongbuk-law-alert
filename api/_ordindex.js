// 성북구 조례 → 감시 법령 인용 색인.
// 조례 300여 개를 매번 법제처에서 받으면 느리므로, 미리 만든 색인 파일(docs/서비스데이터)을 쓰고
// 색인 뒤에 바뀐 조례만 그때그때 다시 받아 채운다.
import fs from 'node:fs';
import path from 'node:path';
import { listSeongbukOrdinances, getOrdinance } from './_lawapi.js';
import { extractCitations } from './_ordcite.js';

export const INDEX_FILE = '성북구_조례_법령인용색인.json';
const INDEX_PATH = path.join(process.cwd(), 'docs', '서비스데이터', INDEX_FILE);

// 동시에 몇 개씩 받을지(법제처에 부담을 주지 않게)
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

// 조례 하나를 색인 항목으로. 법령을 하나도 인용하지 않으면 null
export async function indexOne(row) {
  const o = await getOrdinance(row.mst);
  const { cites, mentions, aliases } = extractCitations(o, { all: true }); // 모든 법령 인용(감시 법령은 그중 일부)
  if (!cites.length && !mentions.length) return null;
  return { id: row.id, mst: o.mst, name: o.name || row.name, promulgated: o.promulgated || row.promulgated, enforced: o.enforced || row.enforced, promulgationNo: o.promulgationNo, aliases, mentions, cites };
}

// 색인 일부 만들기(from~to 번째 조례). 실패한 조례는 errors 에 남긴다.
export async function buildPart(from, to) {
  const list = await listSeongbukOrdinances();
  const slice = list.slice(from, to);
  const errors = [];
  const entries = await pool(slice, 6, async (row) => {
    try { return await indexOne(row); } catch (e) { errors.push({ name: row.name, reason: e.reasonText || '오류' }); return null; }
  });
  return { total: list.length, from, to: Math.min(to, list.length), scanned: Object.fromEntries(slice.map((r) => [r.id, r.mst])), entries: entries.filter(Boolean), errors };
}

let cached = null;
export function loadIndex() {
  if (cached) return cached;
  try { cached = JSON.parse(fs.readFileSync(INDEX_PATH, 'utf8')); } catch { cached = { builtAt: '', scanned: {}, ordinances: [] }; }
  return cached;
}

// 현행 조례 목록과 색인을 맞춘다: 색인 뒤에 새로 생기거나 바뀐 조례만 다시 받는다(최대 limit 개).
// 반환: { ordinances, refreshed:[이름], pending:[이름](시간이 모자라 못 받은 것), listError }
let current = null; // 한 시간 동안 기억(알림마다 조례 목록을 다시 받지 않게)
export async function currentIndex(limit = 12) {
  if (current && Date.now() - current.at < 3600e3) return current.value;
  const value = await freshIndex(limit);
  if (!value.listError) current = { at: Date.now(), value };
  return value;
}

async function freshIndex(limit) {
  const idx = loadIndex();
  let list;
  try { list = await listSeongbukOrdinances(); } catch (e) {
    return { ordinances: idx.ordinances, refreshed: [], pending: [], builtAt: idx.builtAt, listError: e.reasonText || '조례 목록 조회 실패' };
  }
  const byId = new Map(idx.ordinances.map((o) => [o.id, o]));
  const scanned = idx.scanned || {}; // 자치법규ID → 색인할 때 본 일련번호(MST)
  const stale = list.filter((r) => scanned[r.id] !== r.mst);
  const todo = stale.slice(0, limit);
  const fresh = await pool(todo, 6, async (r) => { try { return { r, e: await indexOne(r) }; } catch { return { r, fail: true }; } });
  const out = new Map(byId);
  const refreshed = [];
  for (const f of fresh) {
    if (f.fail) continue;
    refreshed.push(f.r.name);
    if (f.e) out.set(f.r.id, f.e); else out.delete(f.r.id);
  }
  // 목록에서 없어진(폐지된) 조례는 뺀다
  const alive = new Set(list.map((r) => r.id));
  return {
    ordinances: [...out.values()].filter((o) => alive.has(o.id)),
    refreshed,
    pending: stale.slice(limit).map((r) => r.name).concat(fresh.filter((f) => f.fail).map((f) => f.r.name)),
    builtAt: idx.builtAt,
  };
}
