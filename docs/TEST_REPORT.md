# Test report — v0.5.0

Date: 2026-12-26 · Branch: `feature/fashion-tycoon-roadmap` · Node v22.23.2 · npm 10.9.8 · TypeScript 7.1.2 · Vite 7.3.8 · Three.js 0.180.0 · Capacitor 8.7.2

## Automated checks

| Check | Command | Result |
| --- | --- | --- |
| Unit/integration tests | `npm test` | **33/33 passing** |
| TypeScript | `npm run typecheck` | Passed (strict, no errors) |
| Production build | `npm run build` | Passed — entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,470.98 kB; `dist/models/facecap.glb` 325 KB, `dist/basis/` 570 KB, `dist/textures/` 13 files (~4.5 MB) |
| Capacitor sync | `npm run android:sync` | Passed |
| Android Gradle build | `./gradlew clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0) | **BUILD SUCCESSFUL** (220 tasks) |
| APK badge | `aapt dump badging` | `com.praha.fashiontycoon`, versionName `0.5.0`, versionCode `7`, minSdk 24, targetSdk 36 |
| APK integrity / signature | `unzip -t`, `apksigner verify` | Integrity OK; debug APK verifies with APK Signature Scheme v2; release APK unsigned |
| Code graph | `graphify update . --force` | 868 nodes, 2,318 edges, 52 communities |

### APK artifacts (v0.5.0)

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.5.0-universal-debug.apk` | 10,502,767 | `5c03a10c1abfa2a74ae864879643091b7caa17ae922f746e630625c995b2cbb1` |
| `PrahaFashionTycoon-v0.5.0-universal-release-unsigned.apk` | 9,164,211 | `a678c6081f6cf98bd25a28c205632eb8e39d5db0b7b8a6fd185209279d707be7` |

## Browser / visual checks (shared Chromium, WebGL2)

- Load: no console errors on the Atelier home page or after switching to the Runway stage (console error hook installed before entering the stage).
- Studio: 60 FPS reported at 1280×800; cascaded-shadow key light casts a soft shadow under the model and the studio render matches the previous lighting without regressions.
- Boutique: 60 FPS reported; product thumbnails regenerate with non-CSM material clones (240×300 JPEG data URLs, none broken) and the crowd/audience shader material still compiles with CSM.
- Runway desktop (1280×800): 55–60 FPS reported at 1.00× pixel ratio with composer, planar reflections, volumetric smoke and CSM active; no shader compile errors from the parallax, clearcoat flake, planar reflection or velocity-mask shaders after fixing the POM normal varying.
- Runway mobile (393×852): no console errors; establishing and close-up captures inspected; motion blur/god-ray/heat-haze intensities were reduced after the first mobile capture showed an over-blurred close-up.
- Effects inspected in screenshots: marble deck mirrors models and inlays, mirror pools show animated ripples and reflections, volumetric smoke columns and pit fog read as continuous volumes, god-ray shafts from LED/spotlight anchors, foreground/backstage planters with translucent foliage, per-object motion blur on walking models while audience stays sharp, heat shimmer limited to the lower stage band.
- Screenshots in `docs/screenshots/`: `runway-show.jpg` (desktop establishing), `runway-closeup.jpg` (desktop close-up), `mobile-runway.jpg` and `mobile-runway-model.jpg` (phone 393×852), plus prior studio/garment/hair captures.
- Quality fallback: with Low quality or battery saving the composer is bypassed and the direct renderer path remains active (shared with the WebGPU fallback path); no new dependencies were added (Three.js addons CSM, Reflector, EffectComposer, RenderPass, ShaderPass and OutputPass are imported from the existing `three` package).

## Not verified in this environment

- No Android emulator/device; APK installation, touch input, pointer ripple drops on a real touchscreen, native back button and on-device FPS are not device-tested.
- Browser exposes no `navigator.gpu`/`VideoFrame` (WebGPU path unverified; the new effects are WebGL2-only) and no `navigator.serviceWorker` (live offline reload not exercised; cache bumped to v7).
- Visual QA is not exhaustive across every garment × fabric × pose combination; the scanned face and audience remain stylised.

## Prior sweeps (v0.4.x)

- v0.4.2: all 8 hairstyles re-fitted to the scanned head with procedural eyebrows; T-shirt, Hoodie, Formal Shirt, Suit, Kurta, Wedding (male/female), Jeans, Skirt, Coat, Saree, Lehenga and Dress glitches fixed and verified; 796 nodes / 2,184 edges / 48 communities.
- v0.4.1: crotch/shoulder skin gaps closed, saree/lehenga drapes rebuilt, face skin-tone calibration, runway backstage/portal fixes.
- v0.4.0: cloth simulation, scanned face skin match and PBR eyes, PMREM studio environment, single-draw-call audience, arrow-key walking.
