// Configuración de región «sas» — Suramérica Sur (17/12/2026). Región de
// Latinoamérica: fuentes y mapa base propios (bloque `latam`), sin feeds de EE. UU.
// Ciudades con la clave "Ciudad|País" de scripts/latam_ciudades.py (nimbus-01).
import type { RegionConfig } from "./types";

export const REGION: RegionConfig = {
  id: "sas",
  compositionId: "SasSegment",
  escaletaSlug: "tiempo-sas",
  openTitle: "SURAMÉRICA SUR",
  noAlertsName: "Suramérica Sur",
  subSuffix: "",
  airportsSub: "",
  quakeSub: "USGS",
  droughtSub: "",
  feedSuffix: null,
  features: { conus: false },
  deltaScale: "coarse",
  musicFile: "Musica_CONUS_ZOOM_SW.mp3",
  view: [
  [-77.0, -56.0],
  [-38.0, -15.0],
],
  states: [],
  quakeBbox: { west: -79.0, east: -36.0, south: -58.0, north: -13.0 },
  latam: {
    irView: "este",
    rainManifest: "data/goes_rrqpe/latam/manifest.json",
    citiesUrl: "data/latam/ciudades.json",
    modelManifest: "data/ecmwf_global_latam/ecmwf_global_latam_manifest.json",
    basemapDir: "basemap_latam",
    reliefBounds: { west: -135, north: 36, east: 10, south: -62 },
    satFadeEast: -27,
  },
  // Orden = prioridad: si dos cajas chocan, se queda la primera.
  conditionCities: [
  { key: "Buenos Aires|Argentina", name: "Buenos Aires", lon: -58.3816, lat: -34.6037 },
  { key: "Santiago|Chile", name: "Santiago", lon: -70.6693, lat: -33.4489 },
  { key: "São Paulo|Brasil", name: "São Paulo", lon: -46.6333, lat: -23.5505 },
  { key: "Asunción|Paraguay", name: "Asunción", lon: -57.5759, lat: -25.2637 },
  { key: "Córdoba|Argentina", name: "Córdoba", lon: -64.1888, lat: -31.4201 },
  { key: "Río de Janeiro|Brasil", name: "Río de Janeiro", lon: -43.1729, lat: -22.9068 },
  { key: "Antofagasta|Chile", name: "Antofagasta", lon: -70.3975, lat: -23.6509 },
  { key: "Puerto Montt|Chile", name: "Puerto Montt", lon: -72.9411, lat: -41.4689 },
  { key: "Punta Arenas|Chile", name: "Punta Arenas", lon: -70.9171, lat: -53.1638 },
],
  airports: [],
  serviceCities: [],
  tmaxCities: [
  { id: "Buenos Aires|Argentina", name: "Buenos Aires", lon: -58.3816, lat: -34.6037 },
  { id: "Santiago|Chile", name: "Santiago", lon: -70.6693, lat: -33.4489 },
  { id: "São Paulo|Brasil", name: "São Paulo", lon: -46.6333, lat: -23.5505 },
  { id: "Asunción|Paraguay", name: "Asunción", lon: -57.5759, lat: -25.2637 },
  { id: "Córdoba|Argentina", name: "Córdoba", lon: -64.1888, lat: -31.4201 },
  { id: "Río de Janeiro|Brasil", name: "Río de Janeiro", lon: -43.1729, lat: -22.9068 },
  { id: "Antofagasta|Chile", name: "Antofagasta", lon: -70.3975, lat: -23.6509 },
  { id: "Puerto Montt|Chile", name: "Puerto Montt", lon: -72.9411, lat: -41.4689 },
  { id: "Punta Arenas|Chile", name: "Punta Arenas", lon: -70.9171, lat: -53.1638 },
],
  sampleTmax: {},
  // «Próximos 3 días»: ciudades al final del segmento (name+state de data/latam/ciudades.json).
  tresDiasCities: [
    { name: "Buenos Aires", state: "Argentina" },
    { name: "Santiago", state: "Chile" },
    { name: "São Paulo", state: "Brasil" },
  ],
  // Cajas de ciudad un 15 % más pequeñas (17/12, Albert); ui.chipScale de la escaleta manda.
  chipScale: 0.85,
  // Rótulos de ciudades de los mapas.
  majorCities: [
  { name: "Buenos Aires", lon: -58.3816, lat: -34.6037 },
  { name: "Santiago", lon: -70.6693, lat: -33.4489 },
  { name: "São Paulo", lon: -46.6333, lat: -23.5505 },
  { name: "Montevideo", lon: -56.1645, lat: -34.9011 },
  { name: "Asunción", lon: -57.5759, lat: -25.2637 },
  { name: "Córdoba", lon: -64.1888, lat: -31.4201 },
  { name: "Río de Janeiro", lon: -43.1729, lat: -22.9068 },
  { name: "Mendoza", lon: -68.8458, lat: -32.8895 },
  { name: "Antofagasta", lon: -70.3975, lat: -23.6509 },
  { name: "Puerto Montt", lon: -72.9411, lat: -41.4689 },
  { name: "Bariloche", lon: -71.3103, lat: -41.1335 },
  { name: "Punta Arenas", lon: -70.9171, lat: -53.1638 },
  { name: "Ushuaia", lon: -68.303, lat: -54.8019 },
],
  layout: {
    airportNudge: {},
    airportForce: {},
    serviceForce: {},
    serviceNudge: {},
    tempNudge: {},
    tempForce: { "Antofagasta|Chile": "left", "São Paulo|Brasil": "left", "Río de Janeiro|Brasil": "right" },
    condForce: {},
  },
};
