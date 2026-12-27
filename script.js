// Aether - pages, search, map, chart and alerts. Data comes from api.js.

const DOT = { 'Good': '#2E9E5B', 'Satisfactory': '#8BB92E', 'Moderate': '#E0B400', 'Poor': '#E8832A', 'Very Poor': '#D43F3A', 'Severe': '#8E1B2E' };
const NO_DATA = '#8A9AA8';

const LEGEND = [
  ['0 - 50', 'Good', 'Minimal impact.'],
  ['51 - 100', 'Satisfactory', 'May cause minor breathing discomfort to sensitive people.'],
  ['101 - 200', 'Moderate', 'May cause breathing discomfort to people with lung or heart disease, children and older adults.'],
  ['201 - 300', 'Poor', 'May cause breathing discomfort to most people on prolonged exposure.'],
  ['301 - 400', 'Very Poor', 'May cause respiratory illness on prolonged exposure.'],
  ['401 - 500', 'Severe', 'May affect healthy people and seriously affect those with existing diseases.']
];

const ADVICE = {
  'Good': 'A good time to be outdoors.',
  'Satisfactory': 'Fine for most people. If you are sensitive, watch for coughing or discomfort.',
  'Moderate': 'Children, older adults and people with lung or heart disease should ease off long outdoor exercise.',
  'Poor': 'Cut down long or hard outdoor activity. Sensitive people should consider a well-fitted N95 mask.',
  'Very Poor': 'Avoid outdoor exercise, keep windows closed at peak traffic hours and consider an N95 mask.',
  'Severe': 'Stay indoors as much as you can. Get medical help for breathing trouble.'
};

const TIPS = [
  ['Planning travel around rain', ['Check the rain forecast before you leave.', 'Leave extra time on rainy days, as roads can flood and traffic slows.', 'Carry an umbrella or raincoat if rain is possible.']],
  ['Staying comfortable in extreme temperatures', ['In extreme heat: drink water often, wear light clothing and avoid strenuous activity at midday.', 'In cold weather: wear layers and keep your head and hands covered.', 'Check on children and older adults.']],
  ['Interpreting local AQI readings', ['Use a nearby monitoring station and note the time of the reading.', 'Check which AQI standard is used. This page uses CPCB.', 'When the AQI is high, consider shorter or lighter outdoor activity.']],
  ['Checking official warnings', ['Look at IMD advisories before long trips and outdoor events.', 'Follow instructions from local authorities during severe weather.']],
  ['Planning outdoor activities', ['Match the activity to the weather and plan a backup.', 'Choose cooler hours of the day for exercise in warm weather.', 'Avoid open areas during thunderstorms.']],
  ['Understanding seasonal weather', ['India has winter, summer, the monsoon and the post-monsoon transition.', 'Local forecasts matter more than national averages.', 'Air pollution often changes with the season as well.']]
];

const VIEWS = [
  ['home', 'Home'], ['forecast', 'Forecast'], ['map', 'Map'], ['cleaner', 'Cleaner air'],
  ['compare', 'Compare'], ['air', 'Air quality'], ['alerts', 'Alerts and tips'], ['about', 'About']
];

const CITIES = CITY_DATA.map(([name, state, lat, lon]) => ({ name, state, lat, lon, label: name + ', ' + state }));

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round = (v) => (v == null ? '-' : Math.round(v));

// Browser storage can be blocked, so wrap it.
const store = {
  get(key) { try { return JSON.parse(localStorage.getItem('aether-' + key)); } catch { return null; } },
  set(key, value) { try { localStorage.setItem('aether-' + key, JSON.stringify(value)); } catch { /* ignore */ } }
};

const state = { city: null, view: 'start', favs: store.get('favs') || [], chart: null, map: null, markers: null, request: 0, listRequest: 0 };

