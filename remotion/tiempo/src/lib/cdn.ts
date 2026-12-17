import type {
  SatData,
  SatView,
  SatFrame,
  RadarData,
  AlertsData,
  AlertItem,
  ScenePlanItem,
  ThemeMode,
  Airport,
  AirStatus,
  UvCity,
  AqiCity,
  SpcOutlook,
  TmaxCity,
  TmaxPop,
  Quake,
  FrontsData,
  FrontPoint,
  FrontLine,
  StormReportsData,
  StormReport,
  StormReportCat,
  DroughtData,
} from "../types";
import type { CityCond } from "./conditions";
import { staticFile } from "remotion";
import { applyThemeRuntime, EscaletaTheme } from "./theme";
import { REGIONS } from "../regions";
import { MAJOR_CITIES } from "./cities";
import type { RegionConfig } from "../regions";

// ─── Región activa ───────────────────────────────────────────────────
// Un solo bundle sirve a las 9 regiones: applyRegionRuntime(id) rellena los
// catálogos, el encuadre y los rótulos ANTES de calcular metadatos o montar
// escenas (mismo patrón que applyEscaletaRuntime). Se llama desde Root (por
// composición) y desde withRegion() en cada componente.
export let REGION: RegionConfig = REGIONS.conus;
import { skyFromConditionEs, windArrowDeg } from "./conditions";
import { setBasemapAssets } from "./basemap";

export const CDN = "https://canalmeteo-public.sfo3.digitaloceanspaces.com";

// ─────────────────────────────────────────────────────────────
// Mapbox / encuadre
// ─────────────────────────────────────────────────────────────

// Encuadre de los 48 estados contiguos (CONUS), bbox [[oeste,sur],[este,norte]].
// Cerrado entre la frontera con Canadá (~49N) y el sur de Florida (~24.5N); sin
// Caribe/Puerto Rico. Más zoom = menos océano de margen y mejor batimetría.
export const CONUS_VIEW: [[number, number], [number, number]] = [
  [-124.7, 24.5],
  [-66.9, 49.2],
];

// Estados de la región: los feeds de alertas y reportes son NACIONALES, así que
// las tarjetas/contadores filtran por estos estados (vacío = CONUS, sin filtro).
export const REGION_STATES = new Set<string>();

// Padding del encuadre ÚNICO para TODAS las escenas (satélite, radar, alertas):
// misma proyección y mismo encuadre → sin saltos entre escenas. El hueco inferior
// deja sitio a las cajas de alertas y a la barra de tiempo.
export const CONUS_PAD = { top: 80, bottom: 185, left: 40, right: 40 };

// Aclara el océano del basemap (dark-v11 lo trae casi negro).
export const OCEAN = "#3d5a6e";
export function lightenWater(map: any) {
  (map.getStyle().layers || []).forEach((l: any) => {
    if (l.type === "fill" && /water/.test(l.id) && !/waterway/.test(l.id)) {
      try {
        map.setPaintProperty(l.id, "fill-color", OCEAN);
      } catch {
        /* noop */
      }
    }
  });
}

// bbox [[w,s],[e,n]] de cualquier GeoJSON (recorre coordenadas)
export function geoBounds(
  gj: any
): [[number, number], [number, number]] | null {
  let w = Infinity,
    s = Infinity,
    e = -Infinity,
    n = -Infinity;
  const scan = (c: any) => {
    if (typeof c[0] === "number" && typeof c[1] === "number") {
      w = Math.min(w, c[0]);
      e = Math.max(e, c[0]);
      s = Math.min(s, c[1]);
      n = Math.max(n, c[1]);
    } else if (Array.isArray(c)) {
      c.forEach(scan);
    }
  };
  (gj?.features || []).forEach(
    (f: any) => f?.geometry?.coordinates && scan(f.geometry.coordinates)
  );
  if (!isFinite(w)) return null;
  return [
    [w, s],
    [e, n],
  ];
}

// ─────────────────────────────────────────────────────────────
// Satélite GOES (GEOCOLOR full-disk). disco-este cubre CONUS entero.
// ─────────────────────────────────────────────────────────────
export const SAT_FD_BASE = `${CDN}/data/satellite-fd`;
export const MAX_SAT_FRAMES = 10; // límite GPU al renderizar capas raster

function decimateFrames<T>(arr: T[], max: number): T[] {
  const n = arr.length;
  if (n <= max) return arr;
  const step = (n - 1) / (max - 1);
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(arr[Math.round(i * step)]);
  out[out.length - 1] = arr[n - 1]; // garantiza el más reciente
  return out;
}

// Comprueba (HEAD) qué frames existen y descarta 404 (el manifest puede ir por
// delante del CDN). Ante error de red transitorio conserva el frame.
async function filterExistingFrames(
  frames: SatFrame[],
  signal?: AbortSignal
): Promise<SatFrame[]> {
  if (!frames.length) return frames;
  const ok = await Promise.all(
    frames.map(async (f) => {
      try {
        const res = await fetch(f.url, { method: "HEAD", signal });
        return res.ok || res.status === 405;
      } catch {
        return true;
      }
    })
  );
  const kept = frames.filter((_, i) => ok[i]);
  return kept.length ? kept : frames;
}

export async function fetchSatelliteData(
  view: string,
  bands: string[] = ["geocolor"],
  lastN = 18,
  signal?: AbortSignal
): Promise<SatData> {
  try {
    const r = await fetch(`${SAT_FD_BASE}/${view}/manifest.json?ts=${Date.now()}`, {
      signal,
    });
    const vm = await r.json();
    const products: Record<string, SatFrame[]> = vm?.products || {};
    const out: Record<string, SatFrame[]> = {};
    for (const b of bands) {
      const sliced = (products[b] || []).slice(-lastN);
      out[b] = await filterExistingFrames(sliced, signal);
    }
    return { view, sat: vm?.sat, bounds: vm?.bounds || null, bands: out };
  } catch (e) {
    console.warn(`[conus] satélite ${view}:`, e);
    return { view, bounds: null, bands: {} };
  }
}

// ─────────────────────────────────────────────────────────────
// GOES IR banda 13 con paleta propia + transparencia (data/goes_ir).
// PNG transparentes con bounds → se drapean como el radar sobre el mapa base.
// ─────────────────────────────────────────────────────────────
export async function fetchGoesIr(
  view: string = "conus",
  signal?: AbortSignal
): Promise<SatView> {
  try {
    const r = await fetch(`${CDN}/data/goes_ir/${view}/manifest.json?ts=${Date.now()}`, {
      signal,
    });
    const m = await r.json();
    const all: SatFrame[] = (Array.isArray(m?.frames) ? m.frames : []).map((f: any) => ({
      url: f.url,
      time: f.timestamp,
    }));
    const kept = await filterExistingFrames(decimateFrames(all, MAX_SAT_FRAMES), signal);
    return {
      view: `goes_ir_${view}`,
      band: "ir",
      bounds: m?.bounds || null,
      frames: kept,
    };
  } catch (e) {
    console.warn(`[conus] goes_ir ${view}:`, e);
    return { view: `goes_ir_${view}`, band: "ir", bounds: null, frames: [] };
  }
}

// Construye una vista de una sola banda (lo que consume SatMap).
export function satViewFromBand(data: SatData | undefined, band: string): SatView {
  const bands = data?.bands || {};
  const useBand =
    (bands[band]?.length ? band : null) ||
    Object.keys(bands).find((b) => bands[b]?.length) ||
    band;
  const all = bands[useBand] || [];
  return {
    view: data?.view || "disco-este",
    band: useBand,
    sat: data?.sat,
    bounds: data?.bounds || null,
    frames: decimateFrames(all, MAX_SAT_FRAMES),
  };
}

// ─────────────────────────────────────────────────────────────
// Radar CONUS (MRMS). Frames JPG ya compuestos con basemap (16:9).
// ─────────────────────────────────────────────────────────────
export const RADAR_MANIFEST = `${CDN}/data/radar_conus/manifest.json`;
export const RADAR_SPAN_MINUTES = 180; // las últimas 3 horas

// ─────────────────────────────────────────────────────────────
// Animación en bucle (satélite IR / radar)
// ─────────────────────────────────────────────────────────────
// Segundos que tarda UNA pasada completa por todos los frames. Desacopla la
// velocidad de la animación de la duración de la escena: con escenas de 8 s y un
// bucle de ~2,8 s, el loop da ~3 vueltas en vez de una sola pasada lentísima.
export const LOOP_SECONDS = 2.8;

// Índice del frame a mostrar para una animación que se REPITE cada
// `secondsPerLoop`. Recorre 0…n-1 y vuelve a empezar; el frame más reciente
// (n-1) queda al final de cada vuelta.
export function loopFrameIndex(
  frame: number,
  fps: number,
  n: number,
  secondsPerLoop: number = LOOP_SECONDS
): number {
  if (n <= 1) return 0;
  const loopFrames = Math.max(1, Math.round(secondsPerLoop * fps));
  const t = (frame % loopFrames) / loopFrames; // 0..1
  return Math.min(n - 1, Math.floor(t * n));
}

