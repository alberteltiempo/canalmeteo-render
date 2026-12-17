// Configuración de región «san» — Suramérica Norte (17/12/2026). Región de
// Latinoamérica: fuentes y mapa base propios (bloque `latam`), sin feeds de EE. UU.
// Ciudades con la clave "Ciudad|País" de scripts/latam_ciudades.py (nimbus-01).
import type { RegionConfig } from "./types";

export const REGION: RegionConfig = {
  id: "san",
  compositionId: "SanSegment",
  escaletaSlug: "tiempo-san",
  openTitle: "SURAMÉRICA NORTE",
  noAlertsName: "Suramérica Norte",
  subSuffix: "",
  airportsSub: "",
  quakeSub: "USGS",
  droughtSub: "",
  feedSuffix: null,
  features: { conus: false },
  deltaScale: "coarse",
  musicFile: "Musica_CONUS_ZOOM_SP.mp3",
  view: [
  [-82.0, -19.0],
  [-34.0, 14.5],
],
  states: [],
  quakeBbox: { west: -84.0, east: -32.0, south: -21.0, north: 15.0 },
  latam: {
    irView: "este",
    rainManifest: "data/goes_rrqpe/latam/manifest.json",
    citiesUrl: "data/latam/ciudades.json",
    modelManifest: "data/ecmwf_global_latam/ecmwf_global_latam_manifest.json",
    basemapDir: "basemap_latam",
    reliefBounds: { west: -135, north: 36, east: 10, south: -62 },
  },
  // Orden = prioridad: si dos cajas chocan, se queda la primera.
  conditionCities: [
  { key: "Bogotá|Colombia", name: "Bogotá", lon: -74.0721, lat: 4.711 },
  { key: "Caracas|Venezuela", name: "Caracas", lon: -66.9036, lat: 10.4806 },
  { key: "Lima|Perú", name: "Lima", lon: -77.0428, lat: -12.0464 },
  { key: "Quito|Ecuador", name: "Quito", lon: -78.4678, lat: -0.1807 },
  { key: "Manaos|Brasil", name: "Manaos", lon: -60.0217, lat: -3.119 },
  { key: "Brasilia|Brasil", name: "Brasilia", lon: -47.8828, lat: -15.7939 },
  { key: "La Paz|Bolivia", name: "La Paz", lon: -68.1193, lat: -16.4897 },
  { key: "Fortaleza|Brasil", name: "Fortaleza", lon: -38.5267, lat: -3.7319 },
  { key: "Belém|Brasil", name: "Belém", lon: -48.4902, lat: -1.4558 },
],
  airports: [],
  serviceCities: [],
  tmaxCities: [
  { id: "Bogotá|Colombia", name: "Bogotá", lon: -74.0721, lat: 4.711 },
  { id: "Caracas|Venezuela", name: "Caracas", lon: -66.9036, lat: 10.4806 },
  { id: "Lima|Perú", name: "Lima", lon: -77.0428, lat: -12.0464 },
  { id: "Quito|Ecuador", name: "Quito", lon: -78.4678, lat: -0.1807 },
  { id: "Manaos|Brasil", name: "Manaos", lon: -60.0217, lat: -3.119 },
  { id: "Brasilia|Brasil", name: "Brasilia", lon: -47.8828, lat: -15.7939 },
  { id: "La Paz|Bolivia", name: "La Paz", lon: -68.1193, lat: -16.4897 },
  { id: "Fortaleza|Brasil", name: "Fortaleza", lon: -38.5267, lat: -3.7319 },
  { id: "Belém|Brasil", name: "Belém", lon: -48.4902, lat: -1.4558 },
],
  sampleTmax: {},
  // «Próximos 3 días»: ciudades al final del segmento (name+state de data/latam/ciudades.json).
  tresDiasCities: [
    { name: "Bogotá", state: "Colombia" },
    { name: "Caracas", state: "Venezuela" },
    { name: "Lima", state: "Perú" },
  ],
  // Cajas de ciudad un 15 % más pequeñas (17/12, Albert); ui.chipScale de la escaleta manda.
  chipScale: 0.85,
  // Rótulos de ciudades de los mapas.
  majorCities: [
  { name: "Bogotá", lon: -74.0721, lat: 4.711 },
  { name: "Caracas", lon: -66.9036, lat: 10.4806 },
  { name: "Lima", lon: -77.0428, lat: -12.0464 },
  { name: "Quito", lon: -78.4678, lat: -0.1807 },
  { name: "Manaos", lon: -60.0217, lat: -3.119 },
  { name: "Brasilia", lon: -47.8828, lat: -15.7939 },
  { name: "Medellín", lon: -75.5812, lat: 6.2442 },
  { name: "Guayaquil", lon: -79.9224, lat: -2.1709 },
  { name: "La Paz", lon: -68.1193, lat: -16.4897 },
  { name: "Fortaleza", lon: -38.5267, lat: -3.7319 },
  { name: "Belém", lon: -48.4902, lat: -1.4558 },
  { name: "Maracaibo", lon: -71.6125, lat: 10.6427 },
  { name: "Cusco", lon: -71.9675, lat: -13.532 },
  { name: "Georgetown", lon: -58.1551, lat: 6.8013 },
],
  layout: {
    airportNudge: {},
    airportForce: {},
    serviceForce: {},
    serviceNudge: {},
    tempNudge: {},
    tempForce: { "Belém|Brasil": "left" },
    condForce: { "Belém": "left" },
  },
};
