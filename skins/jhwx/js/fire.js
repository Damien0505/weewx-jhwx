// Apparent fire danger, two ways, from the current temperature, humidity and
// 10-minute mean wind, with the drought factor the skin computes from the
// station's rain history (data/current.json "fire"):
//  - McArthur Forest Fire Danger Index (Mark 5), rated on the FFDI scale used
//    in Victoria until September 2022;
//  - an estimated Fire Behaviour Index for grassland and/or dry forest (the
//    highest is shown), rated on the current Australian Fire Danger Rating
//    System (AFDRS) scale.
// Indicative only - official ratings come from the fire agencies.

/** FFDI (Noble et al. 1980): T °C, RH %, V km/h (10 min mean), DF 0-10. */
export function ffdi(T, RH, V, DF) {
  if (![T, RH, V, DF].every(Number.isFinite) || DF <= 0) return null;
  return 2 * Math.exp(-0.45 + 0.987 * Math.log(DF) - 0.0345 * RH + 0.0338 * T + 0.0234 * V);
}

// FFDI rating levels (Victoria, before the AFDRS replaced them in September 2022)
export const FIRE_LEVELS = [
  { min: 100, name: 'Code Red', color: '#3B0A0A', ink: '#FFFFFF', range: '100+' },
  { min: 75, name: 'Extreme', color: '#C8102E', ink: '#FFFFFF', range: '75–99' },
  { min: 50, name: 'Severe', color: '#EE7623', ink: '#FFFFFF', range: '50–74' },
  { min: 25, name: 'Very High', color: '#F2C200', ink: '#1A1A1A', range: '25–49' },
  { min: 12, name: 'High', color: '#2F7BD8', ink: '#FFFFFF', range: '12–24' },
  { min: -Infinity, name: 'Low–Moderate', color: '#5AAE3A', ink: '#FFFFFF', range: '0–11' },
];

// FBI rating levels (AFDRS, since September 2022), with each level's key message
export const FBI_LEVELS = [
  { min: 100, name: 'Catastrophic', color: '#7A0A0A', ink: '#FFFFFF', range: '100+',
    advice: 'For your survival, leave bush fire risk areas.' },
  { min: 50, name: 'Extreme', color: '#E2591B', ink: '#FFFFFF', range: '50–99',
    advice: 'Take action now to protect your life and property.' },
  { min: 24, name: 'High', color: '#F2C200', ink: '#1A1A1A', range: '24–49',
    advice: 'Be ready to act.' },
  { min: 12, name: 'Moderate', color: '#5AAE3A', ink: '#FFFFFF', range: '12–23',
    advice: 'Plan and prepare.' },
  { min: -Infinity, name: 'No rating', color: 'var(--surface2)', ink: 'var(--text)', range: '0–11',
    advice: 'Below the lowest rating: fires are unlikely to spread far.' },
];

const bandOf = (levels) => (v) => (Number.isFinite(v) ? levels.find((b) => v >= b.min) : null);
/** { name, color, ink, range } for an FFDI value, or null. */
export const fireBand = bandOf(FIRE_LEVELS);
/** { name, color, ink, range, advice } for an FBI value, or null. */
export const fbiBand = bandOf(FBI_LEVELS);

/** The FBI level for an official rating name ('High', 'No rating'), or null. */
export function fbiLevelNamed(name) {
  const n = String(name || '').toLowerCase();
  return FBI_LEVELS.find((l) => l.name.toLowerCase() === n) || null;
}

/** Official rating entry for a local date (YYYY-MM-DD) from data/tfb.json. */
export function tfbDay(tfb, date) {
  return (tfb && Array.isArray(tfb.days) && tfb.days.find((d) => d.date === date)) || null;
}

