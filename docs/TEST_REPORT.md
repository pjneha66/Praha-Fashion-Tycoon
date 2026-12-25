# Test report — v0.3.0

Date: 2026-12-26 · Branch: `feature/fashion-tycoon-roadmap` · Node v22.23.2 · npm 10.9.8 · TypeScript 7.1.2 · Vite 7.3.8 · Three.js 0.180.0 · Capacitor 8.7.2

## Automated checks

| Check | Command | Result |
| --- | --- | --- |
| Unit/integration tests | `npm test` | **33/33 passing** (business logic, fashion formulas, garment geometry/materials, character/animation/IK, save migration, simulation worker) |
| TypeScript | `npm run typecheck` | Passed (strict, no errors) |
| Production build | `npm run build` | Passed — entry 90.59 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,375.40 kB (385.77 kB gzip); `dist/models/facecap.glb` 325 KB, `dist/basis/` 570 KB copied |
| Capacitor sync | `npm run android:sync` | Passed — web assets copied into `android/app/src/main/assets/public` |
| Android Gradle build | `./gradlew clean assembleDebug assembleRelease --no-daemon` with JDK 21 | **BUILD SUCCESSFUL** (220 tasks, Build-Tools 36.0.0, compileSdk/targetSdk 36) |
| APK badge | `aapt dump badging` | `com.praha.fashiontycoon`, versionName `0.3.0`, versionCode `3`, minSdk 24, targetSdk 36 |
| APK integrity | `unzip -t` | No errors |
| APK signature | `apksigner verify --verbose` | Debug APK verifies with APK Signature Scheme v2 (Android Debug certificate); release APK unsigned |
| Code graph | `graphify update . --force` | 769 nodes, 2,130 edges, 43 communities |

### APK artifacts (v0.3.0)

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.3.0-universal-debug.apk` | 5,806,416 | `6027b09f44656480f02f86b139c36ffde2965139a51e3ba78c6993cec86af4e4` |
| `PrahaFashionTycoon-v0.3.0-universal-release-unsigned.apk` | 4,473,252 | `627184d24db95e33a2c7ed84cc3f5b6d7c394c7b10c96bba0fc4942daf71c2e3` |

## Browser / visual checks

Performed in the shared Chromium browser against `http://localhost:3000/` (Vite dev server, WebGL2 backend reported):

- Initial load: title `Praha Fashion Tycoon`, no console errors or warnings reported by the app runner; runtime diagnostics reported 56–60 FPS at 1280×800 on this Mac.
- Scanned face model loads via GLTF/Meshopt/KTX2 and is normalised to the rig; procedural fallback remains when the model cannot load.
- Studio camera presets Front / Side / Rear / Portrait / Close-up inspected; side/rear views verified free of backdrop/prop occlusion after the cyclorama fix.
- Garment previews inspected: Dress (front, side, rear, portrait), Saree, Lehenga, Suit, T-Shirt, Jeans; neckline projection fix confirmed on Dress (bodice reaches shoulders instead of reading strapless).
- Runway scene inspected: luxury hall, runway, backstage vanity mirrors/bulbs, instanced audience with varied skin/hair/clothes, photographer pit with cameras/tripods, moving-head light beams.
- Mobile layout inspected at 393×852: 3D stage visible above the compact bottom sheet; tabs (Garments / Fabric / Color & print / Fit / Model / Pricing) reachable; garment grid renders inside the sheet.
- Screenshots saved in `docs/screenshots/`: `designer-workspace.jpg`, `portrait-face.jpg`, `model-side.jpg`, `model-rear.jpg`, `saree.jpg`, `lehenga.jpg`, `suit.jpg`, `runway-show.jpg`, `mobile-393px.jpg`, `male-model.jpg`.

## Not verified in this environment

- No Android emulator/system image or physical device was available; APK installation, touch controls, native back button and on-device FPS are not device-tested.
- The automated browser exposes no `navigator.gpu`/`VideoFrame` (WebGPU path not runtime-tested; WebGL2 fallback verified) and no `navigator.serviceWorker` (live offline reload not exercised; cache logic unchanged from v0.2 mock verification, cache name bumped to v3).
- Visual QA was not exhaustive across every combination of 18 garments, 13 fabrics, 8 hairstyles, 10 clips and 5 expressions; known residual visual limitations are listed in README and release notes.
