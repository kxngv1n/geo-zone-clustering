import { test } from "node:test";
import assert from "node:assert/strict";
import { buildZones, assignLabelsByVote, landmarkScore } from "../src/build.ts";
import { kmeans } from "../src/kmeans.ts";
import { km } from "../src/geo.ts";
import type { Poi } from "../src/types.ts";
import { CITIES, loadCity } from "../examples/cities.ts";

/** n points scattered within ~r km of a centre, deterministic. */
function blob(prefix: string, lat: number, lng: number, n: number, r = 0.8, cat = "관광", names?: (i: number) => string): Poi[] {
  let s = prefix.length * 7919 + n;
  const rnd = () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296) - 0.5;
  return Array.from({ length: n }, (_, i) => ({
    id: `${prefix}${i}`, name: names ? names(i) : `${prefix} ${i}`, cat,
    lat: lat + rnd() * (r / 55), lng: lng + rnd() * (r / 45),
  }));
}

const labels = (...names: string[]) => names.map((name) => ({ name }));

test("k-means is deterministic for a seed and recovers well-separated blobs", () => {
  const pts = [...blob("a", 37.5, 127.0, 30), ...blob("b", 37.5, 127.1, 30), ...blob("c", 37.6, 127.05, 30)];
  const r1 = kmeans(pts, 3, 42);
  const r2 = kmeans(pts, 3, 42);
  assert.deepEqual(r1.assign, r2.assign);
  for (const prefix of ["a", "b", "c"]) {
    const ids = new Set(pts.map((p, i) => (p.id.startsWith(prefix) ? r1.assign[i] : -1)).filter((x) => x >= 0));
    assert.equal(ids.size, 1, `blob ${prefix} split across clusters`);
  }
});

test("k never exceeds what inventory can sustain (⌊n / 8⌋)", () => {
  const pois = blob("x", 37.5, 127.0, 20, 3);
  const r = buildZones(pois, { labels: labels("A", "B", "C", "D", "E") });
  assert.equal(r.k, 2);
});

test("fewer POIs than one zone needs → no zones, nothing invented", () => {
  const r = buildZones(blob("x", 37.5, 127.0, 5), { labels: labels("A") });
  assert.equal(r.zones.length, 0);
  assert.equal(r.unassigned, 5);
});

test("long-tail outliers are trimmed instead of capturing whole clusters", () => {
  const core = [...blob("west", 35.69, 139.70, 40), ...blob("east", 35.71, 139.79, 40)];
  const tail = [...blob("kamakura", 35.32, 139.55, 3), ...blob("yokohama", 35.44, 139.64, 3)];
  const r = buildZones([...core, ...tail], { labels: labels("A", "B") });
  assert.equal(r.zones.length, 2);
  const tailIds = new Set(tail.map((p) => p.id));
  for (const z of r.zones) assert.ok(z.memberIds.every((id) => !tailIds.has(id)), "an outskirt POI ended up in a city zone");
  assert.equal(r.trimmed, 6);
});

test("thin clusters are merged into neighbours; no POI is deleted", () => {
  const pois = [...blob("big1", 37.50, 127.00, 30, 1.2), ...blob("big2", 37.52, 127.06, 30, 1.2), ...blob("tiny", 37.535, 127.03, 3, 0.2)];
  const r = buildZones(pois, { labels: labels("A", "B", "C", "D", "E", "F", "G"), trimQuantile: 1 });
  assert.ok(r.mergedClusters > 0, "scenario should actually produce thin clusters to merge");
  assert.ok(r.zones.every((z) => z.n >= 8));
  assert.equal(r.zones.reduce((s, z) => s + z.n, 0), pois.length);
  assert.equal(r.unassigned, 0);
});

