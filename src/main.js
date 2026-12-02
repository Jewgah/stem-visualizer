import * as THREE from 'three/webgpu';
import { color, cos, float, hash, instanceIndex, pass, sin, step, time, uniform, uv, vec3, vec4 } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { renderDemo } from './demo.js';

const PER_LAYER = 26000;
const MAX_STEMS = 6;
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- stem kinds: name matching, color, particle shape ----------
const KINDS = {
  vocals: { re: /vocal|voice|vox|lead|acapella/i, color: '#ff5fa2' },
  drums: { re: /drum|perc|beat|kick/i, color: '#ffb347' },
  bass: { re: /bass|sub/i, color: '#4f8cff' },
  piano: { re: /piano|keys|rhodes/i, color: '#7dffb2' },
  guitar: { re: /guitar|gtr/i, color: '#c78bff' },
  other: { re: /other|instrumental|accomp|inst|music|mix/i, color: '#5ff0ff' },
};
const kindOf = (name, taken) => {
  // Demucs and Snapstems name the karaoke backing track "no_vocals": it is the instrumental, not a vocal.
  const hit = /no[\s_-]?vocal/i.test(name) ? 'other' : Object.keys(KINDS).find((k) => KINDS[k].re.test(name));
  if (hit && !taken.has(hit)) return hit;
  return Object.keys(KINDS).reverse().find((k) => !taken.has(k)) ?? 'other'; // unknown or duplicate name: a free layer
};

const h = (n) => hash(instanceIndex.add(n));
const TAU = Math.PI * 2;

// Each shape is a TSL node graph: positions come from the instance index, motion from the stem's bands.
const shape = (kind, u) => {
  const dir = vec3(h(1).sub(0.5), h(2).sub(0.5), h(3).sub(0.5)).normalize();
  const spin = time.mul(0.15);
  switch (kind) {
    case 'vocals': // core that breathes with the voice
      return dir.mul(h(4).pow(1.8).mul(u.level.mul(2.4).add(0.35))).add(dir.mul(u.high.mul(0.4)).mul(h(5)));
    case 'drums': { // shell that kicks outward on the lows
      const r = u.low.mul(1.8).add(2.5).add(h(4).sub(0.5).mul(u.high.mul(0.6).add(0.06)));
      return dir.mul(r);
    }
    case 'bass': { // thick ring whose tube swells with the bass
      const a = h(1).mul(TAU).add(spin);
      const tube = u.low.mul(1.1).add(0.08);
      const rr = float(4.3).add(h(2).sub(0.5).mul(tube));
      return vec3(cos(a).mul(rr), h(3).sub(0.5).mul(tube), sin(a).mul(rr));
    }
    case 'piano': { // double helix that widens on the mids
      const t = h(1);
      const a = t.mul(TAU * 5).add(step(0.5, h(2)).mul(Math.PI)).add(time.mul(0.5));
      const r = u.mid.mul(1.2).add(1.4);
      return vec3(cos(a).mul(r), t.sub(0.5).mul(6.5), sin(a).mul(r)).add(dir.mul(u.high.mul(0.5).mul(h(4))));
    }
    case 'guitar': { // tilted ring that shimmers on the highs
      const a = h(1).mul(TAU).sub(spin.mul(1.5));
      const rr = float(3.3).add(h(2).sub(0.5).mul(u.high.mul(1.2).add(0.1)));
      const x = cos(a).mul(rr), z = sin(a).mul(rr);
      return vec3(x, z.mul(Math.sin(1.05)), z.mul(Math.cos(1.05)));
    }
    default: { // other: wide disk that lifts with the overall level
      const a = h(1).mul(TAU).add(spin.mul(-0.6));
      const r = h(2).sqrt().mul(5).add(2.2);
      return vec3(cos(a).mul(r), h(3).sub(0.5).mul(u.level.mul(2).add(0.15)), sin(a).mul(r));
    }
  }
};

