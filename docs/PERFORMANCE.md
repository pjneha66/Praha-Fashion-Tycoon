# Performance Report — Praha Fashion Tycoon v0.2.0

Date: 2026-12-25

## Measurement environment

- Device: this Mac (Apple Silicon host), desktop browser (Safari 17.6 user agent), 1280×800 viewport for final startup check.
- Renderer: **WebGL2** via Three.js `WebGLRenderer` with ACES tone mapping, PCF soft shadows, contact shadows, environment lighting and PCF shadow map updates.
- GPU-specific WebGPU numbers were not collected: the automated browser reported no `navigator.gpu` and no `VideoFrame`.
- Frame rate is measured in the running scene using wall-clock frame intervals (not summed animation deltas). Values are from `src/scene.ts` and surfaced in **Reports → Runtime diagnostics**.

## Measured results

| Scenario | Renderer | FPS | Frame time | Pixel ratio | Notes |
| --- | --- | --- | --- | --- | --- |
| Fresh atelier, default designer view | WebGL2 | ~58–60 | — | 1.00× | ~124 draw calls, ~25,930 triangles |
| Battery-saving mode | WebGL2 | 29.9 | 33.4 ms | 0.85× | 30 FPS cap, shadows disabled |
| Low-memory + battery mode | WebGL2 | 30.0 | — | — | Runtime label: `low · battery · low memory` |
| Loaded session with adaptive quality | WebGL2 | ~42 | — | lowered to 0.90× | Adaptive pixel-ratio drop under load |
| Final production preview startup (`localhost:4173`) | WebGL2 | 56–60 | — | 1.00× | Title/atelier loaded, no uncaught script errors |

These are desktop-browser measurements on this Mac. They are **not** benchmark results for a mid-range Android handset. Target goals (30 FPS on mid-range hardware, 60 FPS where capable) are addressed by the runtime quality controls below but have not been measured on Android hardware in this environment.

## Performance design

### Loading and bundle splitting

- Three.js and the entire 3D engine live in a lazy-loaded `scene-*.js` chunk. `src/main.ts` only type-imports scene types, so the entry bundle stays small (~91.3 kB minified / ~29.7 kB gzip) and the UI can paint before WebGL initializes.
- Final production chunks:
  - `index.html` — 0.69 kB (0.41 kB gzip)
  - `index-*.css` — 24.27 kB (5.72 kB gzip)
  - `index-*.js` — 91.29 kB (29.73 kB gzip)
  - `simulation.worker-*.js` — 27.03 kB
  - `scene-*.js` — 1,203.01 kB (326.61 kB gzip); Vite warns it exceeds 500 kB uncompressed, which is expected for the bundled Three.js scene chunk.
- The Web Worker simulation is separate; if Worker creation fails, the app transparently uses local simulation.

### Rendering and GPU work

- Renderer created once and reused for window resizes; scene groups for atelier, boutique and runway are built only for the active mode and cached.
- Shared geometry/material caches for garments, fabric materials, procedural textures and hardware; characters reuse shared geometry resources.
- Character LOD (high-detail models for atelier/runway, lower-detail shoppers in boutique) and frustum culling.
- Instanced audience members; pooled camera-flash sprites and pool geometry reuse; no per-frame material or geometry allocation in the hot loop.
- Quality presets: **Auto / High / Medium / Low** control pixel ratio and shadow cost.
- **Battery-saving mode**: caps rendering at 30 FPS, caps pixel ratio at 0.85×, disables shadows.
- **Low-memory mode**: selects the low quality preset and enables battery saving (30 FPS cap, 0.85× pixel-ratio cap, shadows off).
- Adaptive resolution lowers pixel ratio when measured FPS falls below target.
- Explicit disposal of geometries, materials, textures, render targets and renderer on scene teardown/page unload; shared fabric/hardware caches are disposed only through their cache-level disposal helpers.
- Page visibility pauses rendering and saves state; `pageshow` resumes. WebGL context loss triggers a guarded rebuild while preserving UI/game state.

### Memory and offline storage

- Saves use IndexedDB as primary storage and fall back to localStorage when IndexedDB fails. Saves are small JSON state objects, not texture blobs.
- Product thumbnails are generated locally by a dedicated real Three.js WebGLRenderer at 240×300 UI / 320×400 default, encoded as JPEG data URLs and cached with a 48-entry LRU-style cap.
- Service worker caches the app shell and same-origin assets on demand; cache responses are cloned and only same-origin GET requests are cached.

## Android package and build performance

| Artifact | Size | ABI / native libs |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.2.0-universal-debug.apk` | 5,202,639 bytes (5.0 MB) | No `lib/` entries — architecture-independent, ARM64-compatible |
| `PrahaFashionTycoon-v0.2.0-universal-release-unsigned.apk` | 3,903,270 bytes (3.7 MB) | No `lib/` entries — architecture-independent, ARM64-compatible |

- Build: Gradle 8.14.3, AGP 8.13.0, JDK 21, Build-Tools 36.0.0, minSdk 24, compile/targetSdk 36.
- The Android package wraps the same Vite production bundle; final APK asset hashes match the final `dist/` output.
- Debug APK is signed with the Android Debug certificate (v2 scheme). Release APK is an unsigned release candidate; no production signing key is configured.
- No Android device/emulator performance measurement was possible in this environment (no system image; `adb` daemon issue). On-device startup time, memory usage and sustained FPS remain unverified.

## Known performance limitations

- The lazy scene chunk is large (~1.2 MB uncompressed) because Three.js and all procedural geometry/fabric code ship together; first scene load parses this chunk. It is cached after first production load by the service worker.
- Procedural garments are generated synchronously when designs change; complex outfits can cause short main-thread pauses during redesign. Geometry/material caches reduce repeated cost but do not eliminate rebuild cost on first use of a new combination.
- Stylized procedural characters and garments trade geometric fidelity for mobile feasibility; no external compressed texture/model pipeline is used.
- Android hardware performance, thermal behavior, battery-saving effectiveness on device and WebGPU performance were not measured.
