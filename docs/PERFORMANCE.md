# Performance report — v0.5.0

Measurements from the shared Chromium browser on this Mac (WebGL2 fallback), 1280×800 desktop and 393×852 phone viewport. Indicative only; not Android hardware benchmarks.

## Measured

| Scenario | Result |
| --- | --- |
| Atelier preview | 60 FPS reported by in-app diagnostics |
| Boutique preview | 60 FPS reported |
| Runway preview (composer + planar reflection + volumetric smoke + CSM + ripple sim) | 55–60 FPS reported at 1.00× pixel ratio on desktop browser |
| Runway after first 1–2 s of adaptive tuning | adaptive pixel ratio settles around 0.90×–1.00× in the headless browser |
| Initial load | No console errors; face model, KTX2 transcoder, PMREM environment and three photoscanned texture sets loaded before first frame |
| Android APK | Debug 10.50 MB, release unsigned 9.16 MB (includes ~4.5 MB photoscanned textures, no native ABI libraries) |

## What v0.5 adds and how it is kept affordable

- **Cascaded shadows:** three cascades with 1024² maps on Auto/Medium (2048² High, 512² Low) and faded hand-off; CSM is skipped on the WebGPU path, and battery saving / Low quality can turn cascade shadow casting off. Materials are patched once through the hook pipeline so there are no duplicate render paths.
- **Planar reflection:** one `Reflector` pass at 768² on Auto/Medium (1024² High, 512² Low) renders only layer 0; the marble deck, water rills and volumetric smoke are on layer 1 and skipped by the reflection camera. Reflection fill cost is a single half-float target resolve per frame.
- **Volumetric smoke:** four raymarched boxes with 8–9 steps, single-jittered, two-octave fbm; skipped in the reflection pass via layers and not rendered in non-runway modes (group hidden).
- **Ripple simulation:** CPU wave solver on a 64×320 grid stepped at a fixed 60 Hz (at most 4 catch-up steps) only while the runway mode is active; the RGBA8 texture upload is ~82 KB per stepped frame. Ambient drops are rate-limited and the pending drop queue is capped at 24.
- **Post-processing composer:** `RenderPass → CinematicPass → OutputPass` with a half-resolution velocity mask; the mask pass only rasterises the runway model group and temporarily swaps in `MeshBasicMaterial` shaders. Low quality and battery saving bypass the composer and render directly.
- **Parallax occlusion mapping:** steep parallax capped at 12 steps (8–10 configured on portal/deck materials) with 1 extra refinement tap, applied only to the steel body, portal arch and granite columns.
- **Clearcoat flakes / leaf translucency:** fragment-only hash operations (no texture reads); foliage is merged into one geometry per planter and shares one cached physical leaf material.
- Three.js stays in the lazy `scene-*.js` chunk (1,470.98 kB minified / 414.08 kB gzip); no new npm dependencies — effects use core Three.js plus addons already shipped in `three`.
- Character LOD, adaptive pixel ratio, quality presets, battery-saving/low-memory modes, shared garment/material/geometry caches, single-draw-call crowd and explicit disposal remain in place.

## Known costs / notes

- Lazy scene chunk grew from ~1.40 MB to ~1.47 MB minified after adding the effects toolkit, CSM, Reflector and post-processing passes.
- Photoscanned texture sets (~4.5 MB) are bundled in `dist/textures/`, the Android assets and the offline cache; they account for most of the APK growth from 4.48 MB (v0.4.2 release) to 9.16 MB, with the added effect passes and shaders contributing the rest.
- The reflection pass, composer passes and smoke volumes are disabled on the WebGPU fallback path; on WebGL2 phones the adaptive pixel ratio lowers resolution automatically if FPS drops below 27.
- Mobile-device frame rate was not measured on hardware; the WebGL2 fallback was verified in the browser only.
