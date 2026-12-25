# Changelog

All notable changes to Praha Fashion Tycoon are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.2.0] — 2026-12-25

### Added

- Procedural character engine: skinned torso (`THREE.SkinnedMesh`), 18-bone rig, rounded body proportions, face features (eyes, eyelids, brows, nose, lips, ears), 8 hairstyles, 8 skin tones, hair/eye colours, body measurement sliders, procedural hands, 5 footwear styles, 6 accessories, 10 skeletal animation clips with crossfades, two-bone IK and facial expressions.
- Procedural garment engine for 18 categories (T-shirts, Polo shirts, Formal shirts, Jeans, Trousers, Shorts, Hoodies, Jackets, Blazers, Suits, Coats, Dresses, Skirts, Sarees, Kurtas, Lehengas, Wedding outfits, Sportswear) with distinct silhouettes, necklines/collars, sleeves, fits, lengths, thickness, seams, pockets, hardware, belts, embroidery, patterns and layered drapes.
- 13 fabric material definitions (Cotton, Silk, Denim, Wool, Leather, Linen, Polyester, Velvet, Satin, Chiffon, Georgette, Knitted, Lace) with cached PBR materials, procedural pattern textures and per-fabric normal maps.
- 10 procedural patterns with scale, rotation, spacing, colour and placement controls, plus custom brand logo placement.
- Interactive designer with live 3D preview, undo/redo, fabric/garment/pattern libraries, body/appearance controls, live cost/retail/margin/quality/demand/returns/runway metrics, save, redesign, duplicate and launch actions.
- Product photography mode, four camera views, background/lighting presets, male/female models and locally rendered actual product thumbnails for collections.
- Runway engine: up to 4 models in player-designed stocked outfits, choreography, audience, spotlights/beams, pooled camera flashes, backstage prep, brand signage, cinematic auto camera and manual orbit mode; paid show scoring linked to reputation, buzz, interest and demand.
- Business integration of garment design into fabric yardage, manufacturing complexity/time/batch limit, material cost, quality, brand positioning, target demographic, demand, recommended retail price, margin, returns and runway appeal.
- IndexedDB save with localStorage fallback, automatic v1 and legacy v2 save normalization, new `buzz`/returns/design state.
- Production service-worker registration with app-shell/on-demand caching; branded web favicon/apple-touch icon.
- Capacitor Android app with branded adaptive/legacy icons and splash screens, native hardware back-button hook via `window.__prahaHandleBack`, version `0.2.0` (code 2), JDK 21/Build-Tools 36.0.0 build configuration.
- Documentation: `README.md`, `AGENTS.md`, `docs/TEST_REPORT.md`, `docs/PERFORMANCE.md`, `docs/RELEASE_NOTES_v0.2.0.md`, screenshots and verified APK artifacts with checksums.
- 20 new automated tests covering fashion formulas, garment geometry, fabric materials, characters/animations/IK and business integration.

### Changed

- Rebuilt simulation around the shared `GarmentDesign` model used by studio, factory, catalogue, store and runway.
- Extended `Product` with `design`, `GameState` with `buzz`, and `DailyReport` with `returns` while keeping save schema version 2.
- Reworked UI into a five-tab responsive workspace (Designer, Collections, Business, Runway, Reports) with sticky 3D stage and runtime diagnostics.
- `src/scene.ts` now loads lazily via dynamic import; Three.js is excluded from the entry bundle.
- Upgraded package version to `0.2.0`.

### Fixed

- Corrected inverted triangle winding for lofted/limb garment geometry so garment shells render visibly.
- Prevented hair shells from covering the face and reduced body/garment clipping via torso/skin offsets and restrained torso rotations.
- Made brand logo decals legible above plackets and moved runway signage in front of backstage curtains.
- Replaced inaccurate animation-delta FPS with wall-clock frame timing; adaptive quality/battery/low-memory settings now persist across context-loss rebuilds.
- Added the previously missing service-worker registration in production builds and omitted undefined material `map` parameters that triggered Three.js warnings.

### Known limitations

- Stylized procedural models and garments; no external 3D assets or photorealistic scans.
- WebGPU path implemented but not runtime-verified (test browser had no WebGPU support).
- No Android hardware/emulator runtime verification, no release signing key (release APK unsigned, debug APK debug-signed), and no live disconnected service-worker reload verification in the automated browser (logic mock-tested).
- Performance results are desktop-browser measurements only.

## [0.1.0] — 2026-12-25

### Added

- Initial Praha Fashion Tycoon prototype: Three.js atelier scene, procedural character and garments, basic design/pricing/production simulation, IndexedDB/localStorage saves, Worker simulation with local fallback, and 13 baseline tests.
