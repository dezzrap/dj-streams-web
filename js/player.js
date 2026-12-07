// The player: plays the file as it is when the browser can, otherwise Plex converts it as it plays (HLS).
// It resumes where you left off and keeps Plex told where you are, so Continue Watching stays right everywhere.
import * as plex from './plex.js';
import { S } from './plex.js';
import { h, clear, clock, toast } from './ui.js';

const QUALITIES = [
  { id: 'original', name: 'Original (best)', bitrate: 0 },
  { id: '20', name: '1080p · 20 Mbps', bitrate: 20000, res: '1920x1080' },
  { id: '8', name: '1080p · 8 Mbps', bitrate: 8000, res: '1920x1080' },
  { id: '4', name: '720p · 4 Mbps', bitrate: 4000, res: '1280x720' },
  { id: '2', name: '720p · 2 Mbps', bitrate: 2000, res: '1280x720' },
  { id: '1', name: '480p · 1 Mbps', bitrate: 1000, res: '720x480' },
];
const ASPECTS = [{ id: 'fit', name: 'Fit (whole picture)' }, { id: 'zoom', name: 'Zoom (fill the screen)' }, { id: 'stretch', name: 'Stretch' }];

let P = null;   // the one player that's open

export function closePlayer() {
  if (!P) return;
  const p = P;
  P = null;
  p.stop();
}

window.addEventListener('pagehide', () => { if (P) P.report('stopped', true); });

