// DJ Streams for the web: pages and the address bar ("#/home", "#/item/123"...).
import * as plex from './plex.js';
import { S } from './plex.js';
import { h, clear, spinner, toast, errorBox, card, shelf, initials, runtime, left, clock } from './ui.js';
import { play, closePlayer } from './player.js';
import * as live from './live.js';
import * as stats from './stats.js';

const page = document.getElementById('page');
const top = document.getElementById('top');
const nav = document.getElementById('nav');
let libs = [];      // the libraries shown (the ones this profile didn't hide)
let allLibs = [];   // every library this profile can see in Plex
let routeId = 0;

// ---------------------------------------------------------------- Address bar

function parse() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  return { parts: path.split('/').filter(Boolean).map(decodeURIComponent), q: new URLSearchParams(query) };
}
export function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }

window.addEventListener('hashchange', route);
window.addEventListener('scroll', () => top.classList.toggle('solid', scrollY > 30), { passive: true });

async function route() {
  const id = ++routeId;
  const { parts, q } = parse();
  const [where = 'home', a, b] = parts;
  closeMenus();
  if (where !== 'play') closePlayer();
  if (!(where === 'live' && a)) live.closeLive();

  // Nothing at all without a Plex sign-in.
  if (!S.account) return signIn();
  if (!S.user) return profiles();
  if (!S.server || !S.server.url) return chooseServer();

  top.hidden = false;
  drawMe();
  if (!allLibs.length) { setPage(h('div.wrap', {}, spinner())); await loadLibs(); }
  if (id !== routeId) return;
  // The first time on this browser, each profile picks which libraries to show (all ticked to start).
  if (where === 'libraries' || (allLibs.length > 1 && !choice().chosen)) return libraryPicker(!choice().chosen);
  markNav(where === 'library' ? 'lib-' + a : where);
  if (where !== 'play') { scrollTo(0, 0); }

  switch (where) {
    case 'home': return home(id);
    case 'library': return library(id, a, q);
    case 'search': return search(id, q.get('q') || '');
    case 'stats': return stats.page(page, () => id === routeId, q);
    case 'live': return a
      ? live.watch(a, () => (history.length > 1 ? history.back() : go('#/live')))
      : live.guide(page, () => id === routeId);
    case 'item': return item(id, a, b);
    case 'actor': return actor(id, a, q.get('name') || '');
    case 'play': return play(a, { from: q.get('from') || 'resume', back: () => history.length > 1 ? history.back() : go(`#/item/${a}`) });
    case 'profiles': S.user = null; plex.save(); return profiles();
    case 'servers': return chooseServer(true);
    default: return go('#/home');
  }
}

function setPage(...kids) { clear(page).append(...kids); }

// ---------------------------------------------------------------- Top bar and menus

/** This profile's library choice on this browser: {chosen, hidden: [section keys]}. */
function choice() {
  const pr = plex.prefs();
  const k = `${S.server ? S.server.id : ''}:${S.user ? S.user.uuid : ''}`;
  if (!pr.libraries) pr.libraries = {};
  if (!pr.libraries[k]) pr.libraries[k] = { chosen: false, hidden: [] };
  return pr.libraries[k];
}
/** True when a thing comes from a library this profile chose to hide. */
function hiddenItem(m) {
  const id = m && (m.librarySectionID ?? m.librarySectionKey);
  return id !== undefined && choice().hidden.includes(String(id).split('/').pop());
}

async function loadLibs() {
  try {
    allLibs = await plex.sections();
  } catch (e) {
    allLibs = [];
  }
  const hidden = choice().hidden;
  libs = allLibs.filter(l => !hidden.includes(String(l.key)));
  const homeLink = h('a', { href: '#/home', 'data-k': 'home' }, 'Home');
  clear(nav).append(homeLink, ...libs.map(l => h('a', { href: `#/library/${l.key}`, 'data-k': 'lib-' + l.key, text: l.title })));
  // Live TV appears when this profile can use the antenna in Plex; Stats only for the server's owner.
  live.hasLiveTv().then(ok => {
    if (!ok || !homeLink.isConnected) return;
    homeLink.after(h('a', { href: '#/live', 'data-k': 'live' }, 'Live TV'));
    const [where] = parse().parts;
    if (where === 'live') markNav('live');
  });
  stats.isOwner().then(ok => {
    if (!ok || !homeLink.isConnected) return;
    (nav.querySelector('[data-k="live"]') || homeLink).after(h('a', { href: '#/stats', 'data-k': 'stats' }, 'Stats'));
    const [where] = parse().parts;
    if (where === 'stats') markNav('stats');
  });
}
function markNav(k) {
  for (const a of nav.querySelectorAll('a')) a.classList.toggle('on', a.dataset.k === k);
}

const menuBtn = document.getElementById('menuBtn'), shade = document.getElementById('menuShade');
const meBtn = document.getElementById('meBtn'), meMenu = document.getElementById('meMenu');
menuBtn.addEventListener('click', () => { nav.classList.add('open'); shade.hidden = false; });
shade.addEventListener('click', closeMenus);
nav.addEventListener('click', closeMenus);
meBtn.addEventListener('click', e => { e.stopPropagation(); meMenu.hidden ? openMe() : closeMenus(); });
document.addEventListener('click', e => { if (!meMenu.hidden && !meMenu.contains(e.target)) closeMenus(); });
function closeMenus() { nav.classList.remove('open'); shade.hidden = true; meMenu.hidden = true; }

