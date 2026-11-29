// Live TV from Plex's DVR (the HDHomeRun antenna): the channel guide and the live player.
import * as plex from './plex.js';
import { S } from './plex.js';
import { h, clear, spinner, errorBox } from './ui.js';

// IPTV tuners (Threadfin, xTeVe) are left out: the website is Plex and the antenna only.
const IPTV = /threadfin|xteve/i;

const container = o => (o && o.MediaContainer) || {};
const list = (m, k) => (m && Array.isArray(m[k]) ? m[k] : []);

let cache = null;   // { at, channels }

// Antenna channels are MPEG-2 that Plex must convert; 8 Mbps 1080p looks the same on a phone or laptop and is easier on the server.
const LIVE_QUALITIES = [
  { id: '12', name: '1080p · 12 Mbps (best)', bitrate: 12000, res: '1920x1080' },
  { id: '8', name: '1080p · 8 Mbps', bitrate: 8000, res: '1920x1080' },
  { id: '4', name: '720p · 4 Mbps', bitrate: 4000, res: '1280x720' },
  { id: '2', name: '720p · 2 Mbps (slow internet)', bitrate: 2000, res: '1280x720' },
];
function liveQuality() {
  return LIVE_QUALITIES.find(q => q.id === plex.prefs().liveQuality) || LIVE_QUALITIES[1];
}

/** True when this profile can use a Live TV tuner on the server. */
export async function hasLiveTv() {
  try {
    return (await antennaDvrs()).length > 0;
  } catch {
    return false;
  }
}

async function antennaDvrs() {
  const dvrs = list(container(await plex.pms('/livetv/dvrs')), 'Dvr');
  return dvrs.filter(d => {
    const devs = list(d, 'Device');
    return !devs.length || devs.some(dev => !IPTV.test(`${dev.model || ''} ${dev.make || ''} ${dev.title || ''}`));
  });
}

/** The antenna's switched-on channels, in number order, with the next few hours of the guide. */
export async function channels(force) {
  if (!force && cache && Date.now() - cache.at < 60000) return cache.channels;
  const dvrs = await antennaDvrs();
  if (!dvrs.length) return [];
  const on = new Map();   // channel key / lineup id -> dvr key
  const guideDvr = new Map();
  for (const d of dvrs) {
    if (d.epgIdentifier) guideDvr.set(d.epgIdentifier, d.key);
    const maps = [...list(d, 'ChannelMapping'), ...list(d, 'Device').flatMap(dev => list(dev, 'ChannelMapping'))];
    for (const cm of maps) {
      if (String(cm.enabled) === '0') continue;
      if (cm.channelKey) on.set(String(cm.channelKey), d.key);
      if (cm.lineupIdentifier) on.set(String(cm.lineupIdentifier), d.key);
    }
  }
  const out = [];
  const byId = new Map();
  const now = Math.floor(Date.now() / 1000);
  for (const p of list(container(await plex.pms('/media/providers')), 'MediaProvider')) {
    if (!String(p.protocols || '').includes('livetv') || !guideDvr.has(p.identifier)) continue;
    const dvr = guideDvr.get(p.identifier);
    const mc = container(await plex.pms(`/${p.identifier}/lineups/dvr/channels`));
    for (const c of [...list(mc, 'Channel'), ...list(mc, 'Metadata')]) {
      const id = String(c.identifier || c.id || c.channelIdentifier || '');
      if (!id || byId.has(id)) continue;
      if (on.size && !on.has(id) && !on.has(String(c.key || '')) && !on.has(String(c.vcn || ''))) continue;
      const ch = {
        id, dvr, number: String(c.vcn || c.channelVcn || c.number || ''), name: c.title || c.callSign || '',
        callSign: c.callSign || '', logo: c.thumb || '', programs: [],
      };
      byId.set(id, ch);
      out.push(ch);
    }
    const grid = (list(p, 'Feature').find(f => f.type === 'grid') || {}).key;
    if (grid) {
      try {
        const g = container(await plex.pms(`${grid}${grid.includes('?') ? '&' : '?'}type=1,4&endsAt%3E=${now}&beginsAt%3C=${now + 4 * 3600}`));
        const items = [...list(g, 'Metadata'), ...list(g, 'Hub').flatMap(x => list(x, 'Metadata'))];
        for (const it of items) {
          const airings = list(it, 'Media').length ? list(it, 'Media') : [it];
          for (const m of airings) {
            const ch = byId.get(String(m.channelIdentifier || it.channelIdentifier || ''));
            if (!ch) continue;
            const ep = it.type === 'episode';
            ch.programs.push({
              title: ep ? (it.grandparentTitle || it.title) : it.title,
              sub: ep ? (it.grandparentTitle && it.title !== it.grandparentTitle ? it.title : '') : (it.year ? String(it.year) : ''),
              summary: it.summary || '',
              begins: Number(m.beginsAt || it.beginsAt || 0), ends: Number(m.endsAt || it.endsAt || 0),
            });
          }
        }
      } catch { /* the guide is optional */ }
    }
  }
  for (const ch of out) ch.programs.sort((a, b) => a.begins - b.begins);
  const num = n => { const v = parseFloat(n); return isNaN(v) ? 99999 : v; };
  out.sort((a, b) => num(a.number) - num(b.number) || a.number.localeCompare(b.number, undefined, { numeric: true }));
  cache = { at: Date.now(), channels: out };
  return out;
}

