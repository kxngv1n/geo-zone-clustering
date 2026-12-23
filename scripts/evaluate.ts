// Ablation: node scripts/evaluate.ts
//
// Compares plain k-means with the zone pipeline on the four real cities, in two scenarios:
// (A) the city as fetched, (B) the city plus day-trip outskirts, the shape that breaks plain
// clustering (Kamakura, Yokohama, Disney… 20–60 km out).
//
// The baseline is k-means++ on every POI with the SAME five seeds as the pipeline, keeping the
// lowest inertia, so a difference between the two rows is not a difference in restarts.
import { buildZones } from "../src/build.ts";
import { kmeans } from "../src/kmeans.ts";
import { km } from "../src/geo.ts";
import type { Poi } from "../src/types.ts";
import { CITIES, loadCity } from "../examples/cities.ts";

const MIN = 8;
const SEEDS = [1, 7, 13, 42, 99];

/** Real hub coordinates; six synthetic POIs are scattered within ~1.5 km of each hub. */
const OUTSKIRTS: Record<string, Array<[string, number, number]>> = {
  도쿄: [["가마쿠라", 35.3197, 139.5466], ["요코하마", 35.4437, 139.638], ["디즈니랜드", 35.6329, 139.8804], ["다카오산", 35.6251, 139.2436], ["가와고에", 35.9251, 139.4858]],
  오사카: [["교토", 35.0116, 135.7681], ["나라", 34.6851, 135.8048], ["고베", 34.6901, 135.1955], ["USJ", 34.6654, 135.4323]],
  서울: [["수원화성", 37.2871, 127.0119], ["인천차이나타운", 37.4757, 126.6182], ["남이섬", 37.7911, 127.5256], ["에버랜드", 37.2939, 127.2025]],
  부산: [["기장 용궁사", 35.1883, 129.2233], ["김해", 35.2285, 128.8894], ["다대포", 35.0469, 128.9661]],
};

function withOutskirts(city: string, pois: Poi[]): Poi[] {
  let s = 12345;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296) - 0.5;
  const extra = (OUTSKIRTS[city] ?? []).flatMap(([hub, lat, lng], h) =>
    Array.from({ length: 6 }, (_, i) => ({ id: `x${h}-${i}`, name: `${hub} ${i + 1}`, lat: lat + rnd() * 0.02, lng: lng + rnd() * 0.02, cat: "관광" })));
  return [...pois, ...extra];
}

interface Row { zones: number; thin: number; coreZones: number; maxRadius: number; inThin: number }

/** Plain k-means++: k = #labels, best of five restarts, no trim, no merge. */
function naive(pois: Poi[], k: number, coreIds: Set<string>): Row {
  const r = SEEDS.map((seed) => kmeans(pois, k, seed)).reduce((a, b) => (b.inertia < a.inertia ? b : a));
  const sizes = r.centers.map((_, j) => r.assign.filter((a) => a === j).length);
  const radii = r.centers.map((c, j) => {
    const ds = pois.filter((_, i) => r.assign[i] === j).map((p) => km(c, p)).sort((a, b) => a - b);
    return ds.length ? ds[Math.floor(ds.length * 0.8)] : 0;
  });
  const coreZones = r.centers.filter((_, j) => {
    const mem = pois.filter((_, i) => r.assign[i] === j);
    return mem.length && mem.filter((p) => coreIds.has(p.id)).length / mem.length > 0.5;
  }).length;
  return { zones: k, thin: sizes.filter((n) => n < MIN).length, coreZones, maxRadius: Math.max(...radii), inThin: sizes.filter((n) => n < MIN).reduce((a, b) => a + b, 0) };
}

function pipeline(pois: Poi[], labels: { name: string; tokens?: string[] }[], coreIds: Set<string>): Row & { trimmed: number } {
  const r = buildZones(pois, { labels });
  const coreZones = r.zones.filter((z) => z.memberIds.filter((id) => coreIds.has(id)).length / z.n > 0.5).length;
  return { zones: r.zones.length, thin: r.zones.filter((z) => z.n < MIN).length, coreZones, maxRadius: Math.max(...r.zones.map((z) => z.radius)), inThin: 0, trimmed: r.trimmed };
}

const fmt = (row: Row) => `${String(row.zones).padStart(5)} ${String(row.coreZones).padStart(6)} ${String(row.thin).padStart(5)} ${row.maxRadius.toFixed(1).padStart(8)}`;

for (const scenario of ["A: as fetched", "B: + day-trip outskirts"]) {
  console.log(`\n■ Scenario ${scenario}`);
  console.log(`city      method      zones  core  thin  maxR(km)`);
  for (const [city, { file, labels }] of Object.entries(CITIES)) {
    const base = loadCity(file);
    const coreIds = new Set(base.map((p) => p.id));
    const pois = scenario.startsWith("B") ? withOutskirts(city, base) : base;
    const n = naive(pois, labels.length, coreIds);
    const p = pipeline(pois, labels, coreIds);
    console.log(`${city.padEnd(8)}  k-means     ${fmt(n)}`);
    console.log(`${"".padEnd(8)}  pipeline    ${fmt(p)}   (trimmed ${p.trimmed})`);
  }
}
console.log(`\ncore = zones whose majority is city-core POIs (usable for "one day, one area")`);
console.log(`thin = zones with < ${MIN} POIs (cannot fill a day)\n`);