function drawMe() {
  meBtn.style.backgroundImage = S.user && S.user.thumb ? `url("${String(S.user.thumb).replace(/"/g, '%22')}")` : '';
  meBtn.textContent = S.user && S.user.thumb ? '' : initials(S.user && S.user.title);
  meBtn.title = S.user ? S.user.title : '';
}
function openMe() {
  clear(meMenu).append(
    h('div.who', {}, h('b', { text: S.user ? S.user.title : '' }), `Watching on ${S.server ? S.server.name : ''}`),
    S.homeCount > 1 ? h('button', { on: { click: () => go('#/profiles') } }, 'Switch profile') : null,
    allLibs.length > 1 ? h('button', { on: { click: () => go('#/libraries') } }, 'Choose libraries') : null,
    S.server && S.server.owned ? h('button', { on: { click: () => go('#/stats') } }, 'DJ Streams Stats') : null,
    S.serverCount > 1 ? h('button', { on: { click: () => go('#/servers') } }, 'Choose server') : null,
    h('button', { on: { click: () => { plex.signOut(); libs = []; allLibs = []; top.hidden = true; go('#/home'); } } }, 'Sign out'));
  meMenu.hidden = false;
}

// ---------------------------------------------------------------- Which libraries to show

function libraryPicker(first) {
  const c = choice();
  markNav('');
  const boxes = allLibs.map(l => {
    const box = h('input', { type: 'checkbox', checked: !c.hidden.includes(String(l.key)) });
    box.dataset.k = String(l.key);
    return h('label.libpick', {}, box,
      h('span.ic', { text: l.type === 'show' ? '📺' : '🎬' }),
      h('span.nm', { text: l.title }));
  });
  const msg = h('p.small.error');
  const all = on => { for (const b of page.querySelectorAll('.libpick input')) b.checked = on; };
  const done = () => {
    const off = [...page.querySelectorAll('.libpick input')].filter(b => !b.checked).map(b => b.dataset.k);
    if (off.length === allLibs.length) { msg.textContent = 'Tick at least one library.'; return; }
    c.hidden = off;
    c.chosen = true;
    plex.save();
    libs = [];
    allLibs = [];
    go('#/home');
  };
  setPage(h('div.wrap', {}, h('div.signin.libs', {},
    h('h1.page-title', {}, first ? 'Which libraries do you want to see?' : 'Choose libraries'),
    h('p', {}, 'Untick any you want to hide. You can change this any time from your picture at the top right.'),
    h('div.row-btns', {},
      h('button.btn.ghost', { on: { click: () => all(true) } }, 'Tick all'),
      h('button.btn.ghost', { on: { click: () => all(false) } }, 'Untick all')),
    h('div.libgrid', {}, boxes),
    msg,
    h('div.row-btns', {},
      h('button.btn.main', { on: { click: done } }, first ? 'Continue' : 'Save'),
      first ? null : h('button.btn', { on: { click: () => history.back() } }, 'Cancel')),
    h('p.small.muted', {}, `This only hides libraries for ${S.user ? S.user.title : 'this profile'} in this browser. It doesn't change who you share with in Plex.`))));
}

// ---------------------------------------------------------------- Sign-in (Plex's own page, or a code at plex.tv/link)

let pinTimer = null;
async function signIn() {
  top.hidden = true;
  clearInterval(pinTimer);
  const id = routeId;
  setPage(h('div.center', {}, spinner()));
  let link, strong, popup = null;
  try {
    [link, strong] = await Promise.all([plex.newPin(false), plex.newPin(true)]);
  } catch (e) {
    return setPage(errorBox(e, signIn));
  }
  if (id !== routeId) return;
  const status = h('p.small.muted', { text: 'Waiting for you to sign in…' });
  setPage(h('div.center', {}, h('div.signin', {},
    h('img.wordmark', { src: 'img/wordmark.png', alt: 'DJ Streams' }),
    h('p', {}, 'Sign in with your Plex account to watch.'),
    h('button.btn.main', { on: { click: () => { popup = window.open(plex.authPage(strong.code), 'plexauth', 'width=520,height=720'); } } }, 'Sign in with Plex'),
    h('div.or', {}, 'or, on any phone or computer'),
    h('p', {}, 'Go to ', h('b', {}, 'plex.tv/link'), ' and enter this code:'),
    h('div.code', { text: link.code }),
    status,
    h('p.small.muted', {}, 'DJ Streams never sees your Plex password.'))));
  const started = Date.now();
  pinTimer = setInterval(async () => {
    if (id !== routeId) return clearInterval(pinTimer);
    if (Date.now() - started > (link.expiresIn - 20) * 1000) { clearInterval(pinTimer); return signIn(); }
    try {
      const token = (await plex.pinToken(link.id)) || (await plex.pinToken(strong.id));
      if (!token) return;
      clearInterval(pinTimer);
      try { if (popup && !popup.closed) popup.close(); } catch { /* already gone */ }
      status.textContent = 'Signed in! Loading…';
      S.account = token;
      plex.save();
      route();
    } catch { /* keep waiting */ }
  }, 2000);
}

