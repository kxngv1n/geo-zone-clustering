/** A point of interest. `local` keeps the original-script name when `name` is a Korean label. */
export interface Poi {
  id: string;
  name: string;
  local?: string;
  lat: number;
  lng: number;
  cat: string;
}

/** A human zone label and the tokens that count as votes for it (incl. other scripts). */
export interface ZoneLabel {
  name: string;
  /** Substrings searched in POI names. Defaults to the "/"-separated parts of `name`. */
  tokens?: string[];
}

export interface Zone {
  label: string;
  /** How the label was decided. */
  labelSource: "vote" | "landmark";
  lat: number;
  lng: number;
  /** p80 distance of members to the centre, km (min 1.0). */
  radius: number;
  n: number;
  cats: Record<string, number>;
  memberIds: string[];
}

export interface BuildOptions {
  labels: ZoneLabel[];
  /** A zone must hold at least this many POIs to sustain one day. */
  minPerZone?: number;
  /** Distance quantile (from the median centre) beyond which POIs are trimmed as long tail. */
  trimQuantile?: number;
  /** ...but never trim inside this radius (km): the city core always counts. */
  minCoreKm?: number;
  /** k-means restarts; the lowest-inertia run wins. */
  seeds?: number[];
}

export interface BuildReport {
  k: number;
  input: number;
  trimmed: number;
  mergedClusters: number;
  zones: Zone[];
  /** POIs that ended in no zone (trimmed, or in a cluster dropped for being too thin). */
  unassigned: number;
}
