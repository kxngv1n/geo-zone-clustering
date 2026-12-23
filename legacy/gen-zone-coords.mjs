// 권역 생성기 — poi 자산의 지리 클러스터에서 권역을 도출한다.
//   실행: node scripts/gen-zone-coords.mjs   (결과: _shared/zoneCoords.ts, 커밋 대상)
//
// ── 왜 이렇게 하나 (2026-08-07) ──────────────────────────────────────────────
// engine.ts의 ZONES는 좌표 없는 문자열을 손으로 적은 표였다. 두 가지가 동시에 깨졌다.
//   ① 검증 불가: "이 슬롯이 정말 오다이바에 있나"를 어떤 코드도 물을 수 없었다.
//      실측 — 도쿄 Day4 배정 권역 '오다이바/시나가와', 권역 2.5km 안 슬롯 0/5.
//   ② 자산과 무관: 후보 분배는 카테고리 라운드로빈이라 지리를 안 본다. 그래서 오다이바
//      후보가 0개인 목록을 주면서 "오다이바만 써라"라고 지시했고, LLM은 권역을 어기거나
//      장소를 지어냈다(candidate_id=custom). 둘 다 했다.
//
// 손으로 쓴 이름은 자산과 만나지도 못했다 — 음역·띄어쓰기가 달라서다:
//      ZONES '포나가르탑' vs poi '탑 뽀 나가' · ZONES '캠든' vs poi '캠던 마켓'
// 이름을 30개 고쳐도 poi가 늘면 또 어긋난다. 그래서 이름을 맞추는 대신 순서를 뒤집는다.
//
// ── 방법 ────────────────────────────────────────────────────────────────────
// 권역을 먼저 정하고 후보를 끼워맞추는 게 아니라, 후보(poi)를 지리로 묶어 그걸 권역이라 부른다.
// 그러면 두 성질이 정의상 보장된다:
//   · 모든 권역에 실제 좌표가 있다 (클러스터 중심)
//   · 모든 권역에 후보가 있다 (클러스터가 후보로 만들어졌으므로)
// "권역에 후보가 없다"는 문제가 검사 항목이 아니라 발생 불가능한 상태가 된다.
//
// 이름은 기존 ZONES와 매칭되면 그대로 쓰고(사람이 읽는 맛을 보존), 안 되면 그 클러스터의
// 대표 poi로 짓는다("동궁과 월지 일대"). 이름은 표시용이고 판정은 좌표가 한다.
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ENGINE = join(HERE, "..", "supabase", "functions", "_shared", "engine.ts");
const OUT = join(HERE, "..", "supabase", "functions", "_shared", "zoneCoords.ts");
const TMP = join(HERE, ".zone-coords.sql");

const MIN_POI_PER_ZONE = 8;   // 권역 하나가 하루를 지탱하려면 이 정도는 있어야 한다

const km = (a, b) => {
  const R = 6371, d = Math.PI / 180;
  const s1 = Math.sin(((b.lat - a.lat) * d) / 2), s2 = Math.sin(((b.lng - a.lng) * d) / 2);
  const h = s1 * s1 + Math.cos(a.lat * d) * Math.cos(b.lat * d) * s2 * s2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// ── engine.ts에서 ZONES를 읽는다 — 이름 후보(라벨)로만 쓴다 ──
const src = readFileSync(ENGINE, "utf8");
const block = src.match(/const ZONES: Record<string, string\[\]> = \{([\s\S]*?)\n\};/);
if (!block) throw new Error("engine.ts에서 ZONES를 못 찾았다 — 표 형태가 바뀌었는지 확인할 것");
const zones = {};
for (const line of block[1].split("\n")) {
  const m = line.match(/"([^"]+)":\s*\[([^\]]+)\]/);
  if (m) zones[m[1]] = [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}
const cities = Object.keys(zones);

// ── poi 전량 조회 ──
writeFileSync(TMP, `
select coalesce(json_agg(json_build_object(
  'city', city, 'name', name, 'lat', round(lat::numeric,5), 'lng', round(lng::numeric,5),
  'cat', category, 'rc', coalesce(user_rating_count, 0)
) order by id), '[]'::json)::text as payload
from poi
where lat is not null and lng is not null
  and city in (${cities.map((c) => `'${c.replace(/'/g, "''")}'`).join(",")});