// ---------- scene ----------
const renderer = new THREE.WebGPURenderer({ antialias: true }); // WebGL2 fallback is automatic
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 6, 17);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, autoRotate: !reduceMotion, autoRotateSpeed: 0.4, minDistance: 5, maxDistance: 45 });
const pipeline = new THREE.RenderPipeline(renderer);
const scenePass = pass(scene, camera);
pipeline.outputNode = scenePass.add(bloom(scenePass, 0.85, 0.5, 0.05));

const makeLayer = (kind) => {
  const u = { level: uniform(0), low: uniform(0), mid: uniform(0), high: uniform(0), gain: uniform(1) };
  const m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const falloff = float(1).sub(uv().sub(0.5).length().mul(2)).max(0).pow(2);
  const bright = u.level.mul(1.4).add(0.12).mul(u.gain);
  m.positionNode = shape(kind, u);
  m.colorNode = vec4(color(KINDS[kind].color).mul(falloff).mul(bright), falloff);
  m.scaleNode = u.high.mul(0.05).add(0.035).mul(h(6).mul(0.8).add(0.6));
  const s = new THREE.Sprite(m);
  s.count = PER_LAYER;
  s.frustumCulled = false;
  scene.add(s);
  return { sprite: s, u };
};

// ---------- audio ----------
let ctx = null;
let stems = []; // { kind, label, buffer, gain, analyser, data, muted, peak, sprite, u, source }
let playing = false, startedAt = 0, offset = 0, duration = 0, solo = null;

const audio = () => (ctx ??= new AudioContext());

const stopSources = () => stems.forEach((s) => { try { s.source?.stop(); } catch { /* already stopped */ } s.source = null; });

const play = () => {
  const c = audio();
  c.resume();
  stopSources();
  const at = c.currentTime + 0.06;
  for (const s of stems) {
    s.source = c.createBufferSource();
    s.source.buffer = s.buffer;
    s.source.loop = true;
    s.source.loopEnd = duration;
    s.source.connect(s.gain);
    s.source.start(at, offset % duration);
  }
  startedAt = at - (offset % duration);
  playing = true;
  syncUi();
};

const pause = () => {
  if (!playing) return;
  offset = (audio().currentTime - startedAt) % duration;
  stopSources();
  playing = false;
  syncUi();
};

const audible = (s) => (solo ? s === solo : !s.muted);
const applyGains = () => stems.forEach((s) => s.gain.gain.setTargetAtTime(audible(s) ? 1 : 0, audio().currentTime, 0.02));

const load = (list) => {
  stopSources();
  stems.forEach((s) => { scene.remove(s.sprite); s.sprite.material.dispose(); s.gain.disconnect(); });
  const c = audio();
  stems = list.slice(0, MAX_STEMS).map((x) => {
    const gain = c.createGain();
    const analyser = c.createAnalyser();
    analyser.fftSize = 1024;
    analyser.smoothingTimeConstant = 0.6;
    gain.connect(analyser).connect(c.destination);
    return { ...x, gain, analyser, data: new Uint8Array(analyser.frequencyBinCount), muted: false, peak: 0.05, ...makeLayer(x.kind) };
  });
  duration = Math.max(...stems.map((s) => s.buffer.duration));
  offset = 0; solo = null;
  buildChips();
  play();
};

// Band edges in Hz, turned into analyser bins.
const bandAvg = (data, lo, hi) => {
  const hz = audio().sampleRate / 2 / data.length;
  const a = Math.max(1, Math.floor(lo / hz)), b = Math.max(a + 1, Math.ceil(hi / hz));
  let sum = 0;
  for (let i = a; i < b; i++) sum += data[i];
  return sum / (b - a) / 255;
};

// ---------- UI ----------
const $ = (id) => document.getElementById(id);
const status = (msg) => { $('status').textContent = msg; };

const buildChips = () => {
  $('chips').replaceChildren(...stems.map((s) => {
    const b = document.createElement('button');
    b.className = 'chip';
    b.style.setProperty('--c', KINDS[s.kind].color);
    b.innerHTML = '<i></i><span></span><em><b></b></em>';
    b.querySelector('span').textContent = s.label;
    b.title = 'Click to mute, Shift+click to solo';
    b.onclick = (e) => {
      if (e.shiftKey) solo = solo === s ? null : s;
      else { s.muted = !s.muted; if (solo === s) solo = null; }
      applyGains(); syncUi();
    };
    s.chip = b;
    return b;
  }));
  $('player').hidden = false;
  $('intro').hidden = true;
};

