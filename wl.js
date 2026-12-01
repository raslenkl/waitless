/* WaitLess pilot: shared live status for Café Demo.
   The status lives on a free public relay (ntfy.sh). Staff page writes, every phone reads live. */
const WL = {
  CHANNEL: 'wl-f9b5513975de130e',
  RELAY: 'https://ntfy.sh/',
  DEFAULT: 'available',
  STATUS: {
    available: { label: 'Available', color: '#6AC99C', soft: '#E3F5EC', hint: 'Seats free right now' },
    limited:   { label: 'Limited',   color: '#F4C968', soft: '#FDF3DA', hint: 'Only a few seats left' },
    full:      { label: 'Full',      color: '#F16D68', soft: '#FDE4E3', hint: 'No seats right now' },
  },
};

WL.logo = function (color, size) {
  const [w, h] = window.LOGO_VB, [dx, dy, r] = window.LOGO_DOT;
  return `<svg viewBox="0 0 ${w} ${h}" width="${size}" height="${(size * h / w).toFixed(1)}" aria-hidden="true" style="display:block;overflow:visible"><path d="${window.LOGO_D}" fill="${color}" fill-rule="evenodd"/><circle cx="${dx}" cy="${dy}" r="${r}" fill="${color}"/></svg>`;
};

WL.ago = function (t) {
  if (!t) return 'not updated yet today';
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.floor(m / 60);
  return h + ' h ago';
};

WL.clock = function (t) {
  return t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '--:--';
};

function wlParse(msg) {
  try {
    const d = JSON.parse(msg.message);
    if (d && WL.STATUS[d.s]) return { s: d.s, t: msg.time * 1000, id: msg.id };
  } catch (e) {}
  return null;
}

/* Every status set in the last 12 hours, oldest first. */
WL.fetchAll = async function () {
  const r = await fetch(`${WL.RELAY}${WL.CHANNEL}/json?poll=1&since=all&_=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('relay ' + r.status);
  const out = [];
  for (const line of (await r.text()).split('\n')) {
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch (e) { continue; }
    if (m.event !== 'message') continue;
    const p = wlParse(m);
    if (p) out.push(p);
  }
  return out.sort((a, b) => a.t - b.t);
};

/* Latest status, or null if nothing was set in the last 12 hours. */
WL.fetchLatest = async function () {
  const all = await WL.fetchAll();
  return all.length ? all[all.length - 1] : null;
};

WL.publish = async function (s) {
  const r = await fetch(`${WL.RELAY}${WL.CHANNEL}`, { method: 'POST', body: JSON.stringify({ s }) });
  if (!r.ok) throw new Error('relay ' + r.status);
  const m = await r.json();
  return { s, t: (m.time || Date.now() / 1000) * 1000, id: m.id };
};

/* Live updates: server-sent events, with a slow poll as backup and a refresh when the phone wakes. */
WL.watch = function (onStatus, onConn) {
  let es = null, last = null, pollTimer = null;
  const emit = (p) => {
    if (!p) return;
    if (last && p.t < last.t) return;
    if (last && p.id === last.id) return;
    last = p; onStatus(p);
  };
  const refresh = () => WL.fetchLatest().then((p) => { if (p) emit(p); else if (!last) onStatus(null); }).catch(() => { if (!last) onStatus(null); });
  const connect = () => {
    if (es) es.close();
    try {
      es = new EventSource(`${WL.RELAY}${WL.CHANNEL}/sse`);
      es.onopen = () => onConn && onConn(true);
      es.onerror = () => onConn && onConn(es.readyState === 1);
      es.onmessage = (e) => {
        try { const m = JSON.parse(e.data); if (m.event === 'message') emit(wlParse(m)); } catch (err) {}
      };
    } catch (err) { onConn && onConn(false); }
  };
  refresh(); connect();
  pollTimer = setInterval(() => { if (!es || es.readyState !== 1) refresh(); }, 15000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { refresh(); if (!es || es.readyState === 2) connect(); }
  });
  return { push: emit, refresh };
};
