// Aether - live data from Open-Meteo and the CPCB AQI calculation.

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map();

async function getJSON(url, force) {
  const hit = cache.get(url);
  if (!force && hit && Date.now() - hit.at < CACHE_MS) return hit.data;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error('Request failed: ' + res.status);
  const data = await res.json();
  cache.set(url, { at: Date.now(), data });
  return data;
}

// CPCB breakpoints: concentration limits that match the AQI values in AQI_STEPS.
// Units are µg/m³, except CO which is mg/m³. "hours" is the averaging period.
const AQI_STEPS = [0, 50, 100, 200, 300, 400, 500];
const POLLUTANTS = {
  pm2_5:            { label: 'PM2.5', hours: 24, limits: [0, 30, 60, 90, 120, 250, 380] },
  pm10:             { label: 'PM10',  hours: 24, limits: [0, 50, 100, 250, 350, 430, 510] },
  nitrogen_dioxide: { label: 'NO2',   hours: 24, limits: [0, 40, 80, 180, 280, 400, 520] },
  sulphur_dioxide:  { label: 'SO2',   hours: 24, limits: [0, 40, 80, 380, 800, 1600, 2400] },
  carbon_monoxide:  { label: 'CO',    hours: 8,  limits: [0, 1, 2, 10, 17, 34, 51], scale: 0.001 },
  ozone:            { label: 'O3',    hours: 8,  limits: [0, 50, 100, 168, 208, 748, 1000] }
};
const CATEGORIES = ['Good', 'Satisfactory', 'Moderate', 'Poor', 'Very Poor', 'Severe'];

function subIndex(value, limits) {
  for (let i = 1; i < limits.length; i++) {
    if (value <= limits[i]) {
      const share = (value - limits[i - 1]) / (limits[i] - limits[i - 1]);
      return AQI_STEPS[i - 1] + share * (AQI_STEPS[i] - AQI_STEPS[i - 1]);
    }
  }
  return 500;
}

function categoryFor(aqi) {
  const i = AQI_STEPS.findIndex((step, n) => n > 0 && aqi <= step);
  return CATEGORIES[(i === -1 ? 6 : i) - 1];
}

// Average the last N hours up to now. Returns null if too many values are missing.
function recentAverage(values, end, hours) {
  const part = values.slice(Math.max(0, end - hours + 1), end + 1).filter((v) => v != null);
  if (part.length < hours * 0.66) return null;
  return part.reduce((a, b) => a + b, 0) / part.length;
}

function cpcbAqi(data) {
  const times = data.hourly.time;
  const nowHour = data.current.time.slice(0, 13); // "2026-12-27T21"
  const end = times.findIndex((t) => t.slice(0, 13) === nowHour);
  if (end < 0) return null;
  const parts = [];
  const avg = {};
  for (const [key, p] of Object.entries(POLLUTANTS)) {
    const mean = recentAverage(data.hourly[key], end, p.hours);
    if (mean == null) continue;
    avg[key] = mean;
    parts.push({ label: p.label, value: subIndex(mean * (p.scale || 1), p.limits) });
  }
  // CPCB needs at least 3 pollutants, including PM2.5 or PM10.
  if (parts.length < 3 || (avg.pm2_5 == null && avg.pm10 == null)) return null;
  const worst = parts.reduce((a, b) => (b.value > a.value ? b : a));
  const aqi = Math.round(worst.value);
  return { aqi, cat: categoryFor(aqi), main: worst.label, pm25: avg.pm2_5, pm10: avg.pm10 };
}

const coords = (list) =>
  'latitude=' + list.map((c) => c.lat).join(',') + '&longitude=' + list.map((c) => c.lon).join(',') + '&timezone=Asia%2FKolkata';

const asList = (data) => (Array.isArray(data) ? data : [data]);

async function fetchAir(cities, force) {
  const keys = Object.keys(POLLUTANTS).join(',');
  const url = `https://air-quality-api.open-meteo.com/v1/air-quality?${coords(cities)}&current=pm2_5&hourly=${keys}&past_days=1&forecast_days=1`;
  return asList(await getJSON(url, force)).map(cpcbAqi);
}

async function fetchCurrent(cities, force) {
  const url = `https://api.open-meteo.com/v1/forecast?${coords(cities)}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,is_day`;
  return asList(await getJSON(url, force)).map((d) => d.current);
}

async function fetchForecast(city, force) {
  const url = `https://api.open-meteo.com/v1/forecast?${coords([city])}` +
    '&current=temperature_2m,relative_humidity_2m,apparent_temperature,wind_speed_10m,weather_code,is_day' +
    '&hourly=temperature_2m,precipitation_probability' +
    '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,wind_gusts_10m_max,uv_index_max,sunrise,sunset';
  return getJSON(url, force);
}
