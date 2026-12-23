// node scripts/render.ts → docs/img/zones-4cities.svg, docs/img/tokyo-outskirts.svg
import { writeFileSync } from "node:fs";
import { buildZones } from "../src/build.ts";
import { kmeans } from "../src/kmeans.ts";
import type { LatLng } from "../src/geo.ts";
import type { Poi, Zone } from "../src/types.ts";
import { CITIES, loadCity } from "../examples/cities.ts";

const FONT = `font-family="Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', 'Segoe UI', sans-serif"`;
const PALETTE = ["#0969da", "#cf222e", "#1a7f37", "#8250df", "#bf8700", "#1b7c83"];
const INK = "#1f2328", MUTED = "#8c959f", GRID = "#eaeef2";

interface Box { x: number; y: number; w: number; h: number }

function projector(points: LatLng[], box: Box, pad = 10) {
  const lat0 = points.reduce((s, p) => s + p.lat, 0) / points.length;
  const kx = Math.cos((lat0 * Math.PI) / 180);
  const xs = points.map((p) => p.lng * kx), ys = points.map((p) => p.lat);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.min((box.w - 2 * pad) / (x1 - x0), (box.h - 2 * pad) / (y1 - y0));
  const ox = box.x + (box.w - (x1 - x0) * s) / 2, oy = box.y + (box.h - (y1 - y0) * s) / 2;
  const kmPx = s / 111.32; // pixels per km (lat-degree based)
  return { p: (q: LatLng) => [ox + (q.lng * kx - x0) * s, oy + (y1 - q.lat) * s] as const, kmPx };
}

function scaleBar(box: Box, kmPx: number, kmLen: number): string {
  const x = box.x + 14, y = box.y + box.h - 14, w = kmLen * kmPx;
  return `<line x1="${x}" y1="${y}" x2="${x + w}" y2="${y}" stroke="${INK}" stroke-width="2"/><text x="${x + w + 6}" y="${y + 4}" font-size="11" fill="${INK}" ${FONT}>${kmLen} km</text>`;
}

function zonePanel(title: string, sub: string, pois: Poi[], zones: Zone[], box: Box): string {
  const owner = new Map<string, number>();
  zones.forEach((z, j) => z.memberIds.forEach((id) => owner.set(id, j)));
  const inZones = pois.filter((p) => owner.has(p.id));
  const { p, kmPx } = projector(inZones, box, 26);
  const out: string[] = [`<rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10" fill="#fff" stroke="${GRID}"/>`];
  out.push(`<clipPath id="c${box.x}_${box.y}"><rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10"/></clipPath><g clip-path="url(#c${box.x}_${box.y})">`);
  for (const q of pois) {
    const [x, y] = p(q);
    const j = owner.get(q.id);
    out.push(j === undefined
      ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.6" fill="${MUTED}" opacity="0.5"/>`
      : `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.1" fill="${PALETTE[j % PALETTE.length]}" opacity="0.55"/>`);
  }
  zones.forEach((z, j) => {
    const [x, y] = p(z);
    const col = PALETTE[j % PALETTE.length];
    out.push(`<circle cx="${x}" cy="${y}" r="${z.radius * kmPx}" fill="none" stroke="${col}" stroke-width="1.6" stroke-dasharray="5 4"/>`);
    out.push(`<circle cx="${x}" cy="${y}" r="5" fill="${col}" stroke="#fff" stroke-width="2"/>`);
  });
  out.push(`</g>`);
  zones.forEach((z, j) => {
    const [x, y] = p(z);
    const col = PALETTE[j % PALETTE.length];
    const label = `${z.label} · ${z.n}`;
    out.push(`<text x="${x}" y="${y - 10}" text-anchor="middle" font-size="12" font-weight="700" fill="${col}" stroke="#fff" stroke-width="4" paint-order="stroke" ${FONT}>${label}</text>`);
  });
  out.push(scaleBar(box, kmPx, 2));
  out.push(`<text x="${box.x}" y="${box.y - 24}" font-size="16" font-weight="700" fill="${INK}" ${FONT}>${title}</text>`);
  out.push(`<text x="${box.x}" y="${box.y - 7}" font-size="12" fill="#656d76" ${FONT}>${sub}</text>`);
  return out.join("\n");
}

