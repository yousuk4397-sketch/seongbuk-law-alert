// 알림 하나의 자세한 내용: 바뀐 조문, 성북구 조례 인용 점검, 조례에 맡긴 조문. Vercel 캐시에 하루 둔다.
import { send, getQuery } from './_util.js';
import { alertDetail } from './_alerts.js';
import { getDemo, DEMOS } from './_demos.js';
import { hasKey } from './_lawapi.js';

export default async function handler(req, res) {
  const q = getQuery(req);
  if (q.demos) return send(res, 200, { demos: DEMOS }, 3600); // 첫 화면 「시연 사례」 목록
  const mst = String(q.mst || '');
  const name = String(q.name || '').slice(0, 120);
  if (!/^\d{1,9}$/.test(mst)) return send(res, 400, { error: '판 번호가 올바르지 않습니다.' });
  if (!hasKey()) return send(res, 200, { error: '법제처 키(LAW_OC)가 비어 있습니다.' });
  try {
    // demo=<시연 사례 id>: 정해 둔 시연 사례만(아무 조례 판이나 받지 않는다)
    const demo = q.demo ? getDemo(String(q.demo)) : null;
    if (q.demo && (!demo || demo.lawMst !== mst)) return send(res, 400, { error: '없는 시연 사례입니다.' });
    const r = await alertDetail(mst, name, demo);
    if (demo && !r.error) r.demo = demo;
    send(res, 200, r, r.error ? 0 : 86400);
  } catch (e) {
    send(res, 200, { error: e.reasonText || '자세한 내용을 가져오지 못했습니다.' });
  }
}
