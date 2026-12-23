// Re-fetch the bundled datasets from OpenStreetMap: node scripts/fetch-osm.ts
// Data © OpenStreetMap contributors, ODbL 1.0. Be gentle with the public Overpass servers.
import { writeFileSync } from "node:fs";

const BBOX: Record<string, string> = {
  seoul: "37.45,126.85,37.62,127.15",
  busan: "35.03,128.95,35.25,129.25",
  tokyo: "35.60,139.65,35.75,139.85",
  osaka: "34.60,135.45,34.73,135.56",
};

const query = (b: string) => `[out:json][timeout:150];
(
 nwr["tourism"~"^(attraction|museum|viewpoint|gallery|zoo|aquarium|theme_park)$"]["name"](${b});
 nwr["historic"~"^(castle|monument|memorial|palace|city_gate|temple)$"]["name"](${b});
 nwr["leisure"~"^(park|garden)$"]["name"]["wikidata"](${b});
 nwr["shop"~"^(mall|department_store)$"]["name"](${b});
 nwr["amenity"="marketplace"]["name"](${b});
)->.a;
.a out center tags;
nwr["amenity"~"^(restaurant|cafe)$"]["name"]["cuisine"](${b});
out center tags 250;`;

type El = { type: string; id: number; lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> };

function category(t: Record<string, string>): string | undefined {
  if (["zoo", "aquarium", "theme_park"].includes(t.tourism)) return "액티비티";
  if (t.tourism === "viewpoint") return "자연";
  if (t.tourism || t.historic) return "관광";
  if (t.leisure) return "자연";
  if (t.shop || t.amenity === "marketplace") return "쇼핑";
  if (t.amenity === "cafe") return "힐링";
  if (t.amenity === "restaurant") return "식사";
}

/** Keep places a traveller would recognise: Wikidata entries, museums/viewpoints, and every business. */
function notable(t: Record<string, string>, cat: string): boolean {
  return "wikidata" in t || ["식사", "힐링", "쇼핑", "액티비티"].includes(cat) || ["museum", "gallery", "viewpoint"].includes(t.tourism);
}

for (const [city, bbox] of Object.entries(BBOX)) {
  const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: query(bbox) }) });
  const { elements } = (await res.json()) as { elements: El[] };
  const seen = new Map<string, { lat: number; lng: number }>();
  const out = [];
  for (const e of elements) {
    const t = e.tags ?? {};
    const cat = category(t);
    const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    if (!cat || lat === undefined || lng === undefined || !notable(t, cat)) continue;
    const name = (t["name:ko"] ?? t.name).trim();
    const prev = seen.get(name);
    if (prev && Math.hypot(prev.lat - lat, prev.lng - lng) < 0.003) continue; // same name within ~300 m
    seen.set(name, { lat, lng });
    out.push({ id: `${e.type[0]}${e.id}`, name, ...(t.name && t.name !== name ? { local: t.name } : {}), lat: +lat.toFixed(5), lng: +lng.toFixed(5), cat, ...("wikidata" in t ? { wd: 1 } : {}) });
  }
  out.sort((a, b) => a.id.localeCompare(b.id));
  writeFileSync(new URL(`../data/${city}.json`, import.meta.url), JSON.stringify(out));
  console.log(city, out.length);
  await new Promise((r) => setTimeout(r, 20_000));
}
