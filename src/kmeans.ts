import { km, mean } from "./geo.ts";
import type { LatLng } from "./geo.ts";

export interface KMeansResult {
  centers: LatLng[];
  assign: number[];
  /** Sum of squared km distances to assigned centres. Lower is tighter. */
  inertia: number;
}

/** Seeded LCG: same input + same seed → identical table, so regenerated diffs are readable. */
export function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

/**
 * k-means on the sphere's surface (haversine distance), k-means++ initialisation.
 * Deterministic for a given seed. O(n·k) per iteration; city-scale inputs converge in < 30 iterations.
 */
export function kmeans(points: LatLng[], k: number, seed: number, maxIter = 60): KMeansResult {
  if (points.length === 0 || k < 1) return { centers: [], assign: [], inertia: 0 };
  k = Math.min(k, points.length);
  const rng = makeRng(seed);

  // k-means++: each next centre is drawn with probability ∝ squared distance to the nearest centre.
  const centers: LatLng[] = [points[Math.floor(rng() * points.length)]];
  while (centers.length < k) {
    const d2 = points.map((p) => Math.min(...centers.map((c) => km(c, p) ** 2)));
    const total = d2.reduce((a, b) => a + b, 0);
    if (total === 0) break;
    let r = rng() * total;
    let i = 0;
    while (r > d2[i] && i < points.length - 1) r -= d2[i++];
    centers.push(points[i]);
  }

  let cur = centers.map((c) => ({ lat: c.lat, lng: c.lng }));
  const assign = new Array<number>(points.length).fill(-1);
  for (let iter = 0; iter < maxIter; iter++) {
    let moved = false;
    for (let i = 0; i < points.length; i++) {
      let best = 0;
      let bd = Infinity;
      for (let j = 0; j < cur.length; j++) {
        const d = km(cur[j], points[i]);
        if (d < bd) { bd = d; best = j; }
      }
      if (assign[i] !== best) { assign[i] = best; moved = true; }
    }
    cur = cur.map((c, j) => {
      const members = points.filter((_, i) => assign[i] === j);
      return members.length ? mean(members) : c;
    });
    if (!moved) break;
  }
  const inertia = points.reduce((s, p, i) => s + km(cur[assign[i]], p) ** 2, 0);
  return { centers: cur, assign, inertia };
}
