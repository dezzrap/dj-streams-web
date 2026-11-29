// DJ Streams Stats: who's watching now, and what's been watched, from Plex's own records.
// Only the owner of the server sees this page (Plex only gives watch history to the owner anyway).
import * as plex from './plex.js';
import { S } from './plex.js';
import { h, clear, spinner, errorBox, initials } from './ui.js';

const container = o => (o && o.MediaContainer) || {};
const RANGES = [
  { id: '7', name: 'Last 7 days', days: 7 }, { id: '30', name: 'Last 30 days', days: 30 },
  { id: '90', name: 'Last 90 days', days: 90 }, { id: '365', name: 'Last year', days: 365 },
  { id: 'all', name: 'All time', days: 0 },
];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** True when the signed-in profile owns the server (only the owner gets Stats). */
export async function isOwner() {
  if (!S.server) return false;
  if (S.server.owned === undefined) {
    try {
      const mine = (await plex.servers(S.user.token)).find(s => s.id === S.server.id);
      S.server.owned = !!(mine && mine.owned);
      plex.save();
    } catch { return false; }
  }
  return !!S.server.owned;
}

// ---------------------------------------------------------------- Reading Plex

async function loadHistory(days) {
  const since = days ? Math.floor(Date.now() / 1000) - days * 86400 : 0;
  const out = [];
  for (let start = 0; start < 50000; start += 1000) {
    const q = `/status/sessions/history/all?sort=viewedAt:desc${since ? `&viewedAt%3E=${since}` : ''}&X-Plex-Container-Start=${start}&X-Plex-Container-Size=1000`;
    const mc = container(await plex.pms(q));
    const items = mc.Metadata || [];
    out.push(...items);
    if (items.length < 1000) break;
  }
  return out;
}

let names = null;
async function lookups() {
  if (names) return names;
  const [acc, dev] = await Promise.all([plex.pms('/accounts').catch(() => ({})), plex.pms('/devices').catch(() => ({}))]);
  const people = new Map(), devices = new Map();
  for (const a of container(acc).Account || []) people.set(String(a.id), { name: a.name || `Person ${a.id}`, thumb: a.thumb || '' });
  for (const d of container(dev).Device || []) devices.set(String(d.id), { name: d.name || '', platform: d.platform || '' });
  names = { people, devices };
  return names;
}
const personName = id => (names && names.people.get(String(id)) || { name: id === 1 || id === '1' ? 'You' : `Person ${id}` }).name;
function deviceName(id) {
  const d = names && names.devices.get(String(id));
  if (!d) return 'Unknown device';
  return d.name || d.platform || 'Unknown device';
}

// ---------------------------------------------------------------- Small pieces

const tip = (() => {
  let el;
  return {
    show(text, x, y) {
      if (!el) { el = h('div.tip'); document.body.append(el); }
      el.textContent = text;
      el.hidden = false;
      const r = el.getBoundingClientRect();
      el.style.left = Math.min(innerWidth - r.width - 8, Math.max(8, x - r.width / 2)) + 'px';
      el.style.top = Math.max(8, y - r.height - 12) + 'px';
    },
    hide() { if (el) el.hidden = true; },
  };
})();

