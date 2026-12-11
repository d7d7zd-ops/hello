// Synthesised sound effects (WebAudio, no audio files).
export function createAudio() {
  let ctx = null, master = null, comp = null, noiseBuf = null, enabled = true, laser = null;
  let lastCrumble = 0, lastGlass = 0;

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    master = ctx.createGain();
    master.gain.value = enabled ? 0.8 : 0;
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const ok = () => ctx && enabled && ctx.state === 'running';

  function noise(dur, { type = 'lowpass', f0 = 1000, f1 = f0, q = 0.8, gain = 0.5, attack = 0.004, when = 0 } = {}) {
    const t = ctx.currentTime + when;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const flt = ctx.createBiquadFilter();
    flt.type = type; flt.Q.value = q;
    flt.frequency.setValueAtTime(f0, t);
    flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(master);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }
  function tone(f0, f1, dur, { type = 'sine', gain = 0.4, when = 0, attack = 0.004 } = {}) {
    const t = ctx.currentTime + when;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  return {
    init,
    get enabled() { return enabled; },
    setEnabled(v) {
      enabled = v;
      if (master) master.gain.setTargetAtTime(v ? 0.8 : 0, ctx.currentTime, 0.03);
    },
    thud() {
      if (!ok()) return;
      tone(150, 42, 0.28, { gain: 0.9 });
      noise(0.22, { f0: 2200, f1: 260, gain: 0.7 });
      noise(0.07, { type: 'bandpass', f0: 3200, q: 1.2, gain: 0.35 });
    },
    boom(size = 1) {
      if (!ok()) return;
      tone(95, 28, 0.7 + size * 0.5, { gain: 1.0 });
      noise(1.0 + size * 0.7, { f0: 2600, f1: 90, gain: 0.95, attack: 0.008 });
      noise(0.25, { type: 'highpass', f0: 2500, gain: 0.25 });
    },
    crumble(n) {
      if (!ok()) return;
      const now = ctx.currentTime;
      if (now - lastCrumble < 0.08) return;
      lastCrumble = now;
      const count = Math.min(16, 3 + Math.floor(n / 18));
      for (let i = 0; i < count; i++) {
        noise(0.05 + Math.random() * 0.12, {
          type: 'bandpass', f0: 300 + Math.random() * 1500, q: 2, gain: 0.12 + Math.random() * 0.2,
          when: Math.random() * (0.25 + Math.min(n, 400) / 600),
        });
      }
      if (n > 60) noise(0.9, { f0: 600, f1: 80, gain: 0.35, attack: 0.1 });
    },
    tick() { if (ok()) tone(1500, 1400, 0.04, { type: 'square', gain: 0.04 }); },
    pop(i) { if (ok()) tone(380 + i * 45, 820 + i * 70, 0.1, { type: 'triangle', gain: 0.14 }); },
    whoosh(dur) {
      if (!ok()) return;
      noise(dur, { type: 'bandpass', f0: 250, f1: 2600, q: 1.4, gain: 0.45, attack: dur * 0.85 });
    },
    glass(n) {
      if (!ok()) return;
      const now = ctx.currentTime;
      if (now - lastGlass < 0.07) return;
      lastGlass = now;
      const count = Math.min(6, 1 + (n >> 2));
      for (let i = 0; i < count; i++) {
        const f = 2400 + Math.random() * 3200;
        tone(f, f * 0.92, 0.12 + Math.random() * 0.15, { type: 'triangle', gain: 0.06, when: Math.random() * 0.15 });
      }
      noise(0.12, { type: 'highpass', f0: 4000, gain: 0.12 });
    },
    chime() {
      if (!ok()) return;
      [784, 988, 1175, 1568].forEach((f, i) => tone(f, f, 0.35, { type: 'triangle', gain: 0.12, when: i * 0.07 }));
    },
    launch() { if (ok()) { noise(0.35, { type: 'bandpass', f0: 600, f1: 2400, q: 1.2, gain: 0.25, attack: 0.02 }); tone(300, 900, 0.25, { type: 'sawtooth', gain: 0.03 }); } },
    wind(dur) {
      if (!ok()) return;
      for (let i = 0; i < Math.ceil(dur / 1.5); i++) noise(1.8, { type: 'bandpass', f0: 300 + Math.random() * 200, f1: 700 + Math.random() * 400, q: 2.5, gain: 0.35, attack: 0.6, when: i * 1.5 });
    },
    rumble(dur) {
      if (!ok()) return;
      tone(55, 32, dur, { gain: 0.6, attack: 0.5 });
      noise(dur, { f0: 220, f1: 60, gain: 0.5, attack: 0.8 });
      tone(880, 110, dur, { type: 'triangle', gain: 0.03, attack: 1 });
    },
    fail() { if (ok()) { tone(420, 300, 0.18, { type: 'triangle', gain: 0.12 }); tone(300, 200, 0.25, { type: 'triangle', gain: 0.12, when: 0.15 }); } },
    coin() { if (ok()) [1320, 1760, 2093].forEach((f, i) => tone(f, f, 0.18, { type: 'triangle', gain: 0.1, when: i * 0.06 })); },
    clank() { if (ok()) { tone(1900, 1700, 0.08, { type: 'square', gain: 0.05 }); tone(620, 560, 0.15, { type: 'triangle', gain: 0.08 }); } },
    crackle(k) {
      if (!ok()) return;
      for (let i = 0; i < 1 + Math.round(k * 3); i++) noise(0.03 + Math.random() * 0.04, { type: 'highpass', f0: 1500 + Math.random() * 2500, gain: 0.05 + k * 0.08, when: Math.random() * 0.15 });
      if (Math.random() < 0.3) noise(0.4, { f0: 500, f1: 200, gain: 0.08 * k, attack: 0.1 });
    },
    // fade out everything already scheduled (wind, rumble, crumbles) and start a fresh bus
    cut() {
      if (!ctx) return;
      const old = master, t = ctx.currentTime;
      old.gain.cancelScheduledValues(t);
      old.gain.setTargetAtTime(0, t, 0.05);
      setTimeout(() => old.disconnect(), 400);
      master = ctx.createGain();
      master.gain.value = enabled ? 0.8 : 0;
      master.connect(comp);
      laser = null;
    },
    click() { if (ok()) tone(700, 900, 0.06, { type: 'triangle', gain: 0.12 }); },
    laserOn() {
      if (!ok() || laser) return;
      const t = ctx.currentTime;
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.11, t + 0.05);
      const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 1600;
      const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 180;
      const o2 = ctx.createOscillator(); o2.type = 'square'; o2.frequency.value = 362;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 14;
      const lg = ctx.createGain(); lg.gain.value = 30;
      lfo.connect(lg); lg.connect(o1.frequency); lg.connect(o2.frequency);
      o1.connect(flt); o2.connect(flt); flt.connect(g); g.connect(master);
      o1.start(); o2.start(); lfo.start();
      laser = { g, nodes: [o1, o2, lfo] };
    },
    laserOff() {
      if (!laser || !ctx) return;
      const t = ctx.currentTime, l = laser; laser = null;
      l.g.gain.cancelScheduledValues(t);
      l.g.gain.setTargetAtTime(0.0001, t, 0.04);
      l.nodes.forEach(n => n.stop(t + 0.3));
    },
  };
}
