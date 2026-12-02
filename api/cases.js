// 「검토 필요」 목록 (고른 시연 기준일 시점의 모습만 내보낸다)
import { send, getQuery } from './_util.js';
import { getScene, publicScene, SCENES } from './_scenes.js';

export default async function handler(req, res) {
  // ?all=1: 첫 화면에 사례 카드를 한 번에 그리도록 모든 사례를 함께 준다
  if (getQuery(req).all) return send(res, 200, { scenes: SCENES.map((x) => ({ baseDate: x.id, baseDateLabel: x.label, ...publicScene(x) })) });
  const s = getScene(getQuery(req).scene);
  const p = publicScene(s);
  send(res, 200, { baseDate: s.id, baseDateLabel: s.label, ...p });
}