// Radar MRMS TRANSPARENTE (data/mrms): PNG RGBA con bounds, para drapear sobre el
// mapa nuevo igual que el satélite (mismo método). Sustituye a los JPG compuestos
// con basemap antiguo de radar_conus.
export const MRMS_MANIFEST = `${CDN}/data/mrms/manifest.json`;
export const MAX_RADAR_FRAMES = 10; // límite GPU (capas raster)

export async function fetchRadarOverlay(signal?: AbortSignal): Promise<SatView> {
  try {
    const url = REGION.latam ? `${CDN}/${REGION.latam.rainManifest}` : MRMS_MANIFEST;
    const r = await fetch(`${url}?ts=${Date.now()}`, { signal });
    const m = await r.json();
    const all: SatFrame[] = (Array.isArray(m?.frames) ? m.frames : []).map((f: any) => ({
      url: f.url,
      time: f.timestamp,
    }));
    // HEAD-check: el pipeline MRMS rota frames y el manifest puede ir por delante
    // del CDN (404). Descartamos los que ya no existen para no romper el render.
    const kept = await filterExistingFrames(decimateFrames(all, MAX_RADAR_FRAMES), signal);
    return {
      view: "mrms",
      band: "refl",
      bounds: m?.bounds || null,
      frames: kept,
    };
  } catch (e) {
    console.warn("[conus] radar mrms:", e);
    return { view: "mrms", band: "refl", bounds: null, frames: [] };
  }
}

export async function fetchRadar(signal?: AbortSignal): Promise<RadarData | undefined> {
  try {
    const r = await fetch(`${RADAR_MANIFEST}?ts=${Date.now()}`, { signal });
    const m = await r.json();
    const mapa = (m?.mapas || []).find((x: any) => x?.id === "radar_conus") || m?.mapas?.[0];
    const frames: string[] = Array.isArray(mapa?.frames) ? mapa.frames : [];
    if (!frames.length) return undefined;
    return { frames, updated: mapa?.actualizado, spanMinutes: RADAR_SPAN_MINUTES };
  } catch (e) {
    console.warn("[conus] radar:", e);
    return undefined;
  }
}

// ─────────────────────────────────────────────────────────────
// NBM temperatura 2 m (data/nbm/temp/conus). PNG RGBA coloreado con bounds, se
// drapea como el satélite/radar. Una sola imagen ("ahora").
// ─────────────────────────────────────────────────────────────
export const NBM_TEMP_MANIFEST = `${CDN}/data/nbm/temp/conus/manifest.json`;

export async function fetchNbmTemp(signal?: AbortSignal): Promise<SatView> {
  try {
    const r = await fetch(`${NBM_TEMP_MANIFEST}?ts=${Date.now()}`, { signal });
    const m = await r.json();
    const all: SatFrame[] = (Array.isArray(m?.frames) ? m.frames : []).map((f: any) => ({
      url: f.url,
      time: f.timestamp,
    }));
    const kept = await filterExistingFrames(all, signal);
    return { view: "nbm_temp", band: "temp", bounds: m?.bounds || null, frames: kept };
  } catch (e) {
    console.warn("[conus] nbm temp:", e);
    return { view: "nbm_temp", band: "temp", bounds: null, frames: [] };
  }
}

// ─────────────────────────────────────────────────────────────
// NBM precipitación a futuro (data/nbm/precip_fcst|precip_accum). PNG RGBA con
// bounds (lluvia/nieve/hielo), drapeable. precip_fcst = bucle horario 24 h;
// precip_accum = total 24 h (1 frame).
// ─────────────────────────────────────────────────────────────
async function fetchNbmRaster(path: string, view: string, signal?: AbortSignal): Promise<SatView> {
  try {
    const r = await fetch(`${CDN}/${path}/manifest.json?ts=${Date.now()}`, { signal });
    const m = await r.json();
    const all: SatFrame[] = (Array.isArray(m?.frames) ? m.frames : []).map((f: any) => ({
      url: f.url,
      time: f.timestamp,
    }));
    const kept = await filterExistingFrames(all, signal);
    return { view, band: "precip", bounds: m?.bounds || null, frames: kept };
  } catch (e) {
    console.warn(`[conus] ${view}:`, e);
    return { view, band: "precip", bounds: null, frames: [] };
  }
}

// "Radar a futuro" = reflectividad simulada HRRR (REFC) coloreada por tipo.
export const fetchHrrrRadarForecast = (signal?: AbortSignal) =>
  fetchNbmRaster("data/hrrr/radar_fcst/conus", "hrrr_radar_fcst", signal);
export const fetchNbmPrecipAccum = (signal?: AbortSignal) =>
  fetchNbmRaster("data/nbm/precip_accum/conus", "nbm_precip_accum", signal);

// ─────────────────────────────────────────────────────────────
// Condiciones por ciudad (data/cities/weather.json) → cajas de la escena.
// El feed trae temp °F, viento mph/dirección, condición en español. Aquí curamos
// un subconjunto bien repartido y le adjuntamos coordenadas (el feed no las trae).
// La clave es "Ciudad|Estado" tal como las publica weather-api.php (en inglés).
// ─────────────────────────────────────────────────────────────
export const CITIES_WEATHER_URL = `${CDN}/data/cities/weather.json`;

const CONDITION_CITIES: { key: string; name: string; lon: number; lat: number }[] = [];

export async function fetchCityConditions(signal?: AbortSignal, esc?: EscaletaConfig | null): Promise<CityCond[]> {
  try {
    const url = REGION.latam ? `${CDN}/${REGION.latam.citiesUrl}` : CITIES_WEATHER_URL;
    const r = await fetch(`${url}?ts=${Date.now()}`, { signal });
    const d = await r.json();
    const rows: any[] = Array.isArray(d?.data) ? d.data : [];
    const byKey = new Map<string, any>();
    for (const c of rows) byKey.set(`${c.city}|${c.state}`, c);

    const out: CityCond[] = [];
    const cat = cityCatalog(CONDITION_CITIES, "condiciones", esc, (c) => c.name,
      (e) => ({ key: e.key ?? e.id, name: e.label, lon: e.lon, lat: e.lat }));
    for (const cc of cat) {
      const w = byKey.get(cc.key);
      if (!w || typeof w.temp !== "number") continue;
      out.push({
        name: cc.name,
        lon: cc.lon,
        lat: cc.lat,
        tempF: w.temp,
        sky: skyFromConditionEs(w.conditionEs, !!w.isNight),
        windMph: typeof w.windSpeed === "number" ? w.windSpeed : 0,
        windDeg: windArrowDeg(w.windDir),
      });
    }
    return out;
  } catch (e) {
    console.warn("[conus] cities weather:", e);
    return [];
  }
}

// ─────────────────────────────────────────────────────────────
// Servicios CONUS: demoras de aeropuertos (FAA), índice UV (EPA) y AQI (AirNow).
// Igual que las condiciones: el feed solo trae VALORES indexados por id; aquí
// curamos coordenadas + nombre en español. Los ids que no estén en el catálogo se
// descartan (el catálogo decide qué se dibuja y cómo).
// ─────────────────────────────────────────────────────────────
export const AIRPORTS_URL = `${CDN}/data/airports/delays.json`;
export const UV_URL = `${CDN}/data/uv/cities.json`;
export const AQI_URL = `${CDN}/data/aqi/cities.json`;

// Aeropuertos: clave = IATA (tal como llega el feed FAA).
const AIRPORT_CATALOG: { iata: string; city: string; lon: number; lat: number }[] = [];

export async function fetchAirports(signal?: AbortSignal, esc?: EscaletaConfig | null): Promise<Airport[]> {
  try {
    const r = await fetch(`${AIRPORTS_URL}?ts=${Date.now()}`, { signal });
    const d = await r.json();
    const rows: any[] = Array.isArray(d?.airports) ? d.airports : [];
    const byIata = new Map<string, any>();
    for (const a of rows) byIata.set(a.iata, a);

    const out: Airport[] = [];
    const catalog = cityCatalog(AIRPORT_CATALOG, "aeropuertos", esc, (c) => c.iata,
      (e) => ({ iata: e.id, city: e.label, lon: e.lon, lat: e.lat }));
    for (const cat of catalog) {
      const a = byIata.get(cat.iata);
      if (!a) continue;
      const status: AirStatus =
        a.status === "closed" || a.status === "delay" || a.status === "open" ? a.status : "open";
      out.push({
        id: cat.iata,
        iata: cat.iata,
        city: cat.city,
        lon: cat.lon,
        lat: cat.lat,
        status,
        delayMin: typeof a.delayMin === "number" ? a.delayMin : 0,
      });
    }
    return out;
  } catch (e) {
    console.warn("[conus] aeropuertos:", e);
    return [];
  }
}

