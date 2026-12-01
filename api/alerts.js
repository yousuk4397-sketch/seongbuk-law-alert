// 알림함 목록: 감시 법령의 최근 개정(공포일이 기간 안이거나 아직 시행 전인 판). Vercel 캐시에 3시간 둔다.
import { send, getQuery } from './_util.js';
import { recentAlerts } from './_alerts.js';
import { hasKey } from './_lawapi.js';

const DAYS = [90, 180, 365, 730];

export default async function handler(req, res) {
  const d = Number(getQuery(req).days);
  const days = DAYS.includes(d) ? d : 180;
  if (!hasKey()) return send(res, 200, { error: '법제처 키(LAW_OC)가 비어 있어 개정을 확인할 수 없습니다.', alerts: [], days });
  try {
    send(res, 200, await recentAlerts(days), 10800);
  } catch (e) {
    send(res, 200, { error: e.reasonText || '법제처에서 개정 목록을 가져오지 못했습니다.', alerts: [], days });
  }
}