// ---------------------------------------------------------------- Who's watching? (Plex Home)

async function profiles() {
  top.hidden = true;
  const id = routeId;
  setPage(h('div.center', {}, spinner()));
  let me, users = [];
  try {
    me = await plex.currentUser(S.account);
    users = await plex.homeUsers(S.account).catch(() => []);
  } catch (e) {
    if (e.status === 401) { plex.signOut(); return route(); }
    return setPage(errorBox(e, profiles));
  }
  if (id !== routeId) return;
  S.homeCount = users.length;
  plex.save();
  if (users.length <= 1) {
    S.user = { title: me.title || me.username, thumb: me.thumb || '', token: S.account, uuid: me.uuid };
    plex.save();
    return route();
  }
  const pick = async (u, pin) => {
    try {
      const token = u.uuid === me.uuid && !u.protected ? S.account : await plex.switchUser(S.account, u, pin);
      S.user = { title: u.title, thumb: u.thumb, token, uuid: u.uuid };
      S.server = null;
      libs = [];
      allLibs = [];
      plex.save();
      route();
    } catch (e) {
      if (u.protected) askPin(u, pick, e.message);
      else toast(e.message);
    }
  };
  setPage(h('div.center', {}, h('div', {},
    h('img', { src: 'img/logo.png', alt: 'DJ Streams', width: 110, height: 110, class: 'centerimg' }),
    h('h1.page-title', {}, "Who's watching?"),
    h('div.profiles', {}, users.map(u => h('button.profile', { on: { click: () => (u.protected ? askPin(u, pick) : pick(u)) } },
      h('div.av', { bg: u.thumb }, u.thumb ? '' : initials(u.title)),
      h('span.nm', { text: u.title }),
      u.protected ? h('span.lock', {}, '🔒 PIN') : null))),
    h('p', {}, h('button.btn.ghost', { on: { click: () => { plex.signOut(); route(); } } }, 'Sign out')))));
  const first = page.querySelector('.profile');
  if (first) first.focus();
}

function askPin(user, pick, problem) {
  let pin = '';
  const dots = h('div.dots', {}, [0, 1, 2, 3].map(() => h('i')));
  const msg = h('p.small' + (problem ? '.error' : '.muted'), { text: problem || 'Enter the 4-digit PIN' });
  const draw = () => [...dots.children].forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = k => {
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    draw();
    if (pin.length === 4) { msg.textContent = 'Checking…'; msg.className = 'small muted'; document.removeEventListener('keydown', onKey); pick(user, pin); }
  };
  const onKey = e => {
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('del');
    else if (e.key === 'Escape') { document.removeEventListener('keydown', onKey); profiles(); }
  };
  document.addEventListener('keydown', onKey);
  setPage(h('div.center', {}, h('div', {},
    h('div.profile', {}, h('div.av', { bg: user.thumb }, user.thumb ? '' : initials(user.title)), h('span.nm', { text: user.title })),
    msg, dots,
    h('div.pinpad', {}, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map(k => k === ''
      ? h('span')
      : h('button', { 'aria-label': k === 'del' ? 'Delete' : k, on: { click: () => press(k) } }, k === 'del' ? '⌫' : k))),
    h('p', {}, h('button.btn.ghost', { on: { click: () => { document.removeEventListener('keydown', onKey); profiles(); } } }, 'Back')))));
}

// ---------------------------------------------------------------- Finding DJ Media

async function chooseServer(force) {
  top.hidden = true;
  const id = routeId;
  setPage(h('div.center', {}, h('div', {}, spinner(), h('p.gray', {}, 'Connecting to your Plex server…'))));
  let list;
  try {
    list = await plex.servers(S.user.token);
  } catch (e) {
    if (e.status === 401) { S.user = null; plex.save(); return route(); }
    return setPage(errorBox(e, () => chooseServer(force)));
  }
  if (id !== routeId) return;
  S.serverCount = list.length;
  plex.save();
  if (!list.length) {
    return setPage(h('div.center', {}, h('div.signin', {},
      h('img.wordmark', { src: 'img/wordmark.png', alt: 'DJ Streams' }),
      h('p', {}, "This Plex account doesn't have access to any Plex server yet. Ask DJ to share DJ Media with you, then try again."),
      h('div.row-btns', {}, h('button.btn', { on: { click: () => chooseServer(force) } }, 'Try again'),
        h('button.btn.ghost', { on: { click: () => { plex.signOut(); route(); } } }, 'Sign out')))));
  }
  const connect = async srv => {
    setPage(h('div.center', {}, h('div', {}, spinner(), h('p.gray', { text: `Connecting to ${srv.name}…` }))));
    const url = await plex.reach(srv);
    if (id !== routeId) return;
    if (!url) {
      return setPage(h('div.center', {}, h('div', {},
        h('p.error', { text: `Couldn't reach ${srv.name}. It may be turned off, or Plex remote access may be off.` }),
        h('button.btn', { on: { click: () => connect(srv) } }, 'Try again'))));
    }
    plex.useServer(srv, url);
    libs = [];
    allLibs = [];
    go('#/home');
  };
  if (list.length === 1 || (!force && list[0].name === 'DJ Media')) return connect(list[0]);
  setPage(h('div.center', {}, h('div.signin', {},
    h('h1.page-title', {}, 'Choose a server'),
    ...list.map(s => h('button.btn' + (s.name === 'DJ Media' ? '.main' : ''), { on: { click: () => connect(s) } }, s.name)))));
}