/** Local date as YYYY-MM-DD, `add` days from today. */
export function isoDay(add = 0) {
  const d = new Date();
  d.setDate(d.getDate() + add);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ------------------------------------------------------------------ FBI
// AFDRS Fire Behaviour Index Technical Guides, version 2024.6.0 (NSW RFS,
// June 2024): Grassland (CSIRO grassland model, Cheney et al. 1998) and
// Forest (Vesta, Cheney et al. 2012).  Simplified: fixed fuel settings, no
// slope, dry forest only (no wet-forest availability adjustment).

const HEAT = 18600;            // heat yield, kJ/kg

// fireline intensity (kW/m) -> FBI anchor points, interpolated linearly
const FBI_TABLE = {
  grass: [[0, 0], [100, 6], [3000, 12], [9000, 24], [17500, 50], [25000, 100], [90000, 200]],
  forest: [[0, 0], [100, 6], [750, 12], [4000, 24], [10000, 50], [30000, 100], [90000, 200]],
};

// grass condition: rate-of-spread coefficients [rl0, rlw, rh0, rhw] and the
// default fuel load (t/ha) when none is configured
const GRASS = {
  natural: { k: [0.054, 0.269, 1.4, 0.838], load: 4.5 },
  grazed: { k: [0.054, 0.209, 1.1, 0.715], load: 2.7 },
  eaten_out: { k: [0.027, 0.1045, 0.55, 0.357], load: 1.5 },
};

export const FUEL_NAME = { grass: 'grass', forest: 'forest' };

/** Settings from config.json options.fire, with defaults.  fuel is one fuel
 *  type or several ("forest, grass" / a list); the FBI is the highest. */
export function fbiSettings(opt) {
  const o = opt || {};
  const num = (v, d) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? d : Number(v));
  const list = Array.isArray(o.fuel) ? o.fuel : String(o.fuel || '').split(',');
  const fuels = [...new Set(list.map((f) => String(f).trim().toLowerCase()).filter((f) => f === 'grass' || f === 'forest'))];
  const condition = GRASS[o.grass_condition] ? o.grass_condition : 'grazed';
  return {
    fuels,
    grass: { condition, curing: num(o.grass_curing, 80), load: num(o.grass_load, GRASS[condition].load) },
    forest: {
      surface: num(o.forest_surface_load, 10),           // t/ha; counts up to 10
      nearSurface: num(o.forest_near_surface_load, 3.5),
      elevated: num(o.forest_elevated_load, 2),
      elevatedHeight: num(o.forest_elevated_height, 1), // m
      canopy: num(o.forest_canopy_load, 4),
      canopyHeight: num(o.forest_canopy_height, 20),    // m
      fhsS: num(o.fhs_surface, 3),
      fhsNs: num(o.fhs_near_surface, 2),
      hns: Math.min(20, num(o.near_surface_height, 20)), // cm; the guide caps it at 20
    },
  };
}

/** Fireline intensity (kW/m) -> FBI, rounded down. */
export function fbiFromIntensity(I, fuel) {
  if (!Number.isFinite(I)) return null;
  const tab = FBI_TABLE[fuel];
  let k = 1;
  while (k < tab.length - 1 && I > tab[k][0]) k++;
  const [i0, f0] = tab[k - 1];
  const [i1, f1] = tab[k];
  return Math.floor(f0 + (f1 - f0) * (Math.max(0, I) - i0) / (i1 - i0));
}

/** Grassland intensity (kW/m): T °C, RH %, U km/h (10 m, 10 min mean). */
export function grassIntensity(T, RH, U, g) {
  const mc = Math.max(5, 9.58 - 0.205 * T + 0.138 * RH);
  if (mc > 20) return 0;                                  // too moist to spread
  const M = Math.max(0, mc < 12 ? Math.exp(-0.108 * mc) : U <= 10 ? 0.684 - 0.0342 * mc : 0.547 - 0.0228 * mc);
  const C = 1.036 / (1 + 103.989 * Math.exp(-0.0996 * (g.curing - 20)));
  const [rl0, rlw, rh0, rhw] = GRASS[g.condition].k;
  const ros = 1000 * (U < 5 ? rl0 + rlw * U : rh0 + rhw * (U - 5) ** 0.844) * M * C;   // m/h
  return HEAT * (g.load / 10) * ros / 3600;
}

