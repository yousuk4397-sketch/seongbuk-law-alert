// 알림: 감시 법령(폐기물관리법·지방세기본법·지방세법과 시행령·시행규칙)의 새 판을 찾고,
// 이번 판에서 바뀐 조문을 성북구 조례가 인용하고 있는지 서버 규칙으로 판정한다(AI를 쓰지 않는다).
import { clip } from './_util.js';
import { WATCH, FIELDS, fieldOf, listVersions, listChangesByDate, getLaw, getOrdinance, dotDate, lawLink, ordinLink } from './_lawapi.js';
import { currentIndex, loadIndex, indexOne } from './_ordindex.js';
import { judge, similarity, hoText, amountShift, shiftText, gradeOf, GRADE_RANK, amounts } from './_citecheck.js';
import { diffSegments } from './_diff.js';

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ''); // 한국 시각 날짜
const short = (t, k = 160) => { const s = String(t || '').replace(/\s*<\s*(?:개정|신설)[^>]*>/g, '').replace(/\s+/g, ' ').trim(); return clip(s, k); };
const daysAgo = (n) => { const d = new Date(Date.now() + 9 * 3600e3 - n * 86400e3); return d.toISOString().slice(0, 10).replace(/-/g, ''); };

// 판 목록은 한 시간 동안 기억한다(함수가 살아 있는 동안)
const verCache = new Map();
async function versionsOf(name) {
  const c = verCache.get(name);
  if (c && Date.now() - c.at < 3600e3) return c.list;
  const list = await listVersions(name);
  verCache.set(name, { at: Date.now(), list });
  return list;
}

// 최근 개정 목록: 공포일이 days 일 안인 판(아직 시행 전이면 「시행 예정」). prev 는 시행일 순으로 바로 앞 판.
export async function recentAlerts(days = 180) {
  const from = daysAgo(days);
  const now = today();
  const errors = [];
  const per = await Promise.all(WATCH.map(async (w) => {
    try { return { w, list: await versionsOf(w.name) }; } catch (e) { errors.push({ name: w.name, reason: e.reasonText || '조회 실패' }); return { w, list: [] }; }
  }));
  const alerts = [];
  for (const { w, list } of per) {
    list.forEach((v, i) => {
      if (v.promulgated < from) return; // 기간 안에 공포된 판만(오래전 공포·나중 시행 판은 그때 알림 대상)
      const prev = list[i + 1];
      if (!prev) return;
      alerts.push({
        mst: v.mst, prevMst: prev.mst, name: v.name, field: w.field, kind: v.kind,
        promulgationNo: v.promulgationNo, promulgated: dotDate(v.promulgated), enforced: dotDate(v.enforced),
        upcoming: v.enforced > now, changeType: v.changeType, link: lawLink(v.mst),
        sortKey: `${v.promulgated}${v.enforced}`,
      });
    });
  }
  alerts.sort((a, b) => b.sortKey.localeCompare(a.sortKey));
  return {
    checkedAt: new Date().toISOString(), days, from: dotDate(from),
    fields: FIELDS.map((f) => ({ id: f.id, label: f.label })),
    watch: WATCH.map((w) => w.name),
    alerts: alerts.map(({ sortKey, ...a }) => a),
    errors,
  };
}

// 이 판(mst)이 감시 법령의 판인지 확인하고, 바로 앞 판을 찾는다(아무 번호로 법제처를 부르지 못하게)
// ---------- 성북구 조례와 연결된 법령(색인 기준) ----------
const sq = (n) => String(n || '').replace(/\s+/g, '');
const famKey = (n) => sq(n).replace(/시행령$|시행규칙$/, '');
let linkCache = null;
function linkedLaws() {
  if (linkCache) return linkCache;
  const direct = new Map(); const fam = new Map();
  for (const o of loadIndex().ordinances) {
    for (const n of new Set([...o.cites.map((c) => c.law), ...o.mentions])) {
      if (/^서울특별시/.test(n)) continue; // 서울시 조례는 법령 변경 목록에 나오지 않는다
      if (!direct.has(sq(n))) direct.set(sq(n), new Set());
      direct.get(sq(n)).add(o.mst);
      if (!fam.has(famKey(n))) fam.set(famKey(n), new Set());
      fam.get(famKey(n)).add(o.mst);
    }
  }
  linkCache = { direct, fam };
  return linkCache;
}
// 이 법령이 성북구 조례와 어떻게 이어지나: direct(조례가 이 법령을 인용) / family(같은 법률의 시행령·시행규칙을 인용) / null
export function linkOf(name) {
  const { direct, fam } = linkedLaws();
  const d = direct.get(sq(name));
  if (d) return { relation: 'direct', ords: d.size };
  const f = fam.get(famKey(name));
  if (f) return { relation: 'family', ords: f.size };
  return null;
}
export const linkedCount = () => { const { direct } = linkedLaws(); return direct.size; };

