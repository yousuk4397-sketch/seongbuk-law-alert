// 성북구 조례 법령 인용 색인 다시 만들기 → docs/서비스데이터/성북구_조례_법령인용색인.json
// 법제처는 등록된 서버(Vercel)에서 온 요청만 받으므로, Vercel 미리보기 배포의 /api/ordindex 를 60개씩 불러 모은다.
// 실행: node scripts/build_ordindex.mjs <미리보기 주소>
//   미리보기가 Vercel 로그인으로 잠겨 있으면 환경 변수 VERCEL_BYPASS 에 「자동화용 보호 우회」 키를 넣는다(Vercel 프로젝트 Settings → Deployment Protection).
import fs from 'node:fs';
import path from 'node:path';

const base = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https:\/\//.test(base)) { console.error('사용법: node scripts/build_ordindex.mjs https://<미리보기 주소>'); process.exit(1); }
const headers = process.env.VERCEL_BYPASS ? { 'x-vercel-protection-bypass': process.env.VERCEL_BYPASS } : {};
const STEP = 60;

const scanned = {};
const ordinances = [];
let total = Infinity;
for (let from = 0; from < total; from += STEP) {
  const r = await fetch(`${base}/api/ordindex?from=${from}&to=${from + STEP}`, { headers });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (j.error) { console.error(`${from}번째부터 실패: ${j.error}`); process.exit(1); }
  if (j.errors.length) { console.error(`${from}번째부터: 받지 못한 조례 ${j.errors.length}개 — 잠시 뒤 다시 실행하세요`, j.errors); process.exit(1); }
  total = j.total;
  Object.assign(scanned, j.scanned);
  ordinances.push(...j.entries);
  console.log(`${j.from}~${j.to} / ${j.total}: 감시 법령을 인용하는 조례 ${j.entries.length}개`);
}
const out = { builtAt: new Date().toISOString(), total, scanned, ordinances: ordinances.sort((a, b) => a.name.localeCompare(b.name)) };
const file = path.join('docs', '서비스데이터', '성북구_조례_법령인용색인.json');
fs.writeFileSync(file, `${JSON.stringify(out, null, 1)}\n`);
console.log(`저장: ${file} (조례 ${total}개 중 ${ordinances.length}개, 인용 ${ordinances.reduce((n, o) => n + o.cites.length, 0)}곳)`);