test("label voting: a few same-named branches elsewhere cannot steal a label", () => {
  const haeundae = blob("h", 35.16, 129.16, 20, 1, "관광", (i) => (i < 12 ? `해운대 명소 ${i}` : `광안리 카페 ${i}`));
  const seomyeon = blob("s", 35.157, 129.06, 20, 1, "식사", (i) => (i < 3 ? `해운대 갈비 서면점 ${i}` : `서면 맛집 ${i}`));
  const out = assignLabelsByVote([seomyeon, haeundae], labels("해운대/광안리", "서면/전포"));
  assert.deepEqual(out, ["서면/전포", "해운대/광안리"]);
});

test("label voting ignores agencies named after a landmark", () => {
  const downtown = blob("d", 16.06, 108.22, 10, 1, "쇼핑", (i) => `바나힐 투어 ${i}`);
  const hills = blob("b", 15.99, 107.99, 4, 1, "관광", (i) => `바나힐 ${i}`);
  const out = assignLabelsByVote([downtown, hills], labels("바나힐"));
  assert.deepEqual(out, [undefined, "바나힐"]);
});

test("one label per cluster and one cluster per label", () => {
  const a = blob("a", 37.5, 127.0, 10, 1, "관광", (i) => `강남 ${i}`);
  const b = blob("b", 37.5, 127.1, 10, 1, "관광", (i) => `강남 ${i}`);
  const out = assignLabelsByVote([a, b], labels("강남"));
  assert.equal(out.filter(Boolean).length, 1);
});

test("unlabelled zones are named after landmarks, not restaurants or romanised names", () => {
  const base = { id: "", lat: 0, lng: 0 };
  const park = { ...base, name: "남산공원", cat: "자연", wd: 1 };
  const diner = { ...base, name: "남산 돈까스", cat: "식사" };
  const roman = { ...base, name: "Namsan Tower Gift Shop", cat: "관광" };
  assert.ok(landmarkScore(park) > landmarkScore(diner));
  assert.ok(landmarkScore(park) > landmarkScore(roman));
});

test("zone radius is the p80 member distance (never below 1 km)", () => {
  const r = buildZones(blob("x", 37.5, 127.0, 40, 0.3), { labels: labels("A") });
  assert.equal(r.zones[0].radius, 1);
  const wide = buildZones(blob("y", 37.5, 127.0, 40, 6), { labels: labels("A"), trimQuantile: 1 });
  const z = wide.zones[0];
  const pois = blob("y", 37.5, 127.0, 40, 6);
  const ds = pois.map((p) => km(z, p)).sort((a, b) => a - b);
  assert.ok(Math.abs(z.radius - ds[Math.floor(ds.length * 0.8)]) < 0.01);
});

test("real data: every city yields 5 zones, each with coordinates and ≥ 8 POIs", () => {
  for (const [city, { file, labels: ls }] of Object.entries(CITIES)) {
    const r = buildZones(loadCity(file), { labels: ls });
    assert.equal(r.zones.length, 5, city);
    for (const z of r.zones) {
      assert.ok(z.n >= 8, `${city} ${z.label} n=${z.n}`);
      assert.ok(Number.isFinite(z.lat) && Number.isFinite(z.lng));
    }
    assert.equal(new Set(r.zones.map((z) => z.label)).size, r.zones.length, `${city}: duplicate label`);
  }
});

test("real data: Tokyo labels land in the right districts", () => {
  const r = buildZones(loadCity("tokyo"), { labels: CITIES["도쿄"].labels });
  const at = (label: string) => r.zones.find((z) => z.label === label)!;
  assert.ok(km(at("아사쿠사/우에노"), { lat: 35.7118, lng: 139.7965 }) < 3, "Asakusa zone should be near Sensō-ji");
  assert.ok(km(at("아키하바라/도쿄역"), { lat: 35.6812, lng: 139.7671 }) < 3, "Tokyo Station zone");
  assert.ok(km(at("하라주쿠/오모테산도"), { lat: 35.6702, lng: 139.7027 }) < 3, "Harajuku zone");
});
