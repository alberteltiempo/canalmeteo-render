// Ciudades principales de EEUU, bien distribuidas por el territorio, para rotular
// el GEOCOLOR de CONUS. Nombres en español donde aplica. Coordenadas lon/lat.
export type City = { name: string; lon: number; lat: number };

// Ordenadas por IMPORTANCIA (de mayor a menor). El orden es la prioridad: cuando
// dos rótulos se solapan en pantalla, gana el que va antes (el otro se descarta).
export const MAJOR_CITIES: City[] = [
  { name: "Nueva York", lon: -74.01, lat: 40.71 },
  { name: "Los Ángeles", lon: -118.24, lat: 34.05 },
  { name: "Chicago", lon: -87.63, lat: 41.88 },
  { name: "Houston", lon: -95.37, lat: 29.76 },
  { name: "Miami", lon: -80.19, lat: 25.76 },
  { name: "Dallas", lon: -96.8, lat: 32.78 },
  { name: "Washington", lon: -77.04, lat: 38.91 },
  { name: "Atlanta", lon: -84.39, lat: 33.75 },
  { name: "Seattle", lon: -122.33, lat: 47.61 },
  { name: "Denver", lon: -104.99, lat: 39.74 },
  { name: "Phoenix", lon: -112.07, lat: 33.45 },
  { name: "San Francisco", lon: -122.42, lat: 37.77 },
  { name: "Mineápolis", lon: -93.27, lat: 44.98 },
  { name: "Las Vegas", lon: -115.14, lat: 36.17 },
  { name: "Nashville", lon: -86.78, lat: 36.16 },
  { name: "Oklahoma City", lon: -97.52, lat: 35.47 },
  { name: "Kansas City", lon: -94.58, lat: 39.1 },
  { name: "San Luis", lon: -90.2, lat: 38.63 },
  { name: "Austin", lon: -97.74, lat: 30.27 },
  { name: "Portland", lon: -122.68, lat: 45.52 },
  { name: "Cheyenne", lon: -104.82, lat: 41.14 },
  { name: "Bismarck", lon: -100.78, lat: 46.81 },
  { name: "San Diego", lon: -117.16, lat: 32.72 },
  { name: "San Antonio", lon: -98.49, lat: 29.42 },
  { name: "Filadelfia", lon: -75.16, lat: 39.95 },
  { name: "Boston", lon: -71.06, lat: 42.36 },
  { name: "Detroit", lon: -83.05, lat: 42.33 },
  { name: "Charlotte", lon: -80.84, lat: 35.23 },
  { name: "Indianápolis", lon: -86.16, lat: 39.77 },
  { name: "Columbus", lon: -82.99, lat: 39.96 },
  { name: "Memphis", lon: -90.05, lat: 35.15 },
  { name: "Nueva Orleans", lon: -90.07, lat: 29.95 },
  { name: "Tampa", lon: -82.46, lat: 27.95 },
  { name: "Orlando", lon: -81.38, lat: 28.54 },
  { name: "Jacksonville", lon: -81.66, lat: 30.33 },
  { name: "Salt Lake City", lon: -111.89, lat: 40.76 },
  { name: "Albuquerque", lon: -106.65, lat: 35.08 },
  { name: "El Paso", lon: -106.49, lat: 31.76 },
  { name: "Tucson", lon: -110.97, lat: 32.22 },
  { name: "Sacramento", lon: -121.49, lat: 38.58 },
  { name: "Boise", lon: -116.2, lat: 43.62 },
  { name: "Billings", lon: -108.5, lat: 45.78 },
  { name: "Fargo", lon: -96.79, lat: 46.88 },
  { name: "Spokane", lon: -117.43, lat: 47.66 },
  { name: "Omaha", lon: -95.94, lat: 41.26 },
  { name: "Pittsburgh", lon: -79.996, lat: 40.44 },
  { name: "Milwaukee", lon: -87.91, lat: 43.04 },
];

// «Próximos 3 días» (16/12/2026): 3 ciudades significativas de la región, en este
// orden, al final del segmento. name+state tal cual en data/points/nbm.json.
export const TRES_DIAS_CIUDADES: { name: string; state: string; label?: string }[] = [
  { name: "New York City", state: "NY", label: "Nueva York" },
  { name: "Houston", state: "TX" },
  { name: "Los Angeles", state: "CA", label: "Los Ángeles" },
];
