# Performance report — v0.6.1

Measurements from the shared Chromium browser on this Mac (WebGL2), 1280×800 desktop and 393×852 phone viewport. Indicative only; not Android hardware benchmarks.

## Measured

| Scenario | Result |
| --- | --- |
| Atelier (palace courtyard + koi moat + composer) | 48–60 FPS reported at 1.00× pixel ratio in the headless browser |
| Boutique (palace terrace + koi pond + composer) | 38–55 FPS reported at 1.00× |
| Runway (palace garden + composer + reflection + refraction + GTAO + bloom) | ~20–32 FPS reported in the headless browser; adaptive pixel ratio settles around 0.90–1.00× |
| Initial load | No console errors; face model, KTX2 transcoder, sky PMREM environments and three photoscanned texture sets loaded before first frame; procedural garden textures generated lazily and cached |
| Android APK | Debug 10.55 MB, signed release 9.21 MB (includes ~4.5 MB photoscanned textures, no native ABI libraries) |
| Mobile profile (phone UA) | Landscape phone 852×393 loads Atelier/Boutique/Runway with no console errors; lightweight path active (no GTAO/bloom/refraction passes, 2×512² cascades, 256² reflection, 1.0 pixel-ratio cap, 0.5 adaptive floor) |

## What v0.6 adds and how it is kept affordable

- **One stage visible at a time:** the atelier, boutique and runway groups are toggled by mode; hidden groups add no draw calls. Shared scanned/procedural materials, textures and the shape-grammar palace template (cloned meshes sharing geometry) are reused across stages.
- **Bounded post-processing:** a single `RunwayPostFX` composer is reused for all three modes through `setStage` (GTAO render target half-size, velocity mask half-size, refraction target 0.32×, bloom low strength 0.19). Low quality and battery saving bypass the composer and render directly.
- **Layer-based exclusion:** layer 1 holds sky dome, cliffs, groves, grass, ivy, waterfall sheets, particles and water surfaces so the planar reflection and refraction cameras (layer 0) skip them; the active `Reflector` target is sized 512–1024 by quality preset.
- **Procedural assets instead of downloads:** rock/bark/wood/roof/moss/pebble PBR sets and alpha cards are generated once and cached as module singletons; cliffs use a single displaced plane grid per wall; blossom grove branches and blossom cards are merged; grass is one `InstancedMesh` per stage; roof tiles are one `InstancedMesh` on the palace template.
- **GPU particles:** petals, mist and embers are point sprites animated in the vertex shader (no per-frame CPU simulation); ripple simulation runs on the 64×320 CPU heightfield only while water is visible; koi animation is a handful of small meshes.
- **Lights:** palace lantern point lights are limited to the strongest anchors (gate and stone lanterns) per stage, and directional key/fill/rim reuse the CSM pipeline.
- Character LOD, adaptive pixel ratio (drops below 27 FPS), quality presets, battery-saving/low-memory modes, shared garment/material/geometry caches, single-draw-call crowd and explicit disposal remain in place.

## Mobile profile (v0.6.1)

Phones run a dedicated `lowPowerRendering` profile to avoid Android WebView stalls/ANRs:
- Shaders: PCSS 5+8 taps (desktop 12+16), 2-octave cloud field with 2 samples (desktop 4-octave, 3 samples), 4-step POM, lower sky sphere tessellation.
- Passes/targets: GTAO, bloom and refraction capture skipped; CSM 2×512²; planar reflection 256² (low 192²); ripple grid 40×200.
- Geometry: particles ×0.45, grass ×0.45, koi ×0.6, cliff mesh resolution 55%, blossom-grove growth 64 attractors / 170 nodes / 40 iterations; characters/garments on layer 1 so the reflection pass skips them.
- Frame pacing: pixel-ratio cap 1.0 (high 1.25, low 0.85), 0.5 adaptive floor, adaptation starts below 32 FPS; background `renderer.compileAsync` warm-up in `requestIdleCallback` avoids first-switch shader compilation stalls.
- Android app is landscape-only (`sensorLandscape`) and `MainActivity` pads the WebView for system bars/cutout insets.

## Known costs / notes

- Lazy scene chunk grew from ~1.47 MB (v0.5.0) to ~1.60 MB minified after adding the procedural garden toolkit, SDF cliffs/statues, sky dome, particles and shared stage composer.
- Three aliasing stages (atelier, boutique, runway) each own a planar `Reflector` (512–1024 target) and a water `ShaderMaterial`; only the visible stage's reflector renders.
- Mobile-device frame rate was not measured on hardware; the WebGL2 path was verified in the shared browser only. On phones the adaptive pixel ratio lowers resolution automatically if FPS drops below 27.