const ymd8 = (s) => String(s || '').replace(/\D/g, '').slice(0, 8);
// 그날 법제처에 등록된 법령 변경 가운데 성북구 조례와 연결된 것만. 한 법령의 여러 판이 함께 나오면 가장 최근 공포 판 하나.
export async function changesOn(ymd) {
  const rows = await listChangesByDate(ymd);
  const byLaw = new Map();
  for (const r of rows) {
    const id = String(r['법령ID'] || r['법령명한글']);
    const key = `${ymd8(r['공포일자'])}${String(r['법령일련번호']).padStart(10, '0')}`;
    const cur = byLaw.get(id);
    if (!cur || key > cur.key) byLaw.set(id, { key, r });
  }
  const now = today();
  const items = [];
  for (const { r } of byLaw.values()) {
    const name = r['법령명한글'];
    const link = linkOf(name);
    if (!link) continue;
    items.push({
      mst: String(r['법령일련번호']), name, kind: r['법령구분명'] || '', promulgationNo: r['공포번호'] || '',
      promulgated: dotDate(r['공포일자']), enforced: dotDate(r['시행일자']), upcoming: ymd8(r['시행일자']) > now,
      changeType: r['제개정구분명'] || '', relation: link.relation, ords: link.ords, link: lawLink(r['법령일련번호']),
    });
  }
  items.sort((a, b) => (a.relation === b.relation ? b.ords - a.ords : a.relation === 'direct' ? -1 : 1));
  return { ymd, date: dotDate(ymd), changed: byLaw.size, linked: items.length, items };
}

async function findVersion(mst, name) {
  // 법령 이름을 알면(날짜별 변경 목록에서 온 경우) 그 법령의 판 목록에서 찾는다. 성북구 조례와 연결된 법령만 받는다.
  if (name) {
    if (!linkOf(name)) return null;
    const list = await versionsOf(name);
    const i = list.findIndex((v) => v.mst === String(mst));
    return i >= 0 ? { v: list[i], prev: list[i + 1] || null, w: { name, field: fieldOf(name) } } : null;
  }
  for (const w of WATCH) {
    const list = await versionsOf(w.name);
    const i = list.findIndex((v) => v.mst === String(mst));
    if (i >= 0) return { v: list[i], prev: list[i + 1] || null, w };
  }
  return null;
}

// 개정 뒤 공포된 조례의 인용 판정: 조례 문장(인용 주변)이 어느 쪽 항 내용과 맞는지
export function afterModeJudge(c, bp, ap) {
  const ctx = c.snippet || '';
  const simNew = similarity(ctx, ap[c.para] || '');
  const simOld = similarity(ctx, bp[c.para] || '');
  if (simNew >= simOld) return null; // 개정 후 제N항과 맞게 인용(그대로)
  // 개정 전 제N항 내용이 개정 후 몇 항으로 갔는지
  let best = { n: 0, sim: 0 };
  for (const [k, t] of Object.entries(ap)) { const x = similarity(bp[c.para] || '', t); if (x > best.sim) best = { n: Number(k), sim: x }; }
  const moved = best.n && best.n !== c.para && best.sim >= 0.85 ? best.n : null;
  return moved
    ? { status: '개정 뒤 공포됐지만 옛 항 번호', level: 'warn', movedTo: moved, suggestion: `조례 문장은 개정 전 제${c.para}항 내용과 맞습니다. 같은 내용은 개정 후 제${moved}항이므로 「제${moved}항」으로 정비 검토` }
    : { status: '개정 뒤 공포 · 인용한 항 확인', level: 'check', suggestion: `조례 문장이 개정 후 제${c.para}항보다 개정 전 내용과 더 비슷합니다. 맞게 인용했는지 확인` };
}

