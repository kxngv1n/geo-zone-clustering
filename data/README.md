# Data

`seoul.json`, `busan.json`, `tokyo.json`, `osaka.json`: named points of interest extracted from
**OpenStreetMap** on 2026-12-23 with `scripts/fetch-osm.ts`.

© OpenStreetMap contributors. Available under the [Open Database License (ODbL) 1.0](https://opendatacommons.org/licenses/odbl/1-0/).

Fields: `id` (OSM type initial + id), `name` (Korean name when OSM has one), `local` (original-script name),
`lat`, `lng`, `cat` (one of 관광 · 자연 · 식사 · 쇼핑 · 힐링 · 액티비티), `wd` (1 if the place has a Wikidata entry).

The original study clustered a curated Google Places inventory, which cannot be redistributed.
OSM is used here so every number in the README is reproducible by anyone.