// ---------- weather codes (WMO) ----------
function weather(code) {
  if (code === 0) return ['Clear', 'sun'];
  if (code <= 2) return ['Partly cloudy', 'cloud'];
  if (code === 3) return ['Overcast', 'cloud'];
  if (code <= 48) return ['Fog', 'cloud'];
  if (code <= 57) return ['Drizzle', 'rain'];
  if (code <= 67) return ['Rain', 'rain'];
  if (code <= 77) return ['Snow', 'cloud'];
  if (code <= 82) return ['Rain showers', 'rain'];
  if (code <= 86) return ['Snow showers', 'cloud'];
  return ['Thunderstorm', 'storm'];
}
const icon = (code) => 'icons/' + weather(code)[1] + '.png';

// ---------- city search ----------
function findCity(text) {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  // The list is sorted biggest first, so the first match is the biggest place.
  return CITIES.find((c) => c.label.toLowerCase() === t) ||
         CITIES.find((c) => c.name.toLowerCase() === t) ||
         CITIES.find((c) => c.name.toLowerCase().startsWith(t)) || null;
}

function suggest(text) {
  const t = text.trim().toLowerCase();
  const found = t ? CITIES.filter((c) => c.label.toLowerCase().startsWith(t)).slice(0, 15) : CITIES.slice(0, 15);
  $('city-list').innerHTML = found.map((c) => `<option value="${esc(c.label)}"></option>`).join('');
}

function useMyLocation() {
  const msg = $('start-msg');
  if (!navigator.geolocation) { msg.textContent = 'This browser cannot share a location. Search for your city instead.'; return; }
  msg.textContent = 'Finding you...';
  navigator.geolocation.getCurrentPosition((pos) => {
    const lat = +pos.coords.latitude.toFixed(3);
    const lon = +pos.coords.longitude.toFixed(3);
    // Name the spot after the nearest listed town.
    const gap = (c) => (c.lat - lat) ** 2 + ((c.lon - lon) * Math.cos(lat * Math.PI / 180)) ** 2;
    const near = CITIES.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    if (gap(near) > 4) { msg.textContent = 'You seem to be outside India. Search for a city instead.'; return; }
    msg.textContent = '';
    selectCity({ name: 'Near ' + near.name, state: near.state, lat, lon, label: 'Near ' + near.label });
  }, () => { msg.textContent = 'Location was not shared. Search for your city instead.'; }, { timeout: 10000 });
}

// ---------- chosen city ----------
function selectCity(city) {
  state.city = city;
  store.set('city', city);
  $('header-search').value = '';
  if (state.view === 'start') showView('home');
  loadCity();
}

