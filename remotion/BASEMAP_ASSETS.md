# Assets cartográficos autoalojados (post-Mapbox, 2026-08-15)

Desde la migración a **MapLibre GL** (sin token, sin facturación), todos los mapas
renderizan con cartografía **Natural Earth** (dominio público) servida desde el
`public/basemap/` de cada proyecto. Cero peticiones externas durante el render.

## Contenido de `public/basemap/` (cada proyecto)

| Fichero | Fuente | Uso |
|---|---|---|
| `land.geojson` | ne_10m_land + ne_10m_minor_islands | relleno de tierra / línea de costa |
| `ocean.geojson` | ne_10m_ocean | atenuar raster sobre el mar (dimWater) |
| `bathymetry.geojson`* | ne_10m_bathymetry_A…L (12 bandas, prop `depth`) | color del océano por profundidad |
| `admin0.geojson` | ne_50m_admin_0_boundary_lines_land | fronteras de país |
| `admin1.geojson` | ne_10m_admin_1_states_provinces_lines | fronteras de estado/provincia |
| `lakes.geojson` | ne_50m_lakes (scalerank ≤ 3) | lagos grandes |
| `places.geojson` | ne_10m_populated_places_simple (sr ≤ 7) | rótulos de ciudades (props: name/sr/cap/pop) |
| `glyphs/Noto Sans Regular/*.pbf` | demotiles.maplibre.org | glifos para las capas de texto |
| `earth_equirect.jpg` | NASA Blue Marble (land_shallow_topo_2048) | mini-mapa localizador (huracanes) |

\* En los tiempo_* la batimetría sigue siendo el `public/bathymetry.geojson`
original (recorte CONUS) y el relieve `public/relief_conus.png`; en huracanes la
batimetría va en `public/basemap/` (recorte de las dos cuencas).

## Ventanas de recorte

- **huracanes** (Atlántico + Pacífico Oriental y Central): `-180 −10 5 66` (W S E N).
  Ampliada de −165 a −180 el 2026-08-16: las tormentas del Pacífico Central
  (CPHC, p. ej. Lala cp01) salían del recorte y se veía la costura sin batimetría.
- **tiempo_\*** (CONUS, los 9 proyectos comparten assets): `-142 2 -52 60`
  (idéntica a `RELIEF_RASTER_BOUNDS` de basemap.ts — deben coincidir)

## Regenerar (p. ej. para ampliar ventana o refrescar Natural Earth)

```bash
# 1) Descargar GeoJSON de Natural Earth
base=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
curl -LO $base/ne_10m_land.geojson   # … (ver tabla)

# 2) Recortar a la ventana (GDAL)
ogr2ogr -f GeoJSON -clipsrc W S E N -lco COORDINATE_PRECISION=4 out.geojson in.geojson

# 3) Batimetría: fusionar las 12 bandas añadiendo la propiedad depth
#    (0,200,1000,…,10000), ordenadas de somera a profunda (la profunda pinta encima).
# 4) places: filtrar scalerank<=7 y mapear props a {name, sr, cap, pop}.
```

El estilo vive en `src/lib/basemap.ts` de cada proyecto:
- huracanes → `buildTropStyle()` (look oscuro)
- tiempo_* → `buildSystemStyle()` (look "sistema TV": gris + relieve + batimetría)

Gotchas MapLibre v5: `preserveDrawingBuffer` va dentro de
`canvasContextAttributes`; no se pasa `projection` en el constructor (mercator es
el defecto); `map.resize()` SIEMPRE antes de `fitBounds` en Remotion.

## basemap_latam (17/12/2026)

Assets aparte para las regiones de Latinoamérica del motor único (`tiempo/public/basemap_latam/`);
los de EE. UU. (`public/basemap/`, `bathymetry.geojson`, `relief_conus.png`) NO se tocan.

- **Ventana**: `-135 −62 10 36` (W S E N), la misma para todos los ficheros (ampliada el mismo día desde
  `-120 −60 −28 36`: el 16:9 de Suramérica Sur llega mucho más al este; por eso asoma África occidental).
- GeoJSON: mismo origen Natural Earth y mismo procedimiento que arriba (`ogr2ogr -clipsrc -135 -62 10 36
  -lco COORDINATE_PRECISION=4`), propiedades quitadas salvo `depth` (batimetría) y `{name, sr, cap, pop}`
  (places, `sr`=scalerank, `cap`=adm0cap, `pop`=pop_max). `land` = ne_10m_land + ne_10m_minor_islands.
  **`bathymetry.geojson` va simplificada** (`ogr2ogr -simplify 0.07`, ~2,6 MB; sin simplificar eran 12 MB),
  ordenada de somera a profunda; las GeometryCollection que deja la simplificación se pasan a MultiPolygon.
- **`relief.png`** (4096×3339, gris, 8 bits; ancho tope 4096 por el límite de textura) en **EPSG:3857**
  (Web Mercator), a diferencia de `relief_conus.png` (equirectangular). Bounds geográficos exactos de las
  esquinas = la ventana; image source de MapLibre: `coordinates` [[-135,36],[10,36],[10,-62],[-135,-62]].
  Origen: ETOPO 2022 60″ (`/opt/canalmeteo/data/dem/ETOPO_2022_v1_60s_N90W180_surface.nc` de nimbus-03,
  recortado con h5netcdf porque allí no hay GDAL), cota < 0 → 0 (mar plano), `gdalwarp -t_srs EPSG:3857
  -te -15028131.257 -8859142.801 1113194.908 4300621.372 -ts 4096 3339 -r cubic`, `gdaldem hillshade -z 6
  -az 315 -alt 45 -compute_edges` y gris = 206 + (hs − 180)·1,627 (plano en 206, la moda de relief_conus.png).
