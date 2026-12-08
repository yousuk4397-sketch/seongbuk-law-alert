// 알림함: 개정 하나와 성북구 조례 하나를 골라 AI 조문 대조·개정 초안을 만든다(사례를 미리 만들어 두지 않아도 된다).
import { send, readBody } from './_util.js';
import { reviewAlert } from './_alertreview.js';
import { hasKey } from './_lawapi.js';
import { getDemo } from './_demos.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST 요청만 받습니다.' });
  const { mst, ordinance, refresh, name, demo: demoId } = await readBody(req);
  if (!/^\d{1,9}$/.test(String(mst || '')) || !/^\d{1,9}$/.test(String(ordinance || ''))) return send(res, 400, { error: '판 번호가 올바르지 않습니다.' });
  if (!hasKey()) return send(res, 200, { error: '법제처 키(LAW_OC)가 비어 있어 개정 조문을 가져올 수 없습니다.' });
  try {
    // 시연 사례는 정해 둔 법령 판·조례 판 짝만 받는다
    const demo = demoId ? getDemo(String(demoId)) : null;
    if (demoId && (!demo || demo.lawMst !== String(mst) || demo.ordMst !== String(ordinance))) return send(res, 400, { error: '없는 시연 사례입니다.' });
    send(res, 200, await reviewAlert(String(mst), String(ordinance), { refresh: !!refresh, name: String(name || '').slice(0, 120), demo }));
  } catch (e) {
    send(res, 200, { error: e.reasonText || '검토하지 못했습니다.' });
  }
}