async function loadCity(force) {
  const city = state.city;
  const id = ++state.request; // ignore replies for a city the user has already left
  $('home-city').textContent = city.label;
  $('status').textContent = 'Loading live data...';
  $('home-data').hidden = true;
  $('forecast-data').hidden = true;
  $('forecast-title').textContent = 'Forecast, ' + city.name;
  $('alerts').innerHTML = '';
  setWeatherBackground(null);
  renderFavs();

  const [w, a] = await Promise.allSettled([fetchForecast(city, force), fetchAir([city], force)]);
  if (id !== state.request) return;

  if (w.status === 'rejected') {
    $('status').textContent = 'Could not load the weather. Check your internet connection and press Refresh.';
    return;
  }
  const air = a.status === 'fulfilled' ? a.value[0] : null;
  renderHome(w.value, air);
  renderForecast(w.value);
  renderAlerts(w.value, air);
  $('status').textContent = 'Updated ' + new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function renderHome(data, air) {
  const c = data.current, d = data.daily;
  const [label, kind] = weather(c.weather_code);
  $('home-temp').textContent = round(c.temperature_2m) + '°';
  $('home-cond').textContent = label;
  $('home-feels').textContent = 'Feels like ' + round(c.apparent_temperature) + '°';
  $('home-icon').src = icon(c.weather_code);
  $('home-icon').hidden = kind === 'sun' && !c.is_day; // no sun icon at night
  $('home-stats').innerHTML = [
    ['Humidity', round(c.relative_humidity_2m) + ' %'],
    ['Wind', round(c.wind_speed_10m) + ' km/h'],
    ['Rain chance today', round(d.precipitation_probability_max[0]) + ' %'],
    ['Max UV today', round(d.uv_index_max[0])],
    ['Sunrise', d.sunrise[0].slice(11)],
    ['Sunset', d.sunset[0].slice(11)]
  ].map(([l, v]) => `<div><dt>${l}</dt><dd>${v}</dd></div>`).join('');

  $('home-aqi').innerHTML = air
    ? `<span class="dot" style="background:${DOT[air.cat]}"></span><strong>AQI ${air.aqi}</strong><span class="muted">${air.cat} (CPCB estimate, mainly ${air.main})</span>`
    : '<span class="muted">Air quality is not available right now.</span>';
  $('home-advice').textContent = air
    ? `${ADVICE[air.cat]} PM2.5 ${round(air.pm25)} µg/m³, PM10 ${round(air.pm10)} µg/m³ (24-hour averages).`
    : '';
  $('home-data').hidden = false;
  setWeatherBackground(kind === 'sun' && !c.is_day ? null : kind);
}

function renderForecast(data) {
  const d = data.daily;
  $('forecast-cards').innerHTML = d.time.map((date, i) => {
    const day = new Date(date + 'T12:00:00+05:30');
    return `<article class="day">
      <div><div class="dname">${i === 0 ? 'Today' : day.toLocaleDateString('en-IN', { weekday: 'long' })}</div>
      <div class="muted small">${day.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div></div>
      <img src="${icon(d.weather_code[i])}" alt="" width="44" height="44">
      <div class="dcond">${weather(d.weather_code[i])[0]}</div>
      <div class="temps"><span class="tmax">${round(d.temperature_2m_max[i])}°</span> <span class="muted">${round(d.temperature_2m_min[i])}°</span></div>
      <div class="bar"><div style="width:${d.precipitation_probability_max[i] || 0}%"></div></div>
      <div class="muted small">Rain chance ${round(d.precipitation_probability_max[i])} %</div>
      <div class="muted small">Wind up to ${round(d.wind_speed_10m_max[i])} km/h</div>
    </article>`;
  }).join('');
  $('forecast-data').hidden = false;
  state.hourly = data;
  drawChart();
}

// Next 24 hours. Only drawn while the page is visible, so Chart.js can size it.
function drawChart() {
  if (state.view !== 'forecast' || !state.hourly || !window.Chart) return;
  const h = state.hourly.hourly;
  const nowHour = state.hourly.current.time.slice(0, 13);
  const from = Math.max(0, h.time.findIndex((t) => t.slice(0, 13) === nowHour));
  if (state.chart) state.chart.destroy();
  state.chart = new Chart($('hour-chart'), {
    data: {
      labels: h.time.slice(from, from + 24).map((t) => t.slice(11)),
      datasets: [
        { type: 'line', label: 'Temperature (°C)', data: h.temperature_2m.slice(from, from + 24), borderColor: '#D9731A', backgroundColor: '#D9731A', tension: 0.3, yAxisID: 'y' },
        { type: 'bar', label: 'Rain chance (%)', data: h.precipitation_probability.slice(from, from + 24), backgroundColor: 'rgba(26,95,158,0.35)', yAxisID: 'rain' }
      ]
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        y: { title: { display: true, text: '°C' } },
        rain: { position: 'right', min: 0, max: 100, grid: { display: false }, title: { display: true, text: '%' } }
      }
    }
  });
}

