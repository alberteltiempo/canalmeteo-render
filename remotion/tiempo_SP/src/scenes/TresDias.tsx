// TresDias.tsx — «PRÓXIMOS 3 DÍAS» de una ciudad, estilo «impacto» del Studio Pro
// (Albert, 16/12/2026; referencia ImpactDayCards.tsx de la Beta): escena SIN mapa,
// 3 tarjetas (una por día), cifra enorme, un color por día, sin texto descriptivo.
import React from "react";
import { AbsoluteFill, Img, interpolate, useCurrentFrame, useVideoConfig, Easing } from "remotion";
import { LOGO_URL, palette } from "../lib/theme";
import type { ThemeMode } from "../types";
import { WICON, type SkyCode } from "../lib/wicons";
import type { DiaImpacto, TresDiasData } from "../lib/tresDias";
import { JAKARTA, DMSANS, loadTresDiasFonts } from "../fontsTresDias";
import { UI_SCALE } from "../lib/cdn";

loadTresDiasFonts();

const FONDO = "#061a28";
const TARJETA = "#0d2c40";
const COLORES = ["#55DAE0", "#8FD3FF", "#FFB066", "#D9C2FF", "#FFD54F", "#9BE38B", "#FF9FB2"];
const MIN_COLOR = "#BFD4DE";
const LLUVIA_COLOR = "#8FD3FF";
const UMBRAL_LLUVIA = 30;

// Iconos del Studio Pro (juego «wsymbol»), los mismos que usa su gráfica «impacto».
const IconoStudio: React.FC<{ sky: SkyCode; size: number }> = ({ sky, size }) => (
  <Img src={WICON[sky] ?? WICON.unknown} style={{ width: size, height: size, display: "block" }} />
);

const Gota: React.FC<{ size: number; color: string }> = ({ size, color }) => (
  <svg width={size * 0.72} height={size} viewBox="0 0 18 25" style={{ display: "block" }}>
    <path d="M9 1 C9 1 1 11 1 16 a8 8 0 0 0 16 0 C17 11 9 1 9 1 z" fill={color} />
  </svg>
);

const Tarjeta: React.FC<{ d: DiaImpacto; color: string; w: number; h: number }> = ({ d, color, w, h }) => {
  const fDia = Math.min(0.15 * w, 0.085 * h);
  const icono = Math.min(0.42 * w, 0.26 * h);
  const fMax = Math.min(0.36 * w, 0.24 * h);
  const fMin = fMax * 0.3;
  const verLluvia = d.pop >= UMBRAL_LLUVIA;
  return (
    <div
      style={{
        width: w,
        height: h,
        background: TARJETA,
        borderRadius: 14,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        boxShadow: "0 14px 40px rgba(0,0,0,0.45)",
      }}
    >
      <div style={{ height: 10, width: "100%", background: color, flex: "0 0 auto" }} />
      <div
        style={{
          flex: 1,
          width: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-evenly",
          padding: `${h * 0.03}px 0 ${h * 0.04}px`,
        }}
      >
        <div style={{ fontFamily: JAKARTA, fontWeight: 800, fontSize: fDia, color, letterSpacing: 1, lineHeight: 1 }}>
          {d.label}
        </div>
        <div
          style={{
            width: icono * 1.12,
            height: icono * 1.12,
            borderRadius: "50%",
            background: "linear-gradient(180deg, #f5fbff 0%, #c6e1ef 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 6px 18px rgba(0,0,0,0.35)",
          }}
        >
          <IconoStudio sky={d.sky} size={icono * 0.9} />
        </div>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <div style={{ fontFamily: JAKARTA, fontWeight: 800, fontSize: fMax, color: "#fff", lineHeight: 0.95, display: "flex" }}>
            <span>{d.tmax}</span>
            <span style={{ fontSize: fMax * 0.5, lineHeight: 1, marginTop: fMax * 0.06 }}>°</span>
          </div>
          <div style={{ fontFamily: DMSANS, fontWeight: 700, fontSize: fMin, color: MIN_COLOR, marginTop: fMin * 0.2, minHeight: fMin * 1.2 }}>
            {d.tmin !== undefined ? `mín ${d.tmin}°` : ""}
          </div>
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: fMin * 0.35,
            fontFamily: DMSANS,
            fontWeight: 700,
            fontSize: fMin,
            color: LLUVIA_COLOR,
            visibility: verLluvia ? "visible" : "hidden",
          }}
        >
          <Gota size={fMin * 0.95} color={LLUVIA_COLOR} />
          <span>{d.pop} %</span>
        </div>
      </div>
    </div>
  );
};

