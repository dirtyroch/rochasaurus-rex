// Recorded CC0 audio engine for Rochasaurus Rex.
// Zero synthesized oscillators, zero generated noise, zero popping/plop sounds.
// All background music loops, sound effects, and soundboard reactions are real recorded CC0/public-domain MP3s
// decoded through Web Audio API for instant low-latency playback, smooth ducking, and accurate level metering.
window.Sfx = (() => {
  const KEY = 'rr_audio_v3';
  const load = () => {
    try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; }
  };
  const saved = load();
  const cfg = {
    music: saved.music !== undefined ? !!saved.music : true,
    sfx: saved.sfx !== undefined ? !!saved.sfx : true,
    reactions: saved.reactions !== undefined ? !!saved.reactions : true,
    musicVol: typeof saved.musicVol === 'number' ? Math.min(1, Math.max(0, saved.musicVol)) : 0.42,
    sfxVol: typeof saved.sfxVol === 'number' ? Math.min(1, Math.max(0, saved.sfxVol)) : 0.85,
  };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* ignore */ } };

  const SFX_FILES = {
    click: '/audio/click.mp3',
    join: '/audio/join.mp3',
    leave: '/audio/leave.mp3',
    send: '/audio/send.mp3',
    safety: '/audio/safety.mp3',
    vote: '/audio/vote.mp3',
    versus: '/audio/versus.mp3',
    tick: '/audio/tick.mp3',
    timesup: '/audio/timesup.mp3',
    start: '/audio/start.mp3',
    drumroll: '/audio/drumroll.mp3',
    reveal: '/audio/reveal.mp3',
    sweep: '/audio/sweep.mp3',
    jinx: '/audio/jinx.mp3',
    score: '/audio/score.mp3',
    winner: '/audio/winner.mp3',
    roar: '/sounds/roar.mp3',
  };

  const TRACK_FILES = {
    lobby: '/audio/music_lobby.mp3',
    answer: '/audio/music_play.mp3',
    vote: '/audio/music_vote.mp3',
    final: '/audio/music_play.mp3',
    end: '/audio/music_lobby.mp3',
  };

  let ctx = null, master = null, musicBus = null, sfxBus = null, analyser = null, meterBuf = null;
  let desiredTrack = null;
  let activeTrack = null;
  let activeMusicNode = null;
  let activeMusicGain = null;
  let musicSwapId = 0;
  let inTension = false;
  let listeners = [];
  let silentEl = null;
  let primed = false;
  let lastScoreAt = 0;

  const rawCache = new Map();
  const bufCache = new Map();
  const loadingBuf = new Map();

  function emit() {
    const st = api.state();
    listeners.forEach(fn => { try { fn(st); } catch { /* ignore */ } });
  }

  function setSession() {
    try {
      if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
        navigator.audioSession.type = 'playback';
      }
    } catch { /* ignore */ }
  }

  function ac() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 1;
      musicBus = ctx.createGain();
      musicBus.gain.value = cfg.music ? cfg.musicVol * 0.8 : 0;
      sfxBus = ctx.createGain();
      sfxBus.gain.value = cfg.sfx ? cfg.sfxVol : 0;
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      meterBuf = new Uint8Array(analyser.fftSize);
      musicBus.connect(master);
      sfxBus.connect(master);
      master.connect(analyser);
      analyser.connect(ctx.destination);
      ctx.addEventListener('statechange', () => {
        if (ctx.state === 'running') { syncTrack(); preloadCore(); }
        emit();
      });
    }
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function applyVolumes() {
    if (!ctx) return;
    const t = ctx.currentTime;
    try {
      musicBus.gain.cancelScheduledValues(t);
      musicBus.gain.setTargetAtTime(cfg.music ? cfg.musicVol * 0.8 : 0, t, 0.04);
      sfxBus.gain.cancelScheduledValues(t);
      sfxBus.gain.setTargetAtTime(cfg.sfx ? cfg.sfxVol : 0, t, 0.03);
    } catch { /* ignore */ }
  }

  function duck(amount = 0.4, hold = 0.9) {
    if (!ctx || !musicBus || !cfg.music) return;
    const base = cfg.musicVol * 0.8;
    const t = ctx.currentTime;
    try {
      musicBus.gain.cancelScheduledValues(t);
      musicBus.gain.setValueAtTime(musicBus.gain.value, t);
      musicBus.gain.linearRampToValueAtTime(base * amount, t + 0.04);
      musicBus.gain.setValueAtTime(base * amount, t + hold);
      musicBus.gain.linearRampToValueAtTime(base, t + hold + 0.35);
    } catch { /* ignore */ }
  }

  function fetchRaw(url) {
    if (rawCache.has(url)) return rawCache.get(url);
    const p = fetch(url)
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
    rawCache.set(url, p);
    return p;
  }

  function loadBuffer(url) {
    if (bufCache.has(url)) return Promise.resolve(bufCache.get(url));
    if (loadingBuf.has(url)) return loadingBuf.get(url);
    const c = ac();
    if (!c) return Promise.resolve(null);
    const p = fetchRaw(url)
      .then(ab => (ab ? c.decodeAudioData(ab.slice(0)) : null))
      .then(buf => {
        if (buf) bufCache.set(url, buf);
        loadingBuf.delete(url);
        return buf;
      })
      .catch(() => { loadingBuf.delete(url); return null; });
    loadingBuf.set(url, p);
    return p;
  }

  function preloadCore() {
    Object.values(SFX_FILES).forEach(url => { loadBuffer(url); });
    const list = window.REACTIONS || [];
    list.forEach(r => { if (r.file) loadBuffer('/' + r.file.replace(/^\//, '')); });
  }

  // Kick off background HTTP prefetch immediately so clips are instant on first gesture
  setTimeout(() => {
    Object.values(SFX_FILES).forEach(fetchRaw);
    Object.values(TRACK_FILES).forEach(fetchRaw);
    (window.REACTIONS || []).forEach(r => { if (r.file) fetchRaw('/' + r.file.replace(/^\//, '')); });
  }, 50);

  function stopMusicNode(fade = 0.25) {
    const node = activeMusicNode;
    const gain = activeMusicGain;
    activeMusicNode = null;
    activeMusicGain = null;
    activeTrack = null;
    if (!node) return;
    try {
      if (ctx && gain) {
        const t = ctx.currentTime;
        gain.gain.cancelScheduledValues(t);
        gain.gain.setValueAtTime(gain.gain.value, t);
        gain.gain.linearRampToValueAtTime(0.0001, t + fade);
        setTimeout(() => { try { node.stop(); node.disconnect(); gain.disconnect(); } catch { /* ignore */ } }, Math.ceil(fade * 1000) + 60);
      } else {
        node.stop();
        node.disconnect();
      }
    } catch { /* ignore */ }
  }

  function syncTrack() {
    if (!cfg.music || !desiredTrack || !ctx || ctx.state !== 'running') {
      if (!cfg.music || !desiredTrack) stopMusicNode(0.2);
      return;
    }
    const url = TRACK_FILES[desiredTrack] || TRACK_FILES.lobby;
    if (activeTrack === desiredTrack && activeMusicNode) {
      try { activeMusicNode.playbackRate.setTargetAtTime(inTension ? 1.07 : 1.0, ctx.currentTime, 0.12); } catch { /* ignore */ }
      return;
    }
    const swap = ++musicSwapId;
    const want = desiredTrack;
    loadBuffer(url).then(buf => {
      if (swap !== musicSwapId || !buf || !ctx || ctx.state !== 'running' || !cfg.music || desiredTrack !== want) return;
      stopMusicNode(0.2);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.playbackRate.value = inTension ? 1.07 : 1.0;
      const g = ctx.createGain();
      const t = ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(1, t + 0.35);
      src.connect(g);
      g.connect(musicBus);
      src.start(0);
      activeMusicNode = src;
      activeMusicGain = g;
      activeTrack = want;
      emit();
    });
  }

  function playClip(url, opts = {}) {
    if (!cfg.sfx && !opts.isReaction) return;
    if (opts.isReaction && (!cfg.sfx || !cfg.reactions)) return;
    const c = ac();
    if (!c || c.state !== 'running') return;
    if (opts.duck) duck(opts.duck[0], opts.duck[1]);
    loadBuffer(url).then(buf => {
      if (!buf || !ctx || ctx.state !== 'running') return;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      if (opts.rate) src.playbackRate.value = opts.rate;
      const g = ctx.createGain();
      g.gain.value = opts.gain != null ? opts.gain : 1;
      src.connect(g);
      g.connect(sfxBus);
      src.start(0);
    });
  }

  function silentWavURL() {
    // 0.25s silent 8kHz mono PCM wav so iOS keeps Web Audio alive in playback mode
    const samples = 2000, buf = new ArrayBuffer(44 + samples * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + samples * 2, true); w(8, 'WAVE');
    w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    w(36, 'data'); v.setUint32(40, samples * 2, true);
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }

  function keepSilentTrack() {
    try {
      if (!silentEl) {
        silentEl = document.createElement('audio');
        silentEl.setAttribute('playsinline', '');
        silentEl.setAttribute('webkit-playsinline', '');
        silentEl.setAttribute('x-webkit-airplay', 'deny');
        silentEl.preload = 'auto';
        silentEl.loop = true;
        silentEl.src = silentWavURL();
      }
      if (silentEl.paused) { const p = silentEl.play(); if (p && p.catch) p.catch(() => {}); }
    } catch { /* ignore */ }
  }

  function prime() {
    if (primed || !ctx) return;
    try {
      const b = ctx.createBuffer(1, 1, 22050);
      const s = ctx.createBufferSource();
      s.buffer = b;
      s.connect(ctx.destination);
      s.start(0);
      primed = true;
    } catch { /* ignore */ }
  }

  function wake() {
    if (!ctx) return;
    if (ctx.state === 'suspended' || ctx.state === 'interrupted') {
      ctx.resume().then(() => { syncTrack(); emit(); }).catch(() => {});
    } else if (ctx.state === 'running') {
      syncTrack();
    }
  }

  const reactionMap = new Map((window.REACTIONS || []).map(r => [r.id, r]));

  const api = {
    unlock() {
      setSession();
      ac();
      prime();
      keepSilentTrack();
      if (ctx && ctx.state === 'running') { syncTrack(); preloadCore(); }
      emit();
    },
    state() {
      return {
        running: !!(ctx && ctx.state === 'running'),
        track: activeTrack || desiredTrack || null,
        music: cfg.music,
        sfx: cfg.sfx,
        reactions: cfg.reactions,
        musicVol: cfg.musicVol,
        sfxVol: cfg.sfxVol,
      };
    },
    level() {
      if (!analyser || !meterBuf || !ctx || ctx.state !== 'running') return 0;
      analyser.getByteTimeDomainData(meterBuf);
      let sum = 0;
      for (let i = 0; i < meterBuf.length; i++) {
        const d = (meterBuf[i] - 128) / 128;
        sum += d * d;
      }
      return Math.sqrt(sum / meterBuf.length);
    },
    onChange(fn) { listeners.push(fn); },
    music(name) {
      desiredTrack = name || null;
      syncTrack();
      emit();
    },
    tension(on) {
      inTension = !!on;
      if (activeMusicNode && ctx) {
        try { activeMusicNode.playbackRate.setTargetAtTime(inTension ? 1.07 : 1.0, ctx.currentTime, 0.12); } catch { /* ignore */ }
      }
    },
    setMusic(on) { cfg.music = !!on; save(); applyVolumes(); syncTrack(); emit(); },
    setSfx(on) { cfg.sfx = !!on; save(); applyVolumes(); emit(); },
    setMusicVol(v) { cfg.musicVol = Math.min(1, Math.max(0, Number(v) || 0)); if (cfg.musicVol > 0 && !cfg.music) cfg.music = true; save(); applyVolumes(); syncTrack(); emit(); },
    setSfxVol(v) { cfg.sfxVol = Math.min(1, Math.max(0, Number(v) || 0)); if (cfg.sfxVol > 0 && !cfg.sfx) cfg.sfx = true; save(); applyVolumes(); emit(); },
    toggleReactions() { cfg.reactions = !cfg.reactions; save(); emit(); },

    // Recorded CC0 SFX (zero oscillators, zero pop/plop sounds)
    tap() { playClip(SFX_FILES.click, { gain: 0.7 }); },
    click() { playClip(SFX_FILES.click, { gain: 0.7 }); },
    join() { playClip(SFX_FILES.join, { gain: 0.85 }); },
    leave() { playClip(SFX_FILES.leave, { gain: 0.75 }); },
    send() { playClip(SFX_FILES.send, { gain: 0.9 }); },
    safety() { playClip(SFX_FILES.safety, { gain: 0.85 }); },
    vote() { playClip(SFX_FILES.vote, { gain: 0.95 }); },
    versus() { playClip(SFX_FILES.versus, { gain: 0.95 }); },
    tick(secs) { playClip(SFX_FILES.tick, { gain: secs <= 3 ? 0.95 : 0.7, rate: secs <= 3 ? 1.12 : 1.0 }); },
    timesUp() { playClip(SFX_FILES.timesup, { gain: 0.95, duck: [0.4, 0.7] }); },
    start() { playClip(SFX_FILES.start, { gain: 1.0, duck: [0.35, 1.0] }); },
    roar() { playClip(SFX_FILES.roar, { gain: 1.1, duck: [0.35, 0.9] }); },
    drumroll(d = 0.8) { playClip(SFX_FILES.drumroll, { gain: 0.95, duck: [0.35, d + 0.3] }); },
    reveal() { playClip(SFX_FILES.reveal, { gain: 1.0, duck: [0.35, 1.0] }); },
    sweep() { playClip(SFX_FILES.sweep, { gain: 1.15, duck: [0.25, 1.5] }); },
    jinx() { playClip(SFX_FILES.jinx, { gain: 1.0, duck: [0.35, 1.0] }); },
    score() {
      const nowMs = performance.now();
      if (nowMs - lastScoreAt < 110) return;
      lastScoreAt = nowMs;
      playClip(SFX_FILES.score, { gain: 0.45, rate: 0.95 + Math.random() * 0.14 });
    },
    winner() { playClip(SFX_FILES.winner, { gain: 1.05, duck: [0.25, 2.2] }); },
    playReaction(id) {
      const r = reactionMap.get(id);
      if (!r || !r.file) return;
      playClip('/' + r.file.replace(/^\//, ''), { isReaction: true, duck: r.duck, gain: r.gain != null ? r.gain : 1 });
    },
    _debug: {
      ctx: () => ctx,
      track: () => activeTrack,
      buffers: () => bufCache.size,
    },
  };

  function onGesture() {
    setSession();
    ac();
    prime();
    keepSilentTrack();
    if (ctx && ctx.state === 'running') { syncTrack(); preloadCore(); }
  }
  ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'click', 'keydown'].forEach(ev =>
    window.addEventListener(ev, onGesture, { capture: true, passive: true })
  );
  setSession();
  function onVisible() {
    if (document.hidden) {
      if (ctx && ctx.state === 'running') ctx.suspend().catch(() => {});
      if (silentEl && !silentEl.paused) { try { silentEl.pause(); } catch { /* ignore */ } }
    } else {
      wake();
      keepSilentTrack();
    }
  }
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', () => { if (!document.hidden) { wake(); keepSilentTrack(); } });
  window.addEventListener('focus', () => wake());

  return api;
})();
