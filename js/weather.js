/* ============================================================================
   창밖 날씨 — 키가 필요 없는 공개 기상 API(Open-Meteo)를 브라우저에서 직접 읽는다.
   · 위치: 사무실 인근 좌표(37.38, 126.64) — 개인 주소가 아니라 도시 좌표만 쓴다.
   · 결과는 15분 캐시. 실패하면 마지막 캐시 → 없으면 기본값(흐림·낮)으로 폴백.
   · 3D 사무실에는 {key, day, cloud, temp, ...} 형태의 상태만 넘긴다.
============================================================================ */

const SITE = { lat: 37.38, lon: 126.64, tz: 'Asia/Seoul' };
const API = 'https://api.open-meteo.com/v1/forecast';
const FIELDS = [
  'temperature_2m', 'relative_humidity_2m', 'apparent_temperature',
  'is_day', 'precipitation', 'snowfall',
  'weather_code', 'cloud_cover', 'wind_speed_10m', 'wind_direction_10m',
].join(',');
const CACHE_KEY = 'ao_weather_v1';
const TTL = 15 * 60 * 1000;

/* WMO 코드 → 화면 상태 */
const CODES = {
  0:  ['clear',  '맑음'],
  1:  ['clear',  '대체로 맑음'],
  2:  ['partly', '구름 조금'],
  3:  ['cloudy', '흐림'],
  45: ['fog',    '안개'],
  48: ['fog',    '서리 안개'],
  51: ['drizzle','약한 이슬비'],
  53: ['drizzle','이슬비'],
  55: ['drizzle','짙은 이슬비'],
  56: ['drizzle','어는 이슬비'],
  57: ['drizzle','어는 이슬비'],
  61: ['rain',   '약한 비'],
  63: ['rain',   '비'],
  65: ['rain',   '강한 비'],
  66: ['rain',   '어는 비'],
  67: ['rain',   '어는 비'],
  71: ['snow',   '약한 눈'],
  73: ['snow',   '눈'],
  75: ['snow',   '많은 눈'],
  77: ['snow',   '눈 알갱이'],
  80: ['showers','약한 소나기'],
  81: ['showers','소나기'],
  82: ['showers','강한 소나기'],
  85: ['snow',   '소나기 눈'],
  86: ['snow',   '소나기 눈'],
  95: ['storm',  '뇌우'],
  96: ['storm',  '뇌우·우박'],
  99: ['storm',  '뇌우·우박'],
};

const FALLBACK = {
  ok: false, source: 'fallback', key: 'cloudy', label: '흐림',
  temp: null, feels: null, humidity: null, wind: null, cloud: 70,
  day: true, precip: 0, at: null,
};

function fromJSON(cur, daily, source) {
  const [key, label] = CODES[cur.weather_code] || ['cloudy', '흐림'];
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);
  return {
    ok: source === 'live', source, key, label,
    temp: num(cur.temperature_2m),
    feels: num(cur.apparent_temperature),
    humidity: num(cur.relative_humidity_2m),
    wind: num(cur.wind_speed_10m),
    windDir: num(cur.wind_direction_10m),
    cloud: num(cur.cloud_cover) ?? (key === 'clear' ? 5 : key === 'partly' ? 40 : 85),
    precip: num(cur.precipitation) ?? 0,
    snow: num(cur.snowfall) ?? 0,
    day: cur.is_day !== 0,
    at: cur.time || null,
    tmax: daily && daily.temperature_2m_max ? num(daily.temperature_2m_max[0]) : null,
    tmin: daily && daily.temperature_2m_min ? num(daily.temperature_2m_min[0]) : null,
    sunrise: daily && daily.sunrise ? daily.sunrise[0] : null,
    sunset: daily && daily.sunset ? daily.sunset[0] : null,
  };
}

function readCache(maxAge) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (!c || !c.data) return null;
    if (maxAge && Date.now() - (c.ts || 0) > maxAge) return null;
    return c;
  } catch (e) { return null; }
}
function writeCache(data) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), data })); } catch (e) {}
}

/* 오래된 캐시의 is_day는 믿지 않고, 오늘 일출·일몰(없으면 7~18시)로 다시 판정한다 */
export function recomputeDay(d) {
  if (!d) return d;
  try {
    const now = new Date();
    const today = now.toLocaleDateString('sv-SE', { timeZone: SITE.tz });
    const hm = now.toLocaleTimeString('sv-SE', { timeZone: SITE.tz, hour12: false }).slice(0, 5);
    if (typeof d.sunrise === 'string' && d.sunrise.startsWith(today) && typeof d.sunset === 'string') {
      return { ...d, day: hm >= d.sunrise.slice(11, 16) && hm < d.sunset.slice(11, 16) };
    }
    const h = Number(hm.slice(0, 2));
    if (isFinite(h)) return { ...d, day: h >= 7 && h < 18 };
  } catch (e) {}
  return d;
}