/** Dry forest intensity (kW/m); `when` (epoch s) picks the fuel-moisture model.
 *  Surface (to 10 t/ha) and near-surface fuel always burn, elevated fuel once
 *  flames pass 1 m, half the canopy once they pass 2/3 of its height. */
export function forestIntensity(T, RH, U, DF, f, when) {
  const d = new Date(when * 1000);
  const h = d.getHours();
  const m = d.getMonth();                                 // 0 = January
  const mc = (m >= 9 || m <= 2) && h >= 12 && h < 17 ? 2.76 + 0.124 * RH - 0.0187 * T   // sunny afternoon
    : h >= 19 || h < 6 ? 3.08 + 0.198 * RH - 0.0483 * T                                 // night
      : 3.60 + 0.169 * RH - 0.0450 * T;
  const M = mc <= 4 ? 18.35 * 4 ** -1.495 : mc <= 20 ? 18.35 * mc ** -1.495 : 0.05;
  const avail = Math.min(1, Math.max(0, DF / 10));
  const u = U;                                            // 3 / WRF x U10, WRF = 3 for forest
  const fs = (f.fhsS * avail) ** 0.9301 * (f.fhsNs * avail * f.hns) ** 0.6366 * 1.03;
  const ros = M * (30 + (u > 5 ? 1.5308 * (u - 5) ** 0.8576 * fs : 0));                    // m/h
  const flame = 0.0193 * ros ** 0.723 * Math.exp(0.64 * f.elevatedHeight) * 1.07;          // m
  let load = Math.min(10, f.surface) + f.nearSurface;
  if (flame > 1) load += f.elevated;
  if (flame > 0.66 * f.canopyHeight) load += 0.5 * f.canopy;
  return HEAT * (load * avail / 10) * ros / 3600;
}

/** Estimated FBI per configured fuel type: { grass?, forest? } (values or null). */
export function fbiByFuel(T, RH, U, DF, s, when = Date.now() / 1000) {
  const out = {};
  if (!s) return out;
  for (const fuel of s.fuels) {
    if (![T, RH, U].every(Number.isFinite) || (fuel === 'forest' && !Number.isFinite(DF))) out[fuel] = null;
    else out[fuel] = fuel === 'grass' ? fbiFromIntensity(grassIntensity(T, RH, U, s.grass), 'grass')
      : fbiFromIntensity(forestIntensity(T, RH, U, DF, s.forest, when), 'forest');
  }
  return out;
}

/** The highest estimated FBI of the configured fuel types: { v, fuel } or null. */
export function fbi(T, RH, U, DF, s, when) {
  let best = null;
  for (const [fuel, v] of Object.entries(fbiByFuel(T, RH, U, DF, s, when))) {
    if (v !== null && (best === null || v > best.v)) best = { v, fuel };
  }
  return best;
}

/** Local-midnight epoch (s) of a time, for looking up a day's drought factor. */
export function dayKey(ts) {
  const d = new Date(ts * 1000);
  d.setHours(0, 0, 0, 0);
  return d.getTime() / 1000;
}

/** FFDI and FBI series for chart data: series {t, outTemp, outHumidity,
 *  windSpeed}, daily {days, df}.  Each point uses its own day's drought factor. */
export function fireSeries(series, daily, s) {
  const df = new Map();
  if (daily) daily.days.forEach((d, i) => df.set(d, daily.df[i]));
  const T = series.outTemp;
  const H = series.outHumidity;
  const V = series.windSpeed;
  const D = series.t.map((t) => df.get(dayKey(t)));
  const by = series.t.map((t, i) => fbiByFuel(T[i], H[i], V[i], D[i], s, t));
  const out = { ffdi: series.t.map((t, i) => ffdi(T[i], H[i], V[i], D[i])) };
  for (const fuel of s.fuels) out[`fbi_${fuel}`] = by.map((b) => b[fuel] ?? null);
  out.fbi = by.map((b) => {
    const v = Object.values(b).filter((x) => x !== null);
    return v.length ? Math.max(...v) : null;
  });
  return out;
}