function nowNext(ch) {
  const t = Date.now() / 1000;
  const cur = ch.programs.find(p => p.begins <= t && p.ends > t) || null;
  const next = ch.programs.find(p => p.begins >= (cur ? cur.ends : t)) || null;
  return { cur, next };
}
const hm = sec => new Date(sec * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// ---------------------------------------------------------------- The guide page

export async function guide(page, isCurrent) {
  clear(page).append(h('div.wrap', {}, h('h1.page-title', {}, 'Live TV'), spinner()));
  let chs;
  try {
    chs = await channels();
  } catch (e) {
    if (isCurrent()) clear(page).append(errorBox(e, () => guide(page, isCurrent)));
    return;
  }
  if (!isCurrent()) return;
  const rows = h('div.guide');
  const draw = () => {
    clear(rows).append(...chs.map(ch => {
      const { cur, next } = nowNext(ch);
      const bar = h('i');
      if (cur) bar.style.width = Math.min(100, (Date.now() / 1000 - cur.begins) / (cur.ends - cur.begins) * 100) + '%';
      return h('a.chan', { href: `#/live/${encodeURIComponent(ch.id)}`, title: `Watch ${ch.name}` },
        h('div.clogo', {}, ch.logo ? h('img', { src: ch.logo, alt: '', loading: 'lazy' }) : h('span', { text: ch.callSign || ch.name })),
        h('div.cname', {}, h('b', { text: ch.number }), h('span', { text: ch.name })),
        h('div.cnow', {},
          h('b', { text: cur ? cur.title : 'No guide information' }),
          cur ? h('span.muted', { text: `${hm(cur.begins)} – ${hm(cur.ends)}${cur.sub ? ' · ' + cur.sub : ''}` }) : null,
          cur ? h('div.cbar', {}, bar) : null),
        h('div.cnext', {}, next ? [h('span.muted', { text: `${hm(next.begins)}  ` }), h('span', { text: next.title })] : null));
    }));
  };
  draw();
  clear(page).append(h('div.wrap', {},
    h('div.lib-head', {}, h('h1.page-title', {}, 'Live TV'), h('span.count', { text: `${chs.length} channels · antenna` })),
    chs.length ? rows : h('p.empty', {}, 'No antenna channels are switched on in Plex.')));
  // Keep "on now" fresh while the page is open.
  const timer = setInterval(async () => {
    if (!isCurrent() || !rows.isConnected) return clearInterval(timer);
    try { chs = await channels(); draw(); } catch { /* keep the old one */ }
  }, 60000);
}

// ---------------------------------------------------------------- The live player

let LP = null;
export function closeLive() { if (LP) { const p = LP; LP = null; p.stop(); } }
window.addEventListener('pagehide', () => { if (LP) LP.release(true); });

export async function watch(channelId, back) {
  closeLive();
  const p = new LivePlayer(back);
  LP = p;
  await p.open(channelId);
}

function hlsReady() {
  if (window.Hls) return Promise.resolve(window.Hls);
  return new Promise(resolve => {
    const s = document.createElement('script');
    s.src = 'vendor/hls.min.js';
    s.onload = () => resolve(window.Hls || null);
    s.onerror = () => resolve(null);
    document.head.append(s);
  });
}
const rid = () => crypto.randomUUID().replace(/-/g, '');

class LivePlayer {
  constructor(back) {
    this.goBack = back;
    this.closed = false;
    this.token = 0;
  }

  build() {
    const v = this.video = h('video', { playsInline: true, autoplay: true });
    v.setAttribute('playsinline', '');
    const pr = plex.prefs();
    v.volume = pr.volume ?? 1;
    this.chName = h('b');
    this.chNow = h('span');
    this.msg = h('div.msg');
    this.panel = h('div.panel', { hidden: true });
    this.playBtn = h('button.pb.big', { 'aria-label': 'Play or pause' }, '❚❚');
    this.muteBtn = h('button.pb', { 'aria-label': 'Mute' }, '🔊');
    this.el = h('div', { id: 'player', tabindex: -1 },
      v,
      h('div.ui', {},
        h('div.ptop', {},
          h('button.pb', { 'aria-label': 'Back', on: { click: () => this.goBack() } }, '←'),
          h('div.ttl', {}, this.chName, this.chNow)),
        h('div.pbot', {},
          h('div.ctl', {},
            h('button.pb', { 'aria-label': 'Channel down', title: 'Channel down', on: { click: () => this.step(-1) } }, '⏮'),
            this.playBtn,
            h('button.pb', { 'aria-label': 'Channel up', title: 'Channel up', on: { click: () => this.step(1) } }, '⏭'),
            this.muteBtn,
            h('span.live-dot', {}, '● LIVE'),
            h('span.sp'),
            h('button.pb', { 'aria-label': 'Channels and picture', title: 'Channels, picture', on: { click: e => { e.stopPropagation(); this.togglePanel(); } } }, '☰'),
            h('button.pb', { 'aria-label': 'Full screen', on: { click: () => this.fullscreen() } }, '⛶')))),
      this.msg, this.panel);
    document.body.append(this.el);
    document.body.style.overflow = 'hidden';
    this.el.focus();
    this.setAspect(pr.aspectLive || 'fit');

    this.playBtn.addEventListener('click', () => this.toggle());
    this.muteBtn.addEventListener('click', () => { v.muted = !v.muted; this.muteBtn.textContent = v.muted ? '🔇' : '🔊'; });
    v.addEventListener('click', () => { if (!this.panel.hidden) return this.togglePanel(false); matchMedia('(hover: none)').matches ? this.poke() : this.toggle(); });
    v.addEventListener('dblclick', () => this.fullscreen());
    v.addEventListener('play', () => { this.playBtn.textContent = '❚❚'; });
    v.addEventListener('pause', () => { this.playBtn.textContent = '▶'; this.poke(); });
    v.addEventListener('waiting', () => this.say('', true));
    v.addEventListener('playing', () => { this.say(''); this.timeline('playing'); });
    this.onKey = e => {
      if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); this.toggle(); }
      else if (e.key === 'ArrowUp' || e.key === 'PageUp') { e.preventDefault(); this.step(1); }
      else if (e.key === 'ArrowDown' || e.key === 'PageDown') { e.preventDefault(); this.step(-1); }
      else if (e.key === 'f') this.fullscreen();
      else if (e.key === 'm') this.muteBtn.click();
      else if (e.key === 'Escape' && !document.fullscreenElement) { if (!this.panel.hidden) this.togglePanel(false); else this.goBack(); }
      this.poke();
    };
    document.addEventListener('keydown', this.onKey);
    this.el.addEventListener('mousemove', () => this.poke());
    this.el.addEventListener('touchstart', () => this.poke(), { passive: true });
    this.poke();
    // Keep the tuner: Plex lets it go if it doesn't hear from us.
    this.alive = setInterval(() => this.timeline('playing'), 10000);
  }

  say(text, spin) {
    clear(this.msg);
    if (spin) this.msg.append(h('div.spin'));
    if (text) this.msg.append(h('p', { text }));
  }
  poke() {
    this.el.classList.remove('idle');
    clearTimeout(this.idle);
    this.idle = setTimeout(() => { if (!this.video.paused && this.panel.hidden) this.el.classList.add('idle'); }, 3500);
  }
  toggle() { const v = this.video; if (v.paused) v.play().catch(() => {}); else v.pause(); this.poke(); }
  fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (this.el.requestFullscreen) this.el.requestFullscreen().catch(() => {});
    else if (this.video.webkitEnterFullscreen) this.video.webkitEnterFullscreen();
  }
  setAspect(id) {
    this.video.classList.toggle('zoom', id === 'zoom');
    this.video.classList.toggle('stretch', id === 'stretch');
  }

  togglePanel(force) {
    const open = force === undefined ? this.panel.hidden : force;
    this.panel.hidden = !open;
    if (!open) return this.poke();
    const pr = plex.prefs();
    const opt = (name, on, fn) => h('button' + (on ? '.on' : ''), { on: { click: fn } }, h('span', { text: name }));
    clear(this.panel).append(
      h('h4', {}, 'Picture'),
      ...[['fit', 'Fit (whole picture)'], ['zoom', 'Zoom (fill the screen)'], ['stretch', 'Stretch']].map(([id, name]) =>
        opt(name, (pr.aspectLive || 'fit') === id, () => { pr.aspectLive = id; plex.save(); this.setAspect(id); this.togglePanel(true); })),
      h('h4', {}, 'Quality'),
      ...LIVE_QUALITIES.map(lq => opt(lq.name, lq.id === liveQuality().id, () => {
        pr.liveQuality = lq.id; plex.save(); this.togglePanel(false); this.tune(this.index);
      })),
      h('h4', {}, 'Channels'),
      ...this.channels.map((ch, i) => {
        const { cur } = nowNext(ch);
        return opt(`${ch.number}  ${ch.name}${cur ? ' — ' + cur.title : ''}`, i === this.index, () => { this.togglePanel(false); this.tune(i); });
      }));
    this.el.classList.remove('idle');
    // Scroll the channel list to the one that's on.
    const chosen = [...this.panel.querySelectorAll('button.on')].pop();
    if (chosen) chosen.scrollIntoView({ block: 'center' });
  }

  async open(channelId) {
    this.build();
    this.say('', true);
    try {
      this.channels = await channels();
    } catch (e) { return this.say(e.message); }
    if (this.closed) return;
    const i = this.channels.findIndex(c => c.id === channelId);
    if (i < 0) return this.say("That channel isn't available.");
    this.tune(i);
  }

  step(d) {
    if (!this.channels || !this.channels.length) return;
    const n = this.channels.length;
    const i = (this.index + d + n) % n;
    history.replaceState(null, '', `#/live/${encodeURIComponent(this.channels[i].id)}`);
    this.tune(i);
  }

  drawInfo() {
    const ch = this.channels[this.index];
    const { cur, next } = nowNext(ch);
    this.chName.textContent = `${ch.number}  ${ch.name}`;
    this.chNow.textContent = cur ? `${cur.title} · until ${hm(cur.ends)}${next ? ` · next: ${next.title}` : ''}` : '';
    document.title = `${ch.name} · DJ Streams`;
  }

  async tune(i) {
    const my = ++this.token;
    this.release();
    this.index = i;
    this.drawInfo();
    this.say(`Tuning ${this.channels[i].number}…`, true);
    this.poke();
    const ch = this.channels[i];
    const sid = rid();
    let sessionPath, ratingKey = '', duration = 0;
    try {
      const mc = container(await plex.pms(`/livetv/dvrs/${ch.dvr}/channels/${encodeURIComponent(ch.id)}/tune?X-Plex-Session-Identifier=${sid}`, { method: 'POST', timeout: 30000 }));
      if (mc.status !== undefined && String(mc.status) !== '0') throw new Error(mc.message || 'The tuner is busy. Try again in a moment.');
      let meta = null;
      for (const sub of list(mc, 'MediaSubscription')) for (const grab of list(sub, 'MediaGrabOperation')) {
        const m = grab.Metadata;
        meta = Array.isArray(m) ? m[0] : m || meta;
      }
      if (!meta && list(mc, 'Metadata').length) meta = list(mc, 'Metadata')[0];
      if (!meta || !meta.key) throw new Error("Plex couldn't tune that channel. All tuners may be in use.");
      sessionPath = meta.key;
      // The show that's airing: Plex's "Now Playing" shows it by this number (without it Plex guessed something unrelated).
      ratingKey = meta.ratingKey || '';
      duration = Number(meta.duration || 0);
    } catch (e) {
      if (my === this.token && !this.closed) this.say(e.status === 500 || e.status === 503 ? 'All tuners are busy right now. Try again in a moment.' : e.message);
      return;
    }
    if (my !== this.token || this.closed) {
      plex.pms(`/:/timeline?${plex.qs({ key: sessionPath, ratingKey, state: 'stopped', time: 0, 'X-Plex-Session-Identifier': sid })}`).catch(() => {});
      return;
    }
    this.live = { sessionPath, ratingKey, duration, sid, tsession: rid() };
    const q = plex.qs({
      hasMDE: 1, path: sessionPath, mediaIndex: 0, partIndex: 0, protocol: 'hls', fastSeek: 1,
      directPlay: 0, directStream: 1, directStreamAudio: 1, copyts: 0, subtitles: 'none',
      videoQuality: 100, maxVideoBitrate: liveQuality().bitrate, videoResolution: liveQuality().res, subtitleSize: 100, audioBoost: 100,
      autoAdjustQuality: 0, mediaBufferSize: 102400, 'X-Plex-Incomplete-Segments': 1,
      session: this.live.tsession, 'X-Plex-Session-Identifier': sid,
      ...plex.identity(),
      'X-Plex-Platform': 'Chrome',
      'X-Plex-Client-Profile-Extra':
        'add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=h264&audioCodec=aac)',
      'X-Plex-Token': S.server.token,
    });
    try {
      await fetch(`${S.server.url}/video/:/transcode/universal/decision?${q}`, { headers: { Accept: 'application/json' }, cache: 'no-store', referrerPolicy: 'no-referrer' });
    } catch { /* start anyway */ }
    if (my !== this.token || this.closed) return;
    const url = `${S.server.url}/video/:/transcode/universal/start.m3u8?${q}`;
    const v = this.video;
    const Hls = await hlsReady();
    if (my !== this.token || this.closed) return;
    if (Hls && Hls.isSupported()) {
      // Stay about 12 seconds behind live: a cushion so a slow moment at the server or on the internet doesn't stall the picture.
      const hls = this.hls = new Hls({
        liveSyncDuration: 12, liveMaxLatencyDuration: 45, maxLiveSyncPlaybackRate: 1,
        maxBufferLength: 40, backBufferLength: 30,
        manifestLoadingMaxRetry: 6, levelLoadingMaxRetry: 6, fragLoadingMaxRetry: 6,
      });
      let tries = 0;
      hls.on(Hls.Events.ERROR, (_e, d) => {
        if (!d.fatal) return;
        if (d.type === Hls.ErrorTypes.MEDIA_ERROR) return hls.recoverMediaError();
        if (d.type === Hls.ErrorTypes.NETWORK_ERROR && tries++ < 3) return setTimeout(() => hls.startLoad(), 1500);
        this.say('Lost the channel. Tap ☰ and pick it again.');
      });
      hls.on(Hls.Events.MANIFEST_PARSED, () => v.play().catch(() => { this.say(''); this.playBtn.textContent = '▶'; }));
      hls.loadSource(url);
      hls.attachMedia(v);
    } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = url;
      v.play().catch(() => {});
    } else {
      this.say("This browser can't play live TV.");
    }
  }

  timeline(state) {
    if (!this.live) return;
    plex.pms(`/:/timeline?${plex.qs({ key: this.live.sessionPath, ratingKey: this.live.ratingKey, duration: this.live.duration || undefined, state, hasMDE: 1, time: Math.round((this.video.currentTime || 0) * 1000), 'X-Plex-Session-Identifier': this.live.sid })}`).catch(() => {});
    if (state === 'playing' && this.channels) this.drawInfo();
  }

  /** Lets the tuner and Plex's converter go. */
  release(leaving) {
    const l = this.live;
    this.live = null;
    if (l) {
      const stopTl = `${S.server.url}/:/timeline?${plex.qs({ key: l.sessionPath, ratingKey: l.ratingKey, state: 'stopped', time: 0, 'X-Plex-Session-Identifier': l.sid, ...plex.identity(), 'X-Plex-Token': S.server.token })}`;
      const stopTc = `${S.server.url}/video/:/transcode/universal/stop?${plex.qs({ session: l.tsession, ...plex.identity(), 'X-Plex-Token': S.server.token })}`;
      fetch(stopTl, { keepalive: !!leaving, cache: 'no-store', referrerPolicy: 'no-referrer' }).catch(() => {});
      fetch(stopTc, { keepalive: !!leaving, cache: 'no-store', referrerPolicy: 'no-referrer' }).catch(() => {});
    }
    if (this.hls) { this.hls.destroy(); this.hls = null; }
    const v = this.video;
    if (v && v.getAttribute('src')) { v.removeAttribute('src'); v.load(); }
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    this.token++;
    this.release();
    clearInterval(this.alive);
    clearTimeout(this.idle);
    document.removeEventListener('keydown', this.onKey);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.el.remove();
    document.body.style.overflow = '';
    document.title = 'DJ Streams';
  }
}
