# 데이터 만들기 스크립트

원본 법령·조례 파일에서 답변 근거 조각(`docs/답변참고문서/청킹`)을 만드는 순서입니다.
모두 Python 3 기본 기능만 씁니다(추가 설치 없음). 명령은 `team_project_05` 폴더에서 실행합니다.

| 순서 | 스크립트 | 하는 일 | 입력 → 출력 |
| --- | --- | --- | --- |
| 1 | `convert.py` | .hwp(국가법령정보센터 XML형)·.docx·.txt 를 .md 로 바꾼다 | `docs/작업자료/원본` → `docs/작업자료/청킹전` |
| 1-1 | `hwp5_convert.py` | 이진 HWP 5.0(첫 바이트 `D0 CF 11 E0`, 예: 조례 별표 첨부) 을 .md 로 바꾼다. 파일 하나씩 | `원본/별표/*.hwp` → `청킹전/별표/*.md` |
| 2 | `clean.py` | 머리말 표·쪽번호 꼬리말 표·겹친 빈 줄을 뺀다 | `청킹전` 안에서 고침 |
| 3 | `build_chunks.py` | 조마다(법령·조례) / `##` 마다(해설) 자르고, 메타데이터·맥락 줄을 붙인다. 삭제 조문 조각은 검색제외 폴더로 보낸다 | `청킹전` → `docs/답변참고문서/청킹`, `docs/작업자료/검색제외조각` |
| 4 | `kw_build.py` | 둘째 줄에 키워드를 넣는다(법령은 규칙으로, 조례·해설은 `data/키워드_수작업.json`) | `청킹` 안에서 고침 |

`build_chunks.py` 는 `chunk.py` 의 자르기 함수를, `kw_build.py` 는 `kw_law.py` 의 키워드 규칙을 가져다 쓴다.

## 실행 예
```
py -I scripts/convert.py docs/작업자료/원본 docs/작업자료/청킹전 보고서_변환.json
py -I scripts/clean.py docs/작업자료/청킹전 보고서_정제.json
py -I scripts/build_chunks.py docs/작업자료/청킹전 docs/답변참고문서/청킹 docs/작업자료/검색제외조각 scripts/data/원문링크.json 보고서_조각.json
py -I scripts/kw_build.py docs/답변참고문서/청킹 보고서_키워드.json --write
```
- 3번은 빈 출력 폴더에 실행한다(이미 있는 조각을 덮어쓰지 않도록).
- `kw_build.py --check` 는 들어 있는 키워드와 다시 만든 키워드가 같은지만 본다.

## 손으로 한 작업 (스크립트로 다시 생기지 않음)
- `청킹전/공동주택관리법/공동주택관리법 개정사례.md` 의 버전 표와 「법령 비교」 절 (2026-11-12 결정 1)
- 사례 문서 2개의 작성자 줄 삭제 (결정 7)
- 조례·해설 조각 키워드 (`data/키워드_수작업.json`)
- 원문 링크 (`data/원문링크.json`, 국가법령정보센터에서 판별로 열리는 것을 확인함)
- 별표 조각 키워드(`data/키워드_수작업.json` 에 함께 들어 있음). 별표는 `build_chunks.py ... _별표` 처럼 마지막 인자로 별표만 만들 수 있다

원본을 다시 변환하면(1번) 위 손작업이 사라지므로, 1번은 새 원본을 더할 때만 그 파일에 대해 실행한다.

## 성북구 조례 법령 인용 색인 다시 만들기 (알림함용)

알림함은 `docs/서비스데이터/성북구_조례_법령인용색인.json` 에서 「어느 성북구 조례가 감시 법령의 어느 조·항을 인용하는지」를 찾는다.
색인 뒤에 바뀐 조례는 알림을 열 때 법제처에서 다시 받아 채우지만(한 번에 12개까지), 조례가 많이 바뀌었으면 색인을 새로 만든다.

법제처는 등록된 서버(Vercel)에서 온 요청만 받으므로, Vercel **미리보기 배포**의 `/api/ordindex` 를 불러 만든다(실제 사이트에서는 막혀 있다).

```
VERCEL_BYPASS=<자동화용 보호 우회 키> node scripts/build_ordindex.mjs https://<미리보기 주소>
```
- 우회 키: Vercel 프로젝트 → Settings → Deployment Protection → Protection Bypass for Automation
- 감시 법령을 바꾸려면 `api/_lawapi.js` 의 `FIELDS` 를 고치고 색인을 다시 만든다.

## 법제처에서 조문 받아 근거 조각 만들기 (HWP 원본 없이)

새 법령·조례 사례를 더할 때, 법제처에서 바로 조문을 받아 `docs/답변참고문서/청킹` 과 같은 형식의 조각(.md)을 만든다.
위 색인과 같이 Vercel **미리보기 배포**의 `/api/lawtext` 를 거친다(실제 사이트에서는 막혀 있다).

```
VERCEL_BYPASS=<우회 키> node scripts/fetch_chunks.mjs https://<미리보기 주소> docs/답변참고문서/청킹/지방세법 law 지방세법 200182 제115조 "개정 후 (법률 제15292호)" reason
VERCEL_BYPASS=<우회 키> node scripts/fetch_chunks.mjs https://<미리보기 주소> docs/답변참고문서/청킹/지방세법 ordin 1234059 all "현행"
```
- `law <법령명> <판 번호> <조문들|all> <버전 설명> [reason]`: 판 번호(법령일련번호)는 `/api/lawtext?name=지방세법&versions=1` 로 찾는다. `reason` 을 붙이면 제개정이유도 조각으로 만든다.
- `ordin <자치법규일련번호> <조문들|all> <버전 설명>`: 성북구 조례 일련번호는 인용 색인 파일의 `mst` 에 있다.
- 새 폴더를 만들었으면 `api/_docs.js` 의 `SUB_DIRS` 에 더한다.
- 감시 법령(`api/_lawapi.js` 의 `WATCH`)만 받을 수 있다.
