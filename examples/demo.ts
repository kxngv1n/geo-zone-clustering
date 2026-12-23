// Run: node examples/demo.ts
import { buildZones } from "../src/index.ts";
import { CITIES, loadCity } from "./cities.ts";

for (const [city, { file, labels }] of Object.entries(CITIES)) {
  const pois = loadCity(file);
  const r = buildZones(pois, { labels });
  console.log(`\n■ ${city} · POI ${r.input} · k=${r.k} · trimmed ${r.trimmed} · merged ${r.mergedClusters} · zones ${r.zones.length}`);
  for (const z of r.zones) {
    const top = Object.entries(z.cats).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([c, n]) => `${c}${n}`).join(" ");
    console.log(`  ${z.labelSource === "vote" ? "●" : "○"} ${z.label.padEnd(18)} n=${String(z.n).padStart(4)}  r=${z.radius.toFixed(2)}km  (${z.lat}, ${z.lng})  ${top}`);
  }
}
console.log("\n● label won by vote   ○ named after its most landmark-like member\n");
