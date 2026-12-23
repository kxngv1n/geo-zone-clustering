<div align="center">

# geo-zone-clustering

도시의 장소 데이터를 하루 동선 단위 권역으로 나누는 지리적 군집화

[![CI](https://github.com/kxngv1n/geo-zone-clustering/actions/workflows/ci.yml/badge.svg)](https://github.com/kxngv1n/geo-zone-clustering/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A522.18-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![deps](https://img.shields.io/badge/runtime%20deps-0-brightgreen)
![data](https://img.shields.io/badge/data-OpenStreetMap-7EBC6F?logo=openstreetmap&logoColor=white)

</div>

<p align="center"><img src="docs/img/zones-4cities.svg" alt="서울·부산·도쿄·오사카 권역" width="100%"></p>

## Summary

여행 일정은 하루를 한 권역 안에서 보내야 이동이 줄어든다. 처음에는 권역을 사람이 이름으로 적어 두었는데, 이 목록에는 좌표가 없어서 어떤 장소가 그 권역에 속하는지 코드로 확인할 수 없었고, 후보 장소가 하나도 없는 권역이 배정되기도 했다. 그러면 LLM은 권역을 벗어나거나 없는 장소를 지어냈다.

그래서 순서를 바꿨다. 후보 장소를 위치로 묶고, 그 묶음을 권역으로 쓴다. 먼 외곽 장소를 먼저 제외하고, k-means++를 시드 5개로 돌려 가장 촘촘한 결과를 고른 뒤, 장소가 8곳 미만인 묶음은 가까운 묶음에 합치고, 이름은 장소명 투표로 붙인다. 이렇게 만든 권역은 모두 좌표와 후보 장소를 가진다.

실서비스에서는 20개 도시, 66개 권역을 이 방식으로 만들었고 동선 검증([travel-route-repair](https://github.com/kxngv1n/travel-route-repair))의 기준으로 썼다. 이 저장소는 OpenStreetMap 장소 3,192곳으로 같은 과정을 재현한다. 근교 당일치기 장소가 섞인 경우 일반 k-means는 도심 권역이 2–4개만 남았고, 이 방식은 네 도시 모두 5개를 유지했다.

## 결과

### 실서비스 적용 (2026)

사람이 적은 권역 이름 목록을 장소 데이터에서 만든 권역표로 바꿨다. 20개 도시, 66개 권역이 모두 중심 좌표, p80 반경, 카테고리별 장소 수를 가진다. 이 표가 있어서 "이 장소가 배정된 권역 안에 있는가"를 코드로 판정할 수 있게 됐고, travel-route-repair의 `zone-miss` 규칙과 후보가 적은 권역 판정이 이 값을 쓴다.

### 공개 데이터로 재현 (`npm run evaluate`)

OpenStreetMap에서 서울, 부산, 도쿄, 오사카의 장소 3,192곳을 받아 그대로 돌렸다. 외곽 문제를 보려고 실제 근교 명소(가마쿠라, 요코하마, 디즈니랜드, 교토, 나라, 수원화성 등)의 좌표를 섞은 경우도 비교했다.

<p align="center"><img src="docs/img/tokyo-outskirts.svg" alt="도쿄, 일반 k-means와 이 방식 비교" width="100%"></p>

| 도시 + 근교 당일치기 | 일반 k-means (k=5) | 이 방식 |
|---|---|---|
| 도쿄 | 도심 권역 3/5, 최대 반경 8.2km | 도심 권역 5/5, 최대 반경 3.0km |
| 오사카 | 도심 권역 2/5, 장소 8곳 미만 권역 3개 | 도심 권역 5/5, 8곳 미만 권역 0개 |
| 서울 | 도심 권역 4/5, 8곳 미만 권역 1개 | 도심 권역 5/5 |
| 부산 | 도심 권역 5/5, 최대 반경 5.8km | 5/5, 최대 반경 4.6km |

근교를 섞지 않은 원래 데이터에서도 네 도시 모두 최대 반경이 줄었다(오사카 3.3km에서 1.8km). 도시 하나를 처리하는 데 11–46ms가 걸린다(장소 471–1,174곳, 시드 5회 포함).

## 동작 방식

```mermaid
flowchart LR
  A[도시 장소] --> B[k 결정]
  B --> C[외곽 제외]
  C --> D[k-means++]
  D --> E[작은 묶음 병합]
  E --> F[이름 투표]
  F --> G[권역표]
```

| 단계 | 하는 일 | 이유 | 설계 기록 |
|---|---|---|---|
| k 결정 | 사람이 적은 이름 수와 장소 수÷8 중 작은 값 | 장소보다 권역을 많이 만들면 빈 권역이 다시 생긴다 | [0005](docs/decisions/0005-inventory-bounds-k.md) |
| 외곽 제외 | 중앙값 중심에서 거리 92번째 백분위수 바깥을 뺀다. 6km 안쪽은 항상 남긴다 | 외곽 몇 곳이 권역 하나를 차지하는 것을 막는다 | [0002](docs/decisions/0002-trim-the-tail-first.md) |
| k-means++ | 하버사인 거리, 시드 고정, 5회 중 관성 최소 | 같은 입력이면 같은 표가 나와서 다시 만들어도 변경 내역을 읽을 수 있다 | [0001](docs/decisions/0001-zones-from-candidates.md) |
| 병합 | 8곳 미만 묶음을 가장 가까운 묶음에 합친다 | 장소를 버리지 않고, 도시 전체가 한 권역으로 뭉치지도 않는다 | [0003](docs/decisions/0003-merge-thin-clusters.md) |
| 이름 | 이름 토큰 득표가 많은 쌍부터 하나씩 확정하고 여행사·티켓샵은 제외. 표가 없으면 대표 명소 이름으로 "○○ 일대" | 좌표 평균은 같은 이름의 지점 몇 곳에 끌려간다 | [0004](docs/decisions/0004-label-by-vote.md) |

## 실행

```bash
git clone https://github.com/kxngv1n/geo-zone-clustering && cd geo-zone-clustering
npm install          # 개발용 typescript, @types/node
npm test             # 테스트 12개 (합성 데이터 + 실제 데이터)
npm run demo         # 네 도시 권역표 출력
npm run evaluate     # 일반 k-means와 비교
npm run figures      # 위 그림 다시 그리기
```

```ts
import { buildZones } from "geo-zone-clustering";

const report = buildZones(pois, {
  labels: [{ name: "아사쿠사/우에노", tokens: ["아사쿠사", "浅草", "우에노", "上野"] }, /* … */],
});
report.zones; // [{ label, labelSource, lat, lng, radius, n, cats, memberIds }]
```

<details>
<summary><code>npm run demo</code> 출력 (일부)</summary>

```
■ 도쿄 · POI 1174 · k=5 · trimmed 93 · merged 0 · zones 5
  ● 아사쿠사/우에노           n= 235  r=2.75km  (35.71284, 139.7793)  관광118 자연39 쇼핑38
  ● 하라주쿠/오모테산도         n= 219  r=2.70km  (35.66278, 139.70196)  관광89 자연57 쇼핑38
  ● 신주쿠/시부야            n= 228  r=2.90km  (35.70942, 139.71167)  관광69 식사61 쇼핑48
  ● 아키하바라/도쿄역          n= 259  r=2.60km  (35.67534, 139.7684)  관광123 쇼핑44 자연42
  ● 오다이바/시나가와          n= 140  r=3.06km  (35.63462, 139.75043)  관광43 자연36 식사33

■ 부산 · POI 471 · k=5 · trimmed 37 · merged 0 · zones 5
  ○ 덕포동 팽나무 일대         n=  29  r=4.52km  (35.19202, 128.99534)  쇼핑13 식사6 액티비티3
  ● 해운대/광안리            n= 101  r=3.46km  (35.16192, 129.13657)  식사31 힐링21 관광19
  ● 남포동/광복             n=  96  r=3.01km  (35.10209, 129.03075)  식사27 관광26 힐링16
  ● 서면/전포              n= 102  r=3.00km  (35.15154, 129.06752)  식사39 관광22 힐링20
  ○ 금강공원 일대            n= 106  r=2.57km  (35.20914, 129.081)  식사69 힐링10 자연8

● label won by vote   ○ named after its most landmark-like member
```
</details>

## 설계 기록

| # | 결정 |
|---|---|
| [0001](docs/decisions/0001-zones-from-candidates.md) | 권역은 후보 장소를 묶어서 만든다 |
| [0002](docs/decisions/0002-trim-the-tail-first.md) | 외곽 장소를 먼저 제외한다 |
| [0003](docs/decisions/0003-merge-thin-clusters.md) | 작은 묶음은 가까운 묶음에 합친다 |
| [0004](docs/decisions/0004-label-by-vote.md) | 권역 이름은 장소명 투표로 정한다 |
| [0005](docs/decisions/0005-inventory-bounds-k.md) | 권역 수는 장소 수로 제한한다 |

## 코드 리뷰 노트

[legacy/](legacy)의 원본 생성 스크립트를 독립 모듈로 옮기면서 바꾼 점이다.

| 원래 코드 | 이 저장소 | 이유 |
|---|---|---|
| DB 조회, 파일 쓰기, 알고리즘이 한 스크립트에 있음 | `buildZones()` 순수 함수와 입출력 스크립트로 분리 | 알고리즘만 따로 테스트하고 데이터 출처를 바꿀 수 있게 |
| 엔진 소스에서 정규식으로 이름 목록을 읽음 | `ZoneLabel[]`로 입력, `tokens`로 원어·별칭 지원 | 음역 차이를 데이터로 해결하고 소스 파싱을 없애려고 |
| 결과에 소속 장소 목록이 없음 | `memberIds`, `labelSource` 포함 | 어떤 장소가 왜 그 권역에 들어갔는지 추적하고 그림으로 그릴 수 있게 |
| 재배포할 수 없는 Google 장소 데이터 | OpenStreetMap 데이터와 재수집 스크립트 | 누구나 README의 숫자를 다시 계산할 수 있게 |
| 결과표를 눈으로 확인 | 합성·실제 데이터 테스트 12개, 일반 k-means 비교 실험 | 단계마다 무엇을 막는지 숫자로 보이게 |

## 한계와 다음 단계

권역 수는 사람이 적은 이름 수를 넘지 않는다. 실루엣 점수나 하루 이동 비용으로 도시마다 적절한 권역 수를 데이터에서 고르는 것이 다음 작업이다.

거리는 직선거리로 잰다. 강이나 철도, 산으로 끊긴 지역도 가까우면 한 권역이 된다. 서울에서 한강 남북이 한 권역으로 묶이는 경우가 이 때문이다. 대중교통 이동 시간으로 거리를 바꾸면 실제로 하루에 다닐 수 있는 범위로 나뉜다.

이름 투표에서 표를 못 받은 권역은 대표 장소 이름을 원어 그대로 쓴다(`南蛮文化館 일대`). 지명 사전이나 행정구역 이름으로 바꿀 수 있다.

장소가 바뀌면 표를 처음부터 다시 만든다. 시드가 고정돼 있어 결과는 안정적이지만, 새 장소만 가장 가까운 권역에 넣는 증분 갱신이 운영 비용 면에서 낫다.

## 개발 기록

원래 코드는 2026년 8월에 직접 작성했다. 이 모듈과 관련된 원본 커밋 7개는 [docs/HISTORY.md](docs/HISTORY.md)에 날짜와 당시 메시지 그대로 옮겼고, 원본 소스(gen-zone-coords.mjs)는 [legacy/](legacy)에 수정 없이 두었다. 이 저장소는 그 코드를 독립 모듈로 옮기면서 순수 함수로 바꾸고 테스트, 실험, 문서를 붙인 것이다. 정리 과정에는 AI 코딩 도구(Claude Code)를 함께 썼다.

## 배경

LLM 기반 여행 일정 생성을 연구하면서 만든 모듈이다. 일정 전체는 "LLM은 후보 안에서 고르기만 하고, 이동·시간·예산처럼 틀리면 안 되는 제약은 코드가 검증한다"는 구조로 설계했고, 2026년 웹·iOS·Android 서비스에 적용해 검증했다. 이 저장소는 그중 권역 생성 부분이다.

같은 연구의 다른 모듈: [travel-route-repair](https://github.com/kxngv1n/travel-route-repair) (동선 수리), [taste-vector-scoring](https://github.com/kxngv1n/taste-vector-scoring) (개인화 점수), 여행 성향 테스트, LLM 일정 검증기 (순차 공개)

---

<sub>Code: MIT License · Data: © OpenStreetMap contributors, ODbL 1.0 · © 2026 Kangbin Kim (김강빈) · 인하대학교 산업경영공학과</sub>
