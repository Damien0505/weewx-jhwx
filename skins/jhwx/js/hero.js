// "Now" hero card: conditions icon + text, big temperature, trend sentence,
// key stats (incl. UV index) and the archive timing line.

import { fmt, fmtTime, compassPoint, fmtSigned, fmtU, fmtUL, fmtDeg, conv, unitDp, unitLabel, uvCategory } from './units.js';
import { icon } from './icons.js';
import { pressureTendency, TREND_RULES } from './trend.js';
import { currentConditions } from './conditions.js';
import { fireNow, fbiNow } from './tiles.js';
import { fireBand, fbiBand, tfbDay, isoDay } from './fire.js';

const WORD = { up: 'Rising', down: 'Falling', steady: 'Steady' };

// Beaufort scale: upper limit of each force in km/h (WMO, from m/s limits)
const BEAUFORT = [
  [1.8, 'Calm'], [5.8, 'Light air'], [12.2, 'Light breeze'], [19.8, 'Gentle breeze'],
  [28.8, 'Moderate breeze'], [38.9, 'Fresh breeze'], [50.0, 'Strong breeze'], [61.9, 'Near gale'],
  [74.9, 'Gale'], [88.2, 'Strong gale'], [102.6, 'Storm'], [117.7, 'Violent storm'], [Infinity, 'Hurricane force'],
];

/** km/h -> 'Gentle breeze · force 3' ('' when unknown). */
export function beaufort(kmh) {
  if (!Number.isFinite(kmh)) return '';
  const f = BEAUFORT.findIndex(([max]) => kmh < max);
  return `${BEAUFORT[f][1]} · force ${f}`;
}
const ARROW = {
  up: '<path d="M7 12V2M3 6l4-4 4 4"/>',
  down: '<path d="M7 2v10M3 8l4 4 4-4"/>',
  steady: '<path d="M2 7h10M8 3l4 4-4 4"/>',
};

// Convective cloud base above the station: the dew point falls about 2 °C
// per km in rising air and the temperature about 10 °C (dry adiabatic), so
// the gap closes at ~8 °C/km: 1000 ft per 4.4 °F of spread = 124.7 m per °C.
// (The same estimate DivumWX uses, without adding the station elevation.)
function cloudBase(t, td) {
  if (!Number.isFinite(t) || !Number.isFinite(td)) return '—';
  const m = Math.max(0, t - td) * 124.7;
  if (m < 30) return 'At ground level';
  return `${Math.round(conv('height', m) / 10) * 10} ${unitLabel('height')}`;
}

/** '6.2 · High': the category of the number as shown (one decimal). */
function uvText(uv) {
  if (!Number.isFinite(uv)) return '—';
  const v = Math.round(uv * 10) / 10;
  return `${fmt(v, 1)} · ${uvCategory(v)}`;
}

/** Total Fire Ban badge from data/tfb.json (fire agency feed): filled red
 *  when a ban is in force today, outlined when one is declared for tomorrow. */
