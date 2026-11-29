// Small helpers for building the page safely (Plex's text always goes in as text, never as HTML).
import * as plex from './plex.js';

export function h(tag, props, ...kids) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'bg') { if (v) el.style.backgroundImage = `url("${String(v).replace(/"/g, '%22')}")`; }
    else if (k === 'text') el.textContent = v;
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === undefined || kid === null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function clear(el) { while (el.firstChild) el.firstChild.remove(); return el; }
export const spinner = () => h('div.spin', { role: 'status', 'aria-label': 'Loading' });

let toastTimer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

export function errorBox(e, retry) {
  return h('div.center', {}, h('div', {},
    h('p.error', { text: (e && e.message) || 'Something went wrong.' }),
    retry ? h('button.btn', { on: { click: retry } }, 'Try again') : null));
}

// ---- Words about time

export function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000)), hh = Math.floor(s / 3600), mm = Math.floor(s / 60) % 60, ss = s % 60;
  return (hh ? hh + ':' + String(mm).padStart(2, '0') : mm) + ':' + String(ss).padStart(2, '0');
}
export function runtime(ms) {
  const m = Math.round((ms || 0) / 60000);
  if (!m) return '';
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + 'm' : ''}`.trim() : `${m}m`;
}
export function left(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m left` : `${m}m left`;
}

// ---- Cards

/** Where clicking a thing goes. */
export function link(m) {
  return `#/item/${m.ratingKey}`;
}

export function subtitleFor(m) {
  if (m.type === 'episode') return `${m.grandparentTitle || ''} · S${m.parentIndex ?? '?'} E${m.index ?? '?'}`;
  if (m.type === 'season') return m.parentTitle || '';
  if (m.type === 'show') return [m.year, m.childCount ? `${m.childCount} season${m.childCount > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
  return m.year ? String(m.year) : '';
}

export function card(m, { wide = false } = {}) {
  const isEp = m.type === 'episode';
  const pic = wide
    ? plex.art(isEp ? (m.thumb || m.grandparentArt || m.art) : (m.art || m.thumb), 480, 270)
    : plex.art(isEp ? (m.grandparentThumb || m.parentThumb || m.thumb) : (m.thumb || m.parentThumb), 300, 450);
  const title = isEp && !wide ? m.grandparentTitle : m.title;
  const p = h('div.pic', { bg: pic }, pic ? null : h('div.ph', { text: title || '' }));
  if (m.viewOffset && m.duration) p.append(h('div.bar', {}, h('i')));
  const bar = p.querySelector('.bar i');
  if (bar) bar.style.width = Math.min(100, (m.viewOffset / m.duration) * 100) + '%';
  if (m.type === 'show' || m.type === 'season') {
    const un = (m.leafCount || 0) - (m.viewedLeafCount || 0);
    if (un > 0) p.append(h('span.badge', { text: String(un), title: `${un} unwatched` }));
    else if (m.leafCount) p.append(h('span.badge.tick', { title: 'Watched' }));
  } else if (m.viewCount && !m.viewOffset) {
    p.append(h('span.badge.tick', { title: 'Watched' }));
  }
  const res = m.Media && m.Media[0] && m.Media[0].videoResolution;
  if (res && String(res).toLowerCase() === '4k') p.append(h('span.badge.q', { text: '4K' }));
  return h('a.card' + (wide ? '.wide' : ''), { href: link(m), title: title || '' },
    p,
    h('div.t', { text: (wide && isEp ? m.grandparentTitle : title) || '' }),
    h('div.s', { text: wide && isEp ? `S${m.parentIndex} E${m.index} · ${m.title}` : (isEp ? `S${m.parentIndex} E${m.index}` : subtitleFor(m)) }));
}

export function shelf(title, list, opts = {}) {
  const track = h('div.track', {}, list.map(m => card(m, opts)));
  const step = dir => track.scrollBy({ left: dir * track.clientWidth * 0.85, behavior: 'smooth' });
  return h('section.shelf', {},
    h('h3', { text: title }),
    h('div.shelf-in', {},
      h('button.arrow.l', { 'aria-label': 'Scroll left', on: { click: () => step(-1) } }, '‹'),
      track,
      h('button.arrow.r', { 'aria-label': 'Scroll right', on: { click: () => step(1) } }, '›')));
}

export function initials(name) {
  return (name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
}