`);
console.log(`poi 조회 중 (도시 ${cities.length})...`);
const raw = execFileSync("supabase", ["db", "query", "--linked", "-f", TMP], { encoding: "utf8", maxBuffer: 64 << 20 });
const payload = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)).rows?.[0]?.payload;
if (!payload) throw new Error("쿼리 결과가 비었다 — supabase 링크 상태를 확인할 것");
const all = JSON.parse(payload);

// ── k-means (k-means++ 초기화, 결정론) ──
// 시드 고정 난수 — 같은 입력이면 같은 표가 나와야 diff가 읽힌다.
function makeRng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
}
function kmeans(pts, k, seed) {
  const rng = makeRng(seed);
  // k-means++ 로 초기 중심 선택
  const centers = [pts[Math.floor(rng() * pts.length)]];
  while (centers.length < k) {
    const d2 = pts.map((p) => Math.min(...centers.map((c) => km(c, p) ** 2)));
    const sum = d2.reduce((a, b) => a + b, 0);
    if (sum === 0) break;
    let r = rng() * sum, i = 0;
    while (r > d2[i] && i < pts.length - 1) r -= d2[i++];
    centers.push(pts[i]);
  }
  let cur = centers.map((c) => ({ lat: c.lat, lng: c.lng }));
  let assign = new Array(pts.length).fill(0);
  for (let iter = 0; iter < 60; iter++) {
    let moved = false;
    for (let i = 0; i < pts.length; i++) {
      let best = 0, bd = Infinity;
      for (let j = 0; j < cur.length; j++) { const d = km(cur[j], pts[i]); if (d < bd) { bd = d; best = j; } }
      if (assign[i] !== best) { assign[i] = best; moved = true; }
    }
    for (let j = 0; j < cur.length; j++) {
      const mem = pts.filter((_, i) => assign[i] === j);
      if (mem.length) cur[j] = {
        lat: mem.reduce((a, p) => a + p.lat, 0) / mem.length,
        lng: mem.reduce((a, p) => a + p.lng, 0) / mem.length,
      };
    }
    if (!moved && iter > 0) break;
  }
  return { centers: cur, assign };
}

const out = {}, notes = [], dropped = [];
for (const city of cities) {
  let pts = all.filter((p) => p.city === city);
  if (pts.length < MIN_POI_PER_ZONE) { dropped.push(`${city}(poi ${pts.length}개 — 권역 못 만듦)`); continue; }

  // k는 "원래 몇 권역이었나"와 "자산이 몇 권역을 지탱하나" 중 작은 쪽.
  // 자산보다 권역을 많이 쪼개면 후보 없는 권역이 다시 생긴다 — 그게 원래 문제였다.
  let k = Math.max(1, Math.min(zones[city].length, Math.floor(pts.length / MIN_POI_PER_ZONE)));

  // ⚠️ 외곽 poi를 먼저 걷어내지 않으면 k-means가 무너진다.
  // 도시 자산은 "도심 밀집 + 외곽 롱테일(금각사·유니버설스튜디오·이노카시라 공원)" 모양이다.
  // k-means는 제곱거리를 줄이므로 멀리 있는 몇 개가 클러스터를 통째로 차지하고, 정작 도심은
  // 한 덩어리로 남는다. 실측(2026-08-07): 도쿄가 5권역 → 3권역으로 줄고 신주쿠·아사쿠사가
  // 소실됐다(하라주쿠 클러스터가 poi 121개를 삼킴). 교토·삿포로·나트랑은 1권역으로 뭉쳤다.
  // 그래서 ① 중앙값 중심에서 먼 꼬리를 자르고 ② 그래도 얇은 클러스터가 나오면 그 구성원을
  // 이상치로 빼고 같은 k로 다시 돌린다. 당일치기 외곽은 travelHubs가 따로 담당하는 영역이다.
  const med = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  const mc = { lat: med(pts.map((p) => p.lat)), lng: med(pts.map((p) => p.lng)) };
  const dsAll = pts.map((p) => km(mc, p)).sort((a, b) => a - b);
  const cut = Math.max(6, dsAll[Math.floor(dsAll.length * 0.92)]); // 최소 6km는 도심으로 인정
  let core = pts.filter((p) => km(mc, p) <= cut);

  // ⚠️ 얇은 클러스터가 나오면 **k를 줄여 다시 나눈다** — 구성원을 지우지 않는다.
  // 종전엔 얇은 클러스터의 poi를 core에서 통째로 삭제했다. 그게 부산을 망가뜨렸다:
  // 해운대·광안리 일대가 한 번 얇게 잡히자 그 poi가 전부 사라져, 라벨 투표에서
  // '해운대' 표가 0이 되고 엉뚱한 클러스터가 '해운대/광안리'를 가져갔다
  // (실측 2026-08-07: 오륙도·청사포·미포철길 클러스터가 '남포동/광복'으로 붙었다).
  // k를 줄이면 그 poi들이 이웃 클러스터로 자연히 합쳐진다 — 자산을 버리지 않는다.
  // 멀리 떨어진 진짜 이상치는 위의 p92 cut이 이미 걸러냈다(그게 도쿄 붕괴를 막은 장치다).
  let best = null;
  for (const seed of [1, 7, 13, 42, 99]) {
    const r = kmeans(core, k, seed);
    const inertia = core.reduce((a, p, i) => a + km(r.centers[r.assign[i]], p) ** 2, 0);
    if (!best || inertia < best.inertia) best = { ...r, inertia };
  }

  // 얇은 클러스터는 **이웃에 병합**한다 — 지우지도, k를 전역으로 줄이지도 않는다.
  // 두 방법을 다 써보고 여기 왔다(2026-08-07 실측):
  //  · 구성원 삭제 → 부산에서 해운대·광안리 poi가 통째로 사라져 라벨 투표가 뒤집혔다
  //    (오륙도·청사포 클러스터가 '남포동/광복'으로 붙었다).
  //  · k를 전역으로 감소 → 도심이 밀집한 도시가 통째로 뭉쳤다(교토 3→1권역 112곳,
  //    다낭 4→1). 하루 한 권역이 목적인데 권역이 하나면 의미가 없다.
  // 병합은 둘 다 피한다: 얇은 클러스터의 poi는 가장 가까운 '살아남은' 클러스터로 가고,
  // 나머지 멀쩡한 클러스터는 그대로 남는다.
  const counts = Array.from({ length: k }, (_, j) => best.assign.filter((a) => a === j).length);
  let keep = counts.map((n, j) => (n >= MIN_POI_PER_ZONE ? j : -1)).filter((j) => j >= 0);
  if (!keep.length) keep = [counts.indexOf(Math.max(...counts))]; // 전부 얇으면 가장 큰 것 하나
  if (keep.length < k) {
    for (let i = 0; i < core.length; i++) {
      if (keep.includes(best.assign[i])) continue;
      let bj = keep[0], bd = Infinity;
      for (const j of keep) {
        const d = km(best.centers[j], core[i]);
        if (d < bd) { bd = d; bj = j; }
      }
      best.assign[i] = bj;
    }
    // 병합 후 중심을 다시 잡고 인덱스를 0..keep.length-1로 압축한다
    const remap = new Map(keep.map((j, idx) => [j, idx]));
    best.assign = best.assign.map((a) => remap.get(a));
    best.centers = keep.map((j) => {
      const mem = core.filter((_, i) => best.assign[i] === remap.get(j));
      return {
        lat: mem.reduce((a, p) => a + p.lat, 0) / mem.length,
        lng: mem.reduce((a, p) => a + p.lng, 0) / mem.length,
      };
    });
    k = keep.length;
  }
  pts = core;

  // ── 라벨 붙이기: 기존 ZONES 이름을 가까운 클러스터에 배정(한 이름당 한 클러스터) ──
  const members = best.centers.map((_, j) => pts.filter((_, i) => best.assign[i] === j));
  const labels = new Array(k).fill(null);
  // ⚠️ 좌표 평균이 아니라 **투표**로 정한다.
  // 종전엔 "권역명 토큰이 들어간 poi들의 좌표 평균"을 구해 가장 가까운 클러스터에 붙였다.
  // 평균은 이상치에 그대로 끌려간다 — '해운대암소갈비집' 같은 상호가 서면·남포동에도 있어서
  // '해운대'의 평균이 도심 쪽으로 딸려갔다. 실측 2026-08-07(부산): '해운대/광안리'가
  // 129.077(서면 부근)에 붙고, 정작 광안리 클러스터(129.127)는 '스파마린 일대'가 됐다.
  // 게다가 첫 매칭 토큰에서 break 해서 '광안리'는 보지도 않았다.
  //
  // 대신 "그 토큰이 들어간 poi가 **어느 클러스터에 몇 개** 있나"를 센다. 이상치 한둘은
  // 다수결에 묻히고, 복합 권역명의 모든 토큰이 표를 보탠다. 거리 임계도 필요 없어진다.
  // ⚠️ '그 장소에 관한' 가게는 투표에서 뺀다 — 시내의 "바나힐 투어" 사무소·티켓샵이
  // '바나힐' 표를 시내 클러스터에 던져, 다낭 시내가 "바나힐/린응사"로 불렸다(2026-08-10 실측
  // — 게이트의 zone_miss 26km 오탐이 전부 이 라벨에서 나왔다). 랜드마크 이름을 단
  // 대행업체는 랜드마크의 위치 증거가 아니다.
  const PROXY_NAME_RE = /투어|여행사|티켓|예약|tour|travel|ticket|셔틀|픽업/i;
  const cand = [];
  for (const zn of zones[city]) {
    const toks = zn.split("/").map((s) => s.trim()).filter(Boolean);
    const votes = new Array(k).fill(0);
    for (let i = 0; i < pts.length; i++) {
      if (PROXY_NAME_RE.test(pts[i].name)) continue;
      if (toks.some((t) => pts[i].name.includes(t))) votes[best.assign[i]]++;
    }
    for (let j = 0; j < k; j++) if (votes[j] > 0) cand.push({ zn, j, v: votes[j] });
  }
  // 표가 많은 쌍부터 확정 — 한 이름은 한 클러스터에만, 한 클러스터는 한 이름만.
  cand.sort((a, b) => b.v - a.v);
  const usedName = new Set();
  for (const c of cand) {
    if (labels[c.j] || usedName.has(c.zn)) continue;
    labels[c.j] = c.zn; usedName.add(c.zn);
  }
  // 남은 클러스터는 대표 poi로 이름 짓는다 — 이건 사용자가 날짜 테마로 보는 문자열이다.
  // 리뷰수만 보면 맛집이 뽑혀 "Hong Hoai's Restaurant 일대" 같은 게 나온다(실측).
  // 지역을 대표하는 건 랜드마크지 식당이 아니므로 관광·자연·힐링을 우선하고,
  // 길거나 괄호·외국어가 섞인 이름은 뒤로 민다(테마로 읽히지 않는다).
  const ANCHOR_CATS = new Set(["관광", "자연", "힐링"]);
  const labelScore = (p) => {
    let s = Math.log10(Math.max(p.rc, 1)) * 10;
    if (ANCHOR_CATS.has(p.cat)) s += 25;
    if (p.cat === "식사" || p.cat === "쇼핑") s -= 15;
    if (/[()（）]/.test(p.name)) s -= 20;
    if (/[a-zA-Z]{4,}/.test(p.name)) s -= 15;       // 로마자 상호는 테마로 안 읽힌다
    if (!/[가-힣]/.test(p.name)) s -= 25;
    s -= Math.max(0, p.name.length - 10) * 2;        // 짧을수록 테마로 쓸 만하다
    return s;
  };
  for (let j = 0; j < k; j++) {
    if (labels[j] || !members[j].length) continue;
    const top = [...members[j]].sort((a, b) => labelScore(b) - labelScore(a))[0];
    labels[j] = `${top.name} 일대`;
    notes.push(`${city} → "${labels[j]}" (poi ${members[j].length}개)`);
  }

  out[city] = {};
  for (let j = 0; j < k; j++) {
    const mem = members[j];
    if (mem.length < MIN_POI_PER_ZONE) { dropped.push(`${city} ${labels[j]}(poi ${mem.length}개)`); continue; }
    const c = best.centers[j];
    const ds = mem.map((p) => km(c, p)).sort((a, b) => a - b);
    const cats = {};
    for (const p of mem) if (p.cat) cats[p.cat] = (cats[p.cat] ?? 0) + 1;
    out[city][labels[j]] = {
      lat: +c.lat.toFixed(5), lng: +c.lng.toFixed(5),
      // 반경은 p80 — 외곽 몇 개 때문에 권역이 도시 전체로 부푸는 걸 막는다
      radius: +Math.max(1.0, ds[Math.floor(ds.length * 0.8)]).toFixed(2),
      n: mem.length, cats,
    };
  }
}

const body = Object.entries(out).map(([city, zs]) => {
  const inner = Object.entries(zs).map(([z, v]) =>
    `    ${JSON.stringify(z)}: { lat: ${v.lat}, lng: ${v.lng}, radius: ${v.radius}, n: ${v.n}, cats: ${JSON.stringify(v.cats)} },`
  ).join("\n");
  return `  ${JSON.stringify(city)}: {\n${inner}\n  },`;
}).join("\n");

const total = Object.values(out).reduce((a, z) => a + Object.keys(z).length, 0);
writeFileSync(OUT, `// 자동 생성 — 손으로 고치지 말 것. 갱신: node scripts/gen-zone-coords.mjs
// poi 자산의 지리 클러스터에서 도출한 권역표. 근거·방법은 scripts/gen-zone-coords.mjs 주석.
//
// 이 표의 권역은 후보(poi)를 묶어 만든 것이므로 정의상 두 가지가 보장된다:
//   · 좌표가 있다 → "이 슬롯이 이 권역에 있나"를 코드가 판정할 수 있다
//   · 후보가 있다 → 후보 없는 권역을 지시해 LLM이 지어내는 일이 발생 불가능하다
// engine.ts의 ZONES(손으로 쓴 이름표)는 라벨 후보로만 쓰였다. 판정은 좌표가 한다.
//
// radius = 소속 poi 거리의 p80(km). n = 소속 poi 수. cats = 카테고리별 재고.
// cats를 보고 "이 권역이 그 축을 사줄 수 있나"를 판정할 것 — 총량이 아니라 카테고리별 재고다.
// 생성: ${new Date().toISOString().slice(0, 10)} · 도시 ${Object.keys(out).length} · 권역 ${total}

