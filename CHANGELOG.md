# Changelog

All notable changes to Praha Fashion Tycoon are documented in this file. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/).

## [0.6.1] — 2026-12-26

### Added

- Mobile low-power rendering profile (`lowPowerRendering`, auto-detected on Android/iOS phones): lighter PCSS tap counts, 2×512² cascades, 256² planar reflections, 1.0 pixel-ratio cap with 0.5 adaptive floor, reduced 2-octave sky clouds, 4-step POM, refraction/GTAO/bloom passes skipped, reduced particles/grass/koi/cliff resolution/blossom-grove growth, characters moved to layer 1 to skip reflection draw calls, and background `compileAsync` shader warm-up.
- Landscape-only Android app: `android:screenOrientation="sensorLandscape"`.
- Edge-to-edge safe-area support: `MainActivity` pads the WebView by system bar and display cutout insets with light system-bar icons; CSS landscape phone layout docks the designer panel to the side of the stage, with safe-area padding.

### Fixed

- Android WebView no longer draws the HUD under the status bar, and the app no longer runs in portrait.

### Changed

- Android version `0.6.1` (code 9); service-worker cache v9; README, AGENTS, test/performance reports, release notes and signed APK artifacts (v0.6.1) updated.

## [0.6.0] — 2026-12-26

### Added

- Procedural garden toolkit: `src/procedural.ts` (deterministic noise, PBR rock/bark/wood/roof-tile/moss/pebble texture sets, blossom/grass/ivy/petal/mist/lantern/banner/koi cards, flow-map generator), `src/fx-nature.ts` (volumetric-cloud sky dome with palette presets and PMREM environment, wind sway and cloth wave hooks, GPU particle systems for petals/mist/embers, flow-map waterfall shader, caustics hook, SDF guardian lion statue) and `src/garden.ts` (shape-grammar palace gate/cloister, marble balustrade, SDF + displacement cliffs, space-colonization blossom grove, instanced grass, hanging ivy, banners, koi school with channel and ring modes).
- Runway rebuilt as a palace-garden courtyard: photoscanned paving and moss valley floor, reflective marble deck, koi rills with pebble/caustics floors, flow-mapped water, sunset sky with volumetric clouds, cliffs with waterfalls and mist, blossom grove, petals/embers and SDF guardians; backstage wall now has a real doorway with open wooden doors and tunnel that models emerge from and vanish into.
- Atelier rebuilt as an open-air palace courtyard studio: marble dais with gold inlays inside a refractive koi moat, shape-grammar palace/cloister, lanterns, banners, ivy, SDF lions, blossom grove, cliff waterfalls and mist, grass, petals/embers, studio guests; clean cyclorama studio retained for Product photography mode; background presets recolour garden sky, fog and lighting.
- Boutique rebuilt as a golden-hour palace terrace boutique: reflective marble floor, marble balustrade, flush koi pond with flow-mapped spouts, caustics, ripples, refraction and koi, palace gate with PRAHA plaque, SDF lion plinths, blossom grove, cliffs and cloud sky; racks moved to colonnades, marbles/gold/wood furniture, marble planters with alpha-masked foliage.
- `src/effects.ts`: PCSS soft-shadow shader patch, water shader refraction and flow-map foam, GTAO pass, UnrealBloomPass, shared composer stage switching (`RunwayPostFX.setStage`) across all three modes, refraction capture pass and half-float targets.
- `src/character.ts` / `src/scene.ts`: rebuilt walk gait — hip crouch slack for reachable foot IK, world-space heel-strike/toe-off foot roll and ankle lock, IK clip time follows `mixer.timeScale`, and atelier/shopper/runway movement speeds matched to stride to stop foot sliding.

### Changed

- Android version `0.6.0` (code 8); service-worker cache v8; README, AGENTS, test/performance reports, release notes, screenshots and Graphify graph refreshed (1,014 nodes, 2,679 edges, 58 communities).
- Release signing configured: `android/app/build.gradle` loads optional local `android/keystore.properties` + `android/keystore/praha-release.jks` (both gitignored) to build a signed release APK.

### Fixed

- Walk cycle: hips crouch for reachable IK foot targets/knee bend, world-space foot roll (heel strike, flat stance, toe-off, swing) and ankle lock, IK phase follows mixer time scale and movement speeds match stride.

## [0.5.0] — 2026-12-26

### Added