function renderTfb(el, tfb, fopt) {
  const on = fopt.enabled && fopt.tfb;
  const today = on && tfbDay(tfb, isoDay(0));
  const tomorrow = on && tfbDay(tfb, isoDay(1));
  const hit = today && today.tfb ? ['today', today] : tomorrow && tomorrow.tfb ? ['tomorrow', tomorrow] : null;
  el.hidden = !hit;
  if (!hit) return;
  const [when, d] = hit;
  const src = tfb.source || 'fire agency';
  el.textContent = `Total Fire Ban ${when}`;
  el.classList.toggle('today', when === 'today');
  // the agency's own district page from the feed (kept current by them), else info_url
  const href = [tfb.link, fopt.info_url].find((u) => typeof u === 'string' && /^https?:\/\//.test(u));
  if (href) el.href = href; else el.removeAttribute('href');
  const rating = d.rating ? ` ${d.district || 'District'} fire danger rating: ${d.rating}.` : '';
  el.title = `${d.text}${rating} Source: ${src}.`;
  el.setAttribute('aria-label', `Total Fire Ban ${when}.${rating} Source: ${src}${href ? ', opens their website' : ''}`);
}

export function renderHero(root, R, trends, cfg, sunAlt, cloud, tfb) {
  const q = (s) => root.querySelector(s);
  const cond = currentConditions(R, trends, sunAlt, cloud);
  const key = cond.icon;
  if (root.dataset.icon !== key) {
    root.dataset.icon = key;
    q('.hero-icon').innerHTML = icon(cond.icon, 104, cond.text);
  }
  q('.hero-cond').textContent = `Now · ${cond.text}`;
  q('.hero-temp').textContent = fmtU('temp', R.get('outTemp').v, 1);
  q('.hero-unit').textContent = unitLabel('temp');

  const tr = trends.trend('outTemp');
  const trendEl = q('.hero-trend');
  if (tr && tr.delta !== null) {
    trendEl.dataset.dir = tr.dir;
    trendEl.innerHTML = `<svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ARROW[tr.dir]}</svg>`;
    trendEl.append(`${WORD[tr.dir]} · ${fmtSigned(conv('tempDelta', tr.delta), unitDp('tempDelta', 1))} ${unitLabel('temp')} in the last hour`);
  } else {
    trendEl.textContent = '';
  }

  // fire danger badge, only from FFDI High (12) up; the estimated FBI rides along
  const ffdi = fireNow(R);
  const band = fireBand(ffdi);
  const fopt = (cfg.options && cfg.options.fire) || {};
  const fire = q('.hero-fire');
  fire.hidden = !fopt.enabled || !band || ffdi < 12;
  if (!fire.hidden) {
    const fb = fbiNow(R, fopt);
    const fbb = fb && fbiBand(fb.v);
    fire.textContent = `FFDI ${Math.round(ffdi)} ${band.name}${fbb ? ` · FBI ${fb.v} ${fbb.name}` : ''}`;
    fire.style.background = band.color;
    fire.style.color = band.ink;
    fire.setAttribute('aria-label', `Fire danger, indicative: forest fire danger index ${Math.round(ffdi)}, ${band.name}`
      + `${fbb ? `; estimated fire behaviour index ${fb.v} (${fb.fuel}), ${fbb.name}` : ''}. Open history`);
  }

  renderTfb(q('.hero-tfb'), tfb, fopt);

  const t = R.today('outTemp');
  const ws = R.get('windSpeed').v;
  const wd = R.get('windDir').v;
  const calm = (Number.isFinite(ws) && ws < 0.05) || (R.get('windSpeed').src === 'live' && !R.inLatestPacket('windDir'));
  const d3 = trends.delta('barometer', TREND_RULES.barometer.window);
  const dayRain = R.get('dayRain');
  // two columns that stack independently, so a wrapped value in one
  // doesn't open a gap in the other
  const cols = [[
    ['Feels like', fmtUL('temp', R.get('appTemp').v, 1)],
    ['Wind', calm ? 'Calm' : `${fmtUL('wind', ws, 1)} ${Number.isFinite(wd) ? compassPoint(wd) : ''}`.trim(),
      calm ? 'Beaufort force 0' : beaufort(ws)],
    ['Rain today', fmtUL('rain', dayRain.src === 'live' ? dayRain.v : R.rain('day'), 1)],
    ['Dew point', fmtUL('temp', R.get('dewpoint').v, 1)],
  ], [
    ['Today high / low', t.max === null ? '—' : `${fmtDeg(t.max, 1)} / ${fmtDeg(t.min, 1)}`],
    ['Gust', fmtUL('wind', R.get('windGust').v, 1)],
    ['Pressure', `${fmtUL('pressure', R.get('barometer').v, 1)}${d3 === null ? '' : ` · ${pressureTendency(d3).toLowerCase()}`}`],
    ['Cloud base', cloudBase(R.get('outTemp').v, R.get('dewpoint').v)],
    // in this column, which has no sub-lines, so the two stay about level
    ['UV index', uvText(R.get('UV').v)],
  ]];
  const grid = q('.hero-stats');
  if (grid.childElementCount !== cols.length) {
    grid.replaceChildren(...cols.map((col) => {
      const c = document.createElement('div');
      c.className = 'hs-col';
      c.replaceChildren(...col.map(() => {
        const d = document.createElement('div');
        d.innerHTML = '<div class="k"></div><div class="v num"></div><div class="sub muted"></div>';
        return d;
      }));
      return c;
    }));
  }
  cols.forEach((col, ci) => col.forEach(([k, v, sub], i) => {
    const [kEl, vEl, sEl] = grid.children[ci].children[i].children;
    kEl.textContent = k;
    vEl.textContent = v;
    sEl.textContent = sub || '';
    sEl.hidden = !sub;
  }));

  const cur = R.current;
  const iv = cfg.station.archive_interval_s || 300;
  if (cur && cur.record && cur.record.dateTime) {
    q('.hero-archive').textContent = `Archive record ${fmtTime(cur.record.dateTime)} · next ${fmtTime(cur.record.dateTime + iv)} · interval ${iv / 60} min`;
  }
  return cond;
}