// Simple rules run on the forecast. These are NOT official warnings.
function renderAlerts(data, air) {
  const d = data.daily, list = [];
  d.time.forEach((date, i) => {
    const day = i === 0 ? 'Today' : new Date(date + 'T12:00:00+05:30').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
    if (d.weather_code[i] >= 95) list.push([day + ': thunderstorms', 'Stay indoors during lightning and away from open fields and lone trees.']);
    if (d.temperature_2m_max[i] >= 40) list.push([day + ': very hot, ' + round(d.temperature_2m_max[i]) + ' °C', 'Drink water often and avoid midday sun.']);
    if (d.temperature_2m_min[i] <= 8) list.push([day + ': cold night, ' + round(d.temperature_2m_min[i]) + ' °C', 'Wear warm layers and look after children and older adults.']);
    if ([65, 67, 82].includes(d.weather_code[i])) list.push([day + ': heavy rain', 'Avoid flooded roads and low-lying places.']);
    if (d.wind_gusts_10m_max[i] >= 50) list.push([day + ': strong gusts', 'Secure loose items outdoors.']);
  });
  if (air && air.aqi > 200) list.unshift(['Now: ' + air.cat.toLowerCase() + ' air', ADVICE[air.cat]]);
  $('alerts').innerHTML = list.length
    ? list.map(([t, text]) => `<details><summary>${esc(t)}</summary><p class="muted">${text}</p></details>`).join('')
    : '<p class="muted">Nothing unusual in the seven-day forecast.</p>';
}

// ---------- favourites ----------
function renderFavs() {
  const saved = state.favs.some((f) => f.label === state.city.label);
  $('fav-btn').textContent = saved ? '★ Saved' : '☆ Save city';
  $('favs').innerHTML = state.favs.map((f, i) => `<button type="button" class="chip" data-fav="${i}">${esc(f.name)}</button>`).join('');
}

function toggleFav() {
  const i = state.favs.findIndex((f) => f.label === state.city.label);
  if (i >= 0) state.favs.splice(i, 1);
  else state.favs = [state.city, ...state.favs].slice(0, 8);
  store.set('favs', state.favs);
  renderFavs();
}

// ---------- map and cleaner air ----------
// All India shows the 40 biggest places; a state shows its 40 biggest.
async function loadList(force) {
  const region = $('region').value;
  // Skip neighbourhoods that are already covered by a bigger city.
  const areas = ['Najafgarh', 'Rohini', 'Narela', 'Pimpri', 'Dombivli', 'Shivaji Nagar'];
  const list = CITIES.filter((c) => (!region || c.state === region) && !areas.includes(c.name)).slice(0, 40);
  const id = ++state.listRequest;
  $('list-status').textContent = 'Loading live data for ' + list.length + ' places...';
  $('city-rows').innerHTML = '';
  $('better').innerHTML = '<p class="muted">Loading...</p>';
  if (state.markers) state.markers.clearLayers();

  let now, air;
  try {
    [now, air] = await Promise.all([fetchCurrent(list, force), fetchAir(list, force)]);
  } catch {
    if (id !== state.listRequest) return;
    $('list-status').textContent = 'Could not load live data. Wait a minute, then press Refresh.';
    $('better').innerHTML = '<p class="muted">Could not load live data.</p>';
    return;
  }
  if (id !== state.listRequest) return;

  const rows = list.map((c, i) => ({ ...c, now: now[i], air: air[i] }));
  const where = region || 'India';
  $('list-status').textContent = `${rows.length} biggest places in ${where}. Click a name to see its full report.`;

  $('city-rows').innerHTML = rows.map((r) =>
    `<tr><th scope="row"><button type="button" class="link" data-city="${esc(r.label)}">${esc(r.name)}</button></th>
      <td>${round(r.now.temperature_2m)} °C</td><td>${weather(r.now.weather_code)[0]}</td>
      <td>${round(r.now.relative_humidity_2m)} %</td><td>${round(r.now.wind_speed_10m)} km/h</td>
      <td>${r.air ? `<span class="cell-aqi"><span class="dot sm" style="background:${DOT[r.air.cat]}"></span><b>${r.air.aqi}</b><span class="muted">${r.air.cat}</span></span>` : '-'}</td></tr>`).join('');

  const ranked = rows.filter((r) => r.air).sort((x, y) => x.air.aqi - y.air.aqi);
  const card = (r) => `<article class="place">
      <div class="place-head"><h3>${esc(r.name)}</h3><b>${round(r.now.temperature_2m)} °C</b></div>
      <div class="muted small">${esc(r.state)}</div>
      <div class="place-aqi"><span class="dot" style="background:${DOT[r.air.cat]}"></span><b>${r.air.aqi}</b><span class="muted">${r.air.cat}</span></div>
      <button type="button" class="link" data-city="${esc(r.label)}">Full report</button>
    </article>`;
  $('cleaner-title').textContent = 'Cleanest air right now among the biggest places in ' + where;
  $('better').innerHTML = ranked.slice(0, 5).map(card).join('') || '<p class="muted">No air quality data.</p>';
  $('worse').innerHTML = ranked.slice(-5).reverse().map(card).join('');

  state.rows = rows;
  drawMarkers();
}