// ---------------------------------------------------------------- Home

async function home(id) {
  setPage(h('div.wrap', {}, spinner()));
  let shelves = [];
  const newest = newestMovies(10);
  try {
    const hs = await plex.hubs('/hubs?count=20&includeEmptyHubs=0');
    shelves = hs.filter(x => x.items.length && (x.type === 'movie' || x.type === 'show' || x.type === 'episode' || x.type === 'mixed' || x.type === 'video'));
  } catch (e) { /* fall back below */ }
  if (!shelves.length) {
    try {
      const deck = await plex.items('/library/onDeck');
      if (deck.length) shelves.push({ title: 'Continue Watching', items: deck });
      for (const l of libs) {
        const r = await plex.page(`/library/sections/${l.key}/recentlyAdded`, 0, 20);
        if (r.items.length) shelves.push({ title: `Recently Added in ${l.title}`, items: r.items });
      }
    } catch (e) {
      if (id === routeId) setPage(errorBox(e, () => home(id)));
      return;
    }
  }
  if (id !== routeId) return;
  // Continue Watching first, then Recently Added, then the rest.
  const rank = t => /continue|on deck/i.test(t) ? 0 : /recently added/i.test(t) ? 1 : 2;
  shelves.sort((a, b) => rank(a.title) - rank(b.title));
  // The same movie in two libraries (4K Movies and DJ Movies) shows once per shelf; hidden libraries stay hidden.
  for (const s of shelves) {
    const seen = new Set();
    s.items = s.items.filter(m => {
      if (hiddenItem(m)) return false;
      const k = m.type === 'episode' ? m.ratingKey : (m.guid || m.ratingKey);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  shelves = shelves.filter(s => s.items.length);
  if (!shelves.length) return setPage(h('div.wrap', {}, h('p.empty', {}, 'Nothing here yet.')));
  // The banner moves through the newest releases; with no movie libraries it shows the first thing on Home.
  const movies = await newest;
  if (id !== routeId) return;
  const feature = shelves[0].items.find(m => m.art || m.grandparentArt) || shelves[0].items[0];
  setPage(slideshow(movies.length ? movies : [feature]), h('div', {}, shelves.map(s => shelf(s.title, s.items, { wide: rank(s.title) === 0 }))));
}

/** The most recently released movies across the libraries shown, latest release first, once each even if they're in two libraries. */
async function newestMovies(max) {
  const lists = await Promise.all(libs.filter(l => l.type === 'movie').map(l =>
    plex.page(`/library/sections/${l.key}/all?type=1&sort=originallyAvailableAt:desc`, 0, max * 2).then(r => r.items).catch(() => [])));
  const released = m => String(m.originallyAvailableAt || m.year || '');   // like 2026-11-20
  const seen = new Set(), out = [];
  for (const m of lists.flat().sort((a, b) => released(b).localeCompare(released(a)))) {
    const k = m.guid || m.ratingKey;
    if (!m.art || seen.has(k)) continue;
    seen.add(k);
    out.push(m);
    if (out.length === max) break;
  }
  return out;
}

const SLIDE_MS = 8000;

/** The big banner, moving through these movies. It waits while the mouse or keyboard is on it; dots and swipes pick one. */
function slideshow(list) {
  if (list.length === 1) return spotlight(list[0]);
  const slides = [];   // made when needed: the one showing and the next, so ten big pictures don't load at once
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let at = 0, timer = null, holding = false, touchX = null;
  const dots = list.map((m, i) => h('button', { 'aria-label': `Show ${m.title}`, on: { click: () => show(i) } }));
  const box = h('div.slides', { 'aria-label': 'New releases' }, h('div.slide-dots', {}, dots));
  const make = i => { if (!slides[i]) box.insertBefore(slides[i] = spotlight(list[i]), box.lastChild); };
  const next = () => {
    if (!box.isConnected) return;   // left Home
    if (holding || document.hidden) return wait();
    show((at + 1) % list.length);
  };
  const wait = () => { clearTimeout(timer); if (!still) timer = setTimeout(next, SLIDE_MS); };
  const show = i => {
    at = i;
    make(i);
    make((i + 1) % list.length);
    slides.forEach((s, j) => { s.classList.toggle('on', j === i); s.inert = j !== i; });
    dots.forEach((d, j) => { d.classList.toggle('on', j === i); d.setAttribute('aria-current', String(j === i)); });
    wait();
  };
  box.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') holding = true; });
  box.addEventListener('pointerleave', () => { holding = false; });
  box.addEventListener('focusin', e => { if (e.target.matches(':focus-visible')) holding = true; });
  box.addEventListener('focusout', () => { holding = false; });
  box.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  box.addEventListener('touchend', e => {
    const dx = touchX === null ? 0 : e.changedTouches[0].clientX - touchX;
    touchX = null;
    if (Math.abs(dx) > 50) show((at + (dx < 0 ? 1 : -1) + list.length) % list.length);
  }, { passive: true });
  show(0);
  return box;
}

function spotlight(m) {  const isEp = m.type === 'episode';
  const logo = clearLogo(m);
  const watchKey = m.ratingKey;
  const info = isEp ? `${m.grandparentTitle} · S${m.parentIndex} E${m.index} · ${m.title}` : [m.year, m.contentRating, runtime(m.duration)].filter(Boolean).join(' · ');
  const name = isEp ? m.grandparentTitle : m.title;
  const titleEl = logo ? h('img.logo', { src: plex.art(logo, 840, 300), alt: name }) : h('h2', { text: name });
  if (logo) titleEl.addEventListener('error', () => titleEl.replaceWith(h('h2', { text: name })));
  return h('section.hero', {},
    h('div.bg', { bg: plex.art(isEp ? (m.grandparentArt || m.art) : m.art, 1920, 1080) }),
    h('div.in', {},
      titleEl,
      h('div.meta', { text: info }),
      m.summary ? h('p.sum', { text: m.summary }) : null,
      h('div.row-btns', {},
        h('a.btn.main', { href: `#/play/${watchKey}?from=resume` }, '▶ ', m.viewOffset ? 'Resume' : 'Play'),
        h('a.btn', { href: `#/item/${isEp ? (m.grandparentRatingKey || watchKey) : watchKey}` }, 'More info'))));
}

function clearLogo(m) {
  const img = (m.Image || []).find(i => i.type === 'clearLogo');
  return img ? img.url : '';
}

// ---------------------------------------------------------------- Library pages

const SORTS = [
  ['titleSort', 'A to Z'], ['addedAt:desc', 'Recently added'], ['originallyAvailableAt:desc', 'Recently released'],
  ['rating:desc', 'Top rated'],
  ['genre:Christmas', '🎄 Christmas'], ['genre:Horror', 'Horror'], ['genre:Western', 'Western'],
  ['genre:Family', 'Family'], ['genre:Animation', 'Animated'],
];
const TV_SORTS = [...SORTS.slice(0, 4), ['episodes', 'Recently aired episodes'], ...SORTS.slice(4)];

async function library(id, key, q) {
  const lib = libs.find(l => String(l.key) === String(key));
  if (!lib) return setPage(h('div.wrap', {}, h('p.empty', {}, allLibs.some(l => String(l.key) === String(key))
    ? 'You hid this library. Choose libraries (your picture, top right) to show it again.'
    : "That library isn't available.")));
  const sorts = lib.type === 'show' ? TV_SORTS : SORTS;
  const prefs = plex.prefs();
  const sortKey = q.get('sort') || (prefs.sort || {})[key] || 'titleSort';
  const sort = sorts.find(s => s[0] === sortKey) ? sortKey : 'titleSort';
  const select = h('select.pick', { 'aria-label': 'Sort', on: { change: () => {
    prefs.sort = { ...(prefs.sort || {}), [key]: select.value };
    plex.save();
    go(`#/library/${key}?sort=${encodeURIComponent(select.value)}`);
  } } }, sorts.map(([v, t]) => h('option', { value: v, text: t, selected: v === sort })));
  const count = h('span.count');
  const grid = h('div.grid' + (sort === 'episodes' ? '.wide' : ''));
  const more = h('div', {}, spinner());
  setPage(h('div.wrap', {}, h('div.lib-head', {}, h('h1.page-title', { text: lib.title }), count, h('span.grow'), select), grid, more));

  const type = lib.type === 'show' ? 2 : 1;
  if (sort.startsWith('genre:')) {
    try {
      const list = await genreItems(key, sort.slice(6), type);
      if (id !== routeId) return;
      more.remove();
      count.textContent = `${list.length} title${list.length === 1 ? '' : 's'}`;
      if (!list.length) grid.replaceWith(h('p.empty', {}, 'Nothing in this genre yet.'));
      else grid.append(...list.map(m => card(m)));
    } catch (e) { if (id === routeId) more.replaceWith(errorBox(e)); }
    return;
  }
  const path = sort === 'episodes'
    ? `/library/sections/${key}/all?type=4&sort=originallyAvailableAt:desc`
    : `/library/sections/${key}/all?type=${type}&sort=${encodeURIComponent(sort)}`;
  let start = 0, total = Infinity, busy = false;
  const max = sort === 'episodes' ? 300 : Infinity;
  const next = async () => {
    if (busy || start >= Math.min(total, max) || id !== routeId) return;
    busy = true;
    try {
      const r = await plex.page(path, start, 120);
      if (id !== routeId) return;
      total = r.total || r.items.length;
      start += r.items.length;
      if (!r.items.length) total = start;
      count.textContent = sort === 'episodes' ? 'Newest 300 episodes' : `${total} title${total === 1 ? '' : 's'}`;
      grid.append(...r.items.map(m => card(m, { wide: sort === 'episodes' })));
      if (start >= Math.min(total, max)) { obs.disconnect(); more.remove(); }
    } catch (e) {
      obs.disconnect();
      more.replaceWith(errorBox(e));
    } finally { busy = false; }
    // Keep filling while the bottom is still on screen.
    if (more.isConnected && more.getBoundingClientRect().top < innerHeight + 800) next();
  };
  const obs = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) next(); }, { rootMargin: '900px' });
  obs.observe(more);
  next();
}

