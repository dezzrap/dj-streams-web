// Talks to plex.tv (sign-in, profiles, finding the server) and to the Plex server itself.
// Everything runs in the browser: the site has no server of its own, and nothing here holds a password or token.

export const PRODUCT = 'DJ Streams';
export const VERSION = '1.0';
const PLEX_TV = 'https://plex.tv';
const CLIENTS = 'https://clients.plex.tv';
const PREFERRED_SERVER = 'DJ Media';
const KEY = 'djstreams';

// ---- What this browser remembers (only in this browser)

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
export const S = load();
export function save() { localStorage.setItem(KEY, JSON.stringify(S)); }
if (!S.clientId) { S.clientId = 'djs-web-' + crypto.randomUUID(); save(); }

export function signOut() {
  const id = S.clientId, prefs = S.prefs;
  for (const k of Object.keys(S)) delete S[k];
  S.clientId = id; S.prefs = prefs;
  save();
}

function browserName() {
  const u = navigator.userAgent;
  if (/Edg\//.test(u)) return 'Edge';
  if (/Firefox\//.test(u)) return 'Firefox';
  if (/Chrome\//.test(u)) return 'Chrome';
  if (/Safari\//.test(u)) return 'Safari';
  return 'Web';
}
function deviceKind() {
  const u = navigator.userAgent;
  if (/iPad|Tablet/.test(u)) return 'Tablet';
  if (/iPhone|Android.*Mobile/.test(u)) return 'Phone';
  return 'Computer';
}

/** Who we are to Plex. Sent as query values so most requests stay "simple" (no extra browser checks). */
export function identity() {
  return {
    'X-Plex-Product': PRODUCT,
    'X-Plex-Version': VERSION,
    'X-Plex-Client-Identifier': S.clientId,
    'X-Plex-Platform': browserName(),
    'X-Plex-Device': deviceKind(),
    'X-Plex-Device-Name': `DJ Streams (${browserName()} on ${deviceKind()})`,
    'X-Plex-Model': 'web',
  };
}

export function qs(obj) {
  return Object.entries(obj).filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
}
function withQuery(url, extra) {
  return url + (url.includes('?') ? '&' : '?') + qs(extra);
}

export class PlexError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

async function call(url, { method = 'GET', token, body, timeout = 20000, json = true } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  const q = { ...identity() };
  if (token) q['X-Plex-Token'] = token;
  const opts = { method, headers: { Accept: 'application/json' }, signal: ctl.signal, cache: 'no-store', referrerPolicy: 'no-referrer' };
  if (body !== undefined) {
    opts.body = new URLSearchParams(body);
  }
  let res;
  try {
    res = await fetch(withQuery(url, q), opts);
  } catch (e) {
    throw new PlexError(e.name === 'AbortError' ? 'Plex took too long to answer. Try again.' : "Couldn't reach Plex. Check the internet connection.", 0);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    let text = '';
    try { text = await res.text(); } catch { /* none */ }
    if (res.status === 401) throw new PlexError("Plex didn't accept the sign-in. Sign in again.", 401);
    if (res.status === 404) throw new PlexError("Plex couldn't find that.", 404);
    throw new PlexError(`Plex answered with error ${res.status}.` + (text.includes('1041') ? ' (wrong PIN)' : ''), res.status);
  }
  if (!json) return res;
  const t = await res.text();
  if (!t) return {};
  try { return JSON.parse(t); } catch { return { raw: t }; }
}

// ---- Signing in with Plex (plex.tv/link code, or Plex's own sign-in page)

export async function newPin(strong) {
  const m = await call(`${PLEX_TV}/api/v2/pins?strong=${strong ? 'true' : 'false'}`, { method: 'POST', body: {} });
  return { id: m.id, code: m.code, expiresIn: m.expiresIn || 900 };
}
export async function pinToken(id) {
  const m = await call(`${PLEX_TV}/api/v2/pins/${encodeURIComponent(id)}`);
  return m.authToken || '';
}
export function authPage(code) {
  return 'https://app.plex.tv/auth#?' + qs({
    clientID: S.clientId, code, 'context[device][product]': PRODUCT,
  });
}

// ---- Profiles (Plex Home)

export async function currentUser(token) {
  return call(`${PLEX_TV}/api/v2/user`, { token });
}
export async function homeUsers(token) {
  let o;
  try { o = await call(`${CLIENTS}/api/v2/home/users`, { token }); }
  catch { o = await call(`${PLEX_TV}/api/v2/home/users`, { token }); }
  const list = Array.isArray(o) ? o : (o.users || []);
  return list.map(u => ({
    id: String(u.id ?? ''), uuid: u.uuid, title: u.title || u.username || 'Profile', thumb: u.thumb || '',
    protected: !!u.protected, admin: !!u.admin, restricted: !!u.restricted,
  }));
}
/** Switches to another person in the Home and returns their token. The PIN goes only to plex.tv. */
export async function switchUser(token, user, pin) {
  const body = pin ? { pin } : {};
  try {
    const m = await call(`${CLIENTS}/api/v2/home/users/${encodeURIComponent(user.uuid)}/switch?includeSubscriptions=1&includeProviders=1`,
      { method: 'POST', token, body });
    if (m.authToken || m.authenticationToken) return m.authToken || m.authenticationToken;
  } catch (e) {
    if (e.status === 401 || e.status === 403) throw new PlexError(pin ? "That PIN isn't right. Try again." : 'This profile needs its PIN.', e.status);
    if (!user.id) throw e;
  }
  // Plex's older switch, by number.
  const m = await call(`${PLEX_TV}/api/home/users/${encodeURIComponent(user.id)}/switch`, { method: 'POST', token, body });
  const t = m.authToken || m.authenticationToken || ((m.raw || '').match(/authenticationToken="([^"]+)"/) || [])[1];
  if (!t) throw new PlexError("Plex didn't switch profiles. Try again.");
  return t;
}

// ---- Finding the server and the best way to reach it

export async function servers(token) {
  const list = await call(`${PLEX_TV}/api/v2/resources?includeHttps=1&includeRelay=1&includeIPv6=0`, { token, timeout: 30000 });
  const out = [];
  for (const d of Array.isArray(list) ? list : []) {
    if (!String(d.provides || '').includes('server')) continue;
    const cons = (d.connections || []).filter(c => String(c.uri || '').startsWith('https://'));
    const local = cons.filter(c => c.local && !c.relay), remote = cons.filter(c => !c.local && !c.relay), relay = cons.filter(c => c.relay);
    out.push({
      name: d.name, id: d.clientIdentifier, token: d.accessToken || token, owned: !!d.owned,
      urls: [...local, ...remote, ...relay].map(c => c.uri),
    });
  }
  out.sort((a, b) => (b.name === PREFERRED_SERVER) - (a.name === PREFERRED_SERVER) || b.owned - a.owned);
  return out;
}

/** Tries every address at once; the first good answer wins, preferring home-network ones that answer quickly. */
export async function reach(server) {
  if (!server.urls.length) return null;
  const tries = server.urls.map((u, i) => call(`${u}/identity`, { token: server.token, timeout: 7000 }).then(() => ({ u, i })));
  try {
    const first = await Promise.any(tries);
    if (first.i === 0) return first.u;
    // Give a better (earlier) address a short head start to finish.
    const better = await Promise.race([
      Promise.any(tries.slice(0, first.i)).catch(() => null),
      new Promise(r => setTimeout(() => r(null), 600)),
    ]);
    return (better || first).u;
  } catch {
    return null;
  }
}

export function useServer(server, url) {
  S.server = { name: server.name, id: server.id, token: server.token, url, urls: server.urls, owned: !!server.owned };
  save();
}

// ---- The Plex server

export function signedIn() { return !!(S.account && S.server && S.server.url); }

async function reconnect() {
  const srv = S.server;
  if (!srv) return false;
  const url = await reach(srv);
  if (url) { srv.url = url; save(); return true; }
  return false;
}

export async function pms(path, opts = {}) {
  if (!S.server) throw new PlexError('No Plex server is chosen yet.');
  try {
    return await call(S.server.url + path, { token: S.server.token, ...opts });
  } catch (e) {
    if (e.status === 0 && !opts._retried && await reconnect()) return pms(path, { ...opts, _retried: true });
    throw e;
  }
}

const container = o => (o && o.MediaContainer) || {};
export async function items(path) {
  const mc = container(await pms(path));
  return mc.Metadata || mc.Directory || [];
}
export async function page(path, start, size) {
  const mc = container(await pms(path + (path.includes('?') ? '&' : '?') + `X-Plex-Container-Start=${start}&X-Plex-Container-Size=${size}`));
  return { items: mc.Metadata || mc.Directory || [], total: mc.totalSize ?? mc.size ?? 0 };
}
export async function hubs(path) {
  return (container(await pms(path)).Hub || []).map(h => ({ title: h.title, type: h.type, items: h.Metadata || h.Directory || [] }));
}
export async function metadata(key) {
  const list = await items(`/library/metadata/${key}?includeExtras=1&includeOnDeck=1&includeChapters=1&includeExternalMedia=1&includeReviews=0`);
  if (!list.length) throw new PlexError("Plex couldn't find that anymore.");
  return list[0];
}
export async function sections() {
  return (await items('/library/sections')).filter(s => s.type === 'movie' || s.type === 'show');
}

export function setWatched(key, watched) {
  return pms(`/:/${watched ? 'scrobble' : 'unscrobble'}?identifier=com.plexapp.plugins.library&key=${key}`);
}

/** A picture from the server, resized by Plex so the browser only downloads what it shows. */
export function art(path, w, h) {
  if (!path || !S.server) return '';
  // Pictures from Plex's online catalog (cast photos) are full addresses; the server resizes those too.
  return `${S.server.url}/photo/:/transcode?` + qs({ width: w, height: h, minSize: 1, upscale: 1, url: path, 'X-Plex-Token': S.server.token });
}

/** A file or stream address on the server with the token added (for <video>, which can't send headers). */
export function signed(path, extra = {}) {
  return withQuery(S.server.url + path, { ...extra, 'X-Plex-Token': S.server.token });
}

export function prefs() {
  if (!S.prefs) S.prefs = {};
  return S.prefs;
}