const wrap = (w: number, h: number, body: string, foot: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
<rect width="${w}" height="${h}" fill="#f6f8fa"/>
${body}
<text x="${w / 2}" y="${h - 12}" text-anchor="middle" font-size="11.5" fill="#656d76" ${FONT}>${foot}</text>
</svg>`;

// ── Figure 1: four cities ────────────────────────────────────────────────────
{
  const W = 980, H = 900, PW = 450, PH = 360;
  const cells: Box[] = [
    { x: 30, y: 70, w: PW, h: PH }, { x: 500, y: 70, w: PW, h: PH },
    { x: 30, y: 500, w: PW, h: PH }, { x: 500, y: 500, w: PW, h: PH },
  ];
  const body = Object.entries(CITIES).map(([city, { file, labels }], i) => {
    const pois = loadCity(file);
    const r = buildZones(pois, { labels });
    const voted = r.zones.filter((z) => z.labelSource === "vote").length;
    return zonePanel(city, `POI ${r.input} → 권역 ${r.zones.length} · 외곽 ${r.trimmed}곳 제외 · 투표로 명명 ${voted}/${r.zones.length}`, pois, r.zones, cells[i]);
  }).join("\n");
  writeFileSync(new URL("../docs/img/zones-4cities.svg", import.meta.url),
    wrap(W, H, body, "● 권역 소속 POI  ● 중심  ┅ p80 반경  · 회색은 외곽으로 제외된 장소 · 숫자는 권역 장소 수 · 데이터 © OpenStreetMap contributors (ODbL)"));
}

// ── Figure 2: Tokyo + day-trip outskirts, plain k-means vs pipeline ───────────
{
  const hubs: Array<[string, number, number]> = [["가마쿠라", 35.3197, 139.5466], ["요코하마", 35.4437, 139.638], ["디즈니랜드", 35.6329, 139.8804], ["다카오산", 35.6251, 139.2436], ["가와고에", 35.9251, 139.4858]];
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296) - 0.5;
  const base = loadCity("tokyo");
  const pois: Poi[] = [...base, ...hubs.flatMap(([n, lat, lng], h) => Array.from({ length: 6 }, (_, i) => ({ id: `x${h}-${i}`, name: `${n} ${i}`, lat: lat + rnd() * 0.02, lng: lng + rnd() * 0.02, cat: "관광" })))];

  const W = 980, H = 520, box1: Box = { x: 30, y: 70, w: 450, h: 400 }, box2: Box = { x: 500, y: 70, w: 450, h: 400 };
  // Left: plain k-means, whole extent
  const km5 = [1, 7, 13, 42, 99].map((seed) => kmeans(pois, 5, seed)).reduce((a, b) => (b.inertia < a.inertia ? b : a));
  const { p, kmPx } = projector(pois, box1, 24);
  const left: string[] = [`<rect x="${box1.x}" y="${box1.y}" width="${box1.w}" height="${box1.h}" rx="10" fill="#fff" stroke="${GRID}"/>`];
  pois.forEach((q, i) => { const [x, y] = p(q); left.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2" fill="${PALETTE[km5.assign[i]]}" opacity="0.6"/>`); });
  const sizes = km5.centers.map((_, j) => km5.assign.filter((a) => a === j).length);
  km5.centers.forEach((c, j) => {
    const [x, y] = p(c);
    left.push(`<circle cx="${x}" cy="${y}" r="5" fill="${PALETTE[j]}" stroke="#fff" stroke-width="2"/>`);
    left.push(`<text x="${x}" y="${y - 10}" text-anchor="middle" font-size="12" font-weight="700" fill="${PALETTE[j]}" stroke="#fff" stroke-width="4" paint-order="stroke" ${FONT}>${sizes[j]}곳</text>`);
  });
  for (const [n, lat, lng] of hubs) { const [x, y] = p({ lat, lng }); left.push(`<text x="${x + 8}" y="${y + 16}" font-size="11" fill="#656d76" ${FONT}>${n}</text>`); }
  left.push(scaleBar(box1, kmPx, 10));
  const coreZones = km5.centers.filter((_, j) => { const mem = pois.filter((_, i) => km5.assign[i] === j); return mem.filter((q) => !q.id.startsWith("x")).length / mem.length > 0.5; }).length;
  left.push(`<text x="${box1.x}" y="${box1.y - 24}" font-size="16" font-weight="700" fill="${INK}" ${FONT}>k-means++ (k=5, 재시작 5회)</text>`);
  left.push(`<text x="${box1.x}" y="${box1.y - 7}" font-size="12" fill="#656d76" ${FONT}>근교 30곳이 군집을 차지해 도심 권역은 ${coreZones}/5</text>`);

  const r = buildZones(pois, { labels: CITIES["도쿄"].labels });
  const right = zonePanel("제안 방식 (외곽 제외 → k-means++ → 병합 → 명칭 부여)", `도심 권역 ${r.zones.length}/5 · 외곽 ${r.trimmed}곳 제외(근교 30곳 포함) · 8곳 미만 권역 0`, pois, r.zones, box2);
  writeFileSync(new URL("../docs/img/tokyo-outskirts.svg", import.meta.url),
    wrap(W, H, left.join("\n") + "\n" + right, "같은 데이터(도쿄 OSM POI + 당일치기 근교 5곳) · 왼쪽은 10km, 오른쪽은 2km 축척 · 데이터 © OpenStreetMap contributors (ODbL)"));
}
console.log("wrote docs/img/zones-4cities.svg, docs/img/tokyo-outskirts.svg");