/** Plex has no Christmas genre, so Christmas = Holiday/Christmas genres plus titles with Christmas, Santa, Holiday or Xmas. */
async function genreItems(key, want, type) {
  const base = `/library/sections/${key}/all?type=${type}&sort=titleSort`;
  const queries = [];
  const christmas = want === 'Christmas';
  for (const g of await plex.items(`/library/sections/${key}/genre`)) {
    const name = String(g.title || '').toLowerCase(), gid = g.key;
    if (!gid) continue;
    const match = christmas ? (name.includes('holiday') || name.includes('christmas'))
      : name === want.toLowerCase() || (want === 'Animation' && name.startsWith('anim'));
    if (match) queries.push(`${base}&genre=${encodeURIComponent(gid)}`);
  }
  if (christmas) for (const w of ['christmas', 'santa', 'holiday', 'xmas']) queries.push(`${base}&title=${w}`);
  const all = new Map();
  const results = await Promise.all(queries.map(q => plex.items(q).catch(() => [])));
  for (const list of results) for (const it of list) all.set(it.ratingKey || it.title, it);
  return [...all.values()].sort((a, b) => String(a.titleSort || a.title).localeCompare(String(b.titleSort || b.title)));
}

// ---------------------------------------------------------------- Search

async function search(id, query) {
  const input = h('input.pick', { type: 'search', placeholder: 'Search movies and shows', value: query, 'aria-label': 'Search', autocomplete: 'off', enterkeyhint: 'search' });
  const out = h('div');
  setPage(h('div.wrap', {}, h('div.search-box', {}, input), out));
  input.focus();
  let timer, n = 0;
  const run = async () => {
    const qv = input.value.trim();
    history.replaceState(null, '', qv ? `#/search?q=${encodeURIComponent(qv)}` : '#/search');
    const mine = ++n;
    if (!qv) return clear(out);
    clear(out).append(spinner());
    try {
      const hs = await plex.hubs(`/hubs/search?query=${encodeURIComponent(qv)}&limit=30`);
      if (mine !== n || id !== routeId) return;
      for (const x of hs) x.items = x.items.filter(m => !hiddenItem(m));
      const keep = hs.filter(x => ['movie', 'show', 'episode'].includes(x.type) && x.items.length);
      clear(out);
      if (!keep.length) return out.append(h('p.empty', { text: `Nothing found for “${qv}”.` }));
      for (const x of keep) {
        out.append(h('section.shelf', {}, h('h3.flush', { text: x.title }), h('div.grid' + (x.type === 'episode' ? '.wide' : ''), {},
          x.items.map(m => card(m, { wide: x.type === 'episode' })))));
      }
    } catch (e) { if (mine === n) clear(out).append(errorBox(e)); }
  };
  input.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 350); });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { clearTimeout(timer); run(); } });
  if (query) run();
}

