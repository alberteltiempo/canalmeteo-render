// tresDias.ts — datos de la escena «Próximos 3 días» (estilo «impacto» del Studio Pro).
// Fuente: data/points/nbm.json del CDN (pronóstico puntual NBM, °F), el MISMO
// documento que usa el Studio, para que lo que se ve coincida con la locución.
// Corre en computeMeta (Node): baja el JSON una vez y solo pasa a props las 3
// ciudades ya resumidas (el fichero entero pesa ~6,5 MB).
import { CDN } from "./cdn";
import { skyCode, type SkyCode } from "./wicons";

export type TresDiasCiudad = { name: string; state: string; label?: string };
export type DiaImpacto = {
  label: string; // HOY · MAÑANA · JUEVES…
  tmax: number;
  tmin?: number;
  pop: number; // % (máximo del día)
  sky: SkyCode;
};
export type TresDiasData = { city: string; days: DiaImpacto[] };

const DIAS = ["DOMINGO", "LUNES", "MARTES", "MIÉRCOLES", "JUEVES", "VIERNES", "SÁBADO"];
// A partir de esta hora local, la máxima de hoy ya pasó: se empieza por mañana.
const HORA_CAMBIO = 16;

function localParts(unix: number, tz: string) {
  const f = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hour12: false,
  }).formatToParts(new Date(unix * 1000));
  const g = (t: string) => f.find((p) => p.type === t)?.value ?? "";
  return { date: `${g("year")}-${g("month")}-${g("day")}`, hour: Number(g("hour")) % 24 };
}

// Icono del día con la MISMA regla que el Studio (pointForecast.ts → buildDaily):
// dentro del alcance horario, nubosidad y temperatura medias de 7 a 20 h, y
// probabilidad/tormenta máximas y lluvia sumada de las 24 h; fuera, el diario.
function skyDelDia(d: any, horas: any[], tz: string): SkyCode {
  const hrs = horas.filter((h) => localParts(h.t, tz).date === d.date);
  if (hrs.length >= 3) {
    const dia = hrs.filter((h) => { const lh = localParts(h.t, tz).hour; return lh >= 7 && lh <= 20; });
    const base = dia.length ? dia : hrs;
    const nums = (a: any[]) => a.filter((v) => typeof v === "number") as number[];
    const avg = (a: any[]) => { const v = nums(a); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };
    const max = (a: any[]) => { const v = nums(a); return v.length ? Math.max(...v) : null; };
    const sum = (a: any[]) => { const v = nums(a); return v.length ? v.reduce((x, y) => x + y, 0) : null; };
    return skyCode({
      cloud: avg(base.map((h) => h.cloud)), pop: max(hrs.map((h) => h.pop)), tstm: max(hrs.map((h) => h.tstm)),
      qpf: sum(hrs.map((h) => h.qpf)), temp: avg(base.map((h) => h.temp)), gust: max(hrs.map((h) => h.gust)), qpfLight: 0.1,
    });
  }
  return skyCode({ cloud: null, pop: d.pop ?? null, tstm: d.tstm ?? null, qpf: d.qpf ?? null, temp: d.tmax ?? null, qpfLight: 0.1 });
}

export function resumirCiudad(c: any, nowUnix: number, n = 3): DiaImpacto[] {
  const tz = c.tz || "America/New_York";
  const hoy = localParts(nowUnix, tz);
  const manana = localParts(nowUnix + 86400, tz).date;
  const daily: any[] = Array.isArray(c.daily) ? c.daily : [];
  const horas: any[] = Array.isArray(c.hourly) ? c.hourly : [];
  let i0 = daily.findIndex((d) => d.date === hoy.date);
  if (i0 < 0) i0 = daily.findIndex((d) => d.date > hoy.date);
  if (i0 < 0) return [];
  if (daily[i0].date === hoy.date && hoy.hour >= HORA_CAMBIO) i0 += 1;
  const out: DiaImpacto[] = [];
  for (const d of daily.slice(i0, i0 + n)) {
    if (typeof d.tmax !== "number") return [];
    let tmin: number | undefined = typeof d.tmin === "number" ? d.tmin : undefined;
    if (tmin === undefined) {
      // «Hoy» no trae TMIN (la de la madrugada ya pasó): la menor de las horas que quedan.
      const t = horas.filter((h) => localParts(h.t, tz).date === d.date && h.t >= nowUnix).map((h) => h.temp);
      if (t.length) tmin = Math.min(...t);
    }
    const [y, m, dd] = d.date.split("-").map(Number);
    const wd = new Date(Date.UTC(y, m - 1, dd)).getUTCDay();
    const label = d.date === hoy.date ? "HOY" : d.date === manana ? "MAÑANA" : DIAS[wd];
    out.push({ label, tmax: Math.round(d.tmax), tmin: tmin !== undefined ? Math.round(tmin) : undefined, pop: Math.round(d.pop ?? 0), sky: skyDelDia(d, horas, tz) });
  }
  return out.length === n ? out : [];
}