export async function play(key, { from = 'resume', back }) {
  closePlayer();
  const me = new Player(key, from, back);
  P = me;
  await me.open();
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

function rid() { return crypto.randomUUID().replace(/-/g, '').slice(0, 24); }

class Player {
  constructor(key, from, back) {
    this.key = key;
    this.from = from;
    this.goBack = back;
    this.session = rid();
    this.base = 0;          // where the converted stream starts, in seconds
    this.mode = 'direct';
    this.hls = null;
    this.timers = [];
    this.lastReport = 0;
    this.closed = false;
  }

  // ---------------------------------------------------------------- Building the screen

  build() {
    const v = this.video = h('video', { playsInline: true, autoplay: true, preload: 'auto' });
    v.setAttribute('playsinline', '');
    const pr = plex.prefs();
    this.setAspect((pr.aspect || {})[this.key] || pr.aspectDefault || 'fit', false);
    this.title = h('b');
    this.sub = h('span');
    this.time = h('span', { text: '0:00' });
    this.total = h('span', { text: '0:00' });
    this.seek = h('input', { type: 'range', min: 0, max: 1000, value: 0, step: 1, 'aria-label': 'Position' });
    this.playBtn = h('button.pb.big', { 'aria-label': 'Play or pause' }, '❚❚');
    this.muteBtn = h('button.pb.volb', { 'aria-label': 'Mute' }, '🔊');
    this.vol = h('input.vol', { type: 'range', min: 0, max: 1, step: 0.05, value: pr.volume ?? 1, 'aria-label': 'Volume' });
    this.msg = h('div.msg');
    this.panel = h('div.panel', { hidden: true });
    this.nextBox = h('div.next', { hidden: true });
    this.el = h('div', { id: 'player', tabindex: -1 },
      v,
      h('div.ui', {},
        h('div.ptop', {},
          h('button.pb', { 'aria-label': 'Back', on: { click: () => this.leave() } }, '←'),
          h('div.ttl', {}, this.title, this.sub)),
        h('div.pbot', {},
          h('div.seek', {}, this.time, this.seek, this.total),
          h('div.ctl', {},
            h('button.pb', { 'aria-label': 'Back 10 seconds', on: { click: () => this.jump(-10) } }, '↺'),
            this.playBtn,
            h('button.pb', { 'aria-label': 'Forward 30 seconds', on: { click: () => this.jump(30) } }, '↻'),
            this.muteBtn, this.vol,
            h('span.sp'),
            this.shuffleBtn = h('button.pb.mode', { on: { click: () => this.toggleShuffle() } }, '⤨'),
            this.repeatBtn = h('button.pb.mode', { on: { click: () => this.cycleRepeat() } }, '⟲'),
            h('button.pb', { 'aria-label': 'Audio, subtitles and picture', title: 'Audio, subtitles, picture', on: { click: e => { e.stopPropagation(); this.togglePanel(); } } }, '⚙'),
            h('button.pb', { 'aria-label': 'Full screen', on: { click: () => this.fullscreen() } }, '⛶')))),
      this.msg, this.panel, this.nextBox);
    v.volume = Number(this.vol.value);
    this.drawModes();
    document.body.append(this.el);
    document.body.style.overflow = 'hidden';
    this.el.focus();

    // Controls
    this.playBtn.addEventListener('click', () => this.toggle());
    v.addEventListener('click', () => { if (!this.panel.hidden) return this.togglePanel(false); matchMedia('(hover: none)').matches ? this.poke(true) : this.toggle(); });
    v.addEventListener('dblclick', () => this.fullscreen());
    this.muteBtn.addEventListener('click', () => { v.muted = !v.muted; this.drawVol(); });
    this.vol.addEventListener('input', () => { v.volume = Number(this.vol.value); v.muted = false; plex.prefs().volume = v.volume; plex.save(); this.drawVol(); });
    this.seeking = false;
    this.seek.addEventListener('input', () => { this.seeking = true; this.time.textContent = clock(this.seek.value / 1000 * this.duration); });
    this.seek.addEventListener('change', () => { this.seeking = false; this.seekTo(this.seek.value / 1000 * this.duration); });
    v.addEventListener('play', () => { this.playBtn.textContent = '❚❚'; this.report('playing'); });
    v.addEventListener('pause', () => { this.playBtn.textContent = '▶'; if (!v.ended) this.report('paused'); this.poke(); });
    v.addEventListener('waiting', () => this.say('', true));
    v.addEventListener('playing', () => { this.say(''); this.ready = true; });
    v.addEventListener('timeupdate', () => this.tick());
    v.addEventListener('ended', () => this.ended());
    v.addEventListener('error', () => this.videoError());
    this.onKey = e => this.key_(e);
    document.addEventListener('keydown', this.onKey);
    this.el.addEventListener('mousemove', () => this.poke());
    this.el.addEventListener('touchstart', () => this.poke(), { passive: true });
    this.poke();
    this.timers.push(setInterval(() => { if (!v.paused) this.report('playing'); }, 10000));
  }

  say(text, spin) {
    clear(this.msg);
    if (spin) this.msg.append(h('div.spin'));
    if (text) this.msg.append(h('p', { text }));
  }

  poke(show) {
    this.el.classList.remove('idle');
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.video && !this.video.paused && this.panel.hidden) this.el.classList.add('idle');
    }, show ? 4000 : 3000);
  }

  drawVol() {
    const v = this.video;
    this.muteBtn.textContent = v.muted || v.volume === 0 ? '🔇' : '🔊';
  }

  // ---------------------------------------------------------------- Opening an item

  async open() {
    this.build();
    this.say('', true);
    try {
      this.meta = await plex.metadata(this.key);
    } catch (e) {
      return this.say(e.message);
    }
    if (this.closed) return;
    const m = this.meta;
    this.title.textContent = m.type === 'episode' ? m.grandparentTitle : m.title;
    this.sub.textContent = m.type === 'episode' ? `S${m.parentIndex} E${m.index} · ${m.title}` : (m.year ? String(m.year) : '');
    document.title = `${this.title.textContent} · DJ Streams`;
    this.media = (m.Media || [])[0];
    this.part = this.media && (this.media.Part || [])[0];
    if (!this.part) return this.say("Plex doesn't have a playable file for this.");
    this.duration = (m.duration || this.media.duration || 0) / 1000;
    this.total.textContent = clock(this.duration * 1000);
    const streams = this.part.Stream || [];
    this.audios = streams.filter(s => s.streamType === 2);
    this.subs = streams.filter(s => s.streamType === 3);
    this.audio = this.audios.find(s => s.selected) || this.audios[0] || null;
    this.subtitle = this.subs.find(s => s.selected) || null;
    const start = this.from === 'resume' ? (m.viewOffset || 0) / 1000 : 0;
    await this.start(start);
  }

  quality() {
    return QUALITIES.find(q => q.id === (plex.prefs().quality || 'original')) || QUALITIES[0];
  }

  /** Can this browser play the file just as it is? */
  canDirect() {
    if (this.subtitle || this.quality().bitrate) return false;
    // The browser always plays a file's first audio track, so another choice needs Plex.
    if (this.audio && this.audios.length > 1 && this.audio !== this.audios[0]) return false;
    const c = String(this.part.container || this.media.container || '').toLowerCase();
    const vc = String(this.media.videoCodec || '').toLowerCase();
    const ac = String((this.audio && this.audio.codec) || this.media.audioCodec || '').toLowerCase();
    const V = { h264: 'avc1.640028', hevc: 'hvc1.1.6.L120.90', av1: 'av01.0.08M.08', vp9: 'vp09.00.40.08', vp8: 'vp8' }[vc];
    const A = { aac: 'mp4a.40.2', mp3: 'mp4a.69', ac3: 'ac-3', eac3: 'ec-3', flac: 'flac', opus: 'opus', vorbis: 'vorbis' }[ac];
    if (!V || (!A && ac)) return false;
    let type;
    if (['mp4', 'm4v', 'mov'].includes(c)) type = 'video/mp4';
    else if (c === 'webm') type = 'video/webm';
    else return false;
    const codecs = [V, A].filter(Boolean).join(', ');
    return this.video.canPlayType(`${type}; codecs="${codecs}"`) !== '';
  }

  async start(at) {
    this.ready = false;
    this.stopStream();
    this.time.textContent = clock(at * 1000);
    if (this.duration) this.seek.value = Math.round(at / this.duration * 1000);
    this.say('', true);
    this.nextBox.hidden = true;
    const v = this.video;
    this.startAt = at;
    this.ready = false;
    if (this.canDirect()) {
      this.mode = 'direct';
      this.base = 0;
      v.src = plex.signed(this.part.key);
      v.addEventListener('loadedmetadata', () => { if (at > 1) v.currentTime = at; }, { once: true });
      this.play();
      return;
    }
    // Plex converts it as it plays.
    // Plex's playlist covers the whole movie and marks where to begin (EXT-X-START), so times are the movie's own.
    this.mode = 'hls';
    this.session = rid();
    this.base = 0;
    const url = await this.transcodeUrl(at);
    if (this.closed) return;
    // hls.js first: it honours Plex's start mark. The browser's own HLS player is for iPhones, which can't run hls.js.
    const Hls = await hlsReady();
    if (this.closed) return;
    if ((!Hls || !Hls.isSupported()) && v.canPlayType('application/vnd.apple.mpegurl')) {
      v.src = url;
      v.addEventListener('loadedmetadata', () => { if (at > 1 && v.currentTime < at - 5) v.currentTime = at; }, { once: true });
      this.play();
      return;
    }
    if (!Hls || !Hls.isSupported()) {
      return this.say("This browser can't play this video. Try Safari, or ask DJ to add the player library.");
    }
    const hls = this.hls = new Hls({ maxBufferLength: 60, maxMaxBufferLength: 120, backBufferLength: 60, fragLoadingMaxRetry: 6, startPosition: at });
    hls.on(Hls.Events.ERROR, (_e, d) => {
      if (!d.fatal) return;
      if (d.type === Hls.ErrorTypes.NETWORK_ERROR && !this.retried) { this.retried = true; return this.start(this.pos()); }
      if (d.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return; }
      this.say("Plex couldn't convert this video. Try a lower quality from ⚙.");
    });
    hls.loadSource(url);
    hls.attachMedia(v);
    hls.on(Hls.Events.MANIFEST_PARSED, () => this.play());
  }

  async transcodeUrl(at) {
    const q = this.quality();
    const id = plex.identity();
    const params = {
      hasMDE: 1, path: `/library/metadata/${this.key}`, mediaIndex: 0, partIndex: 0, protocol: 'hls', fastSeek: 1,
      directPlay: 0, directStream: 1, directStreamAudio: 1, copyts: 1,
      videoQuality: 100, maxVideoBitrate: q.bitrate || 20000, videoResolution: q.res || '1920x1080',
      subtitleSize: 100, audioBoost: 100, autoAdjustQuality: 0, mediaBufferSize: 102400,
      offset: Math.floor(at), session: this.session, 'X-Plex-Session-Identifier': this.session,
      subtitles: this.subtitle ? 'burn' : 'none',
      ...id,
      'X-Plex-Platform': 'Chrome',
      'X-Plex-Client-Profile-Extra':
        'add-transcode-target(type=videoProfile&context=streaming&protocol=hls&container=mpegts&videoCodec=h264&audioCodec=aac)'
        + '+add-limitation(scope=videoAudioCodec&scopeName=aac&type=upperBound&name=audio.channels&value=2)',
      'X-Plex-Token': S.server.token,
    };
    const query = plex.qs(params);
    // Newer Plex servers refuse a conversion that skipped asking for a decision first.
    try {
      await fetch(`${S.server.url}/video/:/transcode/universal/decision?${query}`, { headers: { Accept: 'application/json' }, cache: 'no-store', referrerPolicy: 'no-referrer' });
    } catch { /* start anyway */ }
    return `${S.server.url}/video/:/transcode/universal/start.m3u8?${query}`;
  }

  play() {
    const p = this.video.play();
    if (p && p.catch) p.catch(() => { this.say(''); this.playBtn.textContent = '▶'; this.poke(); });
  }

  /** Where we are in the whole movie, in seconds. */
  pos() {
    // Until the video is really playing, we're still where we asked to start.
    if (!this.ready) return this.startAt || 0;
    return this.base + (this.video ? this.video.currentTime || 0 : 0);
  }

  tick() {
    if (this.seeking) return;
    const p = this.pos();
    this.time.textContent = clock(p * 1000);
    if (this.duration) this.seek.value = Math.round(p / this.duration * 1000);
    if (!this.video.paused && Date.now() - this.lastReport > 10000) this.report('playing');
  }

  // ---------------------------------------------------------------- Moving around

  toggle() {
    const v = this.video;
    if (v.paused) this.play(); else v.pause();
    this.poke();
  }

  jump(sec) { this.seekTo(this.pos() + sec); this.poke(); }

  seekTo(sec) {
    sec = Math.max(0, Math.min(this.duration ? this.duration - 2 : sec, sec));
    const v = this.video;
    if (this.mode === 'direct') { v.currentTime = sec; return; }
    // Inside what Plex has laid out already: just move. Otherwise start the conversion again from there.
    const local = sec - this.base;
    if (local >= 0 && isFinite(v.duration) && local < v.duration - 1) { v.currentTime = local; return; }
    this.start(sec);
  }

  key_(e) {
    if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && e.target.type !== 'range') return;
    const k = e.key;
    if (k === ' ' || k === 'k') { e.preventDefault(); this.toggle(); }
    else if (k === 'ArrowLeft' || k === 'j') { e.preventDefault(); this.jump(-10); }
    else if (k === 'ArrowRight' || k === 'l') { e.preventDefault(); this.jump(30); }
    else if (k === 'f') this.fullscreen();
    else if (k === 'm') { this.video.muted = !this.video.muted; this.drawVol(); }
    else if (k === 'Escape' && !document.fullscreenElement) { if (!this.panel.hidden) this.togglePanel(false); else this.leave(); }
    this.poke();
  }

  fullscreen() {
    const el = this.el;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (el.requestFullscreen) el.requestFullscreen().catch(() => {});
    else if (this.video.webkitEnterFullscreen) this.video.webkitEnterFullscreen();   // iPhone
  }

  // ---------------------------------------------------------------- Audio, subtitles, picture, quality

  togglePanel(force) {
    const open = force === undefined ? this.panel.hidden : force;
    this.panel.hidden = !open;
    if (!open) return this.poke();
    const sec = (title, items) => [h('h4', { text: title }), ...items];
    const opt = (name, on, fn) => h('button' + (on ? '.on' : ''), { on: { click: fn } }, h('span', { text: name }));
    const pr = plex.prefs();
    const aspect = (pr.aspect || {})[this.key] || pr.aspectDefault || 'fit';
    clear(this.panel).append(
      ...(this.audios.length > 1 ? sec('Audio', this.audios.map(a => opt(a.extendedDisplayTitle || a.displayTitle || a.language || 'Track', a === this.audio, () => this.chooseAudio(a)))) : []),
      ...sec('Subtitles', [opt('Off', !this.subtitle, () => this.chooseSub(null)),
        ...this.subs.map(s => opt(s.extendedDisplayTitle || s.displayTitle || s.language || 'Subtitles', s === this.subtitle, () => this.chooseSub(s)))]),
      ...sec('Picture', ASPECTS.map(a => opt(a.name, a.id === aspect, () => { this.setAspect(a.id, true); this.togglePanel(true); }))),
      ...sec('Quality', QUALITIES.map(q => opt(q.name, q.id === this.quality().id, () => {
        plex.prefs().quality = q.id; plex.save(); this.togglePanel(false); this.start(this.pos());
      }))),
      h('h4', { text: this.mode === 'direct' ? 'Playing the original file' : 'Plex is converting this video' }));
    this.el.classList.remove('idle');
  }

  setAspect(id, remember) {
    this.video.classList.toggle('zoom', id === 'zoom');
    this.video.classList.toggle('stretch', id === 'stretch');
    if (remember) {
      const pr = plex.prefs();
      pr.aspect = { ...(pr.aspect || {}), [this.key]: id };
      // Keep the list small: the last 200 choices.
      const keys = Object.keys(pr.aspect);
      if (keys.length > 200) delete pr.aspect[keys[0]];
      plex.save();
    }
  }

  async chooseAudio(a) {
    this.audio = a;
    this.togglePanel(false);
    await this.remember({ audioStreamID: a.id });
    this.start(this.pos());
  }

  async chooseSub(s) {
    this.subtitle = s;
    this.togglePanel(false);
    await this.remember({ subtitleStreamID: s ? s.id : 0 });
    this.start(this.pos());
  }

  /** Plex keeps the choice for this file, like its own apps do. */
  async remember(q) {
    try { await plex.pms(`/library/parts/${this.part.id}?${plex.qs({ ...q, allParts: 1 })}`, { method: 'PUT' }); }
    catch (e) { toast("Couldn't save that choice in Plex, but it will play."); }
  }

  // ---------------------------------------------------------------- Telling Plex where we are

  report(state, leaving) {
    // Nothing is sent until the video is really playing at the right spot, so a slow start can't wipe the resume point.
    if (!this.meta || !S.server || !this.ready) return;
    if (this.closed && state !== 'stopped') return;
    this.lastReport = Date.now();
    const q = {
      ratingKey: this.key, key: `/library/metadata/${this.key}`, state,
      time: Math.round(this.pos() * 1000), duration: Math.round(this.duration * 1000),
      'X-Plex-Session-Identifier': this.session,
    };
    if (leaving) {
      const url = `${S.server.url}/:/timeline?${plex.qs({ ...q, ...plex.identity(), 'X-Plex-Token': S.server.token })}`;
      fetch(url, { keepalive: true, cache: 'no-store', referrerPolicy: 'no-referrer' }).catch(() => {});
      if (this.mode === 'hls') fetch(`${S.server.url}/video/:/transcode/universal/stop?${plex.qs({ session: this.session, ...plex.identity(), 'X-Plex-Token': S.server.token })}`, { keepalive: true }).catch(() => {});
      return;
    }
    plex.pms(`/:/timeline?${plex.qs(q)}`).catch(() => {});
  }

  stopStream() {
    const v = this.video;
    // Tell Plex to stop converting (checked before the video is cleared, which forgets the stream).
    if (this.mode === 'hls' && this.session && (this.hls || (v && v.getAttribute('src')))) {
      plex.pms(`/video/:/transcode/universal/stop?session=${this.session}`).catch(() => {});
    }
    if (this.hls) { this.hls.destroy(); this.hls = null; }
    this.retried = false;
    if (v) { v.removeAttribute('src'); v.load(); }
  }

  videoError() {
    if (this.closed || !this.video.getAttribute('src') && !this.hls) return;
    if (this.mode === 'direct') {
      // The browser couldn't play the original after all: let Plex convert it.
      this.forceHls = true;
      const at = this.pos();
      this.canDirect = () => false;
      return this.start(at);
    }
    if (!this.hls) this.say("This video couldn't play. Try a lower quality from ⚙.");
  }

  // ---------------------------------------------------------------- Repeat and shuffle (kept for next time)

  toggleShuffle() {
    const pr = plex.prefs();
    pr.shuffle = !pr.shuffle; plex.save();
    this.drawModes();
    toast(pr.shuffle ? 'Shuffle on: the next episode is a random one from this show' : 'Shuffle off');
  }

  /** Off → Repeat all (the show starts over after its last episode) → Repeat this one → off. */
  cycleRepeat() {
    const pr = plex.prefs();
    pr.repeat = pr.repeat === 'all' ? 'one' : pr.repeat === 'one' ? 'off' : 'all'; plex.save();
    this.drawModes();
    toast(pr.repeat === 'all' ? 'Repeat all' : pr.repeat === 'one' ? 'Repeat this one' : 'Repeat off');
  }

  drawModes() {
    const pr = plex.prefs(), r = pr.repeat || 'off';
    this.shuffleBtn.classList.toggle('on', !!pr.shuffle);
    const label = (b, t) => { b.title = t; b.setAttribute('aria-label', t); };
    label(this.shuffleBtn, pr.shuffle ? 'Shuffle: on' : 'Shuffle: off');
    this.repeatBtn.classList.toggle('on', r !== 'off');
    this.repeatBtn.textContent = r === 'one' ? '⟲1' : '⟲';
    label(this.repeatBtn, r === 'all' ? 'Repeat: all' : r === 'one' ? 'Repeat: this one' : 'Repeat: off');
  }

  // ---------------------------------------------------------------- The end, and the next episode

  async ended() {
    this.report('stopped');
    const m = this.meta, pr = plex.prefs(), r = pr.repeat || 'off';
    // Repeat this one (and Repeat all on a movie): play it again from the start.
    if (r === 'one' || (r === 'all' && m.type !== 'episode')) return this.start(0);
    if (m.type !== 'episode') return this.leave();
    let next = null;
    try {
      const all = (await plex.items(`/library/metadata/${m.grandparentRatingKey}/allLeaves`)).filter(e => (e.parentIndex || 0) > 0);
      const i = all.findIndex(e => String(e.ratingKey) === String(this.key));
      if (pr.shuffle && all.length > 1) {
        // A random episode not played yet in this shuffle; when they've all been played, start a new round.
        let seen = [];
        try { seen = JSON.parse(sessionStorage.getItem('djShuffle:' + m.grandparentRatingKey) || '[]'); } catch { /* none */ }
        seen.push(String(this.key));
        let left = all.filter(e => !seen.includes(String(e.ratingKey)));
        if (!left.length) { seen = [String(this.key)]; left = all.filter(e => String(e.ratingKey) !== String(this.key)); }
        sessionStorage.setItem('djShuffle:' + m.grandparentRatingKey, JSON.stringify(seen));
        next = left[Math.floor(Math.random() * left.length)];
      } else {
        next = i >= 0 ? all[i + 1] : null;
        if (!next && r === 'all') next = all[0];   // Repeat all: back to the first episode
      }
    } catch { /* no next */ }
    if (!next || this.closed) return this.leave();
    let n = 10;
    const count = h('span', { text: `in ${n}` });
    const why = pr.shuffle ? 'Shuffle · up next ' : 'Up next ';
    clear(this.nextBox).append(
      h('div.th', { bg: plex.art(next.thumb, 300, 170) }),
      h('div', {}, h('div.muted.small', {}, why, count),
        h('b', { text: `S${next.parentIndex} E${next.index} · ${next.title}` }),
        h('div.row-btns', {},
          h('button.btn.main', { on: { click: () => goNext() } }, '▶ Play now'),
          h('button.btn.ghost', { on: { click: () => { clearInterval(t); this.leave(); } } }, 'Back'))));
    this.nextBox.hidden = false;
    this.el.classList.remove('idle');
    const goNext = () => { clearInterval(t); location.replace(`#/play/${next.ratingKey}?from=start`); };
    const t = setInterval(() => { n--; count.textContent = `in ${n}`; if (n <= 0) goNext(); }, 1000);
    this.timers.push(t);
  }

  leave() {
    this.goBack();
  }

  stop() {
    if (this.closed) return;
    this.closed = true;
    if (this.meta && this.video && !this.video.ended) this.report('stopped');
    this.ready = false;
    this.stopStream();
    for (const t of this.timers) clearInterval(t);
    clearTimeout(this.idleTimer);
    document.removeEventListener('keydown', this.onKey);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.el.remove();
    document.body.style.overflow = '';
    document.title = 'DJ Streams';
  }
}
