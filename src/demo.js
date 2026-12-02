// A 16-second loop synthesized in the browser, rendered as four separate stems
// (same length, so they stay sample-locked). No samples, no copyrighted audio.
const SR = 44100, BPM = 120, BEAT = 60 / BPM, BARS = 8, LEN = BARS * 4 * BEAT;
const ROOTS = [55, 43.65, 65.41, 49]; // Am F C G, one per bar
const CHORDS = [[220, 261.63, 329.63], [174.61, 220, 261.63], [261.63, 329.63, 392], [196, 246.94, 293.66]];
const MELODY = [ // [beat, midi, beats] over 8 bars, A minor pentatonic
  [0, 76, 1], [1, 74, 0.5], [1.5, 72, 0.5], [2, 69, 1.5], [4, 72, 1], [5, 74, 1], [6, 76, 2],
  [8, 79, 1], [9, 76, 0.5], [9.5, 74, 0.5], [10, 72, 2], [12, 74, 1], [13, 72, 1], [14, 67, 2],
  [16, 76, 1], [17, 74, 0.5], [17.5, 72, 0.5], [18, 69, 1.5], [20, 72, 1], [21, 74, 1], [22, 79, 2],
  [24, 81, 1.5], [25.5, 79, 0.5], [26, 76, 1], [27, 74, 1], [28, 72, 1], [29, 74, 1], [30, 69, 2],
];
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);

const render = async (build) => {
  const ctx = new OfflineAudioContext(2, Math.ceil(LEN * SR), SR);
  build(ctx);
  return ctx.startRendering();
};

const noise = (ctx) => {
  const b = ctx.createBuffer(1, SR, SR);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
};

const env = (ctx, t, peak, attack, decay) => {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  return g;
};

const hit = (ctx, buf, t, type, freq, peak, decay) => {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq;
  const g = env(ctx, t, peak, 0.002, decay);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t); src.stop(t + decay + 0.05);
};

const drums = (ctx) => {
  const n = noise(ctx);
  for (let b = 0; b < BARS * 4; b++) {
    const t = b * BEAT;
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(130, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    o.connect(env(ctx, t, 1, 0.003, 0.4)).connect(ctx.destination);
    o.start(t); o.stop(t + 0.5);
    if (b % 2 === 1) hit(ctx, n, t, 'highpass', 1400, 0.55, 0.2);
    hit(ctx, n, t, 'highpass', 7500, 0.12, 0.04);
    hit(ctx, n, t + BEAT / 2, 'highpass', 7000, b % 4 === 3 ? 0.2 : 0.14, b % 4 === 3 ? 0.18 : 0.05);
  }
};

const bass = (ctx) => {
  for (let s = 0; s < BARS * 8; s++) {
    const t = s * BEAT / 2, root = ROOTS[Math.floor(s / 8) % 4] * (s % 8 === 6 ? 2 : 1);
    const o = ctx.createOscillator();
    o.type = 'sawtooth'; o.frequency.value = root;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.Q.value = 7;
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(140, t + 0.22);
    o.connect(f).connect(env(ctx, t, 0.5, 0.005, 0.24)).connect(ctx.destination);
    o.start(t); o.stop(t + 0.3);
  }
};

const pads = (ctx) => {
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 1300;
  f.connect(ctx.destination);
  for (let bar = 0; bar < BARS; bar++) {
    const t = bar * 4 * BEAT;
    for (const hz of CHORDS[bar % 4]) for (const det of [-7, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = hz; o.detune.value = det;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.045, t + 0.4);
      g.gain.setValueAtTime(0.045, t + 4 * BEAT - 0.3);
      g.gain.linearRampToValueAtTime(0, t + 4 * BEAT);
      o.connect(g).connect(f);
      o.start(t); o.stop(t + 4 * BEAT);
    }
  }
};

const lead = (ctx) => {
  const vib = ctx.createOscillator();
  vib.frequency.value = 5.5;
  const depth = ctx.createGain();
  depth.gain.value = 7;
  vib.connect(depth); vib.start(0);
  for (const [beat, midi, dur] of MELODY) {
    const t = beat * BEAT, d = dur * BEAT;
    for (const [type, mul, vol] of [['triangle', 1, 0.28], ['sine', 2, 0.06]]) {
      const o = ctx.createOscillator();
      o.type = type; o.frequency.value = mtof(midi) * mul;
      depth.connect(o.frequency);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + 0.04);
      g.gain.setValueAtTime(vol, t + d * 0.8);
      g.gain.linearRampToValueAtTime(0, t + d * 0.98);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + d);
    }
  }
};

export const renderDemo = async () => {
  const [d, b, o, v] = await Promise.all([render(drums), render(bass), render(pads), render(lead)]);
  return [
    { kind: 'vocals', label: 'Lead (vocals)', buffer: v },
    { kind: 'drums', label: 'Drums', buffer: d },
    { kind: 'bass', label: 'Bass', buffer: b },
    { kind: 'other', label: 'Pads (other)', buffer: o },
  ];
};
