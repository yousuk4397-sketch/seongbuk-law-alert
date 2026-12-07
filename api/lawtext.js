// 자료 만들기용(관리용, 미리보기 배포에서만): 감시 법령의 특정 날짜 시행 판 또는 성북구 조례 본문에서 조문을 골라 돌려준다.
// 예) /api/lawtext?name=지방세법&date=20160519&articles=제27조,제115조
//     /api/lawtext?ordin=1234059
// 실제 사이트(production)에서는 동작하지 않는다.
import { send, getQuery } from './_util.js';
import { WATCH_NAMES, listVersions, getLaw, getOrdinance } from './_lawapi.js';

export default async function handler(req, res) {
  if (process.env.VERCEL_ENV === 'production') return send(res, 404, { error: '없는 API입니다.' });
  const q = getQuery(req);
  const pick = (arts) => {
    const want = String(q.articles || '').split(',').map((s) => s.trim()).filter(Boolean);
    return want.length ? arts.filter((a) => want.includes(a.no)) : arts;
  };
  try {
    if (q.changes) {
      if (!/^\d{8}$/.test(q.changes)) return send(res, 400, { error: 'changes=YYYYMMDD' });
      const { listChangesByDate } = await import('./_lawapi.js');
      const rows = await listChangesByDate(q.changes);
      return send(res, 200, { date: q.changes, count: rows.length, sample: rows.slice(0, Number(q.n) || 3), names: rows.map((r) => r['법령명한글']) });
    }
    if (q.ordin) {
      if (!/^\d{1,9}$/.test(q.ordin)) return send(res, 400, { error: 'ordin?' });
      const o = await getOrdinance(q.ordin);
      return send(res, 200, { ...o, articles: pick(o.articles) });
    }
    if (!WATCH_NAMES.has(q.name)) return send(res, 400, { error: '감시 법령 이름이 아닙니다.' });
    const list = await listVersions(q.name);
    if (q.versions) return send(res, 200, { versions: list });
    const date = String(q.date || '99999999').replace(/\D/g, '');
    const v = q.mst ? list.find((x) => x.mst === String(q.mst)) : list.find((x) => x.enforced <= date);
    if (!v) return send(res, 404, { error: '그 날짜에 시행 중인 판이 없습니다.' });
    const law = await getLaw(v.mst);
    send(res, 200, { version: v, ...law, reason: q.reason ? law.reason : '', articles: pick(law.articles) });
  } catch (e) {
    send(res, 200, { error: e.reasonText || '조회 실패' });
  }
}