function drawMarkers() {
  if (state.view !== 'map' || !window.L) return;
  if (!state.map) {
    state.map = L.map('map').setView([22.5, 80], 5);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(state.map);
    state.markers = L.layerGroup().addTo(state.map);
  }
  state.map.invalidateSize();
  state.markers.clearLayers();
  if (!state.rows) return;
  state.rows.forEach((r) => {
    L.circleMarker([r.lat, r.lon], { radius: 9, color: '#fff', weight: 2, fillOpacity: 0.95, fillColor: r.air ? DOT[r.air.cat] : NO_DATA })
      .bindPopup(`<b>${esc(r.name)}</b><br>${round(r.now.temperature_2m)} °C<br>${r.air ? 'AQI ' + r.air.aqi + ' ' + r.air.cat : 'No AQI'}`)
      .addTo(state.markers);
  });
  state.map.fitBounds(state.rows.map((r) => [r.lat, r.lon]), { padding: [30, 30], maxZoom: 8 });
}

// ---------- compare ----------
async function compare(e) {
  e.preventDefault();
  const picks = [findCity($('cmp-a').value), findCity($('cmp-b').value)];
  if (!picks[0] || !picks[1]) { $('cmp-result').innerHTML = '<p class="muted">Pick both cities from the suggestions.</p>'; return; }
  $('cmp-result').innerHTML = '<p class="muted">Loading...</p>';
  try {
    const [now, air] = await Promise.all([fetchCurrent(picks), fetchAir(picks)]);
    $('cmp-result').innerHTML = picks.map((c, i) =>
      `<article class="place"><h3>${esc(c.label)}</h3>
        <div class="big-temp">${round(now[i].temperature_2m)}°</div>
        <div>${weather(now[i].weather_code)[0]}, humidity ${round(now[i].relative_humidity_2m)} %, wind ${round(now[i].wind_speed_10m)} km/h</div>
        <div class="place-aqi">${air[i] ? `<span class="dot" style="background:${DOT[air[i].cat]}"></span><b>${air[i].aqi}</b><span class="muted">${air[i].cat}</span>` : 'No AQI'}</div>
      </article>`).join('');
  } catch {
    $('cmp-result').innerHTML = '<p class="muted">Could not load. Try again in a minute.</p>';
  }
}

// ---------- animated background ----------
function addClouds(layer, count, dark) {
  for (let i = 0; i < count; i++) {
    const c = document.createElement('div');
    c.className = 'cloud' + (dark ? ' dark' : '');
    c.style.setProperty('--w', 160 + Math.random() * 220 + 'px');
    c.style.setProperty('--o', (dark ? 0.55 : 0.5) + Math.random() * 0.3);
    c.style.setProperty('--t', 55 + Math.random() * 60 + 's');
    c.style.top = (4 + Math.random() * 40) + '%';
    c.style.animationDelay = '-' + Math.random() * 90 + 's';
    layer.appendChild(c);
  }
}

function addRain(layer, count) {
  for (let i = 0; i < count; i++) {
    const d = document.createElement('i');
    d.className = 'drop';
    d.style.left = Math.random() * 105 + '%';
    d.style.height = 14 + Math.random() * 18 + 'px';
    d.style.animationDuration = 0.55 + Math.random() * 0.5 + 's';
    d.style.animationDelay = '-' + Math.random() * 2 + 's';
    d.style.opacity = 0.35 + Math.random() * 0.4;
    layer.appendChild(d);
  }
}

