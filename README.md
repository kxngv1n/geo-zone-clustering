<div align="center">

# geo-zone-clustering

**도시의 장소 데이터를 하루 동선 단위의 권역으로 나누는 지리적 군집화 모듈**

[![CI](https://github.com/kxngv1n/geo-zone-clustering/actions/workflows/ci.yml/badge.svg)](https://github.com/kxngv1n/geo-zone-clustering/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-%E2%89%A522.18-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Data](https://img.shields.io/badge/data-OpenStreetMap-7EBC6F?logo=openstreetmap&logoColor=white)
[![License](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

<p align="center"><img src="docs/img/tokyo-outskirts.svg" alt="도쿄 데이터에서 k-means++와 제안 방식의 비교" width="100%"></p>
<p align="center"><sub>[그림 1] 근교 당일치기 장소가 섞인 도쿄 데이터의 군집화 결과. k-means++에서는 근교 장소가 군집 2개를 차지해 도심 권역이 3개로 줄고, 제안 방식은 5개를 유지한다.</sub></p>

## 초록

여행 일정에서 이동 거리를 줄이려면 하루를 하나의 권역 안에서 구성해야 한다. 초기에는 권역을 이름 목록으로 관리했으나, 목록에 좌표가 없어 장소의 소속을 코드로 판정할 수 없었고 후보 장소가 하나도 없는 권역이 배정되기도 했다. 이 저장소는 후보 장소의 좌표를 먼저 군집화하고, 그 결과를 권역으로 정의한다.

처리 절차는 외곽 장소 제외, k-means++ 군집화, 소규모 군집 병합, 다수결 기반 명칭 부여의 네 단계로 구성된다. OpenStreetMap에서 수집한 서울, 부산, 도쿄, 오사카의 장소 3,192곳으로 평가했다. 근교 당일치기 장소가 섞인 조건에서 재시작 횟수를 맞춘 k-means++의 도심 권역은 서울 3개, 도쿄 3개, 오사카 2개로 줄었으나, 제안 방식은 네 도시 모두 5개를 유지했다. 실서비스에서는 이 방식으로 20개 도시의 권역 66개를 생성해 동선 검증 모듈 [travel-route-repair](https://github.com/kxngv1n/travel-route-repair)의 판정 기준으로 사용했다.

<details>
<summary><b>Abstract (English)</b></summary>

Keeping each day of a trip inside one area reduces travel. Areas maintained as a hand-written list of names have no coordinates, so membership cannot be checked in code, and an area without any candidate place can still be assigned. This repository clusters candidate places first and defines the clusters as zones. The pipeline trims outlying places, runs k-means++, merges undersized clusters, and assigns names by majority vote. It was evaluated on 3,192 OpenStreetMap places in Seoul, Busan, Tokyo, and Osaka. When day-trip destinations were mixed in, k-means++ with the same number of restarts kept only 3, 5, 3, and 2 of 5 city-core zones respectively, while the pipeline kept all 5 in every city. In a live service, the method produced 66 zones for 20 cities, which serve as the reference table for route validation in travel-route-repair.

</details>

### 주요 결과

근교 당일치기 장소를 추가한 조건의 결과다. 두 방식 모두 같은 시드 5개로 재시작하고 관성이 가장 작은 결과를 사용했다.

| 도시 | 도심 권역 수<br>k-means++ | 도심 권역 수<br>제안 방식 | 최대 반경<br>k-means++ | 최대 반경<br>제안 방식 |
|---|:-:|:-:|---:|---:|
| 서울 | 3 / 5 | **5 / 5** | 8.9km | **4.3km** |
| 부산 | 5 / 5 | 5 / 5 | 5.7km | **4.6km** |
| 도쿄 | 3 / 5 | **5 / 5** | 20.3km | **3.0km** |
| 오사카 | 2 / 5 | **5 / 5** | 3.8km | **2.4km** |

## 1. 배경과 문제 정의

권역표는 일정 생성 엔진이 하루를 배정하는 단위이자, 생성된 일정이 배정 권역을 벗어났는지 판정하는 기준이다. 따라서 다음 세 조건을 만족해야 한다.

| 조건 | 내용 | 이름 목록 방식의 문제 |
|:-:|---|---|
| R1 | 모든 권역이 중심 좌표와 반경을 가진다 | 좌표가 없어 소속 판정이 불가능했다 |
| R2 | 모든 권역이 하루 일정을 구성할 수 있는 수의 후보를 가진다(최소 8곳) | 후보가 없는 권역이 배정되면 LLM이 권역을 벗어나거나 존재하지 않는 장소를 생성했다 |
| R3 | 같은 입력에서 항상 같은 권역표가 생성된다 | 후보가 바뀔 때마다 이름을 수동으로 맞추어야 했다 |

## 2. 방법

```mermaid
flowchart LR
  A["장소 데이터"] --> B["권역 수 결정"]
  B --> C["외곽 장소 제외"]
  C --> D["k-means++<br/>재시작 5회"]
  D --> E["소규모 군집 병합"]
  E --> F["명칭 부여"]
  F --> G["권역표"]
```

| 단계 | 처리 내용 | 목적 | 결정 기록 |
|---|---|---|:-:|
| 권역 수 결정 | 등록된 이름 수와 장소 수 ÷ 8 중 작은 값을 $k$ 로 사용 | 후보가 부족한 권역의 생성 방지(R2) | [0005](docs/decisions/0005-inventory-bounds-k.md) |
| 외곽 장소 제외 | 중앙값 중심에서의 거리가 92번째 백분위수를 넘는 장소를 제외. 6km 이내는 항상 유지 | 소수의 외곽 장소가 군집을 차지하는 현상 방지 | [0002](docs/decisions/0002-trim-the-tail-first.md) |
| 군집화 | 하버사인 거리 기반 k-means++ [1]. 고정된 시드 5개로 실행하고 관성이 가장 작은 결과를 선택 | 재현 가능한 권역표 생성(R3) | [0001](docs/decisions/0001-zones-from-candidates.md) |
| 병합 | 장소가 8곳 미만인 군집을 가장 가까운 군집에 병합 | 장소를 버리지 않고 최소 후보 수 확보(R2) | [0003](docs/decisions/0003-merge-thin-clusters.md) |
| 명칭 부여 | 장소명에 포함된 지역명을 군집별로 집계해 득표가 많은 순서로 확정. 득표가 없으면 대표 명소로 명명 | 같은 이름을 쓰는 지점 등 이상치의 영향 제거 | [0004](docs/decisions/0004-label-by-vote.md) |

군집화는 군집 중심까지 거리의 제곱합(관성)을 최소화한다.

```math
J = \sum_{p \in P} \min_{1 \le j \le k} d(p, \mu_j)^2
```

$P$ 는 외곽 제외 후의 장소 집합, $\mu_j$ 는 군집 중심, $d$ 는 하버사인 거리다. 권역 반경은 소속 장소까지 거리의 80번째 백분위수로 정의한다.

## 3. 평가

### 3.1 실험 설계

| 항목 | 설정 |
|---|---|
| 데이터 | OpenStreetMap 장소 3,192곳(서울 1,043, 부산 471, 도쿄 1,174, 오사카 504), 2026-12-23 수집 |
| 조건 A | 수집한 데이터를 그대로 사용 |
| 조건 B | 근교 거점(도시별 3–5곳)의 실제 좌표 주변에 합성 장소를 6곳씩 추가 |
| 기준선 | 전체 장소에 적용한 k-means++ ( $k=5$ , 제안 방식과 같은 시드 5개로 재시작) |
| 도심 권역 수 | 소속 장소의 과반이 원래 데이터의 장소인 권역 수 |
| 소규모 권역 수 | 소속 장소가 8곳 미만인 권역 수 |
| 최대 반경 | 권역 반경(소속 장소 거리의 80번째 백분위수) 중 최댓값 |

### 3.2 결과 (`npm run evaluate`)

| 도시 | 조건 | 도심 권역 수<br>기준선 → 제안 | 소규모 권역 수<br>기준선 → 제안 | 최대 반경(km)<br>기준선 → 제안 | 제외된 장소 |
|---|:-:|:-:|:-:|:-:|---:|
| 서울 | A | 5 → 5 | 0 → 0 | 4.9 → 4.0 | 83 |
| | B | 3 → 5 | 1 → 0 | 8.9 → 4.3 | 85 |
| 부산 | A | 5 → 5 | 0 → 0 | 5.0 → 4.5 | 37 |
| | B | 5 → 5 | 0 → 0 | 5.7 → 4.6 | 39 |
| 도쿄 | A | 5 → 5 | 0 → 0 | 3.3 → 3.1 | 93 |
| | B | 3 → 5 | 0 → 0 | 20.3 → 3.0 | 96 |
| 오사카 | A | 5 → 5 | 0 → 0 | 3.2 → 1.8 | 32 |
| | B | 2 → 5 | 3 → 0 | 3.8 → 2.4 | 42 |

근교 장소가 섞이면 기준선에서는 소수의 먼 장소가 군집을 차지했다. 제곱 거리를 최소화하는 과정에서 먼 장소의 비중이 커지기 때문이다. 부산에서는 이 현상이 나타나지 않았는데, 부산의 근교 거점은 도심에서 14–18km 거리로 다른 도시(최대 54km)보다 가깝다. 원래 데이터(조건 A)에서도 네 도시 모두 최대 반경이 줄었다.

결과를 해석할 때는 두 가지를 고려해야 한다. 제안 방식의 최대 반경은 외곽 장소를 제외한 뒤 계산한 값이므로 감소분에 제외 효과가 포함된다. 또한 공개 데이터 네 도시에서는 병합 조건에 해당하는 군집이 나오지 않아, 병합 단계의 동작은 단위 테스트로만 확인했다.

<p align="center"><img src="docs/img/zones-4cities.svg" alt="서울, 부산, 도쿄, 오사카의 권역 생성 결과" width="100%"></p>
<p align="center"><sub>[그림 2] 네 도시의 권역 생성 결과(조건 A). 점선은 권역 반경, 회색 점은 외곽으로 제외된 장소를 나타낸다.</sub></p>

### 3.3 실서비스 적용 (2026)

수동으로 관리하던 이름 목록을 이 방식으로 생성한 권역표로 교체했다. 20개 도시의 권역 66개가 모두 중심 좌표, 반경, 범주별 장소 수를 가지며, 동선 검증 모듈의 `zone-miss` 규칙과 후보 부족 권역의 판정에 사용되었다.

## 4. 사용 방법

Node.js 22.18 이상이 필요하며 런타임 의존성은 없다.

```bash
git clone https://github.com/kxngv1n/geo-zone-clustering && cd geo-zone-clustering
npm install          # 개발 의존성: typescript, @types/node
npm test             # 단위 테스트 12개(합성 데이터와 실제 데이터)
npm run demo         # 네 도시의 권역표 출력
npm run evaluate     # 3.2절의 비교 실험 재현
npm run figures      # 그림 1, 2 다시 생성
npm run fetch-data   # OpenStreetMap에서 데이터 재수집
```

```ts
import { buildZones } from "geo-zone-clustering";

const report = buildZones(pois, {
  labels: [{ name: "아사쿠사/우에노", tokens: ["아사쿠사", "浅草", "우에노", "上野"] }, /* … */],
});
report.zones; // [{ label, labelSource, lat, lng, radius, n, cats, memberIds }]
```

<details>
<summary><code>npm run demo</code> 출력(일부)</summary>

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

## 5. 한계와 향후 과제

- **권역 수의 상한.** 권역 수는 등록된 이름 수를 넘지 않는다. 실루엣 계수 [2]나 하루 이동 비용을 기준으로 도시별 권역 수를 데이터에서 결정하는 방식을 검토하고 있다.
- **직선거리 사용.** 하천, 철도, 산으로 단절된 지역도 직선거리가 가까우면 한 권역으로 묶인다. 서울에서 한강 남북이 같은 권역에 속하는 사례가 이에 해당한다. 대중교통 소요 시간을 거리로 사용하면 실제 이동 범위에 가까워진다.
- **명칭의 언어.** 득표가 없는 권역은 대표 장소의 원어 이름을 그대로 사용한다(예: `南蛮文化館 일대`). 지명 사전이나 행정구역 이름으로 대체할 수 있다.
- **전체 재계산.** 장소가 바뀌면 권역표를 처음부터 다시 만든다. 새 장소만 가장 가까운 권역에 배정하는 증분 갱신을 추가하면 운영 비용을 줄일 수 있다.

## 6. 문서

| 설계 결정 기록 | 내용 |
|:-:|---|
| [0001](docs/decisions/0001-zones-from-candidates.md) | 권역은 후보 장소를 군집화해 정의한다 |
| [0002](docs/decisions/0002-trim-the-tail-first.md) | 군집화 전에 외곽 장소를 제외한다 |
| [0003](docs/decisions/0003-merge-thin-clusters.md) | 소규모 군집은 가까운 군집에 병합한다 |
| [0004](docs/decisions/0004-label-by-vote.md) | 권역 명칭은 장소명의 다수결로 정한다 |
| [0005](docs/decisions/0005-inventory-bounds-k.md) | 권역 수는 장소 수로 제한한다 |

원본은 2026년 8월에 비공개 코드베이스에서 직접 작성했으며, 원본 스크립트(`gen-zone-coords.mjs`)는 수정 없이 [legacy/](legacy)에 보관한다. 이 저장소는 해당 기능을 독립 모듈로 재구성하고 테스트, 실험, 문서를 추가한 것이며, 재구성 과정에는 AI 코딩 도구(Claude Code)를 함께 사용했다. 이력과 원본 대비 변경 사항은 [개발 이력](docs/HISTORY.md)에 정리했다.

**관련 저장소** · [travel-route-repair](https://github.com/kxngv1n/travel-route-repair) (동선 보정) · [taste-vector-scoring](https://github.com/kxngv1n/taste-vector-scoring) (후보 선별) · [mtti-travel-type](https://github.com/kxngv1n/mtti-travel-type) (여행 성향 검사)

## 참고문헌

1. D. Arthur and S. Vassilvitskii, "k-means++: The Advantages of Careful Seeding," in *Proc. 18th Annual ACM-SIAM Symposium on Discrete Algorithms (SODA)*, pp. 1027–1035, 2007.
2. P. J. Rousseeuw, "Silhouettes: A Graphical Aid to the Interpretation and Validation of Cluster Analysis," *Journal of Computational and Applied Mathematics*, vol. 20, pp. 53–65, 1987.

---

<sub>코드: MIT License · 데이터: © OpenStreetMap contributors, ODbL 1.0 · © 2026 김강빈 (Kangbin Kim) · 인하대학교 산업경영공학과</sub>