/** A one-color bar chart (plays per day / hour / weekday), drawn in SVG with a hover tooltip per bar. */
function bars(data, { height = 180, width = 560, label, every = 1, title }) {
  // Drawn at about the size it shows, so the labels stay a normal size.
  const W = width, H = height, padB = 22, padT = 8, padL = 30;
  const max = Math.max(1, ...data.map(d => d.v));
  const step = (W - padL) / data.length;
  const bw = Math.max(3, Math.min(28, step - 2));
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title + ': ' + data.map(d => `${d.full || d.k} ${d.v}`).join(', '));
  const add = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); svg.append(e); return e; };
  // Gridlines: quiet, at the top value and half way.
  const nice = Math.max(1, Math.ceil(max));
  for (const f of [0.5, 1]) {
    const y = padT + (H - padB - padT) * (1 - f);
    add('line', { x1: padL, x2: W, y1: y, y2: y, class: 'grid' });
    const t = add('text', { x: padL - 6, y: y + 4, class: 'axis', 'text-anchor': 'end' });
    t.textContent = String(Math.round(nice * f));
  }
  add('line', { x1: padL, x2: W, y1: H - padB, y2: H - padB, class: 'base' });
  data.forEach((d, i) => {
    const x = padL + i * step + (step - bw) / 2;
    const bh = (H - padB - padT) * (d.v / nice);
    if (d.v > 0) {
      const r = Math.min(4, bw / 2, bh);
      const y = H - padB - bh;
      // Rounded top, square bottom on the baseline.
      add('path', { d: `M${x},${H - padB} V${y + r} Q${x},${y} ${x + r},${y} H${x + bw - r} Q${x + bw},${y} ${x + bw},${y + r} V${H - padB} Z`, class: 'bar' });
    }
    const hit = add('rect', { x: padL + i * step, y: padT, width: step, height: H - padB - padT, class: 'hit' });
    hit.addEventListener('mousemove', e => tip.show(`${d.full || d.k}: ${d.v} play${d.v === 1 ? '' : 's'}`, e.clientX, e.clientY));
    hit.addEventListener('mouseleave', () => tip.hide());
    hit.addEventListener('touchstart', e => { const t0 = e.touches[0]; tip.show(`${d.full || d.k}: ${d.v} play${d.v === 1 ? '' : 's'}`, t0.clientX, t0.clientY); }, { passive: true });
    if (i % every === 0) {
      const t = add('text', { x: padL + i * step + step / 2, y: H - 6, class: 'axis', 'text-anchor': 'middle' });
      t.textContent = d.k;
    }
  });
  return h('div.chart-wrap', {}, label ? h('h4.chart-title', { text: label }) : null, svg);
}

function tile(value, name, sub) {
  return h('div.stat', {}, h('b', { text: String(value) }), h('span', { text: name }), sub ? h('small', { text: sub }) : null);
}

/** A top-ten list: picture, name, a thin bar for the count. */
function topList(title, rows, { round = false, wide = false } = {}) {
  const max = Math.max(1, ...rows.map(r => r.v));
  return h('section.panel-box', {}, h('h3', { text: title }),
    rows.length ? h('ol.top', {}, rows.map((r, i) => {
      const bar = h('i');
      bar.style.width = (r.v / max * 100) + '%';
      const pic = r.img
        ? h('div.tp' + (round ? '.round' : '') + (wide ? '.wide' : ''), { bg: r.img })
        : h('div.tp.round.ph', { text: initials(r.name) });
      const inner = [h('span.rank', { text: String(i + 1) }), pic,
        h('div.tn', {}, h('b', { text: r.name }), r.sub ? h('small', { text: r.sub }) : null, h('div.tbar', {}, bar)),
        h('span.tv', { text: String(r.v) })];
      return h('li', {}, r.href ? h('a.trow', { href: r.href }, inner) : h('div.trow', {}, inner));
    })) : h('p.empty', {}, 'Nothing yet.'));
}

function count(list, keyFn) {
  const m = new Map();
  for (const it of list) {
    const k = keyFn(it);
    if (k === null || k === undefined) continue;
    const e = m.get(k) || { k, v: 0, last: it };
    e.v++;
    m.set(k, e);
  }
  return [...m.values()].sort((a, b) => b.v - a.v);
}