- Photoscanned runway redesign: bundled Poly Haven CC0 1k PBR sets (`marble_01`, `metal_plate_02`, `granite_tile_02`) in `public/textures/`; new granite hall floor, steel-clad walls, polished marble deck with gold/onyx inlays, granite portal columns, brushed-metal arch/fins, steel-plate runway body, brass-trimmed mirror rills, backstage planters and smoke machines.
- `src/effects.ts` WebGL2 effects toolkit and material-hook pipeline, with:
  - Cascaded shadow maps (3 cascades, practical split, fade, per-quality map size) replacing the single key-light shadow in studio, boutique and runway; CSM composes with crowd and face shader patches, thumbnails use non-CSM clones.
  - Clearcoat flake shader on the runway marble (per-cell clearcoat normal perturbation + micro-glints).
  - Dynamic planar reflections (`Reflector` HDR target) sampled by the deck hook and the water shader, with Fresnel weighting and layer-based exclusion.
  - Steep parallax occlusion mapping (12 layers + refinement) for steel-plate body, portal arch and granite columns.
  - Ripple simulation (64×320 CPU wave solver + normal/height texture) in the mirror pools with ambient drops and pointer raycast drops.
  - Truly volumetric smoke volumes (3D fbm density raymarch, jittered integration) in the pit, backstage and portal plumes.
  - Leaf translucency hook and merged foliage frond cards for four planters.
  - Cinematic composer pipeline: per-object motion blur (half-res velocity mask of runway models), heat haze distortion and screen-space god rays from the LED wall/spotlights.
- Runway lighting rebalanced for the new stage; movement blur/god rays/heat haze tuned for desktop and portrait phone framing.

### Changed

- Android version `0.5.0` (code 7); service-worker cache v7; README, AGENTS, test/performance reports, release notes and screenshots updated; Graphify graph refreshed (868 nodes, 2,318 edges, 52 communities).

## [0.4.2] — 2026-12-26

### Fixed

- Character face/hair: aligned scanned head with the rig (depth/slimming), added procedural eyebrows, fixed hairlines/caps for short, fade, bun, ponytail, braid and other styles; resized procedural eyeballs to scanned eye centres.
- Garments: dual shoulder caps (chest + arm) stop shoulder gaps in raised-arm poses; corrected grid winding/UV scale for inner shirt V, collar tips, tie, sash tails, pockets and kangaroo pocket; smaller buttons; hand-on-hip IK moved outside the hip; trousers seat closure fixes crotch skin/flap; kurta rebuilt as one continuous tunic; male wedding floating hem hoop removed; clean wedding sash; hoodie/skirt/coat/formal shirt verified.

### Changed

- Android version `0.4.2` (code 6); service-worker cache v6; README/docs/screenshots updated.

## [0.4.1] — 2026-12-26

### Fixed

- Hair: long hair volume now follows the head and falls behind the shoulders instead of forming wide front slabs; bob tightened; hair cap crown adjusted; floating forehead wisps removed.
- Skin in clothes: added high-waisted base-legging hips (fixes T-shirt crotch skin gap); widened non-collared neck openings and shoulders for proper straps/modest necklines; shoulder sleeve caps anchored to the chest and resized so no skin holes appear at the shoulders; removed the dress sash knot blob.
- Saree rebuilt: centre pleat hugs the skirt; pallu is a diagonal chest drape with a simulated back tail; lehenga dupatta slimmed and pinned rows added so simulated drapes stay attached along the body path.
- Face skin: albedo attenuation compensation, contrast-preserving luminance curve clamped to the body albedo ceiling, matched roughness/sheen/envMapIntensity on body and face; fixes pale/grey faces on fair skin tones.
- Runway: backstage models no longer clip through vanities; lit mirror texture and grounded vanity cabinets; press barrier that crossed camera shots removed; photographer pit moved to the sides; aspect-aware cinematic camera, prep crane shot and tracking walkback; lower exposure/spotlight balance; audience hand/clap/hair polish.

### Changed

- Android version bumped to `0.4.1` (versionCode 5); service-worker cache bumped to v5.
- Updated README, test report, performance report, release notes and screenshots for v0.4.1.

## [0.4.0] — 2026-12-26

### Added

- Verlet/PBD cloth simulation (`src/cloth.ts`) for draped garment panels with pinned rows, distance/shear/bend constraints, damping, gravity, soft wind and capsule collisions that follow the animated rig; applied to dress side drape, saree pallu/back fall, lehenga dupatta and wedding veil, pre-warmed on equip.
- Scanned face now matches the body skin tone via a luminance-calibrated shader (mean scan albedo measured at load) using the exact body skin material parameters; procedural PBR eyeballs (sclera, chosen iris colour, pupil, highlight) replace the scan's grey eyes while ARKit blendshapes still drive blinks and expressions.
- PMREM studio environment generated once from a procedural softbox room and used by all PBR materials (studio, boutique, thumbnails); anisotropic reflections on hair, silk, satin and velvet.
- Hair surface strands following the hair flow from crown to hem and loose border strands, merged into existing hair geometry with no extra draw calls.
- Runway audience + chairs (96 seats) rebuilt as a single merged geometry in one `InstancedMesh` (one draw call) with shader-driven per-instance colours, builds, bun visibility, head turns and clapping animation.
- Arrow-key model control in the Atelier (Left/Right turn, Up/Down walk with the walk clip inside a bounded area; releasing keys restores the selected pose).

