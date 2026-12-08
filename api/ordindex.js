// 색인 다시 만들기(관리용, 미리보기 배포에서만): 성북구 조례를 from~to 번째까지 받아 법령 인용을 뽑아 돌려준다.
// 결과를 모아 docs/서비스데이터/성북구_조례_법령인용색인.json 으로 저장한다(scripts/README.md 「인용 색인 다시 만들기」).
// 실제 사이트(production)에서는 동작하지 않는다(법제처 호출이 많아 누구나 부를 수 있게 두지 않는다).
import { send, getQuery } from './_util.js';
import { buildPart } from './_ordindex.js';
import { listSeongbukOrdinances, getOrdinance } from './_lawapi.js';

export default async function handler(req, res) {
  if (process.env.VERCEL_ENV === 'production') return send(res, 404, { error: '없는 API입니다.' });
  const q = getQuery(req);
  const from = Math.max(0, Number(q.from) || 0);
  const to = Math.min(from + 120, Number(q.to) || from + 60);
  try {
    // reasons=1: 조례마다 현행 판의 제개정이유만 돌려준다(상위 법령 개정에 따라 고친 조례 찾기, 시연 사례 고르기용)
    if (q.reasons) {
      const list = (await listSeongbukOrdinances()).slice(from, to);
      const out = [];
      for (let i = 0; i < list.length; i += 6) {
        out.push(...await Promise.all(list.slice(i, i + 6).map(async (r) => {
          try { const o = await getOrdinance(r.mst); return { name: r.name, mst: r.mst, promulgated: r.promulgated, reason: (o.reason || '').slice(0, 2000) }; } catch (e) { return { name: r.name, mst: r.mst, error: e.reasonText || '오류' }; }
        })));
      }
      return send(res, 200, { from, items: out });
    }
    send(res, 200, await buildPart(from, to));
  } catch (e) {
    send(res, 200, { error: e.reasonText || '색인을 만들지 못했습니다.' });
  }
}
