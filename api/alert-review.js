// 알림함: 개정 하나와 성북구 조례 하나를 골라 AI 조문 대조·개정 초안을 만든다(사례를 미리 만들어 두지 않아도 된다).
import { send, readBody } from './_util.js';
import { reviewAlert } from './_alertreview.js';
import { hasKey } from './_lawapi.js';
import { getDemo } from './_demos.js';
import { crossReview } from './_crossreview.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST 요청만 받습니다.' });
  const { mst, ordinance, refresh, name, demo: demoId, cross, drafter, result } = await readBody(req);
  if (!/^\d{1,9}$/.test(String(mst || '')) || !/^\d{1,9}$/.test(String(ordinance || ''))) return send(res, 400, { error: '판 번호가 올바르지 않습니다.' });
  if (!hasKey()) return send(res, 200, { error: '법제처 키(LAW_OC)가 비어 있어 개정 조문을 가져올 수 없습니다.' });
  try {
    // 시연 사례는 정해 둔 법령 판·조례 판 짝만 받는다
    const demo = demoId ? getDemo(String(demoId)) : null;
    if (demoId && (!demo || demo.lawMst !== String(mst) || demo.ordMst !== String(ordinance))) return send(res, 400, { error: '없는 시연 사례입니다.' });
    // cross: 초안을 쓴 AI와 다른 AI로 교차 검토(함수 수를 늘리지 않으려고 같은 주소에서 받는다)
    if (cross) {
      if (JSON.stringify(result || {}).length > 40000) return send(res, 400, { error: '초안이 너무 깁니다.' });
      return send(res, 200, await crossReview(String(mst), String(ordinance), { name: String(name || '').slice(0, 120), demoId: demo ? demo.id : '', drafter: String(drafter || ''), result }));
    }
    send(res, 200, await reviewAlert(String(mst), String(ordinance), { refresh: !!refresh, name: String(name || '').slice(0, 120), demo }));
  } catch (e) {
    // 미리보기 배포에서만 원인을 함께 돌려준다(실제 사이트에는 내부 정보를 내보이지 않는다)
    send(res, 200, { error: e.reasonText || '검토하지 못했습니다.', ...(process.env.VERCEL_ENV === 'production' ? {} : { debug: String(e?.stack || e).slice(0, 800) }) });
  }
}
