// 조례 본문에서 감시 법령 인용을 뽑는다.
// - 「지방세기본법 시행령」 제62조의2제5항 처럼 이름을 직접 쓴 인용
// - 「지방세기본법 시행령」(이하 "영"이라 한다) 처럼 약칭을 정한 뒤 「영 제62조의2제5항」으로 쓴 인용
// - 「지방세법」 제4조 및 같은 법 시행령 제3조 및 제4조 처럼 「같은 법」으로 이어 쓴 인용
import { clip } from './_util.js';
import { WATCH_NAMES } from './_lawapi.js';

const ART = '제\\d+조(?:의\\d+)?';
const PARA = '제\\d+항';
const HO = '제\\d+호(?:의\\d+)?';

// 약칭 정의: 「지방세기본법」(이하 "법"이라 한다)
function aliases(text) {
  const map = {};
  const re = /「([^」]{2,40})」\s*(?:\([^()]{0,30}\))?\s*\(\s*이하\s*["“'‘]?\s*([^"”'’()]{1,8}?)\s*["”'’]?\s*(?:이)?라\s*한다\s*\)/g;
  for (const m of text.matchAll(re)) map[m[2].trim()] = m[1].trim();
  return map;
}

const short = (t, k = 140) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return clip(s, k); };
const num = (s) => (s ? Number(String(s).match(/\d+/)[0]) : null);

// 인용된 이름의 종류: 법령(법률·대통령령·부령) / 서울시 조례·규칙 / 성북구 자치법규(자기 자신 등, 뺀다) / 그 밖(뺀다)
export function nameKind(name) {
  const n = String(name || '').trim();
  if (/성북구/.test(n)) return 'self';
  if (/^서울특별시\s.*(?:조례|규칙)$/.test(n)) return 'seoul';
  // 「주민조례발안에 관한 법률」처럼 이름에 「조례」가 들어간 법률도 있다 → 끝말로만 가린다. 「…규정」은 대통령령(예: 지방공무원 적극행정 운영규정)
  if (/(?:법|법률|령|규칙|규정)$/.test(n) && !/조례$/.test(n) && n.length <= 40) return 'law';
  return '';
}

// ord: parseOrdinance 결과. opts.all: 감시 법령뿐 아니라 모든 법령·서울시 조례 인용을 뽑는다(전체 목록용)
// 반환: { aliases, cites:[{law, article, para, ho, at:{article,title,paragraph}, snippet}], mentions:[법령명] }
export function extractCitations(ord, opts = {}) {
  const keep = opts.all ? (n) => ['law', 'seoul'].includes(nameKind(n)) : (n) => WATCH_NAMES.has(n);
  const all = ord.articles.map((a) => a.text).join('\n');
  const alias = aliases(all);
  const aliasKeys = Object.keys(alias).sort((a, b) => b.length - a.length);
  const cites = [];
  const mentions = new Set();
  // 법령 이름 자리: 「…」 / 같은 법(시행령·시행규칙) / 약칭(앞에 한글이 붙지 않은 낱말) 뒤에 「시행령」「시행규칙」이 붙을 수도 있다
  const aliasAlt = aliasKeys.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  // 약칭이 없어도 묶음 번호가 밀리지 않도록 약칭 자리는 늘 둔다(없으면 아무것에도 맞지 않는 (?!))
  const LAWREF = `「([^」]{2,40})」|(같은\\s*법)(?:\\s*(시행령|시행규칙))?|같은\\s*(영|규칙)|(?<![가-힣])(${aliasAlt || '(?!)'})(?:\\s+(시행령|시행규칙))?(?=\\s*제\\d)`;
  const head = new RegExp(`(?:${LAWREF})\\s*(?:\\([^()]{0,40}\\)\\s*)?(${ART})?\\s*(${PARA})?\\s*(${HO})?`, 'g');
  const cont = new RegExp(`^\\s*(?:,|및|와|과|또는|ㆍ|·)\\s*(${ART})?\\s*(${PARA})?\\s*(${HO})?`);

  for (const a of ord.articles) {
    const units = Object.keys(a.paras).length ? Object.entries(a.paras) : [['', a.text]];
    for (const [pn, text] of units) {
      let last = ''; // 바로 앞에 나온 법령(「같은 법」 풀이용)
      for (const m of text.matchAll(head)) {
        const [, quoted, same, sameSub, sameAlias, al, alSub, art, para, ho] = m;
        let law = '';
        if (quoted) law = quoted.trim();
        else if (same) law = last ? `${last.replace(/ 시행령$| 시행규칙$/, '')}${sameSub ? ` ${sameSub}` : ''}` : '';
        else if (sameAlias) law = alias[sameAlias] || '';
        else if (al) law = alias[al] ? `${alias[al]}${alSub ? ` ${alSub}` : ''}` : '';
        if (!law) continue;
        last = law;
        if (!keep(law)) continue;
        if (!art) { mentions.add(law); continue; }
        const at = { article: a.no, title: a.title, paragraph: pn ? '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'[Number(pn) - 1] : '' };
        const snippet = short(text);
        const push = (ar, pa, h) => cites.push({ law, article: ar, para: num(pa), ho: h || null, at, snippet });
        push(art, para, ho);
        // 「제3조 및 제4조」, 「제2항 및 제3항」처럼 이어 쓴 인용
        let rest = text.slice(m.index + m[0].length);
        let curArt = art;
        for (let k = 0; k < 6; k++) {
          const c = rest.match(cont);
          if (!c || !(c[1] || c[2])) break;
          if (c[1]) curArt = c[1];
          push(curArt, c[2], c[3]);
          rest = rest.slice(c[0].length);
        }
      }
    }
  }
  // 같은 자리 같은 인용은 한 번만
  const seen = new Set();
  const uniq = cites.filter((c) => { const k = `${c.law}|${c.article}|${c.para}|${c.ho}|${c.at.article}|${c.at.paragraph}`; return seen.has(k) ? false : seen.add(k); });
  for (const c of uniq) mentions.add(c.law);
  return { aliases: alias, cites: uniq, mentions: [...mentions] };
}