// Ciudades para UV y AQI (mismo catálogo: id → nombre en español + coords).
const SERVICE_CITIES: { id: string; name: string; lon: number; lat: number }[] = [];

export async function fetchUv(signal?: AbortSignal, esc?: EscaletaConfig | null): Promise<UvCity[]> {
  try {
    const r = await fetch(`${UV_URL}?ts=${Date.now()}`, { signal });
    const d = await r.json();
    const rows: any[] = Array.isArray(d?.cities) ? d.cities : [];
    const byId = new Map<string, any>();
    for (const c of rows) byId.set(c.id, c);

    const out: UvCity[] = [];
    const catalog = cityCatalog(SERVICE_CITIES, "uv", esc, (c) => c.id,
      (e) => ({ id: e.id, name: e.label, lon: e.lon, lat: e.lat }));
    for (const cat of catalog) {
      const c = byId.get(cat.id);
      if (!c || typeof c.uv !== "number") continue;
      out.push({ id: cat.id, name: cat.name, lon: cat.lon, lat: cat.lat, uv: c.uv });
    }
    return out;
  } catch (e) {
    console.warn("[conus] uv:", e);
    return [];
  }
}

export async function fetchAqi(signal?: AbortSignal, esc?: EscaletaConfig | null): Promise<AqiCity[]> {
  try {
    const r = await fetch(`${AQI_URL}?ts=${Date.now()}`, { signal });
    const d = await r.json();
    const rows: any[] = Array.isArray(d?.cities) ? d.cities : [];
    const byId = new Map<string, any>();
    for (const c of rows) byId.set(c.id, c);

    const out: AqiCity[] = [];
    const catalog = cityCatalog(SERVICE_CITIES, "aqi", esc, (c) => c.id,
      (e) => ({ id: e.id, name: e.label, lon: e.lon, lat: e.lat }));
    for (const cat of catalog) {
      const c = byId.get(cat.id);
      if (!c || typeof c.aqi !== "number") continue;
      out.push({ id: cat.id, name: cat.name, lon: cat.lon, lat: cat.lat, aqi: c.aqi });
    }
    return out;
  } catch (e) {
    console.warn("[conus] aqi:", e);
    return [];
  }
}

// ─────────────────────────────────────────────────────────────
// Cierre nacional: riesgo severo SPC (GeoJSON) + temperatura máxima (ráster NBM
// + valores por ciudad). Igual que el resto: el feed trae valores/geometría; las
// coords/nombres de ciudad se curan aquí.
// ─────────────────────────────────────────────────────────────
export const SPC_URL = `${CDN}/data/spc/outlook_day1.json`;
export const TMAX_CITIES_URL = `${CDN}/data/tmax/cities.json`;