export const TresDias: React.FC<{ data?: TresDiasData; mode?: ThemeMode; titulo?: string }> = ({
  data,
  mode = "normal",
  titulo,
}) => {
  const frame = useCurrentFrame();
  const { width, height, fps } = useVideoConfig();
  const pal = palette(mode);
  if (!data) return <AbsoluteFill style={{ background: FONDO }} />;

  // Rejilla: x 5,2 %, y 24 %, 89,6 % × 66 %; separación = 8 % de min(col, alto).
  const gx = width * 0.052;
  const gy = height * 0.24;
  const gw = width * 0.896;
  const gh = height * 0.66;
  const n = data.days.length;
  let colW = gw / n;
  let gap = 0;
  for (let k = 0; k < 4; k++) {
    gap = 0.08 * Math.min(colW, gh);
    colW = (gw - gap * (n - 1)) / n;
  }

  const fadeIn = interpolate(frame, [0, 10], [0, 1], { extrapolateRight: "clamp" });
  const tituloTxt = titulo ?? (n === 3 ? "PRÓXIMOS 3 DÍAS" : `PRÓXIMOS ${n} DÍAS`);

  return (
    <AbsoluteFill style={{ background: `linear-gradient(180deg, ${FONDO} 0%, ${FONDO} 100%)` }}>
      {/* Placa superior: logo + chip de ciudad + título */}
      <div
        style={{
          position: "absolute",
          top: 56,
          left: 56,
          display: "flex",
          alignItems: "center",
          gap: 26,
          opacity: fadeIn,
          transform: `scale(${UI_SCALE.topicBar})`,
          transformOrigin: "top left",
        }}
      >
        <Img src={LOGO_URL} style={{ height: 96, width: "auto" }} />
        <div style={{ display: "flex", alignItems: "stretch", borderRadius: 16, overflow: "hidden", boxShadow: "0 8px 30px rgba(0,0,0,0.45)" }}>
          <div
            style={{
              background: pal.topicColor,
              color: "#fff",
              padding: "20px 38px",
              fontFamily: JAKARTA,
              fontWeight: 800,
              fontSize: 50,
              letterSpacing: 1,
              display: "flex",
              alignItems: "center",
            }}
          >
            {data.city}
          </div>
          <div
            style={{
              background: "rgba(13,44,64,0.95)",
              color: "#fff",
              padding: "20px 38px",
              fontFamily: JAKARTA,
              fontWeight: 700,
              fontSize: 48,
              display: "flex",
              alignItems: "center",
            }}
          >
            {tituloTxt}
          </div>
        </div>
      </div>

      {/* Tarjetas en cascada: fundido + subida de 40 px, de izquierda a derecha */}
      <div style={{ position: "absolute", left: gx, top: gy, width: gw, height: gh, display: "flex", gap }}>
        {data.days.map((d, i) => {
          const t0 = Math.round(fps * 0.25) + i * Math.round(fps * 0.22);
          const p = interpolate(frame, [t0, t0 + Math.round(fps * 0.5)], [0, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
            easing: Easing.out(Easing.cubic),
          });
          return (
            <div key={i} style={{ opacity: p, transform: `translateY(${(1 - p) * 40}px)` }}>
              <Tarjeta d={d} color={COLORES[i % COLORES.length]} w={colW} h={gh} />
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};
