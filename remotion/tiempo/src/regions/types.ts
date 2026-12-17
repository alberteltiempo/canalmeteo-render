// Tipos de la configuración por región (ver regions/<id>.ts).
export type LonLat = [number, number];
export type CityKeyed = { key: string; name: string; lon: number; lat: number };
export type CityId = { id: string; name: string; lon: number; lat: number };
export type AirportEntry = { iata: string; city: string; lon: number; lat: number };
export type Dir = "left" | "right" | "up" | "down";
export type NudgeMap = Record<string, [number, number]>;
export type ForceMap = Record<string, Dir>;

export type RegionConfig = {
  id: string; // "conus" | "ne" | …
  compositionId: string; // id del <Composition> del segmento (lo usa render.sh)
  escaletaSlug: string; // data/escaleta/<slug>.json
  openTitle: string; // rótulo grande de la portada
  noAlertsName: string; // «<nombre> · sin alertas del NWS»
  subSuffix: string; // " · EE. UU." en CONUS, "" en regionales
  airportsSub: string;
  quakeSub: string;
  droughtSub: string;
  feedSuffix: string | null; // population_by_level_<suf>, population_<suf>, regions.<suf>
  features: { conus: boolean }; // escenas solo CONUS: severo en vivo, mínimas, outlooks, humo
  deltaScale: "coarse" | "fine"; // escala de la variación de temperatura
  musicFile: string; // pista de código (public/audio/)
  view: [LonLat, LonLat];
  states: string[]; // [] = sin filtro por estado (CONUS)
  quakeBbox: { west: number; east: number; south: number; north: number };
  conditionCities: CityKeyed[];
  airports: AirportEntry[];
  serviceCities: CityId[];
  tmaxCities: CityId[];
  sampleTmax: Record<string, number>;
  // «Próximos 3 días» (16/12/2026): 3 ciudades al final del segmento; name+state tal
  // cual en data/points/nbm.json, label = rótulo en antena (opcional).
  tresDiasCities?: { name: string; state: string; label?: string }[];
  majorCities: { name: string; lon: number; lat: number }[]; // rótulos de los mapas
  chipScale?: number; // escala por defecto de las cajas de ciudad (la escaleta ui.chipScale manda)
  // Regiones de Latinoamérica (17/12/2026): otras fuentes y otro mapa base. Con
  // `latam`, el plan es satélite → lluvia estimada → condiciones → lluvia prevista
  // → máxima de mañana → «Próximos 3 días» (sin feeds de EE. UU.).
  latam?: {
    irView: string; // data/goes_ir/<irView>/manifest.json
    rainManifest: string; // ruta CDN del manifest de lluvia por satélite
    citiesUrl: string; // ruta CDN de latam_ciudades.py (condiciones + pronóstico)
    modelManifest: string; // ruta CDN del manifest ECMWF de la vista latam
    basemapDir: string; // public/<basemapDir>/ (land, ocean, bathymetry, admin*, places, relief.png)
    reliefBounds: { west: number; north: number; east: number; south: number };
    satFadeEast?: number; // longitud desde la que el satélite se funde con el océano (limbo de GOES-Este)
  };
  layout: {
    airportNudge: NudgeMap;
    airportForce: ForceMap;
    serviceForce: ForceMap;
    serviceNudge: NudgeMap;
    tempNudge: NudgeMap;
    tempForce: ForceMap;
    condForce: ForceMap;
  };
};
