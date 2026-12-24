'use strict';
// Same values as --ceiling in dashboard.css
const COLORS = { UNKNOWN: '#2b323c', DISARMED: '#17322a', ARMING: '#16235a', ARMED: '#0a1230', ALARM: '#6d0a18' };
const CAUSES = {
  REED: 'Object removed from its base',
  SHOCK: 'Impact detected on the base',
  LASER: 'Laser beam crossed',
  PIN: '3 wrong PINs on the keypad'
};
const TRIPPED = { REED: 'Removed', SHOCK: 'Hit', LASER: 'Crossed', PIN: 'Locked' };
const MAX_EVENTS = 100;
const SHORT_LIST = 8;
const CONFIRM_MS = 4000;

const $ = id => document.getElementById(id);

let state = 'UNKNOWN';     // Last state reported by the Arduino
let stateSince = 0;        // Pi clock
let link = null;           // Is the Arduino answering the Pi?
let locked = false;        // Keypad and remote locked after 3 wrong PINs?
let live = false;          // Is this page connected to the Pi?
let events = [];
let exitDelayS = 10;
let clockOffset = 0;       // Pi clock minus phone clock
let showAll = false;
let confirming = null;     // Timer of the "tap again" step
let sending = false;

function toast(text) {
  $('toast').textContent = text;
  $('toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.remove('show'), 3500);
}

function setText(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;   // Avoids repeated screen reader output
}

const shortClock = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const clock = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// The sensor behind the current alarm, taken from the newest ALARM event.
function alarmCause() {
  if (state !== 'ALARM') return null;
  return events.find(ev => ev.type === 'ALARM') || null;
}

function view() {
  if (!live) return { shown: 'UNKNOWN', title: 'No connection', detail: 'Trying to reach the Pi again.' };
  if (link === false) return { shown: 'UNKNOWN', title: 'Offline', detail: 'The Arduino stopped answering. Check its USB cable.' };
  switch (state) {
    case 'DISARMED': return { shown: state, title: 'Disarmed', detail: 'The sensors are off.' };
    case 'ARMING':   return { shown: state, title: 'Arming', detail: 'Leave the area.' };
    case 'ARMED':    return { shown: state, title: 'Armed', detail: 'Watching since ' + shortClock(stateSince) };
    case 'ALARM': {
      const cause = alarmCause();
      return { shown: state, title: 'Alarm', cause: cause && cause.value,
        detail: cause ? CAUSES[cause.value] + ' at ' + shortClock(cause.time) : 'A sensor was triggered.' };
    }
    default: return { shown: 'UNKNOWN', title: 'Waiting', detail: 'Waiting for the Arduino to answer.' };
  }
}

function render() {
  const v = view();
  document.body.dataset.state = v.shown;
  document.body.dataset.cause = v.cause || '';
  document.querySelector('meta[name="theme-color"]').content = COLORS[v.shown];
  document.title = v.shown === 'ALARM' ? 'ALARM: anti-theft alarm' : 'Anti-theft alarm';
  setText('state', v.title);
  setText('detail', v.detail);
  $('conn').classList.toggle('live', live);
  setText('conn', live ? 'Live' : 'Reconnecting');

  // The keypad works in every state, and can lock while a sensor's alarm is already sounding.
  const keypadLocked = v.shown !== 'UNKNOWN' && (locked || v.cause === 'PIN');
  document.body.classList.toggle('keypad-locked', keypadLocked);
  for (const sensor of Object.keys(CAUSES)) {
    const row = $('layer-' + sensor);
    const tripped = sensor === 'PIN' ? keypadLocked : v.cause === sensor;
    const idle = sensor === 'PIN' && v.shown !== 'UNKNOWN' ? 'Ready' : 'Off';
    row.className = tripped ? 'tripped' : v.shown === 'ARMED' ? 'on' : '';
    row.querySelector('b').textContent = tripped ? TRIPPED[sensor] : sensor !== 'PIN' && v.shown === 'ARMED' ? 'Watching' : idle;
  }

  $('locked').hidden = !locked || v.shown === 'UNKNOWN';
  $('unlock').hidden = v.shown !== 'DISARMED';   // Otherwise the main button unlocks them
  $('unlock').disabled = sending;

  const button = $('action');
  const labels = { DISARMED: 'Arm', ARMING: 'Cancel arming', ARMED: 'Disarm', ALARM: 'Stop alarm' };
  if (v.shown !== 'ARMED') stopConfirm();
  button.disabled = sending || !labels[v.shown];
  button.classList.toggle('confirm', !!confirming);
  button.textContent = confirming ? 'Tap again to disarm' : labels[v.shown] || 'Unavailable';
  renderCountdown();
}

function renderCountdown() {
  let text = '';
  if (live && link !== false && state === 'ARMING') {
    const left = Math.ceil(exitDelayS - (Date.now() + clockOffset - stateSince) / 1000);
    text = left > 0 ? 'Armed in ' + Math.min(left, exitDelayS) + ' s' : 'Checking the laser beam';
  }
  setText('count', text);
}

// These repeat what the next line says: "Disarmed from the dashboard", the sensor that caused the alarm, or "3 wrong PINs".
const REPEATED = ['REMOTE:ARM', 'REMOTE:DISARM', 'STATE:ALARM', 'ALARM:PIN'];

function renderEvents() {
  const shown = events.filter(ev => !REPEATED.includes(ev.raw));
  const list = $('events');
  list.replaceChildren();
  $('more').hidden = showAll || shown.length <= SHORT_LIST;
  if (!shown.length) {
    const li = document.createElement('li');
    li.className = 'day';
    li.textContent = 'Nothing yet. Arm the alarm to start.';
    list.append(li);
    return;
  }
  const today = new Date().toDateString();
  let lastDay = today;
  for (const ev of shown.slice(0, showAll ? MAX_EVENTS : SHORT_LIST)) {
    const day = new Date(ev.time).toDateString();
    if (day !== lastDay) {
      const heading = document.createElement('li');
      heading.className = 'day';
      heading.textContent = new Date(ev.time).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
      list.append(heading);
      lastDay = day;
    }
    const li = document.createElement('li');
    if (ev.level === 'warning' || ev.level === 'alarm') li.className = ev.level;
    const time = document.createElement('time');
    time.dateTime = new Date(ev.time).toISOString();
    time.textContent = clock(ev.time);
    const text = document.createElement('span');
    text.textContent = ev.text;
    li.append(time, text);
    list.append(li);
  }
}

function renderLatency(s) {
  $('latency').hidden = !s;
  if (!s) return;
  const sec = ms => (ms / 1000).toFixed(1);
  $('latency').textContent = 'The last one took ' + sec(s.lastMs) + ' s. Average ' + sec(s.avgMs) +
    ' s, fastest ' + sec(s.minMs) + ' s, slowest ' + sec(s.maxMs) + ' s, over ' + s.count + (s.count === 1 ? ' message.' : ' messages.');
}

function renderTelegram(status) {
  $('telegram').textContent = {
    ok: 'Connected.',
    failed: 'The last message did not arrive. Check the Pi’s internet connection.',
    off: 'Not connected. Alarms only show here.'
  }[status] || '';
  $('telegram').className = status === 'failed' ? 'problem' : '';
}

async function api(url, options) {
  const res = await fetch(url, options);
  if (res.status === 401) {
    location.replace('/alarm/login');
    throw new Error('Signed out.');
  }
  return res.json();
}

const post = (url, body) => api(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body)
});

