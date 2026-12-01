// 색인 다시 만들기(관리용, 미리보기 배포에서만): 성북구 조례를 from~to 번째까지 받아 법령 인용을 뽑아 돌려준다.
// 결과를 모아 docs/서비스데이터/성북구_조례_법령인용색인.json 으로 저장한다(scripts/README.md 「인용 색인 다시 만들기」).
// 실제 사이트(production)에서는 동작하지 않는다(법제처 호출이 많아 누구나 부를 수 있게 두지 않는다).
import { send, getQuery } from './_util.js';
import { buildPart } from './_ordindex.js';

export default async function handler(req, res) {
  if (process.env.VERCEL_ENV === 'production') return send(res, 404, { error: '없는 API입니다.' });
  const q = getQuery(req);
  const from = Math.max(0, Number(q.from) || 0);
  const to = Math.min(from + 120, Number(q.to) || from + 60);
  try {
    send(res, 200, await buildPart(from, to));
  } catch (e) {
    send(res, 200, { error: e.reasonText || '색인을 만들지 못했습니다.' });
  }
}