function setWeatherBackground(kind) {
  const layer = $('weather-bg');
  document.body.dataset.weather = kind || '';
  layer.innerHTML = '';
  if (kind === 'sun') {
    layer.innerHTML = '<div class="sun"><div class="sun-rays"></div><div class="sun-orb"></div></div>';
    addClouds(layer, 2, false);
  } else if (kind === 'cloud') {
    addClouds(layer, 8, false);
  } else if (kind === 'rain') {
    addClouds(layer, 5, true);
    addRain(layer, 90);
  } else if (kind === 'storm') {
    addClouds(layer, 6, true);
    addRain(layer, 130);
    const bolt = '<polygon points="38,0 8,84 28,84 14,160 54,62 32,62 48,0"/>';
    layer.insertAdjacentHTML('beforeend', `<div class="flash"></div><svg class="bolt b1" viewBox="0 0 60 160">${bolt}</svg><svg class="bolt b2" viewBox="0 0 60 160">${bolt}</svg>`);
  }
}

// ---------- views ----------
function showView(view) {
  state.view = view;
  document.querySelectorAll('.view').forEach((el) => { el.hidden = el.id !== 'view-' + view; });
  $('header-tools').hidden = view === 'start';
  $('toolbar').hidden = view === 'start';
  document.querySelectorAll('#main-nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  if (view === 'map' || view === 'cleaner') { if (!state.rows) loadList(); drawMarkers(); }
  if (view === 'forecast') drawChart();
  window.scrollTo(0, 0);
}

function refresh() {
  loadCity(true);
  if (state.view === 'map' || state.view === 'cleaner') loadList(true);
  else state.rows = null; // reload next time the map is opened
}

// ---------- start ----------
$('main-nav').innerHTML = VIEWS.map(([id, label]) => `<button type="button" data-view="${id}">${label}</button>`).join('');
$('region').innerHTML = '<option value="">All India</option>' +
  [...new Set(CITIES.map((c) => c.state))].sort().map((s) => `<option>${s}</option>`).join('');
$('legend').innerHTML = LEGEND.map(([range, name]) =>
  `<div class="legend-card"><div class="name"><span class="dot" style="background:${DOT[name]}"></span>${name}</div><div class="range">AQI ${range}</div></div>`).join('');
$('health-rows').innerHTML = LEGEND.map(([range, name, impact]) =>
  `<tr><td>${range}</td><th scope="row"><span class="cell-aqi"><span class="dot sm" style="background:${DOT[name]}"></span>${name}</span></th><td class="muted">${impact}</td></tr>`).join('');
$('tips').innerHTML = TIPS.map(([title, items]) =>
  `<article class="card pad tip"><h3>${title}</h3><ul class="muted">${items.map((i) => `<li>${i}</li>`).join('')}</ul></article>`).join('');
suggest('');

document.querySelectorAll('input[list="city-list"]').forEach((input) => input.addEventListener('input', () => suggest(input.value)));

function search(formId, inputId, msgId) {
  $(formId).addEventListener('submit', (e) => {
    e.preventDefault();
    const city = findCity($(inputId).value);
    if (city) { $(msgId).textContent = ''; selectCity(city); }
    else $(msgId).textContent = 'No place found with that name. Try a nearby bigger town.';
  });
}
search('start-form', 'start-search', 'start-msg');
search('header-form', 'header-search', 'status');

$('locate').addEventListener('click', useMyLocation);
$('fav-btn').addEventListener('click', toggleFav);
$('refresh').addEventListener('click', refresh);
$('region').addEventListener('change', () => { state.rows = null; loadList(); });
$('cmp-form').addEventListener('submit', compare);

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-view], [data-city], [data-fav]');
  if (!b) return;
  if (b.dataset.view) showView(b.dataset.view);
  else if (b.dataset.fav) selectCity(state.favs[b.dataset.fav]);
  else { const city = findCity(b.dataset.city); showView('home'); selectCity(city); }
});

// Refresh every 10 minutes while the tab is visible.
setInterval(() => { if (state.city && !document.hidden) loadCity(true); }, CACHE_MS);

const saved = store.get('city');
if (saved) selectCity(saved); else showView('start');