function ago(sec) {
  const d = Date.now() / 1000 - sec;
  if (d < 3600) return `${Math.max(1, Math.round(d / 60))} min ago`;
  if (d < 86400) return `${Math.round(d / 3600)} h ago`;
  if (d < 7 * 86400) return new Date(sec * 1000).toLocaleDateString([], { weekday: 'long' }) + ' ' + new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return new Date(sec * 1000).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

// ---------------------------------------------------------------- Now playing (live, refreshes itself)

function nowCard(m) {
  const tc = m.TranscodeSession;
  const md = (m.Media || [])[0] || {};
  const isEp = m.type === 'episode';
  const live = String(m.live) === '1';
  const title = isEp ? m.grandparentTitle : m.title;
  const sub = isEp ? `S${m.parentIndex ?? '?'} E${m.index ?? '?'} · ${m.title}` : (m.year ? String(m.year) : '');
  const pct = m.duration && m.viewOffset ? Math.min(100, m.viewOffset / m.duration * 100) : 0;
  const bar = h('i');
  bar.style.width = pct + '%';
  let how = 'Original file';
  if (tc) {
    const v = tc.videoDecision, a = tc.audioDecision;
    how = v === 'transcode' ? `Converting video${tc.transcodeHwEncoding || tc.transcodeHwFullPipeline ? ' (hardware)' : ''}` : v === 'copy' ? (a === 'transcode' ? 'Converting audio only' : 'Original video, repackaged') : 'Original file';
  }
  const r0 = String(md.videoResolution || '').toLowerCase();
  const res = !r0 ? '' : r0 === '4k' ? '4K' : /^\d+$/.test(r0) ? r0 + 'p' : r0 === 'sd' ? 'SD' : r0;
  const bw = m.Session && m.Session.bandwidth ? `${(m.Session.bandwidth / 1000).toFixed(1)} Mbps` : '';
  const state = m.Player && m.Player.state === 'paused' ? '❚❚ Paused' : m.Player && m.Player.state === 'buffering' ? '… Buffering' : '▶ Playing';
  return h('div.now', {},
    h('div.np', { bg: plex.art(isEp ? (m.grandparentThumb || m.thumb) : m.thumb, 200, 300) }),
    h('div.nt', {},
      h('div.nwho', {},
        h('span.av', { bg: m.User && m.User.thumb }, m.User && m.User.thumb ? '' : initials(m.User && m.User.title)),
        h('b', { text: (m.User && m.User.title) || 'Someone' }),
        h('span.state', { text: state })),
      h('div.ntitle', { text: title || '' }, live ? h('span.livebadge', {}, 'LIVE') : null),
      sub ? h('div.nsub', { text: sub }) : null,
      h('div.nmeta', { text: [m.Player && (m.Player.title || m.Player.product), m.Player && m.Player.platform, m.Player && (m.Player.local ? 'At home' : 'Away')].filter(Boolean).join(' · ') }),
      h('div.nmeta', { text: [how, res, bw].filter(Boolean).join(' · ') }),
      !live && pct ? h('div.nbar', {}, bar) : null));
}

async function drawNow(box) {
  try {
    const list = container(await plex.pms('/status/sessions')).Metadata || [];
    clear(box).append(
      h('div.sec-head', {}, h('h2', {}, 'Now playing'), h('span.count', { text: list.length ? `${list.length} stream${list.length > 1 ? 's' : ''}` : '' })),
      list.length ? h('div.nows', {}, list.map(nowCard)) : h('p.empty.left', {}, 'Nobody is watching right now.'));
  } catch (e) {
    clear(box).append(h('h2', {}, 'Now playing'), h('p.error', { text: e.message }));
  }
}

// ---------------------------------------------------------------- Server right now: CPU, memory and streaming data

// Checked for colorblind safety and contrast on the dark panel: royal blue (the logo's S), orange, green.
// Local (at home) green and remote (away) gold-yellow: checked as a pair on the same dark panel.
const C_CPU = '#2F5BFF', C_RAM = '#d95926', C_LOCAL = '#199e70', C_REMOTE = '#b58f00';
const BUCKET = 5;   // seconds per point (Plex samples CPU and memory every 5 s)

/** A line chart over time. One y-axis only; series share a unit. Hover shows the values at that moment. */
function lines(series, { width, height = 170, yMax, unit, fmt = v => v.toFixed(0), title }) {
  const W = width, H = height, padL = 40, padR = 12, padT = 10, padB = 22;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'chart');
  svg.setAttribute('role', 'img');
  const add = (tag, attrs, parent = svg) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent.append(e); return e; };
  const all = series.flatMap(s => s.points);
  if (!all.length) return svg;
  const t0 = Math.min(...all.map(p => p.t)), t1 = Math.max(...all.map(p => p.t));
  const top = yMax || Math.max(1, ...all.map(p => p.v)) * 1.15;
  const x = t => padL + (W - padL - padR) * (t1 === t0 ? 1 : (t - t0) / (t1 - t0));
  const y = v => padT + (H - padT - padB) * (1 - Math.min(v, top) / top);
  svg.setAttribute('aria-label', `${title}: ` + series.map(s => `${s.name} now ${fmt(s.points[s.points.length - 1]?.v || 0)}${unit}`).join(', '));
  for (const f of [0, 0.5, 1]) {
    const yy = y(top * f);
    add('line', { x1: padL, x2: W - padR, y1: yy, y2: yy, class: f === 0 ? 'base' : 'grid' });
    add('text', { x: padL - 6, y: yy + 4, class: 'axis', 'text-anchor': 'end' }).textContent = fmt(top * f) + unit;
  }
  // Time labels: how long ago.
  const span = t1 - t0;
  for (const f of [0, 0.5, 1]) {
    const t = t0 + span * f;
    const ago = Math.round((t1 - t) / 60);
    add('text', { x: x(t), y: H - 6, class: 'axis', 'text-anchor': f === 0 ? 'start' : f === 1 ? 'end' : 'middle' }).textContent = f === 1 ? 'now' : `${ago || '<1'} min ago`;
  }
  for (const s of series) {
    if (!s.points.length) continue;
    const d = s.points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
    if (s.fill) add('path', { d: `${d} L${x(s.points[s.points.length - 1].t)},${y(0)} L${x(s.points[0].t)},${y(0)} Z`, fill: s.color, opacity: 0.16 });
    add('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' });
    const last = s.points[s.points.length - 1];
    add('circle', { cx: x(last.t), cy: y(last.v), r: 4, fill: s.color, stroke: '#1b1c20', 'stroke-width': 2 });
  }
  // Crosshair + tooltip.
  const cross = add('line', { y1: padT, y2: H - padB, class: 'cross', visibility: 'hidden' });
  const hit = add('rect', { x: padL, y: padT, width: W - padL - padR, height: H - padT - padB, class: 'hit' });
  const near = (pts, t) => pts.reduce((b, p) => (Math.abs(p.t - t) < Math.abs(b.t - t) ? p : b), pts[0]);
  const move = (cx, cy) => {
    const r = svg.getBoundingClientRect();
    const t = t0 + ((cx - r.left) / r.width * W - padL) / (W - padL - padR) * span;
    const ref = near(series[0].points, t);
    cross.setAttribute('x1', x(ref.t)); cross.setAttribute('x2', x(ref.t)); cross.setAttribute('visibility', 'visible');
    const when = new Date(ref.t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    tip.show(`${when} · ` + series.map(s => `${s.name} ${fmt(near(s.points, ref.t).v)}${unit}`).join(' · '), cx, cy);
  };
  hit.addEventListener('mousemove', e => move(e.clientX, e.clientY));
  hit.addEventListener('touchmove', e => move(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  hit.addEventListener('touchstart', e => move(e.touches[0].clientX, e.touches[0].clientY), { passive: true });
  const off = () => { tip.hide(); cross.setAttribute('visibility', 'hidden'); };
  hit.addEventListener('mouseleave', off);
  hit.addEventListener('touchend', off);
  return svg;
}

function legend(items) {
  return h('div.legend', {}, items.map(([name, color, value]) => {
    let sw = null;
    if (color) { sw = h('i'); sw.style.background = color; }
    return h('span', {}, sw, h('span', { text: name }), value !== undefined ? h('b', { text: value }) : null);
  }));
}

async function serverBox(box, isCurrent, width) {
  const res = new Map(), net = new Map();   // time -> value
  let busy = false;
  const pull = async () => {
    if (busy) return;
    busy = true;
    try {
      const [r, b] = await Promise.all([plex.pms('/statistics/resources?timespan=6'), plex.pms('/statistics/bandwidth?timespan=6')]);
      for (const s of container(r).StatisticsResources || []) res.set(s.at, s);
      const nb = new Map();
      for (const s of container(b).StatisticsBandwidth || []) {
        const k = Math.floor(s.at / BUCKET) * BUCKET;
        const e = nb.get(k) || { home: 0, away: 0 };
        if (s.lan) e.home += s.bytes; else e.away += s.bytes;
        nb.set(k, e);
      }
      for (const [k, e] of nb) net.set(k, e);   // Plex resends the last couple of minutes; newest wins
      // Keep the last 15 minutes while the page is open.
      const cut = Date.now() / 1000 - 900;
      for (const m of [res, net]) for (const k of m.keys()) if (k < cut) m.delete(k);
    } catch (e) {
      clear(box).append(h('h2', {}, 'Server right now'), h('p.error', { text: e.message }));
      busy = false;
      return;
    }
    busy = false;
    draw();
  };
  const draw = () => {
    const rs = [...res.values()].sort((a, b) => a.at - b.at);
    if (!rs.length) { clear(box).append(h('h2', {}, 'Server right now'), h('p.empty.left', {}, 'Plex has no readings yet.')); return; }
    const cpu = rs.map(s => ({ t: s.at, v: s.hostCpuUtilization }));
    const ram = rs.map(s => ({ t: s.at, v: s.hostMemoryUtilization }));
    // Data: from the first CPU reading on, every 5 seconds, so both charts line up.
    const first = rs[0].at, lastT = rs[rs.length - 1].at;
    const mbps = [], home = [], away = [];
    for (let t = Math.floor(first / BUCKET) * BUCKET; t <= lastT; t += BUCKET) {
      const e = net.get(t) || { home: 0, away: 0 };
      home.push({ t, v: e.home * 8 / BUCKET / 1e6 });
      away.push({ t, v: e.away * 8 / BUCKET / 1e6 });
      mbps.push({ t, v: (e.home + e.away) * 8 / BUCKET / 1e6 });
    }
    // The newest few seconds of data are often still arriving: show the last full reading.
    const nowCpu = cpu[cpu.length - 1].v, nowRam = ram[ram.length - 1].v;
    const plexCpu = rs[rs.length - 1].processCpuUtilization;
    clear(box).append(
      h('div.sec-head', {}, h('h2', {}, 'Server right now'), h('span.count', {}, 'updates every 5 seconds')),
      h('div.two.tight', {},
        h('section.panel-box', {},
          h('h4.chart-title', {}, 'Processor & memory'),
          legend([['Processor (CPU)', C_CPU, `${nowCpu.toFixed(0)}%`], ['Memory (RAM)', C_RAM, `${nowRam.toFixed(0)}%`]]),
          h('div.chart-wrap', {}, lines([{ name: 'CPU', color: C_CPU, points: cpu }, { name: 'RAM', color: C_RAM, points: ram }],
            { width, yMax: 100, unit: '%', title: 'Processor and memory use' })),
          h('p.small.muted', { text: `Plex itself is using ${plexCpu.toFixed(0)}% of the processor.` })),
        h('section.panel-box', {},
          h('h4.chart-title', {}, 'Streaming data'),
          legend([['Total', null, `${avg(mbps).toFixed(1)} Mbps`],
            ['Local', C_LOCAL, `${avg(home).toFixed(1)} Mbps`],
            ['Remote', C_REMOTE, `${avg(away).toFixed(1)} Mbps`]]),
          h('div.chart-wrap', {}, lines([{ name: 'Local', color: C_LOCAL, points: home }, { name: 'Remote', color: C_REMOTE, points: away }],
            { width, unit: '', fmt: v => (v < 10 ? v.toFixed(1) : v.toFixed(0)), title: 'Streaming data in megabits per second' })),
          h('p.small.muted', { text: 'Megabits per second (Mbps). Local = people at home, Remote = people away from home.' }))));
  };
  const avg = pts => { const r = pts.slice(-4, -1); return r.length ? r.reduce((s, p) => s + p.v, 0) / r.length : 0; };
  clear(box).append(h('h2', {}, 'Server right now'), spinner());
  await pull();
  const timer = setInterval(() => {
    if (!isCurrent() || !box.isConnected) return clearInterval(timer);
    if (!document.hidden) pull();
  }, 5000);
}

// ---------------------------------------------------------------- The page

export async function page(root, isCurrent, q) {
  const range = RANGES.find(r => r.id === (q.get('range') || plex.prefs().statsRange || '30')) || RANGES[1];
  const who = q.get('who') || '';
  clear(root).append(h('div.wrap.stats', {}, h('h1.page-title', {}, 'DJ Streams Stats'), spinner()));
  if (!(await isOwner())) {
    if (isCurrent()) clear(root).append(h('div.wrap', {}, h('p.empty', {}, 'Stats are only for the owner of the server.')));
    return;
  }
  let all;
  try {
    [all] = await Promise.all([loadHistory(range.days), lookups()]);
  } catch (e) {
    if (isCurrent()) clear(root).append(errorBox(e, () => page(root, isCurrent, q)));
    return;
  }
  if (!isCurrent()) return;

  const people = count(all, it => String(it.accountID));
  const plays = who ? all.filter(it => String(it.accountID) === who) : all;

  // Filters, in one row above everything.
  const go = (r, w) => { location.hash = `#/stats?range=${r}${w ? `&who=${encodeURIComponent(w)}` : ''}`; };
  const rangeSel = h('select.pick', { 'aria-label': 'Time range', on: { change: () => { plex.prefs().statsRange = rangeSel.value; plex.save(); go(rangeSel.value, who); } } },
    RANGES.map(r => h('option', { value: r.id, text: r.name, selected: r.id === range.id })));
  const whoSel = h('select.pick', { 'aria-label': 'Person', on: { change: () => go(range.id, whoSel.value) } },
    h('option', { value: '', text: 'Everyone' }),
    people.map(p => h('option', { value: p.k, text: personName(p.k), selected: p.k === who })));

  const nowBox = h('section.nowbox');
  const serverEl = h('section.serverbox');
  const body = h('div');
  clear(root).append(h('div.wrap.stats', {},
    h('div.lib-head', {}, h('h1.page-title', {}, 'DJ Streams Stats'), h('span.grow'), whoSel, rangeSel),
    nowBox, serverEl, body));
  drawNow(nowBox);
  {
    const fw = Math.max(320, (body.clientWidth || innerWidth) - 36);
    serverBox(serverEl, isCurrent, innerWidth > 860 ? Math.max(320, (fw - 14) / 2) : fw);
  }
  const timer = setInterval(() => { if (!isCurrent() || !nowBox.isConnected) return clearInterval(timer); drawNow(nowBox); }, 10000);

  // ---- Numbers
  const movies = plays.filter(p => p.type === 'movie');
  const eps = plays.filter(p => p.type === 'episode');
  const showsCount = new Set(eps.map(e => e.grandparentKey)).size;
  const byDay = count(plays, p => new Date(p.viewedAt * 1000).toDateString());
  const best = byDay[0];
  body.append(h('div.stats-tiles', {},
    tile(plays.length.toLocaleString(), 'Plays', range.name),
    tile(who ? personName(who) : people.length, who ? 'Person' : 'People watching', who ? '' : 'with at least one play'),
    tile(new Set(movies.map(m => m.ratingKey)).size.toLocaleString(), 'Movies watched'),
    tile(eps.length.toLocaleString(), 'Episodes watched', `${showsCount} show${showsCount === 1 ? '' : 's'}`),
    tile(best ? best.v : 0, 'Busiest day', best ? new Date(best.k).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) : '')));

  if (!plays.length) { body.append(h('p.empty', {}, 'No plays in this time range.')); return; }

  // ---- Charts
  const spanDays = range.days || Math.max(1, Math.ceil((Date.now() / 1000 - Math.min(...plays.map(p => p.viewedAt))) / 86400));
  let perDay;
  if (spanDays <= 120) {
    const m = new Map(byDay.map(d => [d.k, d.v]));
    perDay = [];
    for (let i = spanDays - 1; i >= 0; i--) {
      const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
      perDay.push({ k: spanDays <= 14 ? DAYS[d.getDay()] : `${d.getMonth() + 1}/${d.getDate()}`, full: d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }), v: m.get(d.toDateString()) || 0 });
    }
  } else {
    // Longer ranges: by month.
    const m = new Map(count(plays, p => { const d = new Date(p.viewedAt * 1000); return `${d.getFullYear()}-${d.getMonth()}`; }).map(x => [x.k, x.v]));
    perDay = [];
    const first = new Date(Math.min(...plays.map(p => p.viewedAt)) * 1000);
    const d = new Date(first.getFullYear(), first.getMonth(), 1);
    const end = new Date();
    while (d <= end) {
      perDay.push({ k: d.toLocaleDateString([], { month: 'short' }), full: d.toLocaleDateString([], { month: 'long', year: 'numeric' }), v: m.get(`${d.getFullYear()}-${d.getMonth()}`) || 0 });
      d.setMonth(d.getMonth() + 1);
    }
  }
  const hours = Array.from({ length: 24 }, (_, i) => ({ k: i === 0 ? '12a' : i === 12 ? '12p' : i < 12 ? `${i}a` : `${i - 12}p`, full: new Date(2000, 0, 1, i).toLocaleTimeString([], { hour: 'numeric' }), v: 0 }));
  const week = DAYS.map(k => ({ k, v: 0 }));
  for (const p of plays) { const d = new Date(p.viewedAt * 1000); hours[d.getHours()].v++; week[d.getDay()].v++; }
  // Chart sizes from the real page width, so labels stay readable on phones and big screens alike.
  const fullW = Math.max(320, (body.clientWidth || innerWidth) - 36);
  const halfW = innerWidth > 860 ? Math.max(320, (fullW - 14) / 2) : fullW;
  body.append(
    h('section.panel-box', {}, bars(perDay, { height: 220, width: fullW, label: spanDays <= 120 ? 'Plays per day' : 'Plays per month', title: 'Plays over time', every: Math.ceil(perDay.length / Math.max(4, Math.floor(fullW / 60))) })),
    h('div.two', {},
      h('section.panel-box', {}, bars(hours, { width: halfW, label: 'Time of day', title: 'Plays by hour', every: halfW < 480 ? 4 : 2 })),
      h('section.panel-box', {}, bars(week, { width: halfW, label: 'Day of the week', title: 'Plays by weekday' }))));

  // ---- Top lists
  const topMovies = count(movies, m => m.ratingKey).slice(0, 10).map(x => ({
    name: x.last.title, sub: x.last.originallyAvailableAt ? x.last.originallyAvailableAt.slice(0, 4) : '', v: x.v,
    img: plex.art(x.last.thumb, 90, 135), href: `#/item/${x.last.ratingKey}`,
  }));
  const topShows = count(eps, e => e.grandparentKey).slice(0, 10).map(x => ({
    name: x.last.grandparentTitle, sub: `${x.v} episode${x.v === 1 ? '' : 's'}`, v: x.v,
    img: plex.art(x.last.grandparentThumb, 90, 135), href: `#/item/${String(x.last.grandparentKey).split('/').pop()}`,
  }));
  const topPeople = (who ? [] : people.slice(0, 10)).map(x => {
    const p = names.people.get(x.k) || {};
    return { name: personName(x.k), v: x.v, img: p.thumb || '', sub: `last: ${ago(x.last.viewedAt)}`, href: `#/stats?range=${range.id}&who=${encodeURIComponent(x.k)}` };
  });
  const topDevices = count(plays, p => deviceName(p.deviceID)).slice(0, 10).map(x => ({ name: x.k, v: x.v, sub: names.devices.get(String(x.last.deviceID))?.platform || '' }));
  body.append(h('div.two', {}, topList('Top movies', topMovies), topList('Top shows', topShows)));
  body.append(h('div.two', {}, who ? null : topList('Top people', topPeople, { round: true }), topList('Top devices', topDevices)));

  // ---- Recent plays
  const recent = h('ol.recent');
  let shown = 0;
  const more = h('button.btn.ghost', { on: { click: () => addRecent(50) } }, 'Show more');
  const addRecent = n => {
    for (const p of plays.slice(shown, shown + n)) {
      const isEp = p.type === 'episode';
      recent.append(h('li', {}, h('a.rrow', { href: `#/item/${p.ratingKey}` },
        h('div.tp' + (isEp ? '.wide' : ''), { bg: plex.art(isEp ? p.thumb : p.thumb, isEp ? 160 : 90, isEp ? 90 : 135) }),
        h('div.tn', {},
          h('b', { text: isEp ? p.grandparentTitle : p.title }),
          h('small', { text: isEp ? `S${p.parentIndex} E${p.index} · ${p.title}` : (p.originallyAvailableAt || '').slice(0, 4) })),
        h('div.rwho', {}, h('b', { text: personName(p.accountID) }), h('small', { text: deviceName(p.deviceID) })),
        h('div.rwhen', { text: ago(p.viewedAt) }))));
    }
    shown = Math.min(plays.length, shown + n);
    more.hidden = shown >= plays.length;
  };
  addRecent(25);
  body.append(h('section.panel-box', {}, h('h3', {}, 'Recent plays'), recent, h('div.center-row', {}, more)));

  // ---- Libraries
  const libBox = h('section.panel-box', {}, h('h3', {}, 'Libraries'), spinner());
  body.append(libBox);
  try {
    const secs = await plex.sections();
    const rows = await Promise.all(secs.map(async s => {
      const n = async type => (await plex.page(`/library/sections/${s.key}/all?type=${type}`, 0, 0)).total;
      if (s.type === 'show') {
        const [shows, epsN] = await Promise.all([n(2), n(4)]);
        return { s, text: `${shows.toLocaleString()} shows · ${epsN.toLocaleString()} episodes`, v: epsN };
      }
      return { s, text: `${(await n(1)).toLocaleString()} movies`, v: 0 };
    }));
    if (!isCurrent()) return;
    clear(libBox).append(h('h3', {}, 'Libraries'), h('div.libstats', {}, rows.map(r => h('a.libstat', { href: `#/library/${r.s.key}` },
      h('span.ic', { text: r.s.type === 'show' ? '📺' : '🎬' }), h('b', { text: r.s.title }), h('small', { text: r.text })))));
  } catch (e) { clear(libBox).append(h('h3', {}, 'Libraries'), h('p.error', { text: e.message })); }
}
