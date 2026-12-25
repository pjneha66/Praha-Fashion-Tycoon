# Test report — v0.4.2

Date: 2026-12-26 · Branch: `feature/fashion-tycoon-roadmap` · Node v22.23.2 · npm 10.9.8 · TypeScript 7.1.2 · Vite 7.3.8 · Three.js 0.180.0 · Capacitor 8.7.2

## Automated checks

| Check | Command | Result |
| --- | --- | --- |
| Unit/integration tests | `npm test` | **33/33 passing** |
| TypeScript | `npm run typecheck` | Passed (strict, no errors) |
| Production build | `npm run build` | Passed — entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,395.67 kB; `dist/models/facecap.glb` 325 KB, `dist/basis/` 570 KB |
| Capacitor sync | `npm run android:sync` | Passed |
| Android Gradle build | `./gradlew clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0) | **BUILD SUCCESSFUL** (220 tasks) |
| APK badge | `aapt dump badging` | `com.praha.fashiontycoon`, versionName `0.4.2`, versionCode `6`, minSdk 24, targetSdk 36 |
| APK integrity / signature | `unzip -t`, `apksigner verify` | Integrity OK; debug APK verifies with APK Signature Scheme v2; release APK unsigned |
| Code graph | `graphify update . --force` | 796 nodes, 2,184 edges, 48 communities |

### APK artifacts (v0.4.2)

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.4.2-universal-debug.apk` | 5,814,712 | `02b15db50f571a0d626ee5a98989515f7067b7d9ded9aec7494b258892fb37f1` |
| `PrahaFashionTycoon-v0.4.2-universal-release-unsigned.apk` | 4,480,764 | `bde54d0b8f44653ad33396c9f81d23bfadeb384432dbc1ac5c31a9ee9535f46c` |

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
- Browser exposes no `navigator.gpu`/`VideoFrame` (WebGPU path unverified; WebGL2 verified) and no `navigator.serviceWorker` (live offline reload not exercised; cache bumped to v5).
- Visual QA is not exhaustive across every garment × fabric × pose combination; residual rigid-garment fit issues may remain in extreme poses.

## v0.4.1 follow-up checks
- Mobile T-shirt + leggings: crotch/waist hip piece removes the skin gap; chest-anchored sleeve caps remove shoulder skin holes without bulging.
- Face vs body skin match verified for Fair Rose and default tones in studio portrait.
- Saree: diagonal pallu + hugging centre pleat; no floating board, no detached border hoops; simulated back tail flows.
- Runway (phone 393×852): prep shot clean in front of vanities (no counter clipping), pose shot with both models properly framed and bodices with straps, walkback tracking shot clean; no press barrier crossing the frame; 60 FPS.

## v0.4.2 face/hair/clothing sweep
- All 8 hairstyles inspected and re-fitted to the scanned head (textured short, clean fade, top knot, high ponytail, sculpted bob, long layers, voluminous curls, side braid) with procedural eyebrows and aligned face transform.
- Garment fixes verified in browser: T-shirt, Hoodie (kangaroo pocket), Formal Shirt, Suit (tie, buttons, pockets, hand IK), Kurta (continuous tunic), Wedding male/female, Jeans (seat closure), Skirt, Coat, Saree, Lehenga, Dress.
