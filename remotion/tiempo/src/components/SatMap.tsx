import React, { useEffect, useRef, useState } from "react";
import {
  AbsoluteFill,
  continueRender,
  delayRender,
  getRemotionEnvironment,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import maplibregl from "maplibre-gl";
import { buildSystemStyle } from "../lib/basemap";
import "maplibre-gl/dist/maplibre-gl.css";
import { LOOP_SECONDS, loopFrameIndex, REGION } from "../lib/cdn";
import { applyBaseMap, showPlaceLabels } from "../lib/basemap";
import { SatView } from "../types";

export type CityMarker = { name: string; lon: number; lat: number };
export type MapPolygon = {
  data: any;
  fill: string;
  line: string;
  fillOpacity?: number;
};
// Línea estilizada (frentes): GeoJSON + color, ancho, trazo discontinuo y casing.
export type MapLine = {
  data: any;
  color: string;
  width?: number;
  dash?: number[];
  casing?: boolean;
};
// Marcador HTML genérico anclado a lon/lat (p. ej. centros de presión A/B).
export type MapMarker = { lon: number; lat: number; html: string };
// Punto pequeño coloreado (p. ej. reportes de tormenta); todos en un circle layer.
export type MapDot = { lon: number; lat: number; color: string };

type Props = {
  sat: SatView;
  center: [number, number];
  zoom: number;
  opacity?: number;
  fitBounds?: [[number, number], [number, number]] | null;
  fitPadding?: { top: number; bottom: number; left: number; right: number };
  // Rótulos grandes de ciudad (marcadores Mapbox anclados a lon/lat).
  cityMarkers?: CityMarker[];
  // Polígonos a dibujar encima de la base (p. ej. vigilancias NWS).
  polygons?: MapPolygon[];
  // Líneas estilizadas (frentes), marcadores HTML (centros de presión) y puntos
  // coloreados (reportes de tormenta), todos por encima de la base.
  lines?: MapLine[];
  markers?: MapMarker[];
  dots?: MapDot[];
  dotRadius?: number;
  // Drapear los frames del satélite GOES sobre la base. Por defecto NO: el
  // producto usa la base cartográfica "sistema" (gris + relieve + batimetría).
  showSatellite?: boolean;
  // Segundos por vuelta completa de la animación en bucle (satélite/radar).
  secondsPerLoop?: number;
  // Insertar el raster por DEBAJO de costas/fronteras (p. ej. precip acumulada,
  // para que los límites de países/estados queden visibles por encima).
  belowBorders?: boolean;
  // Polígonos con fade-in por frame (true, escena de alertas) o a opacidad fija
  // (false, p. ej. mockup en Still donde frame=0 los dejaría invisibles).
  animatePolygons?: boolean;
  // Reactiva los rótulos nativos de poblaciones de Mapbox (ciudades/pueblos), para
  // mapas con zoom a una zona donde los marcadores fijos de CONUS no llegan
  // (p. ej. el epicentro de un terremoto).
  placeLabels?: boolean;
};

function applyCamera(
  map: maplibregl.Map,
  center: [number, number],
  zoom: number,
  fitBounds?: [[number, number], [number, number]] | null,
  fitPadding?: { top: number; bottom: number; left: number; right: number }
) {
  const pad = fitPadding || { top: 80, bottom: 80, left: 60, right: 60 };
  // resize() fuerza a Mapbox a releer el tamaño real del contenedor. Es necesario
  // cuando el mapa va dentro de un elemento con transform (p. ej. el push-in de
  // GeocolorConus): sin esto, cameraForBounds calcula con un tamaño erróneo y deja
  // el mundo entero en vez de encuadrar.
  map.resize();
  if (fitBounds) {
    // cameraForBounds + jumpTo es más robusto que fitBounds en el render headless.
    const cam = map.cameraForBounds(fitBounds, { padding: pad });
    if (cam) map.jumpTo(cam);
    else map.fitBounds(fitBounds, { padding: pad, animate: false });
  } else {
    map.jumpTo({ center, zoom });
  }
}

// Rótulo grande de ciudad estilo broadcast: nombre con halo + punto localizador sobre
// la coordenada. side "left" = nombre a la IZQUIERDA del punto; "right" = a la derecha.
function cityMarkerHTML(name: string, side: "left" | "right" = "left"): string {
  const dx = side === "left" ? "6px" : "-6px";
  const dir = side === "left" ? "row" : "row-reverse";
  return (
    `<div style="display:flex;flex-direction:${dir};align-items:center;gap:8px;transform:translate(${dx},-50%);` +
    `font-family:Outfit,sans-serif;white-space:nowrap;pointer-events:none;">` +
    `<div style="font-size:41px;font-weight:800;color:#fff;` +
    `text-shadow:0 2px 6px rgba(0,0,0,0.95),0 0 14px rgba(0,0,0,0.85);">${name}</div>` +
    `<div style="width:16px;height:16px;border-radius:50%;background:#fff;` +
    `border:2px solid rgba(0,0,0,0.7);box-shadow:0 0 6px rgba(0,0,0,0.7);flex:0 0 auto;"></div>` +
    `</div>`
  );
}

// Mapa Mapbox dentro de Remotion. Por defecto dibuja la base cartográfica
// "sistema" (tierra gris con relieve, océano con batimetría, costas y fronteras).
// Si showSatellite, drapea además los frames del satélite GOES (image source por
// bounds del manifest). preserveDrawingBuffer es OBLIGATORIO para que Remotion
// capture el canvas en el render.
export const SatMap: React.FC<Props> = ({
  sat,
  center,
  zoom,
  opacity = 0.95,
  fitBounds = null,
  fitPadding,
  cityMarkers,
  polygons,
  lines,
  markers,
  dots,
  dotRadius = 5,
  showSatellite = false,
  secondsPerLoop = LOOP_SECONDS,
  belowBorders = false,
  animatePolygons = true,
  placeLabels = false,
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerEls = useRef<HTMLElement[]>([]);
  const readyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const n = sat?.frames?.length ?? 0;
  const useSat = showSatellite && n > 0 && !!sat.bounds;
  // Anti-vibración: mostramos UN SOLO frame a la vez. La animación se reproduce en
  // BUCLE a velocidad fija (loopFrameIndex) en vez de estirarse por toda la escena.
  const iCur = loopFrameIndex(frame, fps, n, secondsPerLoop);

  useEffect(() => {
    if (!ref.current) return;
    const handle = delayRender("sat-map-init");

    const map = new maplibregl.Map({
      container: ref.current,
      style: buildSystemStyle(),
      center,
      zoom,
      interactive: false,
      attributionControl: false,
      canvasContextAttributes: { preserveDrawingBuffer: true },
      fadeDuration: 0,
    });
    mapRef.current = map;

    map.on("load", async () => {
      // Base cartográfica "sistema" (gris + relieve + batimetría + costas).
      applyBaseMap(map);
      // Rótulos nativos de poblaciones (solo si se piden): mapas con zoom local.
      if (placeLabels) showPlaceLabels(map);

      // Satélite GOES opcional, drapeado por encima de la base.
      if (useSat && sat.bounds) {
        const b = sat.bounds;
        const coords: [
          [number, number],
          [number, number],
          [number, number],
          [number, number]
        ] = [
          [b.west, b.north],
          [b.east, b.north],
          [b.east, b.south],
          [b.west, b.south],
        ];
        // Si belowBorders, insertamos el raster justo debajo de la costa (y por
        // tanto debajo de las fronteras admin, que se mueven al tope en raiseBorders).
        const beforeId =
          belowBorders && map.getLayer("cm-coast-border") ? "cm-coast-border" : undefined;
        sat.frames.forEach((f, i) => {
          const sid = `sat-${i}`;
          map.addSource(sid, { type: "image", url: f.url, coordinates: coords });
          map.addLayer(
            {
              id: sid,
              type: "raster",
              source: sid,
              paint: { "raster-opacity": 0, "raster-fade-duration": 0 },
            },
            beforeId
          );
        });
        if (map.getLayer("sat-0"))
          map.setPaintProperty("sat-0", "raster-opacity", opacity);
      }

      // Latinoamérica (Suramérica Sur): lejos de GOES-Este el IR sale blanco por
      // enfriamiento del limbo. Desde satFadeEast se funde con el océano profundo
      // (franjas de opacidad creciente sobre el satélite, bajo costas y fronteras).
      const fade = REGION.latam?.satFadeEast;
      if (useSat && sat.bounds && typeof fade === "number") {
        const pasos = 48, ancho = 0.3;
        const feats = Array.from({ length: pasos + 1 }, (_, k) => {
          const w = fade + k * ancho, e = k === pasos ? 20 : w + ancho;
          return {
            type: "Feature" as const,
            properties: { op: Math.min(1, (k + 1) / (pasos + 1)) },
            geometry: { type: "Polygon" as const, coordinates: [[[w, -80], [e, -80], [e, 80], [w, 80], [w, -80]]] },
          };
        });
        map.addSource("cm-limbo", { type: "geojson", data: { type: "FeatureCollection", features: feats } });
        map.addLayer(
          { id: "cm-limbo", type: "fill", source: "cm-limbo", paint: { "fill-color": "#0e202e", "fill-opacity": ["get", "op"], "fill-antialias": false } },
          map.getLayer("cm-coast-border") && belowBorders ? "cm-coast-border" : undefined
        );
      }

      applyCamera(map, center, zoom, fitBounds, fitPadding);

      // Polígonos (vigilancias NWS) ENCIMA de todo (base y satélite).
      if (polygons && polygons.length) {
        polygons.forEach((pg, i) => {
          const sid = `poly-${i}`;
          map.addSource(sid, { type: "geojson", data: pg.data });
          // En Still (animatePolygons=false) los dibujamos ya a opacidad final;
          // en escena parten de 0 y los funde el efecto por frame.
          const f0 = animatePolygons ? 0 : pg.fillOpacity ?? 0.28;
          const l0 = animatePolygons ? 0 : 0.95;
          map.addLayer({
            id: `${sid}-f`,
            type: "fill",
            source: sid,
            paint: { "fill-color": pg.fill, "fill-opacity": f0 },
          });
          map.addLayer({
            id: `${sid}-l`,
            type: "line",
            source: sid,
            paint: {
              "line-color": pg.line,
              "line-width": 3.5,
              "line-opacity": l0,
            },
          });
        });
      }

      // Líneas estilizadas (frentes): casing oscuro opcional + línea de color, con
      // extremos redondeados. En Still (animatePolygons=false) ya a opacidad final.
      if (lines && lines.length) {
        lines.forEach((ln, i) => {
          const sid = `line-${i}`;
          map.addSource(sid, { type: "geojson", data: ln.data });
          const w = ln.width ?? 4;
          const lay = { "line-cap": "round", "line-join": "round" } as any;
          if (ln.casing) {
            map.addLayer({
              id: `${sid}-c`,
              type: "line",
              source: sid,
              layout: lay,
              paint: {
                "line-color": "rgba(8,16,24,0.55)",
                "line-width": w + 3,
                "line-opacity": animatePolygons ? 0 : 0.55,
              },
            });
          }
          map.addLayer({
            id: `${sid}-l`,
            type: "line",
            source: sid,
            layout: lay,
            paint: {
              "line-color": ln.color,
              "line-width": w,
              "line-opacity": animatePolygons ? 0 : 1,
              ...(ln.dash ? { "line-dasharray": ln.dash } : {}),
            },
          });
        });
      }

      // Puntos (reportes de tormenta) en un único circle layer, color por feature.
      if (dots && dots.length) {
        const fc = {
          type: "FeatureCollection",
          features: dots.map((d) => ({
            type: "Feature",
            properties: { color: d.color },
            geometry: { type: "Point", coordinates: [d.lon, d.lat] },
          })),
        };
        map.addSource("cm-dots", { type: "geojson", data: fc as any });
        map.addLayer({
          id: "cm-dots",
          type: "circle",
          source: "cm-dots",
          paint: {
            "circle-radius": dotRadius,
            "circle-color": ["get", "color"] as any,
            "circle-stroke-color": "rgba(0,0,0,0.6)",
            "circle-stroke-width": 1.2,
            "circle-opacity": animatePolygons ? 0 : 0.95,
            "circle-stroke-opacity": animatePolygons ? 0 : 0.95,
          },
        });
      }

      // Marcadores HTML genéricos (centros de presión A/B). Anclados al centro.
      if (markers && markers.length) {
        markers.forEach((mk) => {
          const el = document.createElement("div");
          el.innerHTML = mk.html;
          el.style.opacity = animatePolygons ? "0" : "1";
          markerEls.current.push(el);
          new maplibregl.Marker({ element: el, anchor: "center" })
            .setLngLat([mk.lon, mk.lat])
            .addTo(map);
        });
      }

      // Rótulos curados de ciudad con DESCARTE POR COLISIÓN: recorremos por orden
      // de prioridad (el array ya viene ordenado por importancia) y solo añadimos
      // un rótulo si su caja en pantalla no se solapa con otra ya colocada.
      if (cityMarkers && cityMarkers.length) {
        const FS = 41; // font-size real del rótulo (Outfit 800)
        const W = map.getContainer().clientWidth;
        const H = map.getContainer().clientHeight;
        type Box = { x0: number; y0: number; x1: number; y1: number };
        const placed: Box[] = [];
        const pad = 10;
        const choca = (box: Box) =>
          placed.some(
            (b) => box.x0 < b.x1 + pad && box.x1 > b.x0 - pad && box.y0 < b.y1 + pad && box.y1 > b.y0 - pad
          );
        const dentro = (box: Box) => box.x0 >= 0 && box.x1 <= W && box.y0 >= 0 && box.y1 <= H;
        let alterna = 0;
        cityMarkers.forEach((c) => {
          const p = map.project([c.lon, c.lat]);
          // Caja aproximada: texto + punto (≈20 px) sobre la coordenada; alto ≈ FS*1.15.
          const w = 28 + c.name.length * FS * 0.55;
          const h = FS * 1.15;
          const cajas: Record<"left" | "right", Box> = {
            left: { x0: p.x - w, y0: p.y - h / 2, x1: p.x + 10, y1: p.y + h / 2 },
            right: { x0: p.x - 10, y0: p.y - h / 2, x1: p.x + w, y1: p.y + h / 2 },
          };
          // Lado preferido alternando (reparte los rótulos a ambos lados de los puntos);
          // si choca o se sale del encuadre, se prueba el otro; si ninguno cabe, se descarta.
          const pref: "left" | "right" = alterna % 2 === 0 ? "left" : "right";
          const otro: "left" | "right" = pref === "left" ? "right" : "left";
          let side: "left" | "right" | null = null;
          for (const s of [pref, otro]) if (dentro(cajas[s]) && !choca(cajas[s])) { side = s; break; }
          if (!side) for (const s of [pref, otro]) if (!choca(cajas[s])) { side = s; break; }
          if (!side) return; // se solapa con una ciudad más importante → descartar
          alterna++;
          placed.push(cajas[side]);
          const el = document.createElement("div");
          el.innerHTML = cityMarkerHTML(c.name, side);
          new maplibregl.Marker({ element: el, anchor: side === "left" ? "right" : "left" })
            .setLngLat([c.lon, c.lat])
            .addTo(map);
        });
      }

      const finish = () => {
        if (readyRef.current) return;
        readyRef.current = true;
        setReady(true);
        map.off("idle", onIdle);
        clearTimeout(fb);
        continueRender(handle);
      };
      const onIdle = () => finish();
      map.on("idle", onIdle);
      const fb = setTimeout(() => {
        console.warn(`[SatMap] timeout en init (sat ${sat?.view}, ${n} frames)`);
        finish();
      }, 90000);
    });

    return () => {
      try {
        continueRender(handle);
      } catch {
        /* noop */
      }
      map.remove();
      mapRef.current = null;
      readyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-aplica el encuadre cuando el mapa está listo o cambia el bbox.
  const fbKey = JSON.stringify(fitBounds || []);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    applyCamera(map, center, zoom, fitBounds, fitPadding);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fbKey, center[0], center[1], zoom]);

  // Conmuta el frame de satélite visible (solo si se drapea el satélite).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !useSat) return;
    for (let i = 0; i < n; i++) {
      if (map.getLayer(`sat-${i}`))
        map.setPaintProperty(`sat-${i}`, "raster-opacity", i === iCur ? opacity : 0);
    }
    map.triggerRepaint();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, ready, n, opacity, useSat]);

  // Fundido de los polígonos de vigilancia (solo si animatePolygons).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !polygons || !polygons.length || !animatePolygons) return;
    const r = Math.max(0, Math.min(1, frame / Math.round(fps * 0.8)));
    polygons.forEach((pg, i) => {
      const fo = pg.fillOpacity ?? 0.28;
      if (map.getLayer(`poly-${i}-f`))
        map.setPaintProperty(`poly-${i}-f`, "fill-opacity", fo * r);
      if (map.getLayer(`poly-${i}-l`))
        map.setPaintProperty(`poly-${i}-l`, "line-opacity", 0.95 * r);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, ready]);

  // Fundido de líneas (frentes), puntos (reportes) y marcadores (centros A/B).
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !animatePolygons) return;
    const r = Math.max(0, Math.min(1, frame / Math.round(fps * 0.8)));
    if (lines)
      lines.forEach((_, i) => {
        if (map.getLayer(`line-${i}-c`))
          map.setPaintProperty(`line-${i}-c`, "line-opacity", 0.55 * r);
        if (map.getLayer(`line-${i}-l`))
          map.setPaintProperty(`line-${i}-l`, "line-opacity", r);
      });
    if (dots && dots.length && map.getLayer("cm-dots")) {
      map.setPaintProperty("cm-dots", "circle-opacity", 0.95 * r);
      map.setPaintProperty("cm-dots", "circle-stroke-opacity", 0.95 * r);
    }
    markerEls.current.forEach((el) => {
      el.style.opacity = String(r);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, ready]);

  // Solo en RENDER con satélite: esperar repintado del frame entero.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready || !useSat || !getRemotionEnvironment().isRendering) return;
    const handle = delayRender(`sat-frame-${iCur}`);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      map.off("idle", onIdle);
      clearTimeout(fb);
      continueRender(handle);
    };
    const onIdle = () => finish();
    map.on("idle", onIdle);
    const fb = setTimeout(() => {
      console.warn(`[SatMap] timeout esperando 'idle' (frame ${iCur}/${n})`);
      finish();
    }, 60000);
    return () => {
      try {
        continueRender(handle);
      } catch {
        /* noop */
      }
      clearTimeout(fb);
    };
  }, [iCur, ready, useSat, n]);

  return (
    <AbsoluteFill style={{ background: "#000" }}>
      <style>{`.maplibregl-ctrl-logo,.maplibregl-ctrl-attrib,.maplibregl-ctrl-bottom-left,.maplibregl-ctrl-bottom-right{display:none !important;}`}</style>
      <div ref={ref} style={{ position: "absolute", inset: 0 }} />
    </AbsoluteFill>
  );
};
