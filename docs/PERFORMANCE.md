# Performance report — v0.3.0

Measurements were taken on this Mac in the shared Chromium browser (WebGL2 fallback) at a 1280×800 viewport and on the 393×852 phone viewport. They are indicative only, not benchmarks for Android hardware.

## Measured

| Scenario | Result |
| --- | --- |
| Atelier / Runway desktop preview (v0.3 build) | 56–60 FPS reported by the in-app diagnostics |
| Phone viewport (393×852) | Renders the stage above the bottom sheet; no console errors on load |
| Initial load | No console output or errors; face model + KTX2 transcoder fetched from local assets |
| Android APK | Debug 5.81 MB, release unsigned 4.47 MB; no native ABI libraries |

## Optimisations in the v0.3 build

- Three.js remains lazy-loaded in the `scene-*.js` chunk (entry bundle ~90.6 kB minified).
- Face model geometry is loaded once (325 KB GLB) and shared across all characters; only materials and morph influences are per character.
- Shared garment caches (signature-keyed geometry/material/pattern/normal caches) and shared hardware geometry.
- Character LOD (`high` for studio model, `low` for audience/shoppers), instanced audience (chairs, torsos, laps, arms, hands, shoes, heads, hair), pooled camera flashes.
- Adaptive pixel ratio, quality presets (Auto/High/Medium/Low), battery-saving mode and low-memory mode remain wired to the runtime diagnostics panel.
- Procedural textures are cached (512 px fabric albedo/weave, 256 px normal maps, 256 px hair maps) instead of being regenerated per material.
- Studio cyclorama is a single 56-segment cylinder; props hidden in preset views remove overdraw.

## Known costs / notes

- The lazy scene chunk grew from ~1.20 MB to ~1.38 MB minified (386 KB gzip) due to the expanded character, garment, fabric and runway systems.
- Bundled offline assets increased by ~0.9 MB (`models/facecap.glb` 325 KB + `basis/` transcoder 570 KB).
- Mobile-device frame rate was not measured; the adaptive-quality system is designed to lower pixel ratio and FPS under load.