### Changed

- Dress bodice and skirt overlap at the waist to prevent midriff gaps in bent/walking poses.
- Simulated drapes omit rigid border cylinders so decorative trim stays attached to the cloth.
- Android version bumped to `0.4.0` (versionCode 4); service-worker cache bumped to v4.
- Updated README, AGENTS.md, test report, performance report, release notes and screenshots for v0.4.0.

### Fixed

- Fixed cloth pinning transform (anchor-relative joint pose) that lifted simulated drapes above the head.
- Removed floating forehead wisps from the hair engine.
- Fixed face/body skin-tone mismatch (removed emissive tint hack in favour of luminance-normalised skin colour).

## [0.3.0] — 2026-12-26

### Added

- Scanned morph-target face model (`src/faceModel.ts`, `public/models/facecap.glb`, `public/basis/`): GLTF + Meshopt + KTX2 loading (Face Cap head, 52 ARKit blendshapes), normalised to the character rig by eye distance; expressions and blinking are driven by `morphTargetInfluences`. Procedural head remains as fallback.
- Foot-lock IK for `idle`/`walk`/`run`/`runway`, reworked stride, lift, stance and crossover parameters, and smooth clip crossfades.
- New studio camera presets `portrait` and `close-up`, plus a 360° neutral cyclorama studio so side/rear views stay inside the studio.
- Luxury runway redesign: dark hall, glossy runway, art-deco portal, LED brand screen, truss with moving-head beams, instanced detailed audience, photographer pit with tripods and pooled flashes, backstage dressing room with vanity mirrors/bulbs and garment rail, cinematic tracking camera, manual orbit mode.
- Compact mobile designer bottom sheet (Garments / Fabric / Color & print / Fit / Model / Pricing) keeping the 3D stage visible on phones while preserving the desktop layout.
- Bundled KTX2 transcoder under `public/basis/` for offline face texture decoding.
- Release artifacts for v0.3.0 under `artifacts/v0.3.0/`.

### Changed

- Rebuilt character engine: continuous `SkinnedMesh` torso (pelvis/spine/chest), arms (shoulder/elbow/wrist with shoulder dome caps) and legs (hip/knee/ankle); retuned body proportions (1.8 m base); rebuilt hands, footwear, accessories, 8 hair styles (raised caps, curved hair volumes, buns, ponytails, curls, braids) with procedural strand maps.
- Rebuilt garment engine around tailored builders: reprojected necklines, sleeveless bodice taper, collars (classic shirt, mandarin, lapel/shawl, hood, turtleneck, off-shoulder, halter), articulated sleeves with cuffs, trousers with waistbands/fly/belt loops/pockets, layered flared skirts, sewn pockets, plackets, buttons, zippers, belts, embroidery beads and logo decals; kept all 18 categories and existing exports.
- Rebuilt fabric materials: 512 px procedural weave/pattern albedo maps for every fabric, stronger normal maps, reduced moiré, tuned roughness/sheen/clearcoat.
- Rebuilt `src/scene.ts`: 360° studio cyclorama, key/fill/rim softbox-style lighting, contact shadows, refined runway and boutique, unified camera handling, studio props no longer occlude preset views.
- Android version bumped to `0.3.0` (versionCode 3); service-worker cache bumped to v3.
- Updated README, AGENTS.md, test report, performance report, release notes and screenshots for v0.3.0.

### Fixed

- Corrected neckline deformation so fabric opens along the neckline instead of collapsing into the body (previously produced strapless-looking bodices on dresses).
- Fixed garment shoulder/sleeveless intersections by tapering bodice shells above the chest.
- Fixed side/rear studio views being blocked by the backdrop plane and studio props.
- Fixed mouth interior sphere poking through the procedural lips; reduced excessive skin/hair normal-map noise.
- Fixed scanned-face quantization corruption by dequantizing uint16/uint8 attributes to Float32 before applying transforms.

### Known limitations

- Visual acceptance used automated screenshots on this Mac (front/side/rear/portrait, selected garments, runway, mobile layout); a full frame-by-frame QA of all 18 categories × 13 fabrics × 10 poses was not completed.
- No Android device/emulator, no WebGPU runtime, and no live offline service-worker reload were available to test.
- Release APK remains unsigned (pre-release); debug APK is debug-signed.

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