// ---------------------------------------------------------------- Movie, show, season and episode pages

async function item(id, key, seasonKey) {
  setPage(h('div.wrap', {}, spinner()));
  let m;
  try {
    m = await plex.metadata(key);
  } catch (e) {
    if (id === routeId) setPage(errorBox(e, () => item(id, key)));
    return;
  }
  if (id !== routeId) return;
  if (m.type === 'season') return go(`#/item/${m.parentRatingKey}/${m.ratingKey}`);
  const isEp = m.type === 'episode', isShow = m.type === 'show';
  const logo = clearLogo(m);
  const name = isEp ? m.grandparentTitle : m.title;

  // What Play does: a movie or episode plays itself; a show plays the episode Plex says is next.
  let deck = isShow && m.OnDeck && m.OnDeck.Metadata ? m.OnDeck.Metadata : null;
  if (Array.isArray(deck)) deck = deck[0] || null;
  if (isShow && !deck) {
    // Nothing in progress (all watched, or not started): Play starts at the first episode.
    try {
      const firsts = (await plex.page(`/library/metadata/${m.ratingKey}/allLeaves`, 0, 30)).items;
      deck = firsts.find(e => (e.parentIndex || 0) > 0) || firsts[0] || null;
      if (deck && m.viewedLeafCount >= m.leafCount) deck = { ...deck, viewOffset: 0 };
    } catch { /* no episodes */ }
    if (id !== routeId) return;
  }
  const target = isShow ? deck : m;
  const btns = h('div.row-btns');
  const drawButtons = () => {
    clear(btns);
    if (target) {
      const off = target.viewOffset || 0;
      const label = isShow ? `S${target.parentIndex} E${target.index}` : '';
      if (off > 0) {
        btns.append(h('a.btn.main', { href: `#/play/${target.ratingKey}?from=resume` }, `▶ Resume ${label}`.trim()));
        btns.append(h('a.btn', { href: `#/play/${target.ratingKey}?from=start` }, '↺ Start over'));
      } else {
        btns.append(h('a.btn.main', { href: `#/play/${target.ratingKey}?from=start` }, `▶ Play ${label}`.trim()));
      }
    }
    // Shuffle: a random episode from the whole show, and Shuffle stays on so each next episode is random too.
    const showKey = isShow ? m.ratingKey : isEp ? m.grandparentRatingKey : null;
    if (showKey) btns.append(h('button.btn', { on: { click: async () => {
      try {
        const all = (await plex.items(`/library/metadata/${showKey}/allLeaves`)).filter(e => (e.parentIndex || 0) > 0);
        if (!all.length) return toast('No episodes to shuffle.');
        plex.prefs().shuffle = true; plex.save();
        go(`#/play/${all[Math.floor(Math.random() * all.length)].ratingKey}?from=start`);
      } catch { toast("Couldn't load the episodes."); }
    } } }, '⤨ Shuffle'));
    const trailer = ((m.Extras && m.Extras.Metadata) || []).find(x => x.subtype === 'trailer' || String(x.extraType) === '1');
    if (trailer) btns.append(h('a.btn', { href: `#/play/${trailer.ratingKey}?from=start` }, '🎞 Trailer'));
    const watched = isShow ? (m.leafCount && m.viewedLeafCount >= m.leafCount) : !!m.viewCount && !m.viewOffset;
    btns.append(h('button.btn.ghost', { on: { click: async () => {
      try {
        await plex.setWatched(m.ratingKey, !watched);
        toast(watched ? 'Marked as unwatched' : 'Marked as watched');
        item(routeId, key, seasonKey);
      } catch (e) { toast(e.message); }
    } } }, watched ? '✓ Watched' : 'Mark watched'));
  };
  drawButtons();

  const meta = h('div.meta', {},
    isEp ? h('span', { text: `Season ${m.parentIndex} · Episode ${m.index}` }) : null,
    m.year ? h('span', { text: String(m.year) }) : null,
    m.contentRating ? h('span.rate', { text: m.contentRating }) : null,
    m.duration && !isShow ? h('span', { text: runtime(m.duration) }) : null,
    isShow && m.childCount ? h('span', { text: `${m.childCount} season${m.childCount > 1 ? 's' : ''}` }) : null,
    m.audienceRating ? h('span', { text: `★ ${Number(m.audienceRating).toFixed(1)}` }) : (m.rating ? h('span', { text: `★ ${Number(m.rating).toFixed(1)}` }) : null),
    ...quality(m));
  const titleEl = logo ? h('img.logo', { src: plex.art(logo, 920, 320), alt: name }) : h('h1', { text: name });
  if (logo) titleEl.addEventListener('error', () => titleEl.replaceWith(h('h1', { text: name })));
  const genres = (m.Genre || []).map(g => g.tag).slice(0, 4).join(', ');
  const directors = (m.Director || []).map(g => g.tag).slice(0, 2).join(', ');

  const body = h('div.detail', {},
    h('div.bg', { bg: plex.art(isEp ? (m.grandparentArt || m.art) : m.art, 1920, 1080) }),
    h('div.top', {},
      h('div.poster' + (isEp ? '.wide' : ''), { bg: plex.art(isEp ? m.thumb : m.thumb, isEp ? 640 : 400, isEp ? 360 : 600) }),
      h('div.info', {},
        isEp ? h('a.crumb', { href: `#/item/${m.grandparentRatingKey}/${m.parentRatingKey}` }, titleEl) : titleEl,
        isEp ? h('h1', { text: m.title }) : null,
        meta,
        target && target.viewOffset ? h('div.resume-note', { text: `${clock(target.viewOffset)} watched · ${left(target.duration - target.viewOffset)}` }) : null,
        btns,
        m.summary ? h('p.summary', { text: m.summary }) : null,
        genres ? h('div.tags', {}, h('b', {}, 'Genre  '), genres) : null,
        directors ? h('div.tags', {}, h('b', {}, 'Directed by  '), directors) : null)));
  setPage(body);

  if (isShow) body.append(await seasons(id, m, seasonKey));
  if (isEp) {
    try {
      const eps = await plex.items(`/library/metadata/${m.parentRatingKey}/children`);
      const later = eps.filter(e => (e.index || 0) > (m.index || 0));
      if (later.length && id === routeId) body.append(shelf('More episodes', later, { wide: true }));
    } catch { /* fine */ }
  }
  const roles = m.Role || [];
  if (roles.length && id === routeId) {
    body.append(h('section.shelf', {}, h('h3', {}, 'Cast'), h('div.track', {}, roles.slice(0, 30).map(r => h('a.cast', {
      href: `#/actor/${encodeURIComponent(r.id || '')}?name=${encodeURIComponent(r.tag)}`, title: r.tag,
    }, h('div.ph2', { bg: r.thumb ? plex.art(r.thumb, 220, 220) : '' }, r.thumb ? '' : initials(r.tag)), h('b', { text: r.tag }), h('span', { text: r.role || '' }))))));
  }
}