const syncUi = () => {
  $('toggle').textContent = playing ? 'Pause' : 'Play';
  stems.forEach((s) => {
    s.chip.classList.toggle('off', !audible(s));
    s.chip.classList.toggle('solo', solo === s);
    s.chip.setAttribute('aria-pressed', String(!audible(s)));
  });
};

$('demo').onclick = async () => {
  status('Synthesizing the demo...');
  audio().resume(); // unlock audio inside the click
  load(await renderDemo());
  status('');
};

const loadFiles = async (files) => {
  const list = [...files].filter((f) => f.type.startsWith('audio/') || /\.(wav|mp3|flac|ogg|m4a|aac|opus)$/i.test(f.name));
  if (!list.length) return status('No audio files in that selection.');
  if (list.length > MAX_STEMS) status(`Using the first ${MAX_STEMS} files.`);
  audio().resume();
  const taken = new Set();
  const decoded = [];
  for (const f of list.slice(0, MAX_STEMS)) {
    try {
      const buffer = await audio().decodeAudioData(await f.arrayBuffer());
      const kind = kindOf(f.name, taken);
      taken.add(kind);
      decoded.push({ kind, label: f.name.replace(/\.[^.]+$/, ''), buffer });
    } catch {
      status(`Could not decode ${f.name}, skipped.`);
    }
  }
  if (decoded.length) { load(decoded); if (decoded.length === list.slice(0, MAX_STEMS).length) status(''); }
};

$('files').onchange = (e) => loadFiles(e.target.files);
$('pick').onclick = () => $('files').click();
$('pick2').onclick = () => $('files').click();
$('toggle').onclick = () => (playing ? pause() : play());
$('seek').oninput = (e) => { offset = (+e.target.value / 1000) * duration; if (playing) play(); };
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('drag'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('drag'); loadFiles(e.dataTransfer.files); });
addEventListener('keydown', (e) => {
  if (!stems.length || e.target.tagName === 'INPUT') return;
  if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
  const n = +e.key;
  if (n >= 1 && n <= stems.length) stems[n - 1].chip.click();
});

// ---------- loop ----------
const timer = new THREE.Timer();
const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
renderer.setAnimationLoop((t) => {
  timer.update(t);
  const dt = Math.min(timer.getDelta(), 0.05);
  for (const s of stems) {
    s.analyser.getByteFrequencyData(s.data);
    const raw = { low: bandAvg(s.data, 30, 250), mid: bandAvg(s.data, 250, 2000), high: bandAvg(s.data, 2000, 10000) };
    const lvl = (raw.low + raw.mid + raw.high) / 3;
    // ponytail: per-stem auto-gain (slow-decaying peak) so a quiet stem still moves its layer
    s.peak = Math.max(s.peak * Math.exp(-dt * 0.15), lvl, raw.low, raw.mid, raw.high, 0.04);
    const set = (u, v) => { u.value += (Math.min(v / s.peak, 1.2) - u.value) * Math.min(1, dt * (v / s.peak > u.value ? 22 : 7)); };
    set(s.u.level, lvl); set(s.u.low, raw.low); set(s.u.mid, raw.mid); set(s.u.high, raw.high);
    s.u.gain.value += ((audible(s) ? 1 : 0.07) - s.u.gain.value) * Math.min(1, dt * 8);
    if (s.chip) s.chip.querySelector('b').style.width = `${Math.min(100, s.u.level.value * 100)}%`;
  }
  if (stems.length) {
    const now = playing ? (audio().currentTime - startedAt) % duration : offset;
    $('time').textContent = `${fmt(Math.max(0, now))} / ${fmt(duration)}`;
    if (!$('seek').matches(':active')) $('seek').value = Math.round((Math.max(0, now) / duration) * 1000);
  }
  controls.update();
  pipeline.render();
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});