export function cachedWeather() {
  const c = readCache(6 * 3600 * 1000);
  return c ? { ...recomputeDay(c.data), source: 'cached', ok: false, staleMin: Math.round((Date.now() - c.ts) / 60000) } : null;
}

export async function loadWeather({ force = false } = {}) {
  if (!force) {
    const c = readCache(TTL);
    if (c) return { ...c.data, source: 'cache', ok: true };
  }
  const url = `${API}?latitude=${SITE.lat}&longitude=${SITE.lon}`
    + `&current=${FIELDS}&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min`
    + `&forecast_days=1&wind_speed_unit=ms&timezone=${encodeURIComponent(SITE.tz)}`;
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    let res;
    try {
      res = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
    } finally {
      clearTimeout(timer);
    }
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const j = await res.json();
    if (!j || !j.current) throw new Error('형식 오류');
    const data = fromJSON(j.current, j.daily, 'live');
    writeCache(data);
    return data;
  } catch (e) {
    const c = readCache(6 * 3600 * 1000);
    if (c) return { ...recomputeDay(c.data), source: 'cached', ok: false, staleMin: Math.round((Date.now() - c.ts) / 60000), error: String(e && e.message || e) };
    return { ...FALLBACK, error: String(e && e.message || e) };
  }
}

/* 화면 공통 표기 */
export const WEATHER_ICON = {
  clear:   '<circle cx="16" cy="16" r="6.2"/><path d="M16 3.4v3.2M16 25.4v3.2M3.4 16h3.2M25.4 16h3.2M7.2 7.2l2.3 2.3M22.5 22.5l2.3 2.3M24.8 7.2l-2.3 2.3M9.5 22.5l-2.3 2.3"/>',
  partly:  '<circle cx="12" cy="12.4" r="4.6"/><path d="M12 5.2v2.2M5.2 12.4H3M6.9 7.3 5.4 5.8M17.1 7.3l1.5-1.5"/><path d="M13 24.6h9.2a3.6 3.6 0 0 0 .2-7.2 5 5 0 0 0-9.5-1.1A4.2 4.2 0 0 0 13 24.6z"/>',
  cloudy:  '<path d="M8.6 24.4h13.6a4.1 4.1 0 0 0 .2-8.2 5.7 5.7 0 0 0-10.9-1.3A4.8 4.8 0 0 0 8.6 24.4z"/><path d="M9.4 12.2a4 4 0 0 1 3.6-2.3"/>',
  fog:     '<path d="M8.6 17.4h13.6a4.1 4.1 0 0 0 .2-8.2 5.7 5.7 0 0 0-10.9-1.3A4.8 4.8 0 0 0 8.6 17.4z"/><path d="M5.6 21.2h20M8 25h16"/>',
  drizzle: '<path d="M8.6 16.4h13.6a4.1 4.1 0 0 0 .2-8.2 5.7 5.7 0 0 0-10.9-1.3A4.8 4.8 0 0 0 8.6 16.4z"/><path d="M11 20.2l-.9 3.4M16 20.2l-.9 3.4M21 20.2l-.9 3.4"/>',
  rain:    '<path d="M8.6 15.4h13.6a4.1 4.1 0 0 0 .2-8.2 5.7 5.7 0 0 0-10.9-1.3A4.8 4.8 0 0 0 8.6 15.4z"/><path d="M10.6 19.2l-1.4 5.2M16 19.2l-1.4 5.2M21.4 19.2l-1.4 5.2"/>',
  showers: '<path d="M8.6 15.4h13.6a4.1 4.1 0 0 0 .2-8.2 5.7 5.7 0 0 0-10.9-1.3A4.8 4.8 0 0 0 8.6 15.4z"/><path d="M10.6 19.2l-1.4 5.2M16 19.2l-1.4 5.2M21.4 19.2l-1.4 5.2"/>',
  snow:    '<path d="M8.6 15.4h13.6a4.1 4.1 0 0 0 .2-8.2 5.7 5.7 0 0 0-10.9-1.3A4.8 4.8 0 0 0 8.6 15.4z"/><path d="M11 20.4v4M9.3 21.4h3.4M9.5 23.4h3M16 19.8v4M14.3 20.8h3.4M14.5 22.8h3M21 20.4v4M19.3 21.4h3.4M19.5 23.4h3"/>',
  storm:   '<path d="M8.6 15.4h13.6a4.1 4.1 0 0 0 .2-8.2 5.7 5.7 0 0 0-10.9-1.3A4.8 4.8 0 0 0 8.6 15.4z"/><path d="M16.4 17.6l-3 5h3l-1.2 5 5-6h-3.2z"/>',
};

export function weatherSVG(key) {
  return `<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${WEATHER_ICON[key] || WEATHER_ICON.cloudy}</svg>`;
}

export function weatherText(w) {
  if (!w) return '날씨 확인 중';
  const t = w.temp == null ? '—' : `${Math.round(w.temp)}°`;
  return `${w.label || '흐림'} ${t}`;
}