function quality(m) {
  const md = (m.Media || [])[0];
  if (!md) return [];
  const out = [];
  const res = String(md.videoResolution || '').toLowerCase();
  if (res) out.push(h('span.chip', { text: res === '4k' ? '4K' : /^\d+$/.test(res) ? res + 'p' : res.toUpperCase() }));
  const part = (md.Part || [])[0];
  const v = part && (part.Stream || []).find(s => s.streamType === 1);
  if (v && /hdr|dolby|dovi|pq|hlg/i.test(`${v.displayTitle || ''} ${v.colorTrc || ''}`)) out.push(h('span.chip', { text: /dolby|dovi/i.test(v.displayTitle || '') ? 'Dolby Vision' : 'HDR' }));
  return out;
}

async function seasons(id, show, wantSeason) {
  const sec = h('section.section');
  let list;
  try { list = await plex.items(`/library/metadata/${show.ratingKey}/children`); } catch (e) { return sec; }
  list = list.filter(s => s.type === 'season');
  if (!list.length) return sec;
  // Start on the season with the next episode to watch.
  const deck = show.OnDeck && show.OnDeck.Metadata;
  let cur = list.find(s => String(s.ratingKey) === String(wantSeason))
    || (deck && list.find(s => String(s.ratingKey) === String(deck.parentRatingKey)))
    || list.find(s => s.index > 0) || list[0];
  const bar = h('div.seasons');
  const eps = h('div.episodes');
  const show1 = async s => {
    cur = s;
    for (const b of bar.children) b.classList.toggle('on', b.dataset.k === String(s.ratingKey));
    history.replaceState(null, '', `#/item/${show.ratingKey}/${s.ratingKey}`);
    clear(eps).append(spinner());
    try {
      const list2 = await plex.items(`/library/metadata/${s.ratingKey}/children`);
      if (cur !== s) return;
      clear(eps).append(...list2.map(e => episodeRow(e)));
      if (!list2.length) eps.append(h('p.empty', {}, 'No episodes.'));
    } catch (e) { clear(eps).append(h('p.error', { text: e.message })); }
  };
  bar.append(...list.map(s => h('button', { 'data-k': String(s.ratingKey), on: { click: () => show1(s) } }, s.title)));
  sec.append(h('h3', {}, list.length > 1 ? 'Seasons' : 'Episodes'), list.length > 1 ? bar : '', eps);
  show1(cur);
  return sec;
}