export type ZoneCenter = {
  lat: number; lng: number; radius: number; n: number; cats: Record<string, number>;
};

export const ZONE_COORDS: Record<string, Record<string, ZoneCenter>> = {
${body}
};

/** 목적지 문자열에 맞는 도시의 권역표 (ZONES와 같은 매칭 규칙). */
export function zonesFor(destination: string): Record<string, ZoneCenter> | undefined {
  const key = Object.keys(ZONE_COORDS).find((k) => destination.includes(k));
  return key ? ZONE_COORDS[key] : undefined;
}

/**
 * 권역 중심 조회.
 *
 * ⚠️ LLM이 돌려주는 day.zone은 표의 키와 정확히 같지 않다 — 프롬프트로 준 이름을 줄이거나
 * 다듬어서 echo 한다(실측 2026-08-08: 표 '강릉 솔향수목원 일대' → 응답 '강릉 솔향수목원').
 * 정확 일치만 보면 그런 날은 권역 판정이 통째로 건너뛰어져, 이탈 드롭이 들쭉날쭉해진다.
 * 그래서 정확 일치 → 정규화 후 포함관계 순으로 찾는다.
 */
function normZone(s: string): string {
  return (s ?? "").replace(/[\\s·,\\-|&()]/g, "").replace(/일대$/, "").toLowerCase();
}
export function zoneCenter(destination: string, zone: string): ZoneCenter | undefined {
  const table = zonesFor(destination);
  if (!table || !zone) return undefined;
  if (table[zone]) return table[zone];
  const want = normZone(zone);
  if (want.length < 2) return undefined;
  for (const [k, v] of Object.entries(table)) {
    const have = normZone(k);
    if (have === want || have.includes(want) || want.includes(have)) return v;
  }
  return undefined;
}
`);

console.log(`\n[완료] zoneCoords.ts — 도시 ${Object.keys(out).length} · 권역 ${total}개 (전부 좌표·후보 보유)`);
for (const [city, zs] of Object.entries(out)) {
  console.log(`  ${city}: ${Object.entries(zs).map(([z, v]) => `${z}(${v.n}, r${v.radius})`).join(" · ")}`);
}
if (notes.length) console.log(`\n[이름 자동생성] 기존 ZONES와 매칭 안 된 권역:\n   ${notes.join("\n   ")}`);
if (dropped.length) console.log(`\n[제외] 자산이 얇아 권역으로 못 세움:\n   ${dropped.join("\n   ")}`);
