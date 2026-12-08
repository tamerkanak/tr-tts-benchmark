// Audio-reactive orb in the rail. app.js passes its one shared <audio> to Orb.listen()
// before the first play; from then on every clip goes through an AnalyserNode and the
// orb follows its level and three frequency bands. With no audio it breathes slowly;
// Orb.pulse() gives it a short swell without audio.
(() => {
  const S = { ctx: null, an: null, wave: null, freq: null, hooked: new WeakSet() };

  function ensure() {
    if (!S.ctx) {
      const C = window.AudioContext || window.webkitAudioContext;
      if (!C) return null;
      S.ctx = new C();
      S.an = S.ctx.createAnalyser();
      S.an.fftSize = 1024;
      S.an.smoothingTimeConstant = 0.82;
      S.an.connect(S.ctx.destination);
      S.wave = new Uint8Array(S.an.fftSize);
      S.freq = new Uint8Array(S.an.frequencyBinCount);
    }
    if (S.ctx.state === "suspended") S.ctx.resume().catch(() => {});
    return S.ctx;
  }
  // browsers only start audio after a user gesture, so open the context on the first one
  for (const ev of ["pointerdown", "keydown"]) window.addEventListener(ev, ensure, { passive: true, capture: true });

  async function listen(el) {
    if (S.hooked.has(el)) return;
    const ctx = ensure();
    if (!ctx) return;
    if (ctx.state !== "running") {
      await Promise.race([ctx.resume().catch(() => {}), new Promise((r) => setTimeout(r, 300))]);
    }
    // routing into a context that is not running would mute the clip: play it directly instead
    if (ctx.state !== "running") return;
    try {
      ctx.createMediaElementSource(el).connect(S.an);
      S.hooked.add(el);
    } catch (e) { /* already routed elsewhere */ }
  }

  // ------------------------------------------------------------------ drawing
  const TAU = Math.PI * 2;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const LAYERS = [
    { rgb: [37, 125, 224], k: 1.0, ph: 0.0, band: 0 },  // the page's blue follows the lows
    { rgb: [124, 92, 255], k: 1.3, ph: 2.1, band: 1 },  // violet follows the mids
    { rgb: [45, 212, 191], k: 0.8, ph: 4.2, band: 2 },  // teal follows the highs
  ];
  let level = 0;
  let bands = [0, 0, 0];
  let fake = null;  // [level, [low, mid, high]] set from the console to preview the look
  let kick = 0;     // a short pulse with no audio, e.g. when a runner finishes the speed race

  function measure() {
    if (fake) return fake;
    if (!S.an) return [0, [0, 0, 0]];
    S.an.getByteTimeDomainData(S.wave);
    let sum = 0;
    for (const v of S.wave) { const x = (v - 128) / 128; sum += x * x; }
    S.an.getByteFrequencyData(S.freq);
    const avg = (a, b) => { let s = 0; for (let i = a; i < b; i++) s += S.freq[i]; return s / ((b - a) * 255); };
    return [Math.min(1, Math.sqrt(sum / S.wave.length) * 5), [avg(2, 12), avg(12, 60), avg(60, 180)]];
  }

  function outline(g, cx, cy, r, amp, t, L) {
    g.beginPath();
    for (let i = 0; i <= 96; i++) {
      const a = (i / 96) * TAU;
      const n = 0.55 * Math.sin(3 * a + t * 0.0011 * L.k + L.ph)
        + 0.30 * Math.sin(5 * a - t * 0.0007 * L.k + L.ph * 1.7)
        + 0.15 * Math.sin(2 * a + t * 0.0016);
      const rr = r * (1 + amp * n);
      const x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.closePath();
  }

  function frame(t) {
    const cv = document.getElementById("orb");
    if (cv && cv.clientWidth) {
      const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const g = cv.getContext("2d");
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const [lv0, bd0] = measure();
      const lv = Math.max(lv0, kick), bd = bd0.map((b) => Math.max(b, kick * 0.6));
      kick *= 0.93;
      level += (lv - level) * (lv > level ? 0.35 : 0.08);  // fast attack, slow release
      bands = bands.map((b, i) => b + (bd[i] - b) * 0.2);
      const tt = reduce ? 0 : t;
      const breath = 0.5 + 0.5 * Math.sin(t / 1400);
      const cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.27;

      // the glow must fade out inside the canvas, or its square edge shows
      const glow = g.createRadialGradient(cx, cy, R * 0.3, cx, cy, Math.min(w, h) / 2);
      glow.addColorStop(0, `rgba(37,125,224,${0.12 + 0.45 * level})`);
      glow.addColorStop(1, "rgba(37,125,224,0)");
      g.fillStyle = glow;
      g.fillRect(0, 0, w, h);

      LAYERS.forEach((L, i) => {
        const e = bands[L.band];
        const r = R * (0.84 + 0.04 * breath + 0.3 * level + 0.1 * e);
        const amp = (0.03 + 0.1 * e + 0.14 * level) * (reduce ? 0.4 : 1);
        const off = R * 0.1 * (1 + level);
        const ox = cx + off * Math.cos(tt * 0.0004 * L.k + L.ph), oy = cy + off * Math.sin(tt * 0.0005 * L.k + L.ph);
        outline(g, ox, oy, r, amp, tt, L);
        const [cr, cg, cb] = L.rgb;
        const a = i ? 0.7 : 0.95;  // the upper layers stay translucent so all three hues show
        const fill = g.createRadialGradient(ox - r * 0.3, oy - r * 0.35, r * 0.05, ox, oy, r * 1.05);
        fill.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`);
        fill.addColorStop(0.6, `rgba(${cr},${cg},${cb},${a * 0.6})`);
        fill.addColorStop(1, `rgba(${cr},${cg},${cb},0.05)`);
        g.fillStyle = fill;
        g.fill();
      });

      const hi = g.createRadialGradient(cx - R * 0.35, cy - R * 0.4, 0, cx - R * 0.35, cy - R * 0.4, R * 0.6);
      hi.addColorStop(0, "rgba(255,255,255,0.35)");
      hi.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = hi;
      g.beginPath();
      g.arc(cx, cy, R * 1.05, 0, TAU);
      g.fill();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.Orb = {
    listen,
    level: () => level,                                       // for checks in the console
    running: () => !!S.ctx && S.ctx.state === "running",
    fake: (v) => { fake = v; },
    pulse: (v) => { kick = Math.max(kick, v); },
  };
})();
