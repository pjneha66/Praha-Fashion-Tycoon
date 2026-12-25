# Praha Fashion Tycoon v0.5.0 — release notes

Release date: 2026-12-26 · Tag: `v0.5.0` · Status: **pre-release (release APK unsigned)**

Runway redesign built on photoscanned PBR assets, with a full set of real-time rendering effects.

## What's new

### Photoscanned runway redesign
- Bundled three CC0 Poly Haven photoscanned PBR sets at 1k — **Marble 01**, **Metal Plate 02**, **Granite Tile 02** — with diffuse, normal (GL), roughness and displacement maps in `public/textures/` (attribution in `public/textures/README.md`).
- **Runway hall** rebuilt around them: dark granite tile floor, steel-clad walls, polished marble runway deck with gold/onyx inlays, granite monolith columns on steel plinths, brushed-metal arch and portal fins, steel-plate runway body, brass-trimmed mirror pools on both sides, backstage vanity area with planters and a new smoke-machine setup.
- All scanned materials keep procedural fallbacks if a texture cannot be loaded.
- Lighting rebalanced for the new stage (runway exposure 0.88, softened spotlights, key light via CSM).

### Rendering effects (`src/effects.ts`)
- **Clearcoat flake shader** — per-cell hash flakes tilt the clearcoat normal of the polished marble and add procedural micro-glints (resin/mica sparkle).
- **Dynamic reflections** — a real-time planar `Reflector` (HDR half-float target) mirrors models, audience, LED wall and lights in the marble deck and in the water rills. The receiver surfaces live on layer 1 so they are excluded from the reflection pass; the reflection camera only renders layer 0.
- **Parallax occlusion mapping** — steep parallax with 12-layer refinement and interpolated depth remaps diffuse, roughness, metalness and tangent-space normal sampling on the steel runway body, portal arch and granite columns.
- **Leaf translucency** — four planters (front of house and backstage) carry merged frond cards with an alpha-tested physical leaf material and a back-lit translucency/wrap term driven by a light-direction uniform.
- **Cascaded shadow maps** — three-cascade practical-split CSM (`three/addons/csm`) with faded cascade hand-off and per-quality shadow map sizing (2048/1024/512), replacing the single key-light shadow in studio, boutique and runway. A material-hook pipeline composes CSM with every other shader patch (crowd, face skin match) and thumbnail rendering uses non-CSM material clones.
- **Ripple simulation** — CPU heightfield wave solver (64×320, square-corrected laplacian, damping, absorbing edges) uploaded as a normal/height texture; ambient drops keep the pools alive and clicking/tapping a rill raycasts a drop into the simulation.
- **Volumetric smoke** — raymarched box volumes with 3D fbm density, jittered front-to-back integration, edge softening and height falloff, placed in the photo pit, behind the portal and as two coloured plume columns at the portal. They run on layer 1 and are skipped by the reflection pass.
- **Heat haze distortion** — post-process shimmer in the lower stage band from two scrolling noise octaves, masked by screen height/centre.
- **God rays** — screen-space radial light scattering from the projected LED wall and spotlight anchors, luminance-thresholded on the HDR buffer.
- **Per-object motion blur** — a hidden half-resolution velocity mask pass renders only the runway models, using each mesh's previous-frame world/camera matrices (skinning and morph targets included); the cinematic pass blurs only masked pixels along their screen-space velocity.
- Cinematic composer pipeline (`RenderPass → CinematicPass → OutputPass`) is WebGL-only and active on Auto/Medium/High quality when battery saving is off; Low quality and battery-saving paths render directly.

## Verification

- `npm test`: **33/33 passing** · `npm run typecheck`: passed · `npm run build`: passed (entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,470.98 kB; photoscanned textures copied to `dist/textures/`).
- `npm run android:sync` and Gradle `clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0): **BUILD SUCCESSFUL** (220 tasks).
- APK: `com.praha.fashiontycoon`, versionName `0.5.0`, versionCode `7`, minSdk 24, targetSdk 36; debug APK v2-signed, release APK unsigned; zip integrity OK.
- Browser (WebGL2, 1280×800 and phone 393×852): no console errors; runway runs at 55–60 FPS reported with composer, reflection and CSM enabled; studio and boutique remain at 60 FPS; studio/runway/mobile screenshots in `docs/screenshots/`.
- Graphify graph refreshed: 868 nodes, 2,318 edges, 52 communities.

## Android APK assets

| Asset | Size | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.5.0-universal-debug.apk` | 10,502,767 bytes | `5c03a10c1abfa2a74ae864879643091b7caa17ae922f746e630625c995b2cbb1` |
| `PrahaFashionTycoon-v0.5.0-universal-release-unsigned.apk` | 9,164,211 bytes | `a678c6081f6cf98bd25a28c205632eb8e39d5db0b7b8a6fd185209279d707be7` |
| `SHA256SUMS.txt` | — | checksums for both APKs |

The debug APK is signed with the Android debug keystore and installable for testing; the release APK is unsigned (pre-release). The APK grew from v0.4.2 because the three photoscanned texture sets (~4.5 MB of JPG maps) are bundled for offline use.

## Known limitations
- Not device-tested on Android hardware/emulator; WebGPU path not runtime-tested. The new effects (CSM, planar reflection, ripple simulation, composer) are WebGL2-only; WebGPU falls back to the standard direct render path.
- Cinematic post-processing (motion blur, heat haze, god rays) is intentionally disabled on Low quality and battery saving.
- The scanned face is still a single neutral scan with procedural eyes/eyebrows; the audience remains stylised.
- Mobile RippleSimulation runs on the CPU only while the runway is visible; drops are discarded beyond 24 pending per frame.
