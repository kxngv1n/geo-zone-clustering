import { km, mean, median, quantile } from "./geo.ts";
import { kmeans } from "./kmeans.ts";
import type { BuildOptions, BuildReport, Poi, Zone, ZoneLabel } from "./types.ts";

const DEFAULTS = { minPerZone: 8, trimQuantile: 0.92, minCoreKm: 6, seeds: [1, 7, 13, 42, 99] };

/** Shops and agencies NAMED after a landmark are not evidence of where the landmark is. */
const PROXY_NAME = /투어|여행사|티켓|예약|셔틀|픽업|tour|travel|ticket|shuttle/i;
/** Categories that read as a place's identity ("…일대"), versus businesses. */
const ANCHOR_CATS = new Set(["관광", "자연", "힐링"]);

/**
 * Turn a city's POIs into day-sized zones.
 *
 * The inversion that makes this work: instead of writing zone names first and then hoping
 * candidates exist inside them, cluster the candidates and CALL the clusters zones. Then,
 * by construction, every zone has coordinates (so code can check "is this slot in the zone?")
 * and every zone has inventory (so the planner never assigns a zone it cannot fill).
 *
 * Pipeline:
 *   1. k      = min(#labels, ⌊n / minPerZone⌋): never more zones than inventory can sustain
 *   2. trim   long-tail POIs beyond the p92 distance from the median centre (≥ 6 km kept)
 *   3. fit    k-means++ with 5 seeds, keep the lowest inertia
 *   4. merge  clusters below minPerZone into the nearest surviving cluster (no POI is deleted)
 *   5. label  by token VOTES from member names, one label per cluster, highest votes first
 *   6. name   leftovers after their most landmark-like member ("남산공원 일대")
 *   7. size   radius = p80 member distance; inventory by category
 */
export function buildZones(pois: Poi[], options: BuildOptions): BuildReport {
  const o = { ...DEFAULTS, ...options };
  const input = pois.length;
  if (input < o.minPerZone) {
    return { k: 0, input, trimmed: 0, mergedClusters: 0, zones: [], unassigned: input };
  }

  // 1. k is bounded by inventory, not by how many names someone wrote down.
  let k = Math.max(1, Math.min(o.labels.length, Math.floor(input / o.minPerZone)));

  // 2. Trim the long tail. City POIs look like "dense core + scattered outskirts"; k-means
  //    minimises squared distance, so a handful of far points capture whole clusters while
  //    the dense core stays as one blob. Day trips are a separate concern (hubs), not zones.
  const centre = median(pois);
  const dists = pois.map((p) => km(centre, p)).sort((a, b) => a - b);
  const cut = Math.max(o.minCoreKm, quantile(dists, o.trimQuantile));
  const core = pois.filter((p) => km(centre, p) <= cut);
  const trimmed = input - core.length;

  // 3. Best of several restarts.
  let best = kmeans(core, k, o.seeds[0]);
  for (const seed of o.seeds.slice(1)) {
    const r = kmeans(core, k, seed);
    if (r.inertia < best.inertia) best = r;
  }
  let { centers, assign } = best;

  // 4. Merge thin clusters into the nearest survivor. Deleting their members would erase real
  //    inventory (and the votes for its label); lowering k globally would fuse dense cities
  //    into a single zone. Merging avoids both.
  const counts = centers.map((_, j) => assign.filter((a) => a === j).length);
  let keep = counts.map((n, j) => (n >= o.minPerZone ? j : -1)).filter((j) => j >= 0);
  if (!keep.length) keep = [counts.indexOf(Math.max(...counts))];
  const mergedClusters = centers.length - keep.length;
  if (mergedClusters > 0) {
    assign = assign.map((a, i) => {
      if (keep.includes(a)) return a;
      let bj = keep[0];
      let bd = Infinity;
      for (const j of keep) {
        const d = km(centers[j], core[i]);
        if (d < bd) { bd = d; bj = j; }
      }
      return bj;
    });
    const remap = new Map(keep.map((j, idx) => [j, idx]));
    assign = assign.map((a) => remap.get(a)!);
    centers = keep.map((_, idx) => mean(core.filter((_, i) => assign[i] === idx)));
    k = keep.length;
  }

  const members = centers.map((_, j) => core.filter((_, i) => assign[i] === j));

  // 5. Labels by vote. Averaging the coordinates of "names containing 해운대" is dragged by
  //    outliers ("해운대 갈비" branches exist downtown); counting votes per cluster is not.
  //    Every token of a compound label ("해운대/광안리") contributes.
  const labels = assignLabelsByVote(members, o.labels);

  // 6. Unlabelled clusters are named after their most landmark-like member.
  const zones: Zone[] = [];
  members.forEach((mem, j) => {
    if (!mem.length) return;
    const voted = labels[j];
    const label = voted ?? `${[...mem].sort((a, b) => landmarkScore(b) - landmarkScore(a))[0].name} 일대`;
    const c = centers[j];
    const ds = mem.map((p) => km(c, p)).sort((a, b) => a - b);
    const cats: Record<string, number> = {};
    for (const p of mem) cats[p.cat] = (cats[p.cat] ?? 0) + 1;
    zones.push({
      label,
      labelSource: voted ? "vote" : "landmark",
      lat: round5(c.lat),
      lng: round5(c.lng),
      radius: Math.round(Math.max(1, quantile(ds, 0.8)) * 100) / 100,
      n: mem.length,
      cats,
      memberIds: mem.map((p) => p.id),
    });
  });

  const assigned = zones.reduce((s, z) => s + z.n, 0);
  return { k, input, trimmed, mergedClusters, zones, unassigned: input - assigned };
}

/** Greedy one-to-one matching of labels to clusters by vote count (highest first). */
export function assignLabelsByVote(members: Poi[][], labels: ZoneLabel[]): Array<string | undefined> {
  const candidates: Array<{ label: string; cluster: number; votes: number }> = [];
  for (const l of labels) {
    const tokens = l.tokens ?? l.name.split("/").map((t) => t.trim()).filter(Boolean);
    members.forEach((mem, j) => {
      let votes = 0;
      for (const p of mem) {
        const names = [p.name, p.local ?? ""];
        if (names.some((n) => PROXY_NAME.test(n))) continue;
        if (tokens.some((t) => names.some((n) => n.includes(t)))) votes++;
      }
      if (votes > 0) candidates.push({ label: l.name, cluster: j, votes });
    });
  }
  candidates.sort((a, b) => b.votes - a.votes);
  const out = new Array<string | undefined>(members.length).fill(undefined);
  const used = new Set<string>();
  for (const c of candidates) {
    if (out[c.cluster] || used.has(c.label)) continue;
    out[c.cluster] = c.label;
    used.add(c.label);
  }
  return out;
}

/**
 * How well a POI's name works as an area title. Landmarks beat restaurants; short Korean
 * names beat long, bracketed or romanised ones ("Hong Hoai's Restaurant 일대" reads badly).
 */
export function landmarkScore(p: Poi & { wd?: number }): number {
  let s = 0;
  if (ANCHOR_CATS.has(p.cat)) s += 25;
  if (p.cat === "식사" || p.cat === "쇼핑") s -= 15;
  if (p.wd) s += 10; // has a Wikidata entry: a recognised place
  if (/[()（）]/.test(p.name)) s -= 20;
  if (/[a-zA-Z]{4,}/.test(p.name)) s -= 15;
  if (!/[가-힣]/.test(p.name)) s -= 25;
  s -= Math.max(0, p.name.length - 10) * 2;
  return s;
}

function round5(x: number): number {
  return Math.round(x * 1e5) / 1e5;
}
