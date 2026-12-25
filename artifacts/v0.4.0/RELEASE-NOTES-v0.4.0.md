# Praha Fashion Tycoon v0.4.0 — release notes

Release date: 2026-12-26 · Tag: `v0.4.0` · Status: **pre-release (release APK unsigned)**

This update applies techniques from the Three.js community references supplied for this release: Verlet/PBD cloth simulation (Jakobsen, "Advanced Character Physics"), MeshTailor-style pinned drape fitting, strand-based hair, single-draw-call shader-animated crowds, PMREM studio environments and keyboard-driven character walking.

## What's new

### Face skin tone now matches the body
- The scanned Face Cap head is shaded with a texture-luminance shader that normalises the scan's mean albedo and multiplies it by the exact same skin colour as the body skin material, with matching roughness, sheen and clearcoat. The face no longer drifts orange/grey against the neck.
- Eyes are now procedural PBR eyeballs (sclera, iris in the chosen eye colour, pupil, catch-light) seated inside the scan's eyelids, while the face model's 52 ARKit blendshapes still drive blinks and the five expressions.
- The luminance calibration is computed once at load by rendering the KTX2 texture into a tiny render target, so every skin tone in the palette stays matched.

### Cloth simulation on draped garments
- New `src/cloth.ts`: a compact position-based Verlet cloth solver for draped garment panels with pinned top rows, distance/shear/bend constraints, damping, gravity, soft wind and capsule collisions.
- Collision capsules follow the animated rig (torso, hips, thighs, calves, upper arms, forearms) in character-local space, so simulated drapes flow with walking/runway motion and are pushed out of the body instead of sinking into it.
- Simulated drapes: dress side drape, saree pallu and back fall, lehenga dupatta and wedding veil. Panels are pre-warmed to a settled rest shape when the outfit is equipped; rigid decorative borders are skipped on simulated panels so no floating trim remains.
- Only high-LOD characters simulate (studio model, runway models); low-LOD shoppers/audience remain rigid for performance.

### Hair strands and anisotropic material
- Curved hair volumes now carry fine surface strands that follow the hair flow from crown to hem, plus loose border strands along the face opening, merged into the existing hair geometry (no extra draw calls).
- Hair material gains physical anisotropy (highlight banding along strands), and silk/satin/velvet fabrics receive subtle anisotropy too.
- Removed earlier floating "wire" wisps that crossed the forehead.

### PMREM studio environment
- The environment map is now generated with `PMREMGenerator.fromScene` from a small procedural studio room (overhead softbox, warm key, cool fill, back rim), replacing the flat gradient texture as the main IBL for studio and thumbnail rendering. Skin, eyes, leather, silk, satin and hair now pick up soft studio reflections.

### Runway audience: one draw call
- The entire seated audience and chairs (96 seats) are merged into a single geometry with a per-vertex part id and rendered as **one** `InstancedMesh` / **one** draw call (previously ~11 instanced meshes).
- Per-instance colours (skin, hair, outfit), builds, head scale, bun visibility, head-turn and clapping animation are packed into instanced attributes and evaluated in the vertex/fragment shader, so the crowd animates with zero per-frame CPU cost.

### Arrow-key model walking
- In the Atelier, the arrow keys now control the model: Left/Right turn, Up/Down walk forward/backward using the `walk` animation inside a bounded studio floor area; releasing the keys returns to the selected pose. The gesture hint mentions the controls, and key state resets when leaving the Atelier or switching scenes.

### Fixes
- Fixed dress bodice/skirt waist overlap so no midriff skin shows during walking/bent poses.
- Fixed cloth pin transform (anchor-relative joint pose) that had lifted simulated drapes above the head before the first render.
- Fixed simulated drape border loops floating away from the cloth.

## Verification
- `npm test`: 33/33 passing · `npm run typecheck`: passed · `npm run build`: passed (entry 90.61 kB, CSS 29.50 kB, worker 27.03 kB, lazy scene 1,393.50 kB / 392.03 kB gzip).
- `npm run android:sync`: passed · Gradle `clean assembleDebug assembleRelease --no-daemon` (JDK 21, Build-Tools 36.0.0): BUILD SUCCESSFUL.
- APK: `com.praha.fashiontycoon`, versionName `0.4.0`, versionCode `4`, minSdk 24, targetSdk 36; debug APK v2-signed, release APK unsigned; zip integrity OK.
- Browser (WebGL2): no console errors on load; 60 FPS reported in studio and runway; verified screenshots for front/portrait, lehenga/saree simulated drapes, single-draw-call runway crowd and arrow-key walking.
- Graphify graph refreshed: 794 nodes, 2,178 edges, 45 communities.

## Android APK assets

| Asset | Size | SHA-256 |
| --- | --- | --- |
| `PrahaFashionTycoon-v0.4.0-universal-debug.apk` | 5,813,828 bytes | `df09596f9573b4c79274134969054a709530c39be8a1f18361cb5d2b1b67724a` |
| `PrahaFashionTycoon-v0.4.0-universal-release-unsigned.apk` | 4,479,940 bytes | `c8e99d9e0c4537f0009978f92c4326628cc3e5a8ced9a964af8e8e643542c828` |
| `SHA256SUMS.txt` | — | checksums for both APKs |

The debug APK is signed with the Android debug keystore and installable for testing; the release APK is unsigned (pre-release).

## Known limitations
- Not device-tested on Android hardware/emulator; WebGPU path not runtime-tested; live offline service-worker reload not exercised.
- Cloth simulation is a lightweight pinned-panel Verlet solver for selected drapes (not full garment collision); main skirt/trouser shells remain skinned geometry. Extreme poses can still show fit artefacts in rigid garment pieces.
- The scanned face is a single neutral scan whose skin tones come from tinting its luminance; expressions use ARKit-style blendshapes and procedural eyes.
- Visual checks covered the captured scenarios, not every combination of 18 garments × 13 fabrics × 10 poses.
