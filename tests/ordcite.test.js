// 조례 본문에서 감시 법령 인용 뽑기: 약칭(법·영), 「같은 법」, 이어 쓴 조문
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractCitations } from '../api/_ordcite.js';
import { parseOrdinance, splitOrdParas, parseLaw } from '../api/_lawapi.js';

const ord = (text) => ({ articles: [{ no: '제3조', title: '정의', text, paras: splitOrdParas(text) }] });
const list = (r) => r.cites.map((c) => `${c.law} ${c.article}${c.para ? `제${c.para}항` : ''}${c.ho || ''}`);

test('약칭 「법」과 「같은 법 시행규칙」, 「법 시행령」을 풀어 읽는다', () => {
  const r = extractCitations(ord('제3조(정의) 「폐기물관리법」(이하 "법"이라 한다) 제14조의5 및 같은 법 시행규칙 제16조의3제2항제3호에 따른다. 법 시행령 제8조의5에 따라 지원한다.'));
  assert.deepEqual(list(r), ['폐기물관리법 제14조의5', '폐기물관리법 시행규칙 제16조의3제2항제3호', '폐기물관리법 시행령 제8조의5']);
});

test('「제4조, 제6조제2호 및 같은 법 시행령 제3조 및 제4조」처럼 이어 쓴 인용', () => {
  const r = extractCitations(ord('「지방세법」 제4조, 제6조제2호 및 같은 법 시행령 제3조 및 제4조에 따른다.'));
  assert.deepEqual(list(r), ['지방세법 제4조', '지방세법 제6조제2호', '지방세법 시행령 제3조', '지방세법 시행령 제4조']);
});

test('감시하지 않는 법령과 「방법」 같은 낱말 속 「법」은 인용으로 보지 않는다', () => {
  const r = extractCitations(ord('「지방세기본법」(이하 "법"이라 한다)과 「민법」 제2조의 방법 제3조에 따른다.'));
  assert.deepEqual(list(r), []);
  assert.deepEqual(r.mentions, ['지방세기본법']);
});

test('항으로 나뉜 조례: 인용 위치(항)를 기록한다', () => {
  const r = extractCitations(ord('제3조(정의) ① 「지방세기본법 시행령」(이하 "영"이라 한다) 제1조에 따른다.② 영 제62조의2제5항에 따라 선정한다.'));
  assert.equal(r.cites[1].at.paragraph, '②');
  assert.equal(list(r)[1], '지방세기본법 시행령 제62조의2제5항');
});

test('법제처 응답 읽기: 조례 조문 번호·항, 법령 조문 변경 표시', () => {
  const o = parseOrdinance({ LawService: { 자치법규기본정보: { 자치법규명: '조례', 자치법규일련번호: '1', 공포일자: '20160519' }, 조문: { 조: [
    { 조문번호: ['000802', '000802'], 조제목: '납기', 조내용: '제8조의2(납기)① 첫째.② 둘째.', 조문여부: 'Y' },
  ] } } });
  assert.equal(o.articles[0].no, '제8조의2');
  assert.deepEqual(Object.keys(o.articles[0].paras), ['1', '2']);
  const l = parseLaw({ 법령: { 기본정보: { 법령명_한글: '지방세법', 공포번호: '15292' }, 조문: { 조문단위: [
    { 조문여부: '조문', 조문번호: '115', 조문제목: '납기', 조문변경여부: 'Y', 조문이동이전: '000000', 조문내용: '제115조(납기)',
      항: [{ 항번호: '①', 항내용: '① 납기는 다음과 같다.', 호: [{ 호번호: '3.', 호내용: '3. 주택: 20만원 이하' }] }] },
  ] } } }, '200182');
  assert.equal(l.articles[0].no, '제115조');
  assert.equal(l.articles[0].changed, true);
  assert.equal(l.articles[0].movedFrom, '');
  assert.match(l.articles[0].paras[1], /3\. 주택: 20만원 이하/);
});

test('전체 목록용: 이름에 「조례」가 든 법률, 「…규정」 대통령령도 법령으로 본다', async () => {
  const { nameKind } = await import('../api/_ordcite.js');
  assert.equal(nameKind('주민조례발안에 관한 법률'), 'law');
  assert.equal(nameKind('지방공무원 적극행정 운영규정'), 'law');
  assert.equal(nameKind('서울특별시 주차장 설치 및 관리 조례'), 'seoul');
  assert.equal(nameKind('서울특별시 성북구 구세 조례'), 'self');
  assert.equal(nameKind('어느 위원회'), '');
});
