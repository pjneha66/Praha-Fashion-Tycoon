# Test report — v0.4.0

Date: 2026-12-26 · Branch: `feature/fashion-tycoon-roadmap` · Node v22.23.2 · npm 10.9.8 · TypeScript 7.1.2 · Vite 7.3.8 · Three.js 0.180.0 · Capacitor 8.7.2

## Automated checks

| Check | Command | Result |
| --- | --- | --- |
| Unit/integration tests | `npm test` | **33/33 passing** |
| TypeScript | `npm run typecheck` | Passed (strict, no errors) |
| Production build | `npm run build` | Passed — entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,393.50 kB (392.03 kB gzip); `dist/models/facecap.glb` 325 KB, `dist/basis/` 570 KB |
| Capacitor sync | `npm run android:sync` | Passed |
| Android Gradle build | `./gradlew clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0) | **BUILD SUCCESSFUL** (220 tasks) |
| APK badge | `aapt dump badging` | `com.praha.fashiontycoon`, versionName `0.4.0`, versionCode `4`, minSdk 24, targetSdk 36 |
| APK integrity / signature | `unzip -t`, `apksigner verify` | Integrity OK; debug APK verifies with APK Signature Scheme v2; release APK unsigned |
| Code graph | `graphify update . --force` | 794 nodes, 2,178 edges, 45 communities |

### APK artifacts (v0.4.0)

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.4.0-universal-debug.apk` | 5,813,828 | `df09596f9573b4c79274134969054a709530c39be8a1f18361cb5d2b1b67724a` |
| `PrahaFashionTycoon-v0.4.0-universal-release-unsigned.apk` | 4,479,940 | `c8e99d9e0c4537f0009978f92c4326628cc3e5a8ced9a964af8e8e643542c828` |

## Browser / visual checks (shared Chromium, WebGL2)

- Load: no console errors; 60 FPS reported in studio and runway.
- Face skin tone: scanned head luminance-normalised against the body skin material; portrait screenshot confirms face, neck and arms match for the selected tone; procedural eyes show selected eye colour.
- Cloth simulation: dress side drape settles at the hip; lehenga dupatta and saree pallu simulate and hang with folds without exploding, and no detached gold border hoops remain; pre-warm keeps them settled on load.
- Hair: surface strands visible on long hair; no floating forehead wisps; anisotropic hair highlights respond to the PMREM studio environment.
- Runway crowd: single `InstancedMesh` (one draw call) renders the full audience with varied skin/hair/outfits, bun visibility, shader head turns and clap animation; no shader compile errors.
- Arrow keys: Left/Right turn and Up/Down move the model with the walk clip in the Atelier (verified via close-up screenshot after ArrowLeft + ArrowUp); releasing keys restores the selected pose.
- Screenshots in `docs/screenshots/`: `designer-workspace.jpg`, `portrait-face.jpg`, `lehenga.jpg`, `saree.jpg`, `runway-show.jpg`, `model-walk-control.jpg`, plus earlier `model-side.jpg`, `model-rear.jpg`, `suit.jpg`, `male-model.jpg`, `mobile-393px.jpg`.

## Not verified in this environment

- No Android emulator/device; APK installation, touch input, native back button and on-device FPS are not device-tested.
- Browser exposes no `navigator.gpu`/`VideoFrame` (WebGPU path unverified; WebGL2 verified) and no `navigator.serviceWorker` (live offline reload not exercised; cache bumped to v4).
- Visual QA is not exhaustive across every garment × fabric × pose combination; residual rigid-garment fit issues may remain in extreme poses.
