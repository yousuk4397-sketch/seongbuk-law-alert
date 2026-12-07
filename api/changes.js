// 날짜별 법령 변경 중 성북구 조례와 연결된 것만(첫 화면 「최근 법령 개정」). 지난 날짜는 바뀌지 않으므로 Vercel 캐시에 30일 둔다.
import { send, getQuery } from './_util.js';
import { changesOn, linkedCount } from './_alerts.js';
import { hasKey } from './_lawapi.js';

const kst = (ms = Date.now()) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');

export default async function handler(req, res) {
  const date = String(getQuery(req).date || '');
  const today = kst();
  if (!/^\d{8}$/.test(date) || date > today || date < kst(Date.now() - 62 * 86400e3)) return send(res, 400, { error: '날짜는 오늘부터 60일 전까지(YYYYMMDD)입니다.' });
  if (!hasKey()) return send(res, 200, { error: '법제처 키(LAW_OC)가 비어 있어 법령 변경을 확인할 수 없습니다.', items: [] });
  try {
    const r = await changesOn(date);
    send(res, 200, { ...r, linkedLaws: linkedCount() }, date < today ? 2592000 : 3600);
  } catch (e) {
    send(res, 200, { error: e.reasonText || '법제처에서 변경 목록을 가져오지 못했습니다.', ymd: date, items: [] });
  }
}