async function loadSnapshot() {
  const data = await api('/api/state');
  state = data.state;
  stateSince = data.stateSince;
  link = data.link;
  locked = data.locked;
  events = data.events;
  exitDelayS = data.exitDelayS;
  clockOffset = data.now - Date.now();
  renderTelegram(data.telegram);
  renderLatency(data.latency);
  renderEvents();
}

async function sendCommand(command) {
  sending = true;
  render();
  try {
    const data = await post('/api/cmd', { command });
    if (!data.ok) throw new Error(data.error);
  } catch (e) {
    toast(e.message || 'The command did not reach the Pi.');
  }
  sending = false;
  render();
}

function stopConfirm() {
  clearTimeout(confirming);
  confirming = null;
}

$('action').addEventListener('click', () => {
  if (state === 'DISARMED') { sendCommand('ARM'); return; }
  // Turning protection off while armed needs a second tap. Stopping a siren does not.
  if (state === 'ARMED' && !confirming) {
    confirming = setTimeout(() => { confirming = null; render(); }, CONFIRM_MS);
    render();
    return;
  }
  stopConfirm();
  sendCommand('DISARM');
});

$('unlock').addEventListener('click', () => sendCommand('DISARM'));   // Already disarmed: only unlocks
$('more').addEventListener('click', () => { showAll = true; renderEvents(); });
$('logout').addEventListener('click', async () => {
  try {
    await post('/alarm/logout', {});
    location.replace('/alarm/login');
  } catch (e) {
    toast('Could not sign out. Try again.');
  }
});

// ---- Live connection ----
let socket = null;
let retry = null;

function connect() {
  clearTimeout(retry);
  const ws = socket = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/alarm');

  ws.onopen = async () => {
    try {
      await loadSnapshot();   // Catch up on anything missed while disconnected
      live = ws === socket;
      render();
    } catch (e) {
      ws.close();
    }
  };
  ws.onclose = () => {
    if (ws !== socket) return;
    live = false;
    render();
    retry = setTimeout(async () => {
      try { await loadSnapshot(); } catch (e) { /* Pi unreachable, or going to the sign-in page */ }
      connect();
    }, 2000);
  };
  ws.onmessage = msg => {
    let data;
    try { data = JSON.parse(msg.data); } catch (e) { return; }
    if (data.kind === 'event') {
      events.unshift(data.event);
      events.length = Math.min(events.length, MAX_EVENTS);
      state = data.state;
      stateSince = data.stateSince;
      link = data.link;
      locked = data.locked;
      clockOffset = data.now - Date.now();
      render();
      renderEvents();
      if (data.event.level === 'warning') toast(data.event.text);
    } else if (data.kind === 'latency') {
      renderLatency(data.latency);
      renderTelegram(data.telegram);
    } else if (data.kind === 'telegram') {
      renderTelegram(data.telegram);
    }
  };
}

// iOS freezes the page in the background and can leave a dead socket behind.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  const old = socket;
  socket = null;
  if (old) old.close();
  live = false;
  render();
  connect();
});

setInterval(renderCountdown, 250);
render();
renderEvents();
connect();