// SPC outlook día 1 (v2 multi-amenaza). null si el feed no existe (→ no se muestra
// la escena); categorical:[] es válido y significa "sin riesgo significativo".
// El categórico está en `.categorical` (v2); aceptamos `.features` por si quedara
// algún feed viejo (v1). Solo iteramos las amenazas que existan ese día.
export async function fetchSpcOutlook(signal?: AbortSignal): Promise<SpcOutlook | null> {
  try {
    const r = await fetch(`${SPC_URL}?ts=${Date.now()}`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    const arr = (k: string) => (Array.isArray(d?.[k]) ? d[k] : undefined);
    const categorical = arr("categorical") ?? arr("features") ?? [];
    return {
      updated: d?.updated,
      day: d?.day,
      issue: d?.issue,
      valid: d?.valid,
      expire: d?.expire,
      categorical,
      tornado: arr("tornado"),
      wind: arr("wind"),
      hail: arr("hail"),
      prob: arr("prob"),
      populationByLevel:
        d?.[feedKey("population_by_level")] && typeof d[feedKey("population_by_level")] === "object"
          ? d[feedKey("population_by_level")]
          : undefined,
    };
  } catch (e) {
    console.warn("[conus] spc:", e);
    return null;
  }
}

// Rásteres de máxima (hoy/mañana) y de variación (mañana−hoy), mismo método que
// el ráster de temperatura "ahora".
export const fetchTmaxTodayRaster = (signal?: AbortSignal) =>
  fetchNbmRaster("data/nbm/tmax/today", "nbm_tmax_today", signal);
export const fetchTmaxTomorrowRaster = (signal?: AbortSignal) =>
  fetchNbmRaster("data/nbm/tmax/tomorrow", "nbm_tmax_tomorrow", signal);
export const fetchTdeltaRaster = (signal?: AbortSignal) =>
  fetchNbmRaster("data/nbm/tdelta/tomorrow", "nbm_tdelta", signal);

// ── Capas de data/outlooks (11/09/2026, sustituye a lynx-hub) ──────────────
// SPC prob. viento/tornado/granizo y CPC 6-10 días: el manifest tiene la misma
// forma que los de NBM (bounds + frames[{url,timestamp}]) y el PNG es RGBA
// transparente, así que se drapea sobre la base como cualquier ráster.
export const OUTLOOK_LAYERS = [
  "spc_wind_d1", "spc_torn_d1", "spc_hail_d1", "cpc_temp_610", "cpc_prcp_610",
] as const;
export type OutlookLayerId = (typeof OUTLOOK_LAYERS)[number];
export const fetchOutlookRaster = (product: string, signal?: AbortSignal) =>
  fetchNbmRaster(`data/outlooks/${product}`, product, signal);

// Humo HMS (NOAA): polígonos Light/Medium/Heavy de las pasadas del día.
// Sustituye a CONUS_Fire_Smoke de lynx-hub (11/09/2026).
export const SMOKE_URL = `${CDN}/data/fires/hms_smoke.json`;
export async function fetchSmoke(
  signal?: AbortSignal
): Promise<{ features: any[]; counts?: Record<string, number> } | null> {
  try {
    const r = await fetch(`${SMOKE_URL}?ts=${Date.now()}`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    return { features: Array.isArray(d?.features) ? d.features : [], counts: d?.counts };
  } catch (e) {
    console.warn("[conus] humo:", e);
    return null;
  }
}

export type OutlookLegendStop = { value: number; color: string };
export type OutlookMeta = {
  title?: string;
  kind?: string;
  legend?: { units?: string; above?: OutlookLegendStop[]; below?: OutlookLegendStop[] } | null;
};
// Título y leyenda del propio manifest (el pipeline ya los da en español).
export async function fetchOutlookMeta(product: string, signal?: AbortSignal): Promise<OutlookMeta> {
  try {
    const r = await fetch(`${CDN}/data/outlooks/${product}/manifest.json?ts=${Date.now()}`, { signal });
    if (!r.ok) return {};
    const m = await r.json();
    return { title: m?.title, kind: m?.kind, legend: m?.legend || null };
  } catch (e) {
    console.warn(`[conus] outlook meta ${product}:`, e);
    return {};
  }
}

const TMAX_CITY_CATALOG: { id: string; name: string; lon: number; lat: number }[] = [];

// TEST: poner a true para VER todas las ciudades del catálogo en los 3 mapas de
// temperatura sin esperar a que el pipeline de nimbus las publique. Rellena con
// valores de MUESTRA las ciudades del catálogo que el feed no trae (p. ej.
// Cleveland/Raleigh/New Orleans/Boise/Washington) y simula la máxima de HOY en
// runs de tarde. PONER A false en producción (entonces solo se dibujan las
// ciudades que vengan en data/tmax/cities.json).
export const TMAX_TEST = false;
const SAMPLE_TMAX: Record<string, number> = {};

// Valores de máxima por ciudad para hoy y mañana. En runs de tarde "today" puede
// venir vacío/ausente (el NBM ya no emite la máxima de hoy) → today: [].
export async function fetchTmaxCities(
  signal?: AbortSignal,
  esc?: EscaletaConfig | null
): Promise<{
  today: TmaxCity[];
  tomorrow: TmaxCity[];
  tminToday: TmaxCity[];
  tminTomorrow: TmaxCity[];
  popToday?: TmaxPop;
  popTomorrow?: TmaxPop;
}> {
  // Un solo juego de ciudades para las 3 escenas de temperatura (clave "tmax").
  const tmaxCatalog = cityCatalog(TMAX_CITY_CATALOG, "tmax", esc, (c) => c.id,
    (e) => ({ id: e.id, name: e.label, lon: e.lon, lat: e.lat }));
  const merge = (rows: any[]): TmaxCity[] => {
    const by = new Map<string, any>();
    for (const x of Array.isArray(rows) ? rows : []) by.set(x.id, x);
    const out: TmaxCity[] = [];
    for (const cat of tmaxCatalog) {
      const v = by.get(cat.id);
      // Mismo merge para máximas y mínimas: el feed trae tmax o tmin según la lista.
      const val = typeof v?.tmax === "number" ? v.tmax : v?.tmin;
      if (typeof val !== "number") continue;
      out.push({ ...cat, tmax: val });
    }
    return out;
  };
  // Población expuesta por umbral (opcional). El feed puede traerla en
  // `population.{today,tomorrow}` o, si lo prefiere el pipeline, embebida en cada
  // día como `{day:[...], pop:{heat90,heat100,cold32}`. Aceptamos ambas.
  const pop = (o: any): TmaxPop | undefined => {
    if (!o || typeof o !== "object") return undefined;
    const num = (x: any) => (typeof x === "number" && x > 0 ? x : undefined);
    const p: TmaxPop = { heat90: num(o.heat90), heat100: num(o.heat100), cold32: num(o.cold32) };
    return p.heat90 || p.heat100 || p.cold32 ? p : undefined;
  };
  let today: TmaxCity[] = [];
  let tomorrow: TmaxCity[] = [];
  // Mínimas: mismo feed (tmin_today/tmin_tomorrow), se reaprovecha la descarga.
  let tminToday: TmaxCity[] = [];
  let tminTomorrow: TmaxCity[] = [];
  let popToday: TmaxPop | undefined;
  let popTomorrow: TmaxPop | undefined;
  try {
    const r = await fetch(`${TMAX_CITIES_URL}?ts=${Date.now()}`, { signal });
    if (r.ok) {
      const d = await r.json();
      today = merge(d?.today);
      tomorrow = merge(d?.tomorrow);
      tminToday = merge(d?.tmin_today);
      tminTomorrow = merge(d?.tmin_tomorrow);
      popToday = pop(d?.[feedKey("population")]?.today);
      popTomorrow = pop(d?.[feedKey("population")]?.tomorrow);
    }
  } catch (e) {
    console.warn("[conus] tmax cities:", e);
  }
  if (TMAX_TEST) {
    const fillMissing = (list: TmaxCity[]): TmaxCity[] => {
      const have = new Set(list.map((c) => c.id));
      const out = [...list];
      for (const cat of tmaxCatalog) {
        if (have.has(cat.id) || SAMPLE_TMAX[cat.id] == null) continue;
        out.push({ ...cat, tmax: SAMPLE_TMAX[cat.id] });
      }
      return out;
    };
    tomorrow = fillMissing(tomorrow);
    // Run de tarde: "today" vacío → lo simulamos a partir de mañana (−2 °F) para
    // que las escenas de máxima HOY y variación también se vean en el test.
    today = today.length ? fillMissing(today) : tomorrow.map((c) => ({ ...c, tmax: c.tmax - 2 }));
  }
  return { today, tomorrow, tminToday, tminTomorrow, popToday, popTomorrow };
}

// ─────────────────────────────────────────────────────────────
// Mapa de superficie: frentes + centros de presión (data/fronts/fronts.json).
// FeatureCollection: puntos kind:"H"/"L" (presión hPa) + líneas con ftype
// (cold|warm|stationary|occluded|trough). Geometría WGS84. null si no hay feed.
// ─────────────────────────────────────────────────────────────
export const FRONTS_URL = `${CDN}/data/fronts/fronts.json`;

export async function fetchFronts(signal?: AbortSignal): Promise<FrontsData | null> {
  try {
    const r = await fetch(`${FRONTS_URL}?ts=${Date.now()}`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    const feats: any[] = Array.isArray(d?.features) ? d.features : [];
    const points: FrontPoint[] = [];
    const lines: FrontLine[] = [];
    for (const f of feats) {
      const g = f?.geometry;
      const p = f?.properties || {};
      if (g?.type === "Point" && (p.kind === "H" || p.kind === "L")) {
        const c = g.coordinates;
        points.push({ kind: p.kind, pressure: p.pressure, lon: c[0], lat: c[1] });
      } else if (g?.type === "LineString" || g?.type === "MultiLineString") {
        lines.push({ ftype: String(p.ftype || "trough").toLowerCase(), geometry: g });
      }
    }
    return { updated: d?.updated, issue: d?.issue, valid: d?.valid, points, lines };
  } catch (e) {
    console.warn("[conus] fronts:", e);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// Reportes de tormenta últimas 24 h (data/reports/storm_reports.json).
// Reducimos cada reporte a {cat, lon, lat}; el `summary` trae los conteos totales.
// ─────────────────────────────────────────────────────────────
export const REPORTS_URL = `${CDN}/data/reports/storm_reports.json`;

function reportCat(type?: string): StormReportCat {
  const t = (type || "").toUpperCase();
  if (/TORNADO|FUNNEL|WATERSPOUT/.test(t)) return "tornado";
  if (/HAIL/.test(t)) return "hail";
  if (/SNOW|ICE|FREEZ|SLEET|BLIZZARD|WINTER/.test(t)) return "winter";
  // El summary del feed no separa "flood": lo contamos como lluvia/agua.
  if (/FLOOD|RAIN/.test(t)) return "rain";
  return "wind";
}

export async function fetchStormReports(signal?: AbortSignal): Promise<StormReportsData | null> {
  try {
    const r = await fetch(`${REPORTS_URL}?ts=${Date.now()}`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    // Regional: bloque regions.<suf> del feed si lo trae; si no, los reportes
    // nacionales recortados al encuadre y un resumen contado aquí.
    const reg = REGION.feedSuffix ? d?.regions?.[REGION.feedSuffix] : undefined;
    const inView = (x: any) =>
      typeof x?.lat === "number" && typeof x?.lon === "number" &&
      x.lon >= CONUS_VIEW[0][0] && x.lon <= CONUS_VIEW[1][0] &&
      x.lat >= CONUS_VIEW[0][1] && x.lat <= CONUS_VIEW[1][1];
    const nacional: any[] = Array.isArray(d?.reports) ? d.reports : [];
    const rows: any[] = Array.isArray(reg?.reports)
      ? reg.reports
      : REGION.feedSuffix ? nacional.filter(inView) : nacional;
    const reports: StormReport[] = [];
    for (const x of rows) {
      if (typeof x?.lat !== "number" || typeof x?.lon !== "number") continue;
      reports.push({ cat: reportCat(x.type), lon: x.lon, lat: x.lat });
    }
    const s = reg?.summary || (REGION.feedSuffix
      ? {
          tornado: reports.filter((x) => x.cat === "tornado").length,
          wind: reports.filter((x) => x.cat === "wind").length,
          hail: reports.filter((x) => x.cat === "hail").length,
          rain: reports.filter((x) => x.cat === "rain").length,
          snow: reports.filter((x) => x.cat === "winter").length,
          ice: 0,
        }
      : d?.summary || {});
    return {
      generated: d?.generated,
      hoursCovered: d?.hours_covered,
      total: typeof reg?.total === "number" ? reg.total
        : REGION.feedSuffix ? reports.length
        : typeof d?.total_reports === "number" ? d.total_reports : reports.length,
      summary: {
        tornado: s.tornado || 0,
        wind: s.wind || 0,
        hail: s.hail || 0,
        rain: s.rain || 0,
        snow: s.snow || 0,
        ice: s.ice || 0,
      },
      reports,
    };
  } catch (e) {
    console.warn("[conus] storm reports:", e);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// Monitor de sequía USDM (data/drought/usdm_current.json). FeatureCollection con
// un polígono por nivel (properties.DM = 0..4). Pasamos el GeoJSON tal cual.
// ─────────────────────────────────────────────────────────────
export const DROUGHT_URL = `${CDN}/data/drought/usdm_current.json`;

export async function fetchDrought(signal?: AbortSignal): Promise<DroughtData | null> {
  try {
    // Primero la copia local que mantiene remotion/copia_datos.sh (el mapa solo
    // cambia los jueves y pesa 16 MB); si falta o no vale, el Space como siempre.
    let d: any = null;
    try {
      const l = await fetch(staticFile("datos/usdm_current.json"), { signal });
      if (l.ok) d = await l.json();
    } catch {
      d = null;
    }
    const local = Array.isArray(d?.features) && d.features.length > 0;
    if (!local) {
      const r = await fetch(`${DROUGHT_URL}?ts=${Date.now()}`, { signal });
      if (!r.ok) return null;
      d = await r.json();
    }
    console.log(`[conus] drought: ${local ? "copia local" : "Space"}`);
    const feats: any[] = Array.isArray(d?.features) ? d.features : [];
    if (!feats.length) return null;
    const levels = Array.from(
      new Set(
        feats
          .map((f) => Number(f?.properties?.DM))
          .filter((n) => Number.isFinite(n))
      )
    ).sort((a, b) => a - b);
    return { geojson: { type: "FeatureCollection", features: feats }, levels, updated: d?.updated };
  } catch (e) {
    console.warn("[conus] drought:", e);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// Alertas NWS — nos quedamos SOLO con las vigilancias (watches).
// ─────────────────────────────────────────────────────────────
export const ALERTS_URL = `${CDN}/data/alertas/alertas_nws.json`;

// ¿Es vigilancia (watch)? El feed usa el evento en inglés ("… Watch") y la
// traducción ("Vigilancia de …"). Filtramos por ambas para robustez.
export function isWatch(evento?: string, eventoEs?: string): boolean {
  return /watch/i.test(evento || "") || /vigilancia/i.test(eventoEs || "");
}

export async function fetchAlerts(signal?: AbortSignal): Promise<AlertsData | undefined> {
  try {
    const r = await fetch(`${ALERTS_URL}?ts=${Date.now()}`, { signal });
    const d = await r.json();
    // Mostramos TODAS las alertas activas (avisos/warnings + vigilancias/watches).
    // Antes filtrábamos solo watches y se perdían los avisos de inundación/calor.
    const all: AlertItem[] = Array.isArray(d?.alertas) ? d.alertas : [];

    const fc = d?.geojson;
    const geojson: any = fc?.features
      ? { type: "FeatureCollection", features: fc.features }
      : undefined;

    return { timestamp: d?.timestamp, conteos: d?.conteos, watches: all, geojson };
  } catch (e) {
    console.warn("[conus] alertas:", e);
    return undefined;
  }
}

// Última hora: terremoto fuerte sobre EEUU (data/quake/latest.json). El pipeline
// (origen USGS) ya filtra por magnitud, región y recencia; aquí solo validamos y
// reforzamos el umbral M≥5.5. null = no hay sismo que abra el vídeo. Acepta el
// objeto envuelto en {quake:{…} o suelto.
export const QUAKE_URL = `${CDN}/data/quake/latest.json`;

// TEST: poner a true para VER el bloque de terremoto sin esperar al feed de
// nimbus. Si el CDN no tiene fichero, consulta USGS directamente PERO aplicando
// el MISMO filtro de producción: M≥5.5, dentro del bbox CONUS y en las últimas 6 h.
// Así solo abre el vídeo un sismo realmente cualificado (no cualquier microsismo).
export const QUAKE_TEST = true;
const USGS_DAY_URL =
  "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_day.geojson";
// bbox de los 48 estados contiguos para el filtro de terremotos (excluye
// Alaska/Hawái/PR). Coincide con el contrato del pipeline de nimbus.
const CONUS_QUAKE_BBOX = { west: -125, east: -66, south: 24, north: 50 };
// Ventana de recencia: solo sismos de las últimas 6 h.
const QUAKE_WINDOW_MS = 6 * 60 * 60 * 1000;

export async function fetchQuake(signal?: AbortSignal): Promise<Quake | null> {
  // 1) Feed de producción (nimbus → CDN).
  try {
    const r = await fetch(`${QUAKE_URL}?ts=${Date.now()}`, { signal });
    if (r.ok) {
      const d = await r.json();
      // terremotos_usgs.py (nimbus-02) publica `quakes` (M≥5.5, 6 h, más fuerte
      // primero): nos quedamos con el más fuerte DENTRO del encuadre de la región.
      // Formato antiguo: {quake:{…}} o el objeto suelto.
      const bb0 = CONUS_QUAKE_BBOX;
      const enCaja = (x: any) =>
        typeof x?.lon === "number" && typeof x?.lat === "number" &&
        x.lon >= bb0.west && x.lon <= bb0.east && x.lat >= bb0.south && x.lat <= bb0.north;
      const lista: any[] = Array.isArray(d?.quakes) ? d.quakes : [];
      const q = lista.length ? lista.find(enCaja) ?? lista[0] : d?.quake ?? d;
      // Recencia también aquí: si nimbus publica un sismo y el pipeline muere,
      // el mismo fichero abriría todos los vídeos durante días. `time` va en
      // segundos (contrato del pipeline); sin `time` no podemos validar → fuera.
      const freshEnough =
        typeof q?.time === "number" && Date.now() - q.time * 1000 <= QUAKE_WINDOW_MS;
      if (q && !freshEnough && typeof q.mag === "number") {
        console.warn("[conus] quake (cdn): descartado por antigüedad o sin time");
      }
      const bb = CONUS_QUAKE_BBOX;
      const inRegion =
        typeof q?.lon === "number" && typeof q?.lat === "number" &&
        q.lon >= bb.west && q.lon <= bb.east && q.lat >= bb.south && q.lat <= bb.north;
      if (q && freshEnough && !inRegion && typeof q.mag === "number") {
        console.warn(`[conus] quake (cdn): fuera del encuadre ${REGION.id}, no abre el vídeo`);
      }
      if (
        q &&
        freshEnough &&
        inRegion &&
        typeof q.mag === "number" &&
        q.mag >= 5.5
      ) {
        return {
          id: q.id,
          mag: q.mag,
          place: typeof q.place === "string" ? q.place : "Estados Unidos",
          lon: q.lon,
          lat: q.lat,
          depthKm: typeof q.depthKm === "number" ? q.depthKm : undefined,
          time: typeof q.time === "number" ? q.time : undefined,
          timeLabel: typeof q.timeLabel === "string" ? q.timeLabel : undefined,
          tsunami: q.tsunami ? 1 : 0,
          felt: typeof q.felt === "number" ? q.felt : undefined,
        };
      }
    }
  } catch (e) {
    console.warn("[conus] quake (cdn):", e);
  }
  // 2) Fallback de TEST: USGS directo, con el filtro de producción (M≥5.5, bbox
  // CONUS, últimas 6 h). El más fuerte de los que cualifican.
  if (QUAKE_TEST) {
    try {
      const r = await fetch(USGS_DAY_URL, { signal });
      if (!r.ok) return null;
      const d = await r.json();
      const fs: any[] = Array.isArray(d?.features) ? d.features : [];
      const now = Date.now();
      const bb = CONUS_QUAKE_BBOX;
      let best: any = null;
      for (const f of fs) {
        const m = f?.properties?.mag;
        const t = f?.properties?.time;
        const c = f?.geometry?.coordinates;
        if (typeof m !== "number" || !Array.isArray(c)) continue;
        if (m < 5.5) continue; // solo sismos fuertes
        const lon = c[0];
        const lat = c[1];
        if (lon < bb.west || lon > bb.east || lat < bb.south || lat > bb.north) continue; // solo CONUS
        if (typeof t === "number" && now - t > QUAKE_WINDOW_MS) continue; // últimas 6 h
        if (!best || m > best.properties.mag) best = f;
      }
      if (!best) return null;
      const p = best.properties;
      const c = best.geometry.coordinates;
      console.warn(`[conus] quake TEST (USGS): M${p.mag} ${p.place}`);
      return {
        id: best.id,
        mag: p.mag,
        place: typeof p.place === "string" ? p.place : "—",
        lon: c[0],
        lat: c[1],
        depthKm: typeof c[2] === "number" ? c[2] : undefined,
        time: typeof p.time === "number" ? Math.round(p.time / 1000) : undefined,
        tsunami: p.tsunami ? 1 : 0,
        felt: typeof p.felt === "number" ? p.felt : undefined,
      };
    } catch (e) {
      console.warn("[conus] quake (usgs test):", e);
      return null;
    }
  }
  return null;
}

// Modo cromático: Modo Rojo si hay tornado o tiempo severo (conteos del feed).
// (Los huracanes viven en otro feed; se podrá añadir esa señal más adelante.)
export function computeMode(alerts?: AlertsData): ThemeMode {
  const c = alerts?.conteos;
  if (!c) return "normal";
  if ((c.tornado || 0) > 0 || (c.tormenta || 0) > 0) return "alert";
  return "normal";
}

// ─────────────────────────────────────────────────────────────
// Tiempo severo EN VIVO: rayos GLM, granizo MRMS (MESH) y vigilancias/MCD del
// SPC. Feeds de nimbus ya en producción; las escenas solo entran al plan cuando
// hay actividad Y el feed es reciente (un feed congelado no debe salir en
// antena como "ahora").
// ─────────────────────────────────────────────────────────────
const CONUS_BBOX = { west: -125, east: -66, south: 24, north: 50 };

export type GlmPoint = { lon: number; lat: number; n: number };
export type GlmData = { flashes: number; minutes: number; points: GlmPoint[] };

// Rayos GLM (GOES-19, ventana de ~5 min, disco completo) → solo CONUS.
export async function fetchGlm(signal?: AbortSignal): Promise<GlmData | null> {
  try {
    const r = await fetch(`${CDN}/data/lightning/glm.json?ts=${Date.now()}`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    if (typeof d?.updated !== "number" || Date.now() / 1000 - d.updated > 1800) return null;
    const bb = CONUS_BBOX;
    const points: GlmPoint[] = [];
    let flashes = 0;
    for (const f of d?.features || []) {
      const [lon, lat] = f?.geometry?.coordinates || [];
      if (typeof lon !== "number" || typeof lat !== "number") continue;
      if (lon < bb.west || lon > bb.east || lat < bb.south || lat > bb.north) continue;
      const n = f?.properties?.n || 1;
      flashes += n;
      points.push({ lon, lat, n });
    }
    return points.length ? { flashes, minutes: d?.minutes || 5, points } : null;
  } catch (e) {
    console.warn("[conus] glm:", e);
    return null;
  }
}

// Granizo estimado por radar (MRMS MESH, máx. 60 min). El ráster mesh.png va
// acompañado del manifiesto severe.json (bounds + máximo). Solo interesa como
// escena si hay granizo severo (≥ 1"), si no sale un mapa casi vacío.
export type MrmsMesh = { view: SatView; maxIn: number };

export async function fetchMrmsMesh(
  signal?: AbortSignal,
  th?: { meshMinIn?: number; meshMinBytes?: number }
): Promise<MrmsMesh | null> {
  try {
    const r = await fetch(`${CDN}/data/mrms/severe.json?ts=${Date.now()}`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    if (typeof d?.updated !== "number" || Date.now() / 1000 - d.updated > 3600) return null;
    const maxIn = d?.mesh?.maxIn;
    if (!d?.bounds || typeof maxIn !== "number" || maxIn < (th?.meshMinIn ?? 1.0)) return null;
    // Cobertura mínima: el máximo puntual no basta (una celda aislada son ~70 px
    // en 2334×1167 → mapa "vacío" en antena). El peso del PNG es proporcional a
    // los píxeles pintados: un brote real con swaths pesa cientos de KB.
    const head = await fetch(`${CDN}/data/mrms/mesh.png?ts=${d.updated}`, {
      method: "HEAD",
      signal,
    });
    const size = Number(head.headers.get("content-length") || 0);
    if (!head.ok || size < (th?.meshMinBytes ?? 40_000)) return null;
    return {
      maxIn,
      view: {
        view: "mesh",
        band: "",
        bounds: d.bounds,
        frames: [{ url: `${CDN}/data/mrms/mesh.png?ts=${d.updated}`, time: d.updated }],
      },
    };
  } catch (e) {
    console.warn("[conus] mrms mesh:", e);
    return null;
  }
}

// Vigilancias activas del SPC (TOR/SVR) + discusiones de mesoescala (MCD).
export type SpcWatchesData = { watches: any[]; mcds: any[] };

export async function fetchSpcWatches(signal?: AbortSignal): Promise<SpcWatchesData | null> {
  const get = async (path: string): Promise<any[]> => {
    const r = await fetch(`${CDN}/${path}?ts=${Date.now()}`, { signal });
    if (!r.ok) return [];
    const d = await r.json();
    if (typeof d?.updated !== "number" || Date.now() / 1000 - d.updated > 3600) return [];
    return (d?.features || []).filter((f: any) => f?.geometry);
  };
  try {
    const [watches, mcds] = await Promise.all([
      get("data/spc/watches.json"),
      get("data/spc/mcd.json"),
    ]);
    return watches.length || mcds.length ? { watches, mcds } : null;
  } catch (e) {
    console.warn("[conus] spc watches:", e);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// Plan de escenas (fijo por ahora; ampliable con más gráficas)
// ─────────────────────────────────────────────────────────────
export const SCENE_SECONDS = {
  quake_intro: 3, // cartel "Última hora · Terremoto" (solo si hay sismo M≥5.5)
  quake: 8, // mapa del epicentro + magnitud/lugar/profundidad
  open: 3.5,
  geocolor: 8, // satélite IR CONUS + ciudades (últimas 6 h)
  radar: 8, // radar últimas 6 h
  lightning: 7, // rayos GLM (GOES-19) últimos minutos — solo si hay actividad
  watches: 8, // vigilancias SPC (TOR/SVR) + MCD activas — solo si hay
  hail: 7, // granizo estimado por radar (MRMS MESH) — solo si ≥ 1"
  fronts: 8, // mapa de superficie: frentes + centros de presión (A/B)
  reports: 8, // reportes de tormenta últimas 24 h (lo que pasó)
  drought: 8, // monitor de sequía USDM
  condiciones: 8, // temperatura NBM "ahora" + cajas de ciudad
  precip_fcst: 8, // "radar a futuro": precip NBM próximas 24 h (lluvia/nieve/hielo)
  precip_accum: 8, // precipitación acumulada 24 h (lluvia/nieve/hielo)
  alerts: 8, // vigilancias + cajas por categoría
  aeropuertos: 8, // demoras de aeropuertos (FAA)
  uv: 8, // índice UV máximo de hoy (EPA)
  aqi: 8, // calidad del aire / AQI (AirNow)
  spc: 8, // riesgo de tiempo severo (SPC día 1)
  tmax_today: 8, // temperatura máxima de hoy
  tvar: 8, // cambio de temperatura (próximas 24 h)
  tmax_tomorrow: 8, // temperatura máxima de mañana
  outro: 4,
} as const;

// ─────────────────────────────────────────────────────────────
// Escaleta editable (editor de la intranet, "granja"): data/escaleta/<slug>.json
// en el CDN con escenas on/off y duraciones y umbrales severos. La web lo publica; aquí se
// aplica con FALLBACK TOTAL: si el fichero falta, no valida o vacía el plan,
// mandan los valores de código. La antena nunca depende de la web.
// ─────────────────────────────────────────────────────────────
// ─── Fase 4: cámara y escala de gráficos desde la escaleta ───
// CONUS_VIEW/CONUS_PAD se MUTAN EN SITIO (const de array/objeto): así todos los
// puntos de uso ven el override sin cambiar firmas. computeMeta corre en Node y
// las escenas en Chrome (contextos distintos) → el override viaja por props y
// se aplica al montar el segmento (applyEscaletaRuntime), antes de que ninguna
// escena lea el encuadre en su useEffect.
export const UI_SCALE = { topicBar: 1, chips: 1 };

// Posiciones FIJADAS a mano desde el editor (px sobre el lienzo 1920×1080),
// por escena y por id de chip/caja. Vacío → todo automático (anti-solape).
// Fijada RELATIVA al punto ({dx,dy}: sobrevive a cambios de cámara/escala) o
// ABSOLUTA [x,y] (formato antiguo del editor; sigue aceptándose).
export type PinnedPos = [number, number] | { dx: number; dy: number };
export const PLACEMENT: Record<string, Record<string, PinnedPos>> = {};

// Flags de render que viajan en la escaleta de un Still (no se publican):
// hideChips → el fondo "limpio" (mapa sin chips) que usa el editor visual.
export const RENDER_FLAGS = { hideChips: false };
export const escForStill = (props: any, esc: EscaletaConfig | null): EscaletaConfig | null =>
  props?.hideChips ? { ...(esc ?? { version: 1 }), hideChips: true } : esc;

export type EscaletaCamera = {
  west?: number; south?: number; east?: number; north?: number;
  padTop?: number; padBottom?: number; padLeft?: number; padRight?: number;
};
export type EscaletaUi = { topicBarScale?: number; chipScale?: number };
export type EscaletaPlacement = Record<string, Record<string, PinnedPos>>;
export type ExtraCity = { id: string; label: string; lon: number; lat: number; key?: string };
export type EscaletaCities = Record<string, { off?: string[]; extra?: ExtraCity[] }>;

export function applyEscaletaRuntime(esc?: EscaletaConfig | null): void {
  const c = esc?.camera;
  if (
    c &&
    typeof c.west === "number" && typeof c.south === "number" &&
    typeof c.east === "number" && typeof c.north === "number" &&
    c.west < c.east && c.south < c.north &&
    c.west >= -180 && c.east <= 180 && c.south >= -85 && c.north <= 85
  ) {
    CONUS_VIEW[0][0] = c.west;
    CONUS_VIEW[0][1] = c.south;
    CONUS_VIEW[1][0] = c.east;
    CONUS_VIEW[1][1] = c.north;
  }
  const pad = (v: unknown): v is number => typeof v === "number" && v >= 0 && v <= 400;
  if (c) {
    if (pad(c.padTop)) CONUS_PAD.top = c.padTop;
    if (pad(c.padBottom)) CONUS_PAD.bottom = c.padBottom;
    if (pad(c.padLeft)) CONUS_PAD.left = c.padLeft;
    if (pad(c.padRight)) CONUS_PAD.right = c.padRight;
  }
  // Posiciones fijadas: se sustituyen enteras (clave a clave por escena).
  for (const k of Object.keys(PLACEMENT)) delete PLACEMENT[k];
  const pl = esc?.placement;
  if (pl && typeof pl === "object") {
    for (const [scene, ids] of Object.entries(pl)) {
      if (!ids || typeof ids !== "object") continue;
      const clean: Record<string, PinnedPos> = {};
      for (const [id, xy] of Object.entries(ids)) {
        if (
          Array.isArray(xy) && xy.length === 2 &&
          typeof xy[0] === "number" && typeof xy[1] === "number" &&
          xy[0] >= 0 && xy[0] <= 1920 && xy[1] >= 0 && xy[1] <= 1080
        ) {
          clean[id] = [xy[0], xy[1]];
        } else if (
          xy && typeof xy === "object" && !Array.isArray(xy) &&
          typeof (xy as any).dx === "number" && typeof (xy as any).dy === "number" &&
          Math.abs((xy as any).dx) <= 1920 && Math.abs((xy as any).dy) <= 1080
        ) {
          clean[id] = { dx: (xy as any).dx, dy: (xy as any).dy };
        }
      }
      if (Object.keys(clean).length) PLACEMENT[scene] = clean;
    }
  }
  const sc = (v: unknown): v is number => typeof v === "number" && v >= 0.7 && v <= 1.4;
  if (sc(esc?.ui?.topicBarScale)) UI_SCALE.topicBar = esc!.ui!.topicBarScale!;
  if (sc(esc?.ui?.chipScale)) UI_SCALE.chips = esc!.ui!.chipScale!;
  RENDER_FLAGS.hideChips = esc?.hideChips === true;
  // Paleta de marca y colores de aviso de la escaleta (o los de código si no hay).
  applyThemeRuntime(esc?.theme ?? null);
}

// Catálogo de ciudades de una escena con la escaleta aplicada: quita las
// apagadas (`off`, por id) y añade las `extra` (id/label/lon/lat[/key], que el
// editor copia del catálogo maestro; los feeds ya publican esas ciudades).
// Cortafuegos: si el resultado quedara vacío, manda el catálogo de código.
export function cityCatalog<T>(
  base: T[],
  scene: string,
  esc: EscaletaConfig | null | undefined,
  idOf: (c: T) => string,
  fromExtra: (e: ExtraCity) => T
): T[] {
  const cfg = esc?.cities?.[scene];
  if (!cfg || typeof cfg !== "object") return base;
  const off = new Set((Array.isArray(cfg.off) ? cfg.off : []).filter((x) => typeof x === "string"));
  const known = new Set(base.map(idOf));
  const extras = (Array.isArray(cfg.extra) ? cfg.extra : [])
    .filter(
      (e) =>
        e && typeof e.id === "string" && typeof e.label === "string" &&
        typeof e.lon === "number" && typeof e.lat === "number" &&
        Math.abs(e.lon) <= 180 && Math.abs(e.lat) <= 90 &&
        !known.has(e.id) && !off.has(e.id)
    )
    .map(fromExtra);
  const kept = base.filter((c) => !off.has(idOf(c)));
  return kept.length + extras.length ? [...kept, ...extras] : base;
}

export let ESCALETA_SLUG = "tiempo-conus";
export type EscaletaScene = { enabled?: boolean; seconds?: number };
export type EscaletaConfig = {
  version?: number;
  scenes?: Record<string, EscaletaScene>;
  camera?: EscaletaCamera;
  ui?: EscaletaUi;
  placement?: EscaletaPlacement;
  // Ciudades por escena (condiciones/aeropuertos/uv/aqi/tmax): apagadas y añadidas.
  cities?: EscaletaCities;
  // Orden de escenas (claves de SCENE_SECONDS); las no nombradas van después.
  order?: string[];
  hideChips?: boolean;
  thresholds?: { glmMinFlashes?: number; meshMinIn?: number; meshMinBytes?: number };
  // Tema (colores de marca y de categorías de aviso) y música, editables en la intranet.
  theme?: EscaletaTheme | null;
  music?: EscaletaMusic | null;
};

// ─── Música del segmento ────────────────────────────────────────────
// `file` es una pista de la biblioteca (CDN data/escaleta/audio/, copiada por
// render.sh a public/audio/lib/), "default" (la de código) o "none" (silencio).
export type EscaletaMusic = { file?: string; volume?: number; fadeIn?: number; fadeOut?: number };
export type MusicResolved = {
  src: string; // "" = sin música
  file: string;
  volume: number;
  fadeIn: number;
  fadeOut: number;
  fromLibrary: boolean;
};
export let MUSIC_DEFAULT_FILE = "Musica_Costa_a_Costa.mp3";
const MUSIC_SAFE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.mp3$/;
const clampNum = (v: unknown, lo: number, hi: number, d: number): number =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

/** Resuelve la música ANTES del render (calculateMetadata): comprueba que la pista
 *  elegida existe en el bundle y, si no, cae a la de código. Un mp3 ausente nunca
 *  tumba un render (Remotion falla si <Audio> apunta a un fichero inexistente). */
export async function resolveMusic(esc?: EscaletaConfig | null, signal?: AbortSignal): Promise<MusicResolved> {
  const m = esc?.music ?? undefined;
  const base = {
    volume: clampNum(m?.volume, 0, 1, 0.22),
    fadeIn: clampNum(m?.fadeIn, 0, 10, 1),
    fadeOut: clampNum(m?.fadeOut, 0, 10, 1.5),
  };
  const def: MusicResolved = { ...base, file: MUSIC_DEFAULT_FILE, src: staticFile(`audio/${MUSIC_DEFAULT_FILE}`), fromLibrary: false };
  const f = typeof m?.file === "string" ? m.file.trim() : "";
  if (f === "none") return { ...base, file: "none", src: "", fromLibrary: false };
  if (!f || f === "default" || f === MUSIC_DEFAULT_FILE || !MUSIC_SAFE_FILE.test(f)) return def;
  const src = staticFile(`audio/lib/${f}`);
  try {
    let r = await fetch(src, { method: "HEAD", signal });
    if (r.status === 405) r = await fetch(src, { headers: { Range: "bytes=0-0" }, signal });
    if (r.ok) return { ...base, file: f, src, fromLibrary: true };
  } catch {
    /* sin red o servidor: caemos a la de código */
  }
  // eslint-disable-next-line no-console
  console.warn(`[music] ${f} no está en public/audio/lib; uso la pista por defecto`);
  return def;
}

export async function fetchEscaleta(signal?: AbortSignal): Promise<EscaletaConfig | null> {
  try {
    const r = await fetch(`${CDN}/data/escaleta/${ESCALETA_SLUG}.json?ts=${Date.now()}`, { signal });
    if (!r.ok) return null;
    const d = await r.json();
    if (!d || typeof d !== "object" || d.version !== 1) return null;
    return d as EscaletaConfig;
  } catch {
    return null;
  }
}

// Duración con override de la escaleta, acotada a [2, 30] s (un typo en la web
// no debe generar un vídeo absurdo).
function escSeconds(type: keyof typeof SCENE_SECONDS, esc?: EscaletaConfig | null): number {
  const s = esc?.scenes?.[type]?.seconds;
  return typeof s === "number" && s >= 2 && s <= 30 ? s : SCENE_SECONDS[type];
}

// Disponibilidad de los productos del cierre (algunos feeds pueden faltar, p. ej.
// la máxima de HOY en runs de tarde). Las escenas sin datos no se incluyen.
export type SceneAvail = {
  quake?: boolean;
  lightning?: boolean;
  watches?: boolean;
  hail?: boolean;
  fronts?: boolean;
  reports?: boolean;
  drought?: boolean;
  spc?: boolean;
  tmaxToday?: boolean;
  tvar?: boolean;
  tmaxTomorrow?: boolean;
  precipFcst?: boolean; // solo Latinoamérica (en EE. UU. va siempre)
};

export function buildScenePlan(avail?: SceneAvail, esc?: EscaletaConfig | null): ScenePlanItem[] {
  const a: SceneAvail =
    avail ?? { fronts: true, reports: true, drought: true, spc: true, tmaxToday: true, tvar: true, tmaxTomorrow: true };
  const order: (keyof typeof SCENE_SECONDS)[] = [];
  if (REGION.latam) {
    // Latinoamérica: sin feeds de EE. UU. (alertas NWS, SPC, FAA, EPA, sequía…).
    if (a.quake) order.push("quake_intro", "quake");
    order.push("open", "geocolor", "radar", "condiciones");
    if (a.precipFcst) order.push("precip_fcst");
    if (a.tmaxTomorrow) order.push("tmax_tomorrow");
    order.push("outro");
    const on = (t: (typeof order)[number]) => esc?.scenes?.[t]?.enabled !== false;
    const plan = order.filter(on).map((type) => ({ id: type, type, seconds: escSeconds(type, esc) }));
    return plan.length < 3 ? order.map((type) => ({ id: type, type, seconds: SCENE_SECONDS[type] })) : plan;
  }
  // Última hora: si hay un terremoto fuerte (M≥5.5) sobre EEUU, ABRE el vídeo con
  // el cartel de última hora + el mapa del epicentro, ANTES de la portada.
  if (a.quake) order.push("quake_intro", "quake");
  order.push("open", "geocolor", "radar");
  // Rayos GLM justo tras el radar: mismo bloque de "qué está pasando AHORA".
  if (a.lightning) order.push("lightning");
  // (Mapa de superficie/frentes retirado del plan: gráfica descartada. El feed y
  // el Still "Mockup-frentes" se mantienen por si se reactiva.)
  order.push("alerts");
  // Bloque "tiempo severo": riesgo SPC (aviso) → vigilancias/MCD activas →
  // granizo estimado → reportes (lo que pasó).
  if (a.spc) order.push("spc");
  if (a.watches) order.push("watches");
  if (a.hail) order.push("hail");
  if (a.reports) order.push("reports");
  order.push("condiciones", "precip_fcst", "precip_accum", "aeropuertos", "uv", "aqi");
  // Sequía antes del bloque de temperatura (estado del terreno).
  if (a.drought) order.push("drought");
  if (a.tmaxToday) order.push("tmax_today");
  if (a.tvar) order.push("tvar");
  if (a.tmaxTomorrow) order.push("tmax_tomorrow");
  order.push("outro");
  // Orden de escenas desde la escaleta (editor): las que nombra van en ese
  // orden; las que no nombra, después, en el orden de código.
  const eo = (Array.isArray(esc?.order) ? esc!.order! : []).filter((k) => typeof k === "string");
  if (eo.length) {
    const base = order.slice();
    const rank = (t: string) => {
      const i = eo.indexOf(t);
      return i >= 0 ? i : eo.length + base.indexOf(t as any);
    };
    order.sort((x, y) => rank(x) - rank(y));
  }
  const on = (t: (typeof order)[number]) => esc?.scenes?.[t]?.enabled !== false;
  const plan = order
    .filter(on)
    .map((type) => ({ id: type, type, seconds: escSeconds(type, esc) }));
  // Cortafuegos: una escaleta que lo apague (casi) todo no sale en antena.
  if (plan.length < 3)
    return order.map((type) => ({ id: type, type, seconds: SCENE_SECONDS[type] }));
  return plan;
}

export function planDurationInFrames(plan: ScenePlanItem[], fps: number): number {
  const total = plan.reduce((acc, s) => acc + s.seconds, 0);
  return Math.round(total * fps);
}

// ─── Región activa: runtime ───────────────────────────────────────────
// Clave de feed por región: population_by_level_<suf> / population_<suf>; en
// CONUS (sin sufijo) la clave nacional.
export function feedKey(base: string): string {
  return REGION.feedSuffix ? `${base}_${REGION.feedSuffix}` : base;
}
// Ajustes de colocación por escena (empujones y lado forzado de las cajas).
export const LAYOUT: RegionConfig["layout"] = {
  airportNudge: {}, airportForce: {}, serviceForce: {}, serviceNudge: {},
  tempNudge: {}, tempForce: {}, condForce: {},
};
const fill = <T,>(arr: T[], src: T[]) => { arr.splice(0, arr.length, ...src); };
const fillObj = (obj: Record<string, any>, src: Record<string, any>) => {
  for (const k of Object.keys(obj)) delete obj[k];
  Object.assign(obj, src);
};
export function applyRegionRuntime(id: string): void {
  const cfg = REGIONS[id];
  if (!cfg) throw new Error(`Región desconocida: ${id}`);
  if (REGION === cfg && REGION_STATES.size === cfg.states.length && CONDITION_CITIES.length) return;
  REGION = cfg;
  CONUS_VIEW[0][0] = cfg.view[0][0]; CONUS_VIEW[0][1] = cfg.view[0][1];
  CONUS_VIEW[1][0] = cfg.view[1][0]; CONUS_VIEW[1][1] = cfg.view[1][1];
  REGION_STATES.clear(); for (const st of cfg.states) REGION_STATES.add(st);
  Object.assign(CONUS_QUAKE_BBOX, cfg.quakeBbox);
  setBasemapAssets(cfg.latam?.basemapDir ?? null, cfg.latam?.reliefBounds);
  UI_SCALE.chips = cfg.chipScale ?? 1;
  fill(CONDITION_CITIES, cfg.conditionCities);
  fill(AIRPORT_CATALOG, cfg.airports);
  fill(SERVICE_CITIES, cfg.serviceCities);
  fill(TMAX_CITY_CATALOG, cfg.tmaxCities);
  fillObj(SAMPLE_TMAX, cfg.sampleTmax);
  fill(MAJOR_CITIES, cfg.majorCities);
  for (const k of Object.keys(LAYOUT) as (keyof RegionConfig["layout"])[]) fillObj(LAYOUT[k], cfg.layout[k]);
  ESCALETA_SLUG = cfg.escaletaSlug;
  MUSIC_DEFAULT_FILE = cfg.musicFile;
}

// ─── Latinoamérica (17/12/2026) ───────────────────────────────────────
// Mapas ECMWF de la vista latam (ecmwf_global, nimbus-03; EPSG:3857 con bounds):
// temperatura «ahora» bajo las cajas de Condiciones, lluvia prevista 24 h (tasa
// de precipitación) y la temperatura de mañana por la tarde bajo la máxima.
export async function fetchLatamModel(signal?: AbortSignal): Promise<{
  temp: SatView; precipFcst: SatView; tmaxTomorrowRaster: SatView;
}> {
  const vacio = (band: string): SatView => ({ view: "ecmwf_latam", band, bounds: null, frames: [] });
  const out = { temp: vacio("tempF"), precipFcst: vacio("precipRate"), tmaxTomorrowRaster: vacio("tempF") };
  if (!REGION.latam) return out;
  try {
    const r = await fetch(`${CDN}/${REGION.latam.modelManifest}?ts=${Date.now()}`, { signal });
    const m = await r.json();
    const b = m?.bounds;
    const hours: any[] = (Array.isArray(m?.hours) ? m.hours : []).filter((h: any) => typeof h?.validTimeUnix === "number");
    if (!b || !hours.length) return out;
    const now = Date.now() / 1000;
    const cerca = (t: number, v: string) => {
      const con = hours.filter((h) => h.images?.[v]);
      if (!con.length) return null;
      return con.reduce((x, y) => (Math.abs(y.validTimeUnix - t) < Math.abs(x.validTimeUnix - t) ? y : x));
    };
    const h0 = cerca(now, "tempF");
    if (h0) out.temp = { ...out.temp, bounds: b, frames: [{ url: h0.images.tempF, time: h0.validTimeUnix }] };
    // Mañana a las 20 UTC ≈ primera hora de la tarde en todo el continente.
    const d = new Date(); d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(20, 0, 0, 0);
    const hm = cerca(d.getTime() / 1000, "tempF");
    if (hm) out.tmaxTomorrowRaster = { ...out.tmaxTomorrowRaster, bounds: b, frames: [{ url: hm.images.tempF, time: hm.validTimeUnix }] };
    const pf = hours
      .filter((h) => h.images?.precipRate && h.validTimeUnix >= now - 1800 && h.validTimeUnix <= now + 24 * 3600)
      .map((h) => ({ url: h.images.precipRate, time: h.validTimeUnix }));
    if (pf.length >= 2) out.precipFcst = { ...out.precipFcst, bounds: b, frames: decimateFrames(pf, MAX_SAT_FRAMES) };
  } catch (e) {
    console.warn("[latam] ecmwf:", e);
  }
  return out;
}

// Máxima de mañana por ciudad (fecha LOCAL de cada ciudad) desde latam_ciudades.json.
// Ids de tmaxCities = "Ciudad|País".
export async function fetchLatamTmax(signal?: AbortSignal, esc?: EscaletaConfig | null): Promise<TmaxCity[]> {
  if (!REGION.latam) return [];
  try {
    const r = await fetch(`${CDN}/${REGION.latam.citiesUrl}?ts=${Date.now()}`, { signal });
    const d = await r.json();
    const by = new Map<string, any>();
    for (const c of d?.cities ?? []) by.set(`${c.name}|${c.state}`, c);
    const out: TmaxCity[] = [];
    // Ciudades apagadas/añadidas desde la intranet (escaleta cities.tmax), como en EE. UU.
    const cat = cityCatalog(TMAX_CITY_CATALOG, "tmax", esc, (c) => c.id,
      (e) => ({ id: e.id, name: e.label, lon: e.lon, lat: e.lat }));
    for (const tc of cat) {
      const c = by.get(tc.id);
      if (!c) continue;
      const manana = new Intl.DateTimeFormat("en-CA", { timeZone: c.tz || "UTC" }).format(new Date(Date.now() + 86400000));
      const dia = (c.daily ?? []).find((x: any) => x.date === manana);
      if (typeof dia?.tmax === "number") out.push({ id: tc.id, name: tc.name, lon: tc.lon, lat: tc.lat, tmax: Math.round(dia.tmax) });
    }
    return out;
  } catch (e) {
    console.warn("[latam] tmax:", e);
    return [];
  }
}
