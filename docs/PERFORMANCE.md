# Performance report — v0.4.0

Measurements from the shared Chromium browser on this Mac (WebGL2 fallback), 1280×800 desktop and 393×852 phone viewport. Indicative only; not Android hardware benchmarks.

## Measured

| Scenario | Result |
| --- | --- |
| Atelier preview (v0.4 build) | 60 FPS reported by in-app diagnostics |
| Runway preview with single-draw-call crowd | 60 FPS reported |
| Initial load | No console errors; face model + KTX2 transcoder + PMREM environment generated once |
| Android APK | Debug 5.81 MB, release unsigned 4.48 MB (no native ABI libraries) |

## Optimisations in v0.4.0

- **Crowd in one draw call**: the whole seated audience + chairs (96 seats) is a single merged geometry rendered with one `InstancedMesh`; colours, builds, bun visibility, head turns and clapping are evaluated per instance in the vertex/fragment shaders (no per-frame CPU work, no skinning).
- **Cloth solver cost**: only high-LOD characters simulate (studio model, runway models) and only for selected drape panels (dress drape, saree pallu/back fall, lehenga dupatta, wedding veil), typically 2–3 grids of 120–300 particles with 5 constraint iterations and 11 capsule collisions; low-LOD shoppers and audience remain rigid.
- **Hair strands** are merged into the existing hair geometry (no extra draw calls) at 4-sided tubes.
- **PMREM environment** is rendered once from a tiny procedural studio scene and reused by all PBR materials (including thumbnails), replacing the flat gradient environment for reflections.
- Three.js stays in the lazy `scene-*.js` chunk; entry bundle ~90.6 kB minified.
- Character LOD (`high`/`low`), adaptive pixel ratio, quality presets, battery-saving and low-memory modes, shared garment/material/geometry caches remain in place.

## Known costs / notes

- Lazy scene chunk grew from ~1.38 MB to ~1.39 MB minified (392 KB gzip) after cloth, crowd shader, hair strands, eyes and PMREM support.
- Cloth simulation runs on the CPU for the active high-LOD characters; cost scales with the number of simulated panels and is skipped when outfits have no simulated drapes or dress forms.
- Mobile-device frame rate was not measured on hardware.