function episodeRow(e) {
  const th = h('div.th', { bg: plex.art(e.thumb, 520, 292) }, h('span.play', {}, '▶'));
  if (e.viewOffset && e.duration) {
    const i = h('i');
    i.style.width = Math.min(100, e.viewOffset / e.duration * 100) + '%';
    th.append(h('div.bar', {}, i));
  } else if (e.viewCount) th.append(h('span.badge.tick', { title: 'Watched' }));
  th.addEventListener('click', ev => { ev.stopPropagation(); go(`#/play/${e.ratingKey}?from=resume`); });
  return h('div.ep', { tabindex: 0, role: 'link', on: {
    click: () => go(`#/item/${e.ratingKey}`),
    keydown: ev => { if (ev.key === 'Enter') go(`#/item/${e.ratingKey}`); },
  } }, th, h('div.tx', {},
    h('b', { text: `${e.index ?? ''}. ${e.title}` }),
    h('div.s', { text: [runtime(e.duration), e.originallyAvailableAt].filter(Boolean).join(' · ') + (e.viewOffset ? ` · ${left(e.duration - e.viewOffset)}` : '') }),
    e.summary ? h('p', { text: e.summary }) : null));
}

// ---------------------------------------------------------------- Everything with one actor

async function actor(id, actorId, name) {
  setPage(h('div.wrap', {}, h('h1.page-title', { text: name || 'Cast' }), spinner()));
  if (!actorId) return setPage(h('div.wrap', {}, h('h1.page-title', { text: name }), h('p.empty', {}, 'Nothing else in your libraries.')));
  const found = new Map();
  await Promise.all(libs.map(async l => {
    try {
      const list = await plex.items(`/library/sections/${l.key}/all?type=${l.type === 'show' ? 2 : 1}&actor=${encodeURIComponent(actorId)}`);
      for (const m of list) {
        const k = m.guid || `${m.title}|${m.year}`;
        if (!found.has(k)) found.set(k, m);
      }
    } catch { /* that library refused */ }
  }));
  if (id !== routeId) return;
  const list = [...found.values()].sort((a, b) => (b.year || 0) - (a.year || 0));
  setPage(h('div.wrap', {}, h('h1.page-title', { text: name }),
    h('p.muted', { text: `${list.length} in your libraries` }),
    list.length ? h('div.grid', {}, list.map(m => card(m))) : h('p.empty', {}, 'Nothing else in your libraries.')));
}

// ---------------------------------------------------------------- Start

route();
