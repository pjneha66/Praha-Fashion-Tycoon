# Test report — v0.6.1

Date: 2026-12-26 · Branch: `feature/fashion-tycoon-roadmap` · Node v22.23.2 · npm 10.9.8 · TypeScript 7.1.2 · Vite 7.3.8 · Three.js 0.180.0 · Capacitor 8.7.2

## Automated checks

| Check | Command | Result |
| --- | --- | --- |
| Unit/integration tests | `npm test` | **33/33 passing** |
| TypeScript | `npm run typecheck` | Passed (strict, no errors) |
| Production build | `npm run build` | Passed — entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,599.61 kB; `dist/models/facecap.glb` 325 KB, `dist/basis/` 570 KB, `dist/textures/` 13 files (~4.5 MB) |
| Capacitor sync | `npm run android:sync` | Passed |
| Android Gradle build | `./gradlew clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0) | **BUILD SUCCESSFUL** (221 tasks) |
| APK badge | `aapt dump badging`, `aapt dump xmltree` | `com.praha.fashiontycoon`, versionName `0.6.1`, versionCode `9`, minSdk 24, targetSdk 36, `screenOrientation=sensorLandscape` |
| APK integrity / signature | `unzip -t`, `apksigner verify` | Integrity OK; debug APK and release APK both verify with APK Signature Scheme v2 (release signer `CN=Praha Fashion Tycoon`, cert SHA-256 `4f0b7cb79c51ff2287f99dfe94ed360de841514eb7ef4c8ca93309782b0a0a91`) |
| Code graph | `graphify update . --force` | 1,014 nodes, 2,679 edges, 58 communities |

### APK artifacts (v0.6.0)

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.6.0-universal-debug.apk` | 10,546,879 | `266d6a918e3f74bb31c9c208bf8079a2a1fcf75df3b191ceb63b004c9ccc5bd4` |
| `PrahaFashionTycoon-v0.6.0-universal-release.apk` | 9209539 | `ed1fdd24567a37b3db407129efe3aae401f91a15a1ebbfa12ae4212e9caec483` |

## Browser / visual checks (shared Chromium, WebGL2)

- Load: no console errors in Atelier home, after switching to Boutique or Runway, or after the v0.6 scene rebuild (console error hook installed before stage switches).
- Atelier (1280×800): open-air palace courtyard studio renders with marble dais, koi moat, palace gate/cloister, banners, ivy, lanterns, blossom grove, cliff waterfalls/mist, grass, petals/embers and spectator guests; ~48–60 FPS reported at 1.00×. Product photography mode restores the clean cyclorama studio; Rose and Midnight background presets recolour sky/fog/lighting.
- Boutique (1280×800 and phone 393×852): golden-hour palace terrace renders with planar-reflective marble floor, balustrade, koi pond with flow-mapped spouts, palace gate/plaque, blossom grove, cliffs and clouds; ~38–55 FPS reported at 1.00×; phone layout framing verified.
- Runway (1280×800): the palace-garden courtyard renders with volumetric-cloud sunset sky, photoscanned courtyard/deck, koi rills, shape-grammar palace, SDF guardians, cliffs/waterfalls, blossom grove and the backstage doorway (models emerge and vanish through the tunnel); ~20–32 FPS reported in the headless browser with the full composer and adaptive pixel ratio (0.90–1.00×).
- Walk cycle: side-view frame captures confirm a planted stride (heel strike, flat stance, toe-off, swing lift, bent knees, arm swing) for the atelier walk; shoppers and runway walk-in/walk-back are cadence-matched and no console errors occurred.
- Effects inspected in screenshots: volumetric clouds with distinct lit/shade shapes in all three skies, waterfall flow-map sheets and mist particles, refractive koi water with caustics, marble/floor planar reflections, lantern emissive glow with bloom, PCSS soft shadows, GTAO contact shading, god rays and heat haze.
- Screenshots in `docs/screenshots/`: `atelier-palace-courtyard.jpg`, `boutique-palace-terrace.jpg`, `runway-palace-garden.jpg`, plus prior garment/hair/runway captures.
- Quality fallback: Low quality and battery saving bypass the composer and use the direct renderer path (shared with the WebGPU fallback path); no new npm dependencies were added — Three addons used are CSM, Reflector, EffectComposer, RenderPass, ShaderPass, OutputPass, GTAOPass, UnrealBloomPass and BufferGeometryUtils from the existing `three` package.
- Mobile profile (v0.6.1, phone UA → `lowPowerRendering`): landscape phone 852×393 shows the side-panel layout with the full-height stage and no console errors across Atelier, Boutique and Runway; the low-power path renders with the reduced cloud/PCSS shaders, 2-cascade 512² shadows, 256² reflection, no GTAO/bloom/refraction and reduced particles/cliffs/grass; desktop 1280×800 keeps the full-quality path unchanged (no console errors; ~26–45 FPS reported in the headless browser with multiple tabs open).
- APK manifest checks: `screenOrientation=0x6` (sensorLandscape), versionCode `9`, versionName `0.6.1`; release APK v2-signed with the project release keystore (cert SHA-256 `4f0b7cb79c51ff2287f99dfe94ed360de841514eb7ef4c8ca93309782b0a0a91`); debug APK v2-signed with the debug certificate.

## Not verified in this environment

- No Android emulator/device; APK installation, touch input, landscape rotation lock, edge-to-edge insets and on-device FPS/ANR behaviour are not device-tested.
- Browser exposes no `navigator.gpu`/`VideoFrame` (WebGPU path unverified; the new effects are WebGL2-only) and no `navigator.serviceWorker` (live offline reload not exercised; cache bumped to v8).
- Visual QA is not exhaustive across every garment × fabric × pose combination; the scanned face, audience and guests remain stylised; performance figures are from the shared desktop headless browser.

## Prior sweeps (v0.4.x–v0.5.0)

- v0.5.0: photoscanned runway redesign, effect toolkit (CSM, planar reflection, POM, ripple sim, volumetric smoke, heat haze, god rays, motion blur), 868 nodes / 2,318 edges / 52 communities.
- v0.4.2: all 8 hairstyles re-fitted to the scanned head with procedural eyebrows; garment glitches fixed and verified; 796 nodes / 2,184 edges / 48 communities.
- v0.4.1: crotch/shoulder skin gaps closed, saree/lehenga drapes rebuilt, face skin-tone calibration, runway backstage/portal fixes.
- v0.4.0: cloth simulation, scanned face skin match and PBR eyes, PMREM studio environment, single-draw-call audience, arrow-key walking.