export async function fetchTresDias(
  ciudades: TresDiasCiudad[],
  signal?: AbortSignal,
  // Latinoamérica: data/latam/ciudades.json (mismo esquema por ciudad que nbm.json).
  ruta = "data/points/nbm.json"
): Promise<TresDiasData[]> {
  if (!ciudades.length) return [];
  // Hasta 3 intentos: un fallo puntual del CDN (p. ej. mientras se sube el NBM)
  // no debe dejar el segmento sin la escena. El último intento usa la copia en caché.
  // (`ruta` permite otra fuente con el mismo esquema: Latinoamérica.)
  let d: any = null;
  let motivo = "";
  for (let i = 0; i < 3 && !d; i++) {
    try {
      if (i) await new Promise((r) => setTimeout(r, 3000));
      const url = `${CDN}/${ruta}` + (i < 2 ? `?ts=${Date.now()}` : "");
      const r = await fetch(url, { signal });
      if (!r.ok) { motivo = `HTTP ${r.status}`; continue; }
      const j = await r.json();
      if (Array.isArray(j?.cities) && j.cities.length) d = j;
      else motivo = "sin ciudades";
    } catch (e) {
      motivo = String((e as Error)?.message || e);
      if (signal?.aborted) break;
    }
  }
  if (!d) {
    console.log(`[tres_dias] SIN DATOS (${motivo}): el segmento sale sin «Próximos 3 días»`);
    return [];
  }
  const now = Math.floor(Date.now() / 1000);
  const out: TresDiasData[] = [];
  const faltan: string[] = [];
  for (const want of ciudades) {
    const c = (d.cities || []).find((x: any) => x.name === want.name && x.state === want.state);
    const days = c ? resumirCiudad(c, now) : [];
    if (days.length === 3) out.push({ city: (want.label || want.name).toUpperCase(), days });
    else faltan.push(want.name);
  }
  console.log(`[tres_dias] ${out.length}/${ciudades.length} ciudades` + (faltan.length ? ` (faltan: ${faltan.join(", ")})` : ""));
  return out;
}

// ─── Plan: las escenas van al FINAL del segmento, justo antes del cierre ───
// Se insertan después de buildScenePlan (y de su orden de escaleta) para que
// siempre queden antes de «outro», aunque la escaleta traiga un orden propio.
// La escaleta puede apagarlas o cambiar su duración con scenes.tres_dias.
export const TRES_DIAS_SECONDS = 6;
export function insertTresDias<T extends { id: string; type: string; seconds: number; idx?: number }>(
  plan: T[],
  n: number,
  esc?: { scenes?: Record<string, { enabled?: boolean; seconds?: number }> } | null
): T[] {
  if (!n || esc?.scenes?.tres_dias?.enabled === false) return plan;
  const s = esc?.scenes?.tres_dias?.seconds;
  const seconds = typeof s === "number" && s >= 2 && s <= 30 ? s : TRES_DIAS_SECONDS;
  const items = Array.from({ length: n }, (_, i) => ({ id: `tres_dias_${i}`, type: "tres_dias", seconds, idx: i }) as unknown as T);
  const io = plan.findIndex((p) => p.type === "outro");
  if (io < 0) return [...plan, ...items];
  return [...plan.slice(0, io), ...items, ...plan.slice(io)];
}
