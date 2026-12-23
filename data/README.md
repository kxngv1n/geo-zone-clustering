# 데이터

OpenStreetMap에서 수집한 네 도시의 장소 3,192곳이다. 2026-12-23에 [`scripts/fetch-osm.ts`](../scripts/fetch-osm.ts)로 수집했다.

| 파일 | 장소 수 |
|---|---:|
| `seoul.json` | 1,043 |
| `busan.json` | 471 |
| `tokyo.json` | 1,174 |
| `osaka.json` | 504 |

| 필드 | 내용 |
|---|---|
| `id` | OpenStreetMap 객체 유형의 첫 글자와 번호 |
| `name` | 장소 이름. 한국어 이름이 등록되어 있으면 한국어로 표기 |
| `local` | 현지 문자로 표기한 이름(있는 경우) |
| `lat`, `lng` | 위도와 경도 |
| `cat` | 범주(관광, 자연, 식사, 쇼핑, 힐링, 액티비티) |
| `wd` | 위키데이터 항목이 있으면 1(있는 경우에만 표기) |

실서비스에서는 Google Places에서 선별한 장소 목록을 사용했으며, 이 목록은 재배포할 수 없다. 저장소의 결과를 누구나 재현할 수 있도록 OpenStreetMap 데이터로 다시 평가했다.

## 라이선스

© OpenStreetMap contributors. [Open Database License(ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/)을 따른다.