const kindOf = (a, prevArt) => {
  if (!prevArt) return '신설';
  if (/^제\d+조(?:의\d+)?\s*(?:\([^)]*\))?\s*삭제/.test(a.text) || (a.text.length < 60 && /삭제/.test(a.text))) return '삭제';
  return '개정';
};
const familyOf = (name) => famKey(name);
const cap = (t, k = 8000) => clip(t, k); // 바뀐 조문 칸(접힘·스크롤 상자)은 긴 조문도 거의 끝까지
// 조문을 문장으로 나눈다. 「(…을 말한다. 이하 같다)」처럼 괄호 안의 마침표에서는 나누지 않는다.
export function sentences(text) {
  const out = []; let buf = '';
  for (const part of String(text || '').split(/(\n|(?<=[다지]\.)\s)/)) {
    if (part === '\n' && !/\([^)]*$/.test(buf)) { if (buf.trim()) out.push(buf.trim()); buf = ''; continue; }
    buf += part;
    if (/(?<=[다지]\.)$/.test(buf) || /^\s$/.test(part)) {
      const open = (buf.match(/\(/g) || []).length, close = (buf.match(/\)/g) || []).length;
      if (open <= close && /[다지]\.\s?$/.test(buf)) { out.push(buf.trim()); buf = ''; }
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}

// demo: 시연 사례(_demos.js). 그 조례를 고치기 전 판으로 바꿔 끼우고, 그 조례만 본다.
const DELEG = /조례로\s*(?:달리\s*)?정하/;

// 조례가 법 조문을 직접 인용하지 않고 기준 숫자만 옮겨 적은 경우(예: 「19세 이상의 외국인」).
// 이번 개정으로 법에서 사라진 기준(19세 이상 → 18세 이상)이 이 법을 인용하는 조례 조문에 그대로 남아 있으면 알린다.
// 법이 「할 수 있다」(재량)로 정한 기준이면 개정 검토, 아니면 법과 다른 기준이라 개정 필요.
async function figureConflicts(v, changed, oldBy, ordinances, impacts) {
  const shifts = [];
  for (const c of changed) {
    if (c.kind === '삭제' || !c.p) continue;
    const ap = c.a.paras || {}; const bp = c.p.paras || {};
    for (const k of new Set([...Object.keys(bp), ...Object.keys(ap)])) {
      const b = amounts(bp[k]); const a = amounts(ap[k]);
      const gone = b.filter((x) => !a.includes(x));
      if (gone.length) shifts.push({ title: (c.a.title || '').replace(/\s+/g, ''), article: c.a.no, para: k, gone, now: a.filter((x) => !b.includes(x)), before: bp[k] || '', after: ap[k] || '' });
    }
  }
  if (!shifts.length) return [];
  const users = ordinances.filter((o) => o.cites.some((c) => sq(c.law) === sq(v.name))).slice(0, 6);
  const out = [];
  await Promise.all(users.map(async (o) => {
    let ord;
    try { ord = await getOrdinance(o.mst); } catch { return; }
    for (const art of ord.articles) {
      const have = new Set(amounts(art.text));
      for (const s of shifts) {
        const old = s.gone.filter((x) => have.has(x));
        if (!old.length) continue;
        // 같은 숫자라도 다른 이야기일 수 있다(위원 임기 2년 ≠ 벌칙 2년) → 법 조문 제목(예: 주민투표권)이 조례 조문에도 나와야 한다
        if (s.title.length < 2 || !art.text.replace(/\s+/g, '').includes(s.title)) continue;
        if ([...impacts, ...out].some((x) => x.ordinance.mst === o.mst && x.at.article === art.no && x.shift)) continue; // 같은 조문은 한 번만
        const discretionary = /할\s*수\s*있다/.test(s.after);
        const r = {
          status: discretionary ? '인용하지 않은 조문에 개정 전 기준' : '법과 다른 기준이 조례에 남음',
          level: 'warn', shift: true,
          suggestion: `${shiftText({ old, new: s.now }).replace(/ 조례 반영 검토$/, '')} ${discretionary ? '법이 「할 수 있다」로 정한 기준이므로 반영할지 검토' : '법이 정한 기준과 달라 정비 검토'}`,
          before: { label: `개정 전 ${s.article} 제${s.para}항`, text: short(s.before, 1500) },
          after: { label: `개정 후 ${s.article} 제${s.para}항`, text: short(s.after, 1500) },
        };
        out.push({
          ordinance: { name: o.name, mst: o.mst, link: ordinLink(o.mst), promulgated: dotDate(o.promulgated) },
          at: { article: art.no, title: art.title, paragraph: '' }, cited: `${v.name} ${s.article}제${s.para}항 (기준 숫자)`, snippet: short(art.text, 220),
          mode: o.promulgated >= v.promulgated ? 'after' : 'before', ...r, grade: discretionary ? 'review' : 'must',
        });
      }
    }
  }));
  return out.filter((x) => x.mode === 'before');
}

export async function alertDetail(mst, name = '', demo = null) {
  const found = await findVersion(mst, name);
  if (!found) return { error: name ? '성북구 조례와 연결된 법령의 판이 아닙니다.' : '감시 법령의 판이 아닙니다.' };
  const { v, prev, w } = found;
  if (!prev) return { error: '비교할 앞 판이 없습니다.' };
  const [nw, old] = await Promise.all([getLaw(v.mst), getLaw(prev.mst)]);
  const oldBy = new Map(old.articles.map((a) => [a.no, a]));
  const newBy = new Map(nw.articles.map((a) => [a.no, a]));

  // 바뀐 조문(법제처가 「조문변경여부 Y」로 표시한 것)
  const changed = nw.articles.filter((a) => a.changed).map((a) => {
    const p = oldBy.get(a.movedFrom || a.no);
    return { a, p, kind: kindOf(a, p) };
  });
  const changedSet = new Set(changed.map((c) => c.a.no));
  const movedFrom = new Map(changed.filter((c) => c.a.movedFrom).map((c) => [c.a.movedFrom, c.a.no]));

  // 성북구 조례 인용 판정
  let idx = await currentIndex(12);
  if (demo) {
    const old = await indexOne({ mst: demo.ordMst, name: demo.ord });
    idx = { ...idx, ordinances: old ? [old] : [] };
  }
  const impacts = [];
  for (const o of idx.ordinances) {
    const after = o.promulgated >= v.promulgated; // 조례가 이번 개정 뒤에 공포(고쳐졌을 수 있음)
    for (const c of o.cites) {
      if (sq(c.law) !== sq(v.name)) continue; // 조례 표기와 법제처 이름의 띄어쓰기 차이는 같게 본다
      const moved = movedFrom.get(c.article);
      if (!changedSet.has(c.article) && !moved) continue;
      const before = oldBy.get(c.article);
      const nowArt = newBy.get(moved || c.article);
      const label = `${c.law} ${c.article}${c.para ? `제${c.para}항` : ''}${c.ho || ''}`;
      let r;
      if (moved && !after) {
        r = { status: `조 번호 이동 (${c.article} → ${moved})`, level: 'warn', suggestion: `인용한 「${c.article}」을 「${moved}」로 정비 검토` };
      } else if (c.para) {
        const bp = before?.paras || {}; const ap = nowArt?.paras || {};
        if (after) {
          const same = similarity(bp[c.para] || '', ap[c.para] || '');
          if (same >= 0.97) continue;
          // 조례가 개정 뒤에 공포되었으면, 조례 문장이 개정 후 제N항과 더 닮았는지(맞게 고쳐짐) 개정 전 제N항과 더 닮았는지(옛 번호 그대로) 본다
          const r2 = afterModeJudge(c, bp, ap);
          if (!r2) continue;
          r = r2;
        } else {
          const j = judge(c.para, bp, ap);
          const shift = !j.movedTo ? amountShift(hoText(bp[c.para], c.ho), hoText(ap[c.para], c.ho), c.snippet) : null;
          if (shift) Object.assign(j, { status: '인용한 기준 금액·기간 바뀜', level: 'warn', shift });
          // 법이 조례에 맡기던 문장(「조례로 정하는」)이 이번 개정으로 빠졌으면, 조례가 정한 내용의 근거가 없어진 것
          if (!j.movedTo && DELEG.test(bp[c.para] || '') && !DELEG.test(ap[c.para] || '')) Object.assign(j, { status: '조례 위임 없어짐', level: 'warn', gone: true });
          if (j.level === 'ok') continue;
          r = {
            status: j.status, level: j.level, movedTo: j.movedTo || null, same: j.same, shift: !!j.shift,
            suggestion: j.gone ? `법 ${c.article} 제${c.para}항에서 「조례로 정하는」 위임 문장이 빠졌습니다. 이 조문을 근거로 조례가 정한 내용은 근거가 없어졌으므로 정비(삭제 등) 검토`
              : j.shift ? shiftText(j.shift) : j.movedTo ? `인용한 「제${c.para}항」을 「제${j.movedTo}항」으로 정비 검토 (개정 후 제${c.para}항은 다른 내용)`
              : j.level === 'warn' ? `인용한 제${c.para}항의 내용이 바뀌었습니다. 조례 문맥과 맞는지 검토` : `제${c.para}항 문구가 일부 바뀌었습니다. 인용 취지가 그대로인지 확인`,
          };
        }
        r.before = { label: `개정 전 ${c.article} 제${c.para}항${c.ho || ''}`, text: short(hoText(bp[c.para], c.ho), 1500) || '(없음)' };
        r.after = { label: `개정 후 ${c.article} 제${c.para}항${c.ho || ''}`, text: short(hoText(ap[c.para], c.ho), 1500) || '(없음)' };
        if (r.movedTo) r.moved = { label: `개정 후 ${c.article} 제${r.movedTo}항`, text: short(ap[r.movedTo], 1500) };
      } else {
        if (!nowArt || /삭제/.test(nowArt.text.slice(0, 40)) && nowArt.text.length < 60) {
          r = { status: '인용한 조가 삭제됨', level: 'warn', suggestion: `인용한 「${c.article}」이 삭제되었습니다. 근거 조문을 다시 찾아 정비 검토` };
        } else {
          const same = similarity(before?.text || '', nowArt.text);
          if (same >= 0.97) continue;
          r = after
            ? { same, status: '개정 뒤 조례가 고쳐짐 · 인용한 조 확인', level: 'check', suggestion: `인용한 「${c.article}」이 이번 개정으로 바뀌었습니다. 조례 문맥과 맞는지 확인` }
            : same >= 0.6
              ? { same, status: '인용한 조 문구 일부 바뀜', level: 'check', suggestion: `인용한 「${c.article}」의 문구가 일부 바뀌었습니다. 인용 취지가 그대로인지 확인` }
              : { status: '인용한 조 내용 크게 바뀜', level: 'warn', suggestion: `인용한 「${c.article}」의 내용이 크게 바뀌었습니다. 조례 문맥과 맞는지 검토` };
        }
        r.before = { label: `개정 전 ${c.article}`, text: short(before?.text, 1500) || '(없음)' };
        r.after = { label: `개정 후 ${moved || c.article}`, text: short(nowArt?.text, 1500) || '(없음)' };
      }
      impacts.push({
        ordinance: { name: o.name, mst: o.mst, link: ordinLink(o.mst), promulgated: dotDate(o.promulgated) },
        at: c.at, cited: label, snippet: c.snippet, mode: after ? 'after' : 'before', ...r, grade: gradeOf(r),
      });
    }
  }
  impacts.push(...await figureConflicts(v, changed, oldBy, idx.ordinances, impacts));
  impacts.sort((a, b) => GRADE_RANK[a.grade] - GRADE_RANK[b.grade] || a.ordinance.name.localeCompare(b.ordinance.name));

  // 조례에 맡긴(위임한) 조문이 바뀐 경우: 조례가 직접 인용하지 않아도 새 조례 사항이 생길 수 있다
  const family = familyOf(v.name);
  const related = idx.ordinances
    .map((o) => ({ o, n: o.cites.filter((c) => familyOf(c.law) === family).length + (o.mentions.some((m) => familyOf(m) === family) ? 1 : 0) }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n).slice(0, 8)
    .map((x) => ({ name: x.o.name, mst: x.o.mst, link: ordinLink(x.o.mst) }));
  const delegations = changed
    .filter((c) => c.kind !== '삭제' && /조례로\s*(?:달리\s*)?정/.test(c.a.text))
    .map((c) => {
      const sentence = (sentences(c.a.text).find((s) => /조례로\s*(?:달리\s*)?정/.test(s)) || '').trim(); // 「…까지. 다만, …조례로 정하는…」처럼 단서만
      // 새로 맡긴 조문이거나 내용이 꽤 바뀌었으면 개정 검토, 표현만 조금 바뀌었으면 단순 변경
      const grade = c.kind === '신설' || similarity(c.p?.text || '', c.a.text) < 0.95 ? 'review' : 'minor';
      return { article: c.a.no, title: c.a.title, kind: c.kind, sentence: short(sentence, 600), grade };
    });

  const MAX_DIFF = 40;
  const out = {
    mst: v.mst, prevMst: prev.mst, name: v.name, field: w.field, kind: v.kind,
    promulgationNo: v.promulgationNo, promulgated: dotDate(v.promulgated), enforced: dotDate(v.enforced),
    upcoming: v.enforced > today(), changeType: v.changeType, link: lawLink(v.mst), prevLink: lawLink(prev.mst),
    prevLabel: `${prev.kind} 제${prev.promulgationNo}호 (시행 ${dotDate(prev.enforced)})`,
    reason: short(nw.reason, 2000),
    changed: changed.map((c, i) => ({
      article: c.a.no, title: c.a.title, kind: c.kind, movedFrom: c.a.movedFrom || '',
      diff: i < MAX_DIFF ? diffSegments(cap(c.p?.text || ''), cap(c.a.text)) : null,
    })),
    impacts,
    delegations,
    related,
    summary: {
      changed: changed.length,
      warn: impacts.filter((x) => x.level === 'warn').length,
      check: impacts.filter((x) => x.level === 'check').length,
      delegations: delegations.length,
      ordinances: new Set(impacts.map((x) => x.ordinance.mst)).size,
      must: impacts.filter((x) => x.grade === 'must').length,
      review: impacts.filter((x) => x.grade === 'review').length + delegations.filter((x) => x.grade === 'review').length,
      minor: impacts.filter((x) => x.grade === 'minor').length + delegations.filter((x) => x.grade === 'minor').length,
      grade: '', // 아래에서: 가장 중요한 단계
    },
    targets: [], // 아래에서 채움(AI 검토를 고를 수 있는 조례)
    index: { builtAt: idx.builtAt, refreshed: idx.refreshed.length, pending: idx.pending.length, listError: idx.listError || '' },
    fieldLabel: FIELDS.find((f) => f.id === fieldOf(v.name))?.label || '',
  };
  const s = out.summary;
  s.grade = s.must ? 'must' : s.review ? 'review' : s.minor ? 'minor' : 'none';
  out.targets = reviewTargets(out);
  return out;
}

// 알림 하나에서 AI 검토를 고를 수 있는 성북구 조례: 영향 판정이 나온 조례, 없으면 조례에 맡긴 조문이 바뀐 경우의 관련 조례
// 조례별 중요도는 그 조례에 걸린 판정 중 가장 무거운 것. 개정 필요·개정 검토인 조례가 앞에 온다.
// (화면은 단순 변경·영향 없음 조례에는 AI 초안 버튼을 앞세우지 않는다)
export function reviewTargets(detail) {
  const seen = new Map();
  const heavier = (a, b) => (GRADE_RANK[a] <= GRADE_RANK[b] ? a : b);
  const add = (mst, name, why, grade = 'minor') => {
    const t = seen.get(mst);
    if (t) t.grade = heavier(t.grade, grade);
    else seen.set(mst, { mst, name, why, grade });
  };
  for (const x of detail.impacts) add(x.ordinance.mst, x.ordinance.name, '바뀐 조문 인용', x.grade);
  if (detail.delegations.length) {
    const dg = detail.delegations.map((x) => x.grade || 'minor').reduce(heavier, 'none');
    for (const r of detail.related.slice(0, 3)) add(r.mst, r.name, '이 법령 인용', dg);
  }
  return [...seen.values()].sort((a, b) => GRADE_RANK[a.grade] - GRADE_RANK[b.grade]);
}

export { CIRCLED };
