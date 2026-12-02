# Stem Visualizer

Drop the stems of a song and watch each one as its own particle field, driven by its own frequencies. Mute a stem and its layer fades to a ghost; solo one and the mix comes apart in front of you.

Live: https://jewgah.github.io/stem-visualizer/

## How it works

- Up to six stems (vocals, drums, bass, piano, guitar, other) are matched to a layer by file name, so the output of Snapstems, Demucs or any splitter loads as is. Unknown names take a free layer.
- Every stem plays through its own `AnalyserNode`. Low, mid and high bands are measured each frame, auto-gained per stem so a quiet stem still moves, and sent to the GPU as uniforms.
- Each layer is 26,000 sprites whose positions are computed entirely on the GPU from the instance index in TSL: the drums are a shell that kicks outward, the bass a ring whose tube swells, the vocals a breathing core, the piano a double helix, the guitar a tilted shimmering ring, the rest a wide disk.
- The demo loop is synthesized in the browser with `OfflineAudioContext`, four stems rendered to the same length so they stay sample-locked. No samples, no copyrighted audio. Nothing is uploaded: dropped files never leave the browser.

## Stack

three.js r187 `WebGPURenderer` (WebGL2 fallback is automatic), TSL node materials, bloom through `RenderPipeline`, Web Audio API, Vite, GitHub Pages.

## Run

```bash
npm install
npm run dev
```

Click a stem to mute it, Shift+click to solo, keys 1 to 6 do the same as clicks, Space plays and pauses.
