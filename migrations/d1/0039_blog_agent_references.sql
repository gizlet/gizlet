-- Seed the AI agent reference knowledge base articles (en, zh-CN, zh-TW, ja).

-- agent-raylib-performance (agents)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'agent-raylib-performance',
  'Rust + raylib handheld performance reference (Mali-G31 / Panfrost)',
  'Measured 60 FPS hardware budgets, raylib API traps, Panfrost sync and FBO rules, 3D optimization techniques, OS I/O spike fixes, and profiling triage for Gizlet OS handhelds (R36S / R36MAX2).',
  'This reference answers how to hit and keep locked 60 FPS (≤ 16.67 ms/frame) in Rust + raylib (and `gizlet/rayui`) 2D and 3D apps on Gizlet OS RK3326 handhelds (R36S 640×480 and R36MAX2 1024×768).

# 1. Hardware envelope and dual-pipeline budgets

Both R36S and R36MAX2 run Rockchip RK3326 (4× Cortex-A35 @ 1.5 GHz), Mali-G31 MP2 GPU with the Panfrost OpenGL ES 3.0 driver, low-bandwidth DDR3, and direct KMS/DRM output (no compositor) via Gizlet OS Runtime 1.

- **2D dynamic `rlgl` vertex cliff:** **≤ 3,500 vertices/frame** (slope ≈ 4.5 µs/vertex; crossing ~3,700 vertices drops below 16.67 ms). Cutting total vertices and sync flushes beats cutting texture switches—on Mali-G31, 77 draw calls with 2,552 vertices holds 60.0 FPS while 34 draw calls with 10,692 vertices drops to 21.6 FPS.
- **3D static indexed VBO budget:** **≤ 22,000 triangles and ≤ 35 draw calls/frame** rendered into a **448×336** (4:3, 16-px aligned) opaque offscreen FBO (~0.4–0.5 ms per 1,000 tris; ~0.12–0.15 ms CPU per draw call).
- **KMS render batch:** Always configure `rlLoadRenderBatch(24, 4096)` on KMS. Raylib''s default 1-buffer batch stalls 30–86 ms on every mid-frame flush.
- **No MSAA:** Never enable `FLAG_MSAA_4X_HINT` on KMS (excessive bandwidth or context creation failure); use 2× SDF textures/shaders for antialiasing.

# 2. 2D geometry, overdraw and font baking traps

- **`DrawRectangleRounded` and multi-layer shadows (130–1,500 v/card → 8–60 v):** Expands corner triangle strips; 5-layer shadows reach ~1,500 v per card, and `RL_TRIANGLES` breaks `RL_QUADS` batching. Fix: prebake a 2× SDF `RoundedMask` (8 v) for fixed-size cards, or build a **128×128 RGBA8 4-quadrant `ShapeAtlas`** (64 KB: antialiased disc with 2×2 white center, 9-slice hollow 8-quad Gaussian shadow = 32 v, small radial glow, 5-point SDF star = 4 v) so all UI primitives share one `RL_QUADS` batch.
- **Modal occlusion culling & two-pass soft keyboards:** Drawing 45 keys alternating background/glyph triggers ~90 texture switches, and drawing obscured cards plus a full-screen scrim behind an opaque modal wastes ~540k pixels of overdraw. Draw all key backgrounds in pass 1, then glyphs grouped by font size in pass 2 (90 → 3 draws); skip fully occluded items behind settled opaque modals and draw the scrim as 4 border strips around the modal cutout.
- **`DrawLineEx`, `DrawSplineLinear` and round caps (6 v/seg, 294 v with caps):** `DrawLineEx` uses `RL_TRIANGLES` and adding `DrawCircleV` caps adds 2×144 v. Emit miter-clamped (`cos.max(0.4)`) 4-vertex `RL_QUADS` using the `ShapeAtlas` white texel, adding 4 v `ShapeAtlas` disc caps only when `thick >= 2.0 && thick_px >= 3.5`.
- **`DrawRing`, `DrawCircleV` and large radial glows:** `DrawCircleV` hard-codes 36 segments = 144 v/circle. Use a single-batch SDF ring shader (4 v/ring via `dFdx`/`dFdy`, skipping `r < 1.5`) for hollow rings, `ShapeAtlas` quads (4 v) for circles and glows with `r <= 200 px`, and an **untextured 16-segment `RL_QUADS` vertex-colored fan (64 v, zero texture fetches)** for large background glows (`r > 200 px`), because large textured quads saturate Mali-G31''s bilinear texture bandwidth.
- **`DrawRectangleRoundedLinesEx` `segments < 4` trap (`rshapes.c:1194`):** Passing `segments < 4` triggers automatic subdivision (`SMOOTH_CIRCLE_ERROR_RATE = 0.5`), exploding large corners to 12–20+ segments (400+ v/box). Always clamp `segments >= 4` (e.g. `((r_px * 0.25).ceil() as i32).clamp(4, 5)`).
- **Dot matrices, QR codes, icons and dense curves:** Prebake QR codes (`TEXTURE_FILTER_POINT`) and tiled dot backgrounds (power-of-two + `TEXTURE_WRAP_REPEAT`) to a single 4 v texture; simplify static dense curves once at load time with closed Ramer-Douglas-Peucker (tolerance 0.20–0.25 px, cutting 50%–95% of vertices).
- **Font atlas rebuild spikes (50–380 ms) and outlined text:** Changing font size during animations re-rasterizes the atlas every frame; encountering any unseeded CJK/Phosphor codepoint clears and rebuilds all font sizes. Call `seed_text()` with all known CJK and Phosphor codepoints at startup, animate score popups via `rlPushMatrix`/`rlScalef` instead of changing font size, quantize DPI to 0.1 steps (`1.6` at 1024×768 instead of rounding to `2.0`, saving 36% VRAM), and prebake heavy static/outlined titles and compact HUD strips (e.g. 640×56, never full-screen 1024×768 FBOs) converting premultiplied FBO alpha to straight alpha (CPU un-premultiply + 1 px bleed) to avoid dark fringes without extra blend flushes.

# 3. Panfrost sync stalls and offscreen FBO discipline

- **Golden rule: calling `glBufferSubData` on a VBO the GPU may still be reading causes a synchronous CPU stall (20–86 ms).**
- **2D dynamic batches:** Use `rlLoadRenderBatch(24, 4096)` on KMS, deduplicate consecutive identical `BeginScissorMode` regions (20–30 flushes → 1), and reuse cached layout when `!changed`.
- **3D repeated props:** Never CPU-batch with per-frame `UpdateMeshBuffer` (adds 6–9 ms CPU on Cortex-A35 plus Panfrost sync). Keep static Mesh VBOs immutable and batch via uniform arrays (e.g. 32 transform/color slots) + `gl_InstanceID` + `rlDrawVertexArrayElementsInstanced`.
- **CPU skeletal skinning VBOs:** Under Runtime 1''s 8-buffer GBM queue (2–3 frames in flight), double buffering (`[Mesh; 2]`) still hits sync stalls. Use a **4-slot ring buffer (`[Mesh; 4]`)**, deduplicate unindexed GLB vertices at load time, and reuse pose scratch buffers.
- **Offscreen FBO rule: complete ALL `BeginTextureMode()` passes BEFORE `BeginDrawing()`.** Switching to an offscreen FBO mid-frame (for 3D, bloom, carousel cards, or mini-planets) forces the Panfrost tile-based renderer to flush and reload the partial main framebuffer to DDR (`N` mid-frame FBOs = `N + 1` passes).
- **Main pass & FBO best practices:** Always call `ClearBackground()` on the main pass (avoids DDR tile reload on TBR); blit the 448×336 3D FBO to 1024×768 with `rlDisableColorBlend()`; reuse a frozen FBO on static pause/result overlays (0 draws, 0 tris); cap spinning mini-3D thumbnail FBOs at 1× resolution (`<= 224 px`) staggered at 15 Hz (at most 1 redrawn per frame).

# 4. 3D mesh, skinning and shader optimization

- **Bypass `DrawMesh()`:** `ffi::DrawMesh` recomputes `MatrixInvert`, binds 12 material slots, and calls `glUseProgram(0)` / `glBindVertexArray(0)` every draw (6–8 ms CPU for 40–75 draws). Wrap direct `rlgl` calls in a lightweight scope that caches bound shader, VAO and texture slot 0, updating only the model matrix and changed uniforms.
- **Per-vertex lighting + FP16 fragment shaders:** Move two-tone cel lighting, sky fill, bounded point lights and rim lighting to the vertex shader so fragments do only texture lookup × color. Use `precision mediump float;` in GLES fragment shaders for 2× Mali-G31 FP16 ALU throughput (keep `highp` in vertex shaders and UVs; guard WebGL 1 with `#ifdef GL_FRAGMENT_PRECISION_HIGH`). **FP16 overflow trap (max 65,504):** never pass distant sentinel positions like `(0, 1000, 0)` into `length()` for disabled lights (`1000^2` overflows to Inf/NaN); short-circuit with `if (lampCol.r > 0.0)`.
- **Geometry & draw-call reduction:** Run feature-preserving shortest-edge collapse at load time on handhelds (preserving UV seams, vertex colors, bone groups, boundaries and winding; `min_nrm_dot = 0.80`, `max_edge = 5.5%` cuts character tris 55–62%); group distant spherical/terrain patches into coarse SuperGroups; reduce foliage density while widening blades 1.25×; add a 1-bone skinning fast path, skip skinning for distant NPCs, and stagger off-focus updates at 30 Hz.

# 5. Gizlet OS, I/O spikes and GLES 3.0 lifecycle

- **Multi-backend shader headers:** Select by `rlGetVersion()`—desktop GL 3.3 (`#version 330`), Runtime 1 GLES 3.0 (`#version 300 es` + `precision highp float;`), WebGL 1 (`#version 100`, non-instanced fallback).
- **Deferred GPU init & clean shutdown:** Create all GPU atlases/FBOs/shaders only after `IsWindowReady()` so headless `cargo test` passes. On exit, follow strict order to prevent `SIGABRT`: `drop(app)` → unload custom textures/FBOs → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()`. Only unload custom shaders when `id != 0 && id != rlGetShaderIdDefault()`.
- **evdev 2 s hotplug spike (35–60 ms):** Cache `/dev/input` mtime and ignored nodes (built into `gizlet/device-input` > v1.4.1).
- **`power_supply` / `thermal` sysfs I2C stalls (30–40 ms):** Move battery/temperature/perf reads to a background thread with initial preload and `Condvar` shutdown.
- **ALSA `InitAudioDevice` (~85 ms) / `CloseAudioDevice` (~10 ms):** Run audio init/play/idle-close on a dedicated background thread on native targets (check `IsAudioDeviceReady()` first).
- **`rayui` / `device-input` responsibility split:** `gizlet/rayui` > v0.4.0 includes `ShapeAtlas`, 24-buffer KMS batch, scissor dedup, layout reuse, pre-frame Carousel FBO caching, modal occlusion + two-pass keyboard, async battery, background audio, and `RAYUI_PROFILE=1`. Applications must still pre-seed CJK/Phosphor glyphs via `seed_text()`, keep animated font sizes fixed, and respect vertex budgets.
- **Never run handheld binaries bare:** Runtime 1 bundles Mesa/Panfrost/GBM/raylib in SquashFS; bare execution fails with `Failed to create GBM device`. Always invoke `/data/device/runtime/1/bin/gizlet-run <path-to-binary> </dev/null` (pass the executable path, not a directory; always redirect `</dev/null` over SSH so raylib''s DRM backend does not read keyboard bytes from stdin; never enable `PAN_MESA_DEBUG=trace` on device).

# 6. Profiling triage and benchmark reference (R36MAX2, 5 apps / 64 scenes)

Measure steady-state `work` (`ctrl` / `lay` / `draw`), `frame avg` (including `EndDrawing()`), and `worst` on hardware:

- **Light CPU / heavy frame (`work < 10 ms`, `frame > 17 ms`):** GPU vertex, triangle or fill-rate bound. Check 2D vertices (> ~3,700), large alpha overdraw, modal overdraw, or 3D > 22k tris / missing 448×336 FBO.
- **Heavy CPU (`work ≈ frame`, 20–120 ms):** Panfrost sync stall or per-frame recomputation. Check 24-buffer batch, scissor dedup, `UpdateMeshBuffer`, mid-frame `BeginTextureMode`, or `DrawMesh`.
- **60 FPS average with 35–245 ms `worst` spikes:** Check 2 s/5 s `ctrl` spikes (evdev / sysfs), 85 ms first-input / 8 s `lay` spikes (audio), or 35–245 ms page-switch spikes (unseeded font rebuild / lazy FBO bake).
- **Acceptance gate:** Visual screenshot comparison at 1024×768 with handheld LOD enabled first (zero cracks, dark halos or misalignment), then steady-state on R36MAX2 at `avg <= 16.8 ms`, `worst <= 18 ms`, zero periodic spikes.

Verified results on R36MAX2 (1024×768, 1 ns hrtimer kernel + 8-buffer Runtime 1):

- **fInk (10 2D vector scenes):** 16.0–41.1 FPS → **60.0 FPS** across all 10 scenes (up to 3.74×; QR `share` 62.3 → 16.68 ms, 44-key `name` 59.8 → 16.67 ms).
- **Lean Workshop (12 2D scenes):** 11.3–35.7 FPS → **60.0 FPS** across all 12 scenes (`worst <= 17.40 ms`; `journey` 88.3 → 16.66 ms, `map` 62× `DrawCircleV` 51.6 → 16.67 ms).
- **rayui gallery (14 UI scenes):** 8.1–18.3 FPS → **60.0 FPS** across all 14 scenes (`worst <= 17.14 ms`; `dialog` 123.1 → 16.66 ms, 7.39×; 3D `shelf-turn` 75.9 → 16.66 ms).
- **Overeaten (16 3D+2D scenes):** 20.6–43.2 FPS → **58.1–60.0 FPS** across all 16 scenes (`room-4` 67k → 22k tris, 59 → 28 draws, 48.6 → 16.8 ms, 2.90×).
- **The Little Prince (12 3D+storybook scenes):** 9.6–43.0 FPS → **58.8–60.0 FPS** across all 12 scenes (`starmap` 104.0 → 16.7 ms, 6.25×; `title` 98 → 17 draws, 41.0 → 16.7 ms).

## Source files

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)',
  'en',
  'agents',
  '["raylib","rust","performance","mali-g31","agents"]',
  '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80',
  'agent-raylib-performance',
  'Rust + raylib handheld performance reference (Mali-G31 / Panfrost)',
  'Measured 60 FPS hardware budgets, raylib API traps, Panfrost sync and FBO rules, 3D optimization techniques, OS I/O spike fixes, and profiling triage for Gizlet OS handhelds (R36S / R36MAX2).',
  'This reference answers how to hit and keep locked 60 FPS (≤ 16.67 ms/frame) in Rust + raylib (and `gizlet/rayui`) 2D and 3D apps on Gizlet OS RK3326 handhelds (R36S 640×480 and R36MAX2 1024×768).

# 1. Hardware envelope and dual-pipeline budgets

Both R36S and R36MAX2 run Rockchip RK3326 (4× Cortex-A35 @ 1.5 GHz), Mali-G31 MP2 GPU with the Panfrost OpenGL ES 3.0 driver, low-bandwidth DDR3, and direct KMS/DRM output (no compositor) via Gizlet OS Runtime 1.

- **2D dynamic `rlgl` vertex cliff:** **≤ 3,500 vertices/frame** (slope ≈ 4.5 µs/vertex; crossing ~3,700 vertices drops below 16.67 ms). Cutting total vertices and sync flushes beats cutting texture switches—on Mali-G31, 77 draw calls with 2,552 vertices holds 60.0 FPS while 34 draw calls with 10,692 vertices drops to 21.6 FPS.
- **3D static indexed VBO budget:** **≤ 22,000 triangles and ≤ 35 draw calls/frame** rendered into a **448×336** (4:3, 16-px aligned) opaque offscreen FBO (~0.4–0.5 ms per 1,000 tris; ~0.12–0.15 ms CPU per draw call).
- **KMS render batch:** Always configure `rlLoadRenderBatch(24, 4096)` on KMS. Raylib''s default 1-buffer batch stalls 30–86 ms on every mid-frame flush.
- **No MSAA:** Never enable `FLAG_MSAA_4X_HINT` on KMS (excessive bandwidth or context creation failure); use 2× SDF textures/shaders for antialiasing.

# 2. 2D geometry, overdraw and font baking traps

- **`DrawRectangleRounded` and multi-layer shadows (130–1,500 v/card → 8–60 v):** Expands corner triangle strips; 5-layer shadows reach ~1,500 v per card, and `RL_TRIANGLES` breaks `RL_QUADS` batching. Fix: prebake a 2× SDF `RoundedMask` (8 v) for fixed-size cards, or build a **128×128 RGBA8 4-quadrant `ShapeAtlas`** (64 KB: antialiased disc with 2×2 white center, 9-slice hollow 8-quad Gaussian shadow = 32 v, small radial glow, 5-point SDF star = 4 v) so all UI primitives share one `RL_QUADS` batch.
- **Modal occlusion culling & two-pass soft keyboards:** Drawing 45 keys alternating background/glyph triggers ~90 texture switches, and drawing obscured cards plus a full-screen scrim behind an opaque modal wastes ~540k pixels of overdraw. Draw all key backgrounds in pass 1, then glyphs grouped by font size in pass 2 (90 → 3 draws); skip fully occluded items behind settled opaque modals and draw the scrim as 4 border strips around the modal cutout.
- **`DrawLineEx`, `DrawSplineLinear` and round caps (6 v/seg, 294 v with caps):** `DrawLineEx` uses `RL_TRIANGLES` and adding `DrawCircleV` caps adds 2×144 v. Emit miter-clamped (`cos.max(0.4)`) 4-vertex `RL_QUADS` using the `ShapeAtlas` white texel, adding 4 v `ShapeAtlas` disc caps only when `thick >= 2.0 && thick_px >= 3.5`.
- **`DrawRing`, `DrawCircleV` and large radial glows:** `DrawCircleV` hard-codes 36 segments = 144 v/circle. Use a single-batch SDF ring shader (4 v/ring via `dFdx`/`dFdy`, skipping `r < 1.5`) for hollow rings, `ShapeAtlas` quads (4 v) for circles and glows with `r <= 200 px`, and an **untextured 16-segment `RL_QUADS` vertex-colored fan (64 v, zero texture fetches)** for large background glows (`r > 200 px`), because large textured quads saturate Mali-G31''s bilinear texture bandwidth.
- **`DrawRectangleRoundedLinesEx` `segments < 4` trap (`rshapes.c:1194`):** Passing `segments < 4` triggers automatic subdivision (`SMOOTH_CIRCLE_ERROR_RATE = 0.5`), exploding large corners to 12–20+ segments (400+ v/box). Always clamp `segments >= 4` (e.g. `((r_px * 0.25).ceil() as i32).clamp(4, 5)`).
- **Dot matrices, QR codes, icons and dense curves:** Prebake QR codes (`TEXTURE_FILTER_POINT`) and tiled dot backgrounds (power-of-two + `TEXTURE_WRAP_REPEAT`) to a single 4 v texture; simplify static dense curves once at load time with closed Ramer-Douglas-Peucker (tolerance 0.20–0.25 px, cutting 50%–95% of vertices).
- **Font atlas rebuild spikes (50–380 ms) and outlined text:** Changing font size during animations re-rasterizes the atlas every frame; encountering any unseeded CJK/Phosphor codepoint clears and rebuilds all font sizes. Call `seed_text()` with all known CJK and Phosphor codepoints at startup, animate score popups via `rlPushMatrix`/`rlScalef` instead of changing font size, quantize DPI to 0.1 steps (`1.6` at 1024×768 instead of rounding to `2.0`, saving 36% VRAM), and prebake heavy static/outlined titles and compact HUD strips (e.g. 640×56, never full-screen 1024×768 FBOs) converting premultiplied FBO alpha to straight alpha (CPU un-premultiply + 1 px bleed) to avoid dark fringes without extra blend flushes.

# 3. Panfrost sync stalls and offscreen FBO discipline

- **Golden rule: calling `glBufferSubData` on a VBO the GPU may still be reading causes a synchronous CPU stall (20–86 ms).**
- **2D dynamic batches:** Use `rlLoadRenderBatch(24, 4096)` on KMS, deduplicate consecutive identical `BeginScissorMode` regions (20–30 flushes → 1), and reuse cached layout when `!changed`.
- **3D repeated props:** Never CPU-batch with per-frame `UpdateMeshBuffer` (adds 6–9 ms CPU on Cortex-A35 plus Panfrost sync). Keep static Mesh VBOs immutable and batch via uniform arrays (e.g. 32 transform/color slots) + `gl_InstanceID` + `rlDrawVertexArrayElementsInstanced`.
- **CPU skeletal skinning VBOs:** Under Runtime 1''s 8-buffer GBM queue (2–3 frames in flight), double buffering (`[Mesh; 2]`) still hits sync stalls. Use a **4-slot ring buffer (`[Mesh; 4]`)**, deduplicate unindexed GLB vertices at load time, and reuse pose scratch buffers.
- **Offscreen FBO rule: complete ALL `BeginTextureMode()` passes BEFORE `BeginDrawing()`.** Switching to an offscreen FBO mid-frame (for 3D, bloom, carousel cards, or mini-planets) forces the Panfrost tile-based renderer to flush and reload the partial main framebuffer to DDR (`N` mid-frame FBOs = `N + 1` passes).
- **Main pass & FBO best practices:** Always call `ClearBackground()` on the main pass (avoids DDR tile reload on TBR); blit the 448×336 3D FBO to 1024×768 with `rlDisableColorBlend()`; reuse a frozen FBO on static pause/result overlays (0 draws, 0 tris); cap spinning mini-3D thumbnail FBOs at 1× resolution (`<= 224 px`) staggered at 15 Hz (at most 1 redrawn per frame).

# 4. 3D mesh, skinning and shader optimization

- **Bypass `DrawMesh()`:** `ffi::DrawMesh` recomputes `MatrixInvert`, binds 12 material slots, and calls `glUseProgram(0)` / `glBindVertexArray(0)` every draw (6–8 ms CPU for 40–75 draws). Wrap direct `rlgl` calls in a lightweight scope that caches bound shader, VAO and texture slot 0, updating only the model matrix and changed uniforms.
- **Per-vertex lighting + FP16 fragment shaders:** Move two-tone cel lighting, sky fill, bounded point lights and rim lighting to the vertex shader so fragments do only texture lookup × color. Use `precision mediump float;` in GLES fragment shaders for 2× Mali-G31 FP16 ALU throughput (keep `highp` in vertex shaders and UVs; guard WebGL 1 with `#ifdef GL_FRAGMENT_PRECISION_HIGH`). **FP16 overflow trap (max 65,504):** never pass distant sentinel positions like `(0, 1000, 0)` into `length()` for disabled lights (`1000^2` overflows to Inf/NaN); short-circuit with `if (lampCol.r > 0.0)`.
- **Geometry & draw-call reduction:** Run feature-preserving shortest-edge collapse at load time on handhelds (preserving UV seams, vertex colors, bone groups, boundaries and winding; `min_nrm_dot = 0.80`, `max_edge = 5.5%` cuts character tris 55–62%); group distant spherical/terrain patches into coarse SuperGroups; reduce foliage density while widening blades 1.25×; add a 1-bone skinning fast path, skip skinning for distant NPCs, and stagger off-focus updates at 30 Hz.

# 5. Gizlet OS, I/O spikes and GLES 3.0 lifecycle

- **Multi-backend shader headers:** Select by `rlGetVersion()`—desktop GL 3.3 (`#version 330`), Runtime 1 GLES 3.0 (`#version 300 es` + `precision highp float;`), WebGL 1 (`#version 100`, non-instanced fallback).
- **Deferred GPU init & clean shutdown:** Create all GPU atlases/FBOs/shaders only after `IsWindowReady()` so headless `cargo test` passes. On exit, follow strict order to prevent `SIGABRT`: `drop(app)` → unload custom textures/FBOs → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()`. Only unload custom shaders when `id != 0 && id != rlGetShaderIdDefault()`.
- **evdev 2 s hotplug spike (35–60 ms):** Cache `/dev/input` mtime and ignored nodes (built into `gizlet/device-input` > v1.4.1).
- **`power_supply` / `thermal` sysfs I2C stalls (30–40 ms):** Move battery/temperature/perf reads to a background thread with initial preload and `Condvar` shutdown.
- **ALSA `InitAudioDevice` (~85 ms) / `CloseAudioDevice` (~10 ms):** Run audio init/play/idle-close on a dedicated background thread on native targets (check `IsAudioDeviceReady()` first).
- **`rayui` / `device-input` responsibility split:** `gizlet/rayui` > v0.4.0 includes `ShapeAtlas`, 24-buffer KMS batch, scissor dedup, layout reuse, pre-frame Carousel FBO caching, modal occlusion + two-pass keyboard, async battery, background audio, and `RAYUI_PROFILE=1`. Applications must still pre-seed CJK/Phosphor glyphs via `seed_text()`, keep animated font sizes fixed, and respect vertex budgets.
- **Never run handheld binaries bare:** Runtime 1 bundles Mesa/Panfrost/GBM/raylib in SquashFS; bare execution fails with `Failed to create GBM device`. Always invoke `/data/device/runtime/1/bin/gizlet-run <path-to-binary> </dev/null` (pass the executable path, not a directory; always redirect `</dev/null` over SSH so raylib''s DRM backend does not read keyboard bytes from stdin; never enable `PAN_MESA_DEBUG=trace` on device).

# 6. Profiling triage and benchmark reference (R36MAX2, 5 apps / 64 scenes)

Measure steady-state `work` (`ctrl` / `lay` / `draw`), `frame avg` (including `EndDrawing()`), and `worst` on hardware:

- **Light CPU / heavy frame (`work < 10 ms`, `frame > 17 ms`):** GPU vertex, triangle or fill-rate bound. Check 2D vertices (> ~3,700), large alpha overdraw, modal overdraw, or 3D > 22k tris / missing 448×336 FBO.
- **Heavy CPU (`work ≈ frame`, 20–120 ms):** Panfrost sync stall or per-frame recomputation. Check 24-buffer batch, scissor dedup, `UpdateMeshBuffer`, mid-frame `BeginTextureMode`, or `DrawMesh`.
- **60 FPS average with 35–245 ms `worst` spikes:** Check 2 s/5 s `ctrl` spikes (evdev / sysfs), 85 ms first-input / 8 s `lay` spikes (audio), or 35–245 ms page-switch spikes (unseeded font rebuild / lazy FBO bake).
- **Acceptance gate:** Visual screenshot comparison at 1024×768 with handheld LOD enabled first (zero cracks, dark halos or misalignment), then steady-state on R36MAX2 at `avg <= 16.8 ms`, `worst <= 18 ms`, zero periodic spikes.

Verified results on R36MAX2 (1024×768, 1 ns hrtimer kernel + 8-buffer Runtime 1):

- **fInk (10 2D vector scenes):** 16.0–41.1 FPS → **60.0 FPS** across all 10 scenes (up to 3.74×; QR `share` 62.3 → 16.68 ms, 44-key `name` 59.8 → 16.67 ms).
- **Lean Workshop (12 2D scenes):** 11.3–35.7 FPS → **60.0 FPS** across all 12 scenes (`worst <= 17.40 ms`; `journey` 88.3 → 16.66 ms, `map` 62× `DrawCircleV` 51.6 → 16.67 ms).
- **rayui gallery (14 UI scenes):** 8.1–18.3 FPS → **60.0 FPS** across all 14 scenes (`worst <= 17.14 ms`; `dialog` 123.1 → 16.66 ms, 7.39×; 3D `shelf-turn` 75.9 → 16.66 ms).
- **Overeaten (16 3D+2D scenes):** 20.6–43.2 FPS → **58.1–60.0 FPS** across all 16 scenes (`room-4` 67k → 22k tris, 59 → 28 draws, 48.6 → 16.8 ms, 2.90×).
- **The Little Prince (12 3D+storybook scenes):** 9.6–43.0 FPS → **58.8–60.0 FPS** across all 12 scenes (`starmap` 104.0 → 16.7 ms, 6.25×; `title` 98 → 17 draws, 41.0 → 16.7 ms).

## Source files

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)',
  'en',
  'agents',
  '["raylib","rust","performance","mali-g31","agents"]',
  '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80',
  (unixepoch() - 15) * 1000, (unixepoch() - 15) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 15) * 1000, (unixepoch() - 15) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'agent-raylib-performance' OR published_slug = 'agent-raylib-performance');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  'Rust + raylib 掌机性能参考（Mali-G31 / Panfrost）',
  '面向 AI agent 和开发者的质子 OS 掌机（R36S / R36MAX2）60 FPS 量化红线、raylib API 陷阱、Panfrost 同步与离屏 FBO 纪律、3D 优化、系统 I/O 尖刺治理及 5 款应用 64 场景实测基准。',
  '这篇参考回答：在质子 OS 的 RK3326 掌机（R36S 640×480、R36MAX2 1024×768）上，用 Rust + raylib（含 `gizlet/rayui`）写 2D/3D 应用和游戏，怎样稳定跑满 60 FPS（≤ 16.67 ms/帧）。

# 一、硬件红线与双管线预算

R36S 和 R36MAX2 共用 Rockchip RK3326（四核 Cortex-A35 1.5 GHz）、Mali-G31 MP2（Panfrost OpenGL ES 3.0 驱动）与低带宽 DDR3，经 KMS/DRM 直出无合成器，由质子 OS Runtime 1 提供运行环境。

- **2D 动态 `rlgl` 顶点红线：** **≤ 3,500 顶点/帧**（斜率约 4.5 µs/顶点；超过 ~3,700 顶点即跌出 16.67 ms）。在 Mali-G31 上，优先砍总顶点数与同步 flush，其次才减纹理切换——实测 77 次 draw + 2,552 顶点可锁 60.0 FPS，而 34 次 draw + 10,692 顶点只有 21.6 FPS。
- **3D 静态索引 VBO 红线：** **≤ 22,000 三角形、≤ 35 draw/帧**，渲染到 **448×336**（4:3 且 16px 对齐）不透明离屏 FBO（每千面约 0.4–0.5 ms GPU；每次 draw 约 0.12–0.15 ms CPU）。
- **KMS 渲染批缓冲：** 必须配置 `rlLoadRenderBatch(24, 4096)`。raylib 默认的 1-buffer 批在帧中 flush 时会触发 30–86 ms 同步卡顿。
- **禁用 MSAA：** KMS 端关闭 `FLAG_MSAA_4X_HINT`（带宽开销大或建上下文失败），平滑靠 2× SDF 纹理或着色器。

# 二、2D 几何、过绘与文字烘焙陷阱

- **`DrawRectangleRounded` 与多层阴影（130–1,500 顶点/卡 → 8–60 顶点）：** 圆角会展开四角三角带，5 层投影单卡可达 ~1,500 顶点，且 `RL_TRIANGLES` 打断 `RL_QUADS` 合批。办法：固定尺寸卡片预生成 2× SDF `RoundedMask`（8 顶点）；通用 UI 建 **128×128 RGBA8 四象限 `ShapeAtlas`**（64 KB：抗锯齿圆盘含 2×2 纯白中心、九宫格 8-quad 柔阴影 = 32 顶点、小径向光晕、5 角 SDF 星标 = 4 顶点），全部 UI 图元走单纹理 `RL_QUADS` 合批。
- **模态遮挡剔除与两遍软键盘：** 45 键软键盘逐键交替画圆角底与字形会产生 ~90 次纹理切换；不透明弹层下方被完全挡住的卡片和全屏 Scrim 白画 ~540k 像素过绘。改为先一批画完所有键底、再按字号画键面（90 → 3 draws）；不透明模态入场完成后跳过被遮挡元素，全屏 Scrim 挖空成四周 4 条细边。
- **`DrawLineEx`、`DrawSplineLinear` 与圆帽（6 顶点/段，加圆帽 294 顶点/条）：** `DrawLineEx` 走 `RL_TRIANGLES`，两端补 `DrawCircleV` 会再加 2×144 顶点。改为限幅 miter（`cos.max(0.4)`）的 4 顶点 `RL_QUADS` 绑定 `ShapeAtlas` 白点 UV，仅在 `thick >= 2.0 && thick_px >= 3.5` 时两端补 4 顶点圆盘。
- **`DrawRing`、`DrawCircleV` 与大面积光晕：** `DrawCircleV` 硬编码 36 段 = 144 顶点/圆。空心圆环用单批 SDF 着色器（4 顶点/圆，靠 `dFdx`/`dFdy` 还原像素半径，跳过 `r < 1.5`）；中小圆与光晕（`r <= 200 px`）用 `ShapeAtlas` 单 Quad（4 顶点）；**超大背景光晕（`r > 200 px`）改用无纹理 16 段 `RL_QUADS` 顶点色扇形（64 顶点、零纹理采样）**，避免大贴图打满 Mali-G31 双线性采样带宽。
- **`DrawRectangleRoundedLinesEx` 传 `segments < 4` 自动细分暗坑（`rshapes.c:1194`）：** 传入 `< 4` 会触发 `SMOOTH_CIRCLE_ERROR_RATE = 0.5` 自动细分，大圆角暴涨到每角 12–20+ 段（单框 400+ 顶点）。下限必须 `>= 4`（推荐 `((r_px * 0.25).ceil() as i32).clamp(4, 5)`）。
- **静态点阵、二维码与高密度曲线：** 二维码（`TEXTURE_FILTER_POINT`）和平铺波点背景（2 的幂 + `TEXTURE_WRAP_REPEAT`）预烘成单张 4 顶点纹理；静态高密度曲线在加载时做一次闭合 Ramer-Douglas-Peucker（容差 0.20–0.25 px，砍 50%–95% 顶点）。
- **字体重建尖刺（50–380 ms）与描边字：** 动画改字号会每帧重光栅化，遇到任意未预种 CJK/Phosphor 码点会清空并重建全部字号图集。启动时用 `seed_text()` 预种全部已知码点；分数弹出等动效固定字号改用 `rlPushMatrix`/`rlScalef`；DPI 量化到 0.1 档（1024×768 取 `1.6` 而非粗暴 `2.0`，省 36% 显存）；重描边标题和紧凑 HUD 条（如 640×56，绝不开全屏 1024×768 FBO）预烘后做 CPU 反预乘 + 1px 外扩转直通 Alpha，避免黑边与额外混合 flush。

# 三、Panfrost 同步阻塞与离屏 FBO 纪律

- **铁律：向 GPU 仍可能引用的 VBO 调用 `glBufferSubData` = 同步卡死（20–86 ms）。**
- **2D 动态批：** KMS 用 `rlLoadRenderBatch(24, 4096)`，合并连续相同区域的 `BeginScissorMode`（20–30 次 → 1 次），`!changed` 时复用布局。
- **3D 重复道具：** 严禁每帧 `UpdateMeshBuffer` 做 CPU 合批（Cortex-A35 变换加 Panfrost 同步反慢 6–9 ms）。保持静态 Mesh VBO 不变，改用 Uniform 数组（如 32 槽位姿/颜色）+ `gl_InstanceID` + `rlDrawVertexArrayElementsInstanced` 硬件实例化。
- **CPU 骨骼蒙皮动态 VBO：** Runtime 1 的 8-buffer GBM 队列同时有 2–3 帧在途，双缓冲（`[Mesh; 2]`）仍会撞同步。扩为 **4 槽环形缓冲（`[Mesh; 4]`）**，加载期无损去重 GLB 顶点并复用姿态 scratch 缓冲。
- **离屏 FBO 铁律：所有 `BeginTextureMode()` 必须在 `BeginDrawing()` 之前完成。** 在主帧中途切 FBO（3D、Bloom、3D 书架卡片或微缩星球）会迫使 Panfrost Tiler 把半成品主帧写回 DDR 再重载（N 次中途 FBO = N+1 次 Pass）。
- **主 Pass 与缩略 FBO 纪律：** 主 Pass 始终调用 `ClearBackground()`（避免 TBR 重载上一帧 DDR）；448×336 3D FBO 用 `rlDisableColorBlend()` 不透明贴满主屏；静止暂停/结算页直接复用冻结 FBO（0 draw、0 面）；慢速自转的微缩 3D FBO 限 1× 分辨率（`<= 224 px`）、15 Hz 错峰每帧最多重画 1 颗。

# 四、3D 几何、蒙皮与着色器优化

- **绕过 `DrawMesh()`：** `ffi::DrawMesh` 每次重算 `MatrixInvert`、循环绑 12 个材质槽并在结束时 `glUseProgram(0)` / `glBindVertexArray(0)`（40–75 次就占 6–8 ms CPU）。用轻量直连 `rlgl` 作用域缓存已绑定的 shader、VAO 和 0 号纹理槽，每次绘制仅更新矩阵和有变化的 uniform。
- **逐顶点光照 + FP16 片元着色器：** 将卡通主光、天光、有限点光源和边缘光迁入顶点着色器，片元退化为纯贴图采样 × 颜色。GLES 片元用 `precision mediump float;` 解锁 Mali-G31 的 2× FP16 吞吐（顶点和 UV 保留 `highp`，WebGL 1 加 `#ifdef GL_FRAGMENT_PRECISION_HIGH`）。**FP16 溢出陷阱（上限 65,504）：** 禁用点光源时绝不能用 `(0, 1000, 0)` 这类远点参与 `length()`（平方溢出成 Inf/NaN），必须用 `if (lampCol.r > 0.0)` 短路。
- **减面与合批：** 掌机加载期跑保 UV/顶点色/骨骼组/边界/绕序的最短边折叠（`min_nrm_dot = 0.80`、`max_edge = 5.5%`，角色可减面 55–62%）；球面/远景地形加粗粒度 SuperGroup 合批；稀化草麦并加宽叶片 1.25×；单骨骼顶点走 1-bone 快速路径，远距 NPC 跳过蒙皮，非焦点角色 30 Hz 交错更新。

# 五、质子 OS、系统 I/O 尖刺与 GLES 3.0 生命周期

- **着色器多轨头：** 按 `rlGetVersion()` 选择——桌面 GL 3.3（`#version 330`）、Runtime 1 GLES 3.0（`#version 300 es` + `precision highp float;`）、WebGL 1（`#version 100`，保留非实例化回退）。
- **延迟创建与退出顺序：** GPU 图集/FBO/着色器全部延迟到 `IsWindowReady()` 之后创建，保证无窗口 `cargo test` 通过。退出严格遵循 `drop(app)` → 卸载自定义纹理/FBO → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()`，自定义 shader 仅在 `id != 0 && id != rlGetShaderIdDefault()` 时卸载，杜绝 `SIGABRT`。
- **evdev 2 秒热插拔尖刺（35–60 ms）：** 缓存 `/dev/input` mtime 与忽略列表（`gizlet/device-input` > v1.4.1 已内置）。
- **`power_supply` / `thermal` sysfs I2C 阻塞（30–40 ms）：** 电量、温度和性能面板轮询迁到后台线程（初始化先预读初值，Drop 用 `Condvar` 退出）。
- **ALSA `InitAudioDevice`（~85 ms）/ `CloseAudioDevice`（~10 ms）：** 原生端把音频初始化/播放/空闲关闭迁到独立后台线程（先查 `IsAudioDeviceReady()`）。
- **`rayui` / `device-input` 与应用层分工：** `gizlet/rayui` > v0.4.0 已内置 `ShapeAtlas`、24-buffer KMS 批、scissor 去重、布局复用、帧前 Carousel FBO、模态剔除 + 两遍键盘、异步电量、后台音频与 `RAYUI_PROFILE=1`。业务层仍须在 `seed_text()` 预种码点、固定动效字号并守住顶点预算。
- **不要裸跑二进制：** Runtime 1 把 Mesa/Panfrost/GBM/raylib 封装在 SquashFS 中，裸跑会报 `Failed to create GBM device`。必须经 `/data/device/runtime/1/bin/gizlet-run <二进制路径> </dev/null` 启动（传可执行文件路径而非目录；SSH 下必须加 `</dev/null` 防止 DRM 后端读 stdin；设备端切勿开 `PAN_MESA_DEBUG=trace`）。

# 六、实机剖析分诊与实测基准（R36MAX2 · 5 款应用 64 场景）

先在实机测稳态窗口的 `work`（细分 `ctrl`/`lay`/`draw`）、`frame avg`（含 `EndDrawing()`）和 `worst`：

- **轻 CPU / 重帧（`work < 10 ms` 且 `frame > 17 ms`）：** GPU 顶点/面数/填充瓶颈。查 2D 顶点数（> ~3,700）、透明过绘、模态过绘，或 3D > 22k 面 / 未走 448×336 FBO。
- **重 CPU（`work ≈ frame`，20–120 ms）：** Panfrost 同步阻塞或每帧重复算。查 24-buffer 批、scissor 去重、`UpdateMeshBuffer`、帧中 `BeginTextureMode`、`DrawMesh`。
- **均值 60 FPS 但 `worst` 飙到 35–245 ms：** 2s/5s `ctrl` 尖刺查 evdev/sysfs；首次按键 85 ms / 8s 抖动查音频线程；切页 35–245 ms 查未预种字体重建或懒烘 FBO。
- **验收门禁：** 先在桌面按 1024×768（开掌机 LOD）逐场景截图比对（零破面、黑边、错位），再在 R36MAX2 跑稳态达标 `avg <= 16.8 ms`、`worst <= 18 ms`、零周期尖刺。

R36MAX2 实测汇总（1024×768，1 ns hrtimer 内核 + 8-buffer Runtime 1）：

- **fInk（10 个 2D 矢量场景）：** 16.0–41.1 FPS → 全锁 **60.0 FPS**（最高 3.74×；二维码 `share` 62.3 → 16.68 ms，44 键 `name` 59.8 → 16.67 ms）。
- **Lean Workshop（12 个 2D 场景）：** 11.3–35.7 FPS → 全锁 **60.0 FPS**（`worst <= 17.40 ms`；`journey` 88.3 → 16.66 ms，`map` 62 颗 `DrawCircleV` 51.6 → 16.67 ms）。
- **rayui gallery（14 个 UI 场景）：** 8.1–18.3 FPS → 全锁 **60.0 FPS**（`worst <= 17.14 ms`；`dialog` 123.1 → 16.66 ms 提速 7.39×，3D `shelf-turn` 75.9 → 16.66 ms）。
- **Overeaten（16 个 3D+2D 场景）：** 20.6–43.2 FPS → **58.1–60.0 FPS**（`room-4` 67k → 22k 面、59 → 28 draws、48.6 → 16.8 ms，提速 2.90×）。
- **The Little Prince（12 个 3D+绘本场景）：** 9.6–43.0 FPS → **58.8–60.0 FPS**（`starmap` 104.0 → 16.7 ms 提速 6.25×，`title` 98 → 17 draws、41.0 → 16.7 ms）。

## 事实来源

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)'
FROM blog_posts
WHERE slug = 'agent-raylib-performance' AND translation_key = '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  'Rust + raylib 掌機效能參考（Mali-G31 / Panfrost）',
  '面向 AI agent 與開發者的質子 OS 掌機（R36S / R36MAX2）60 FPS 量化紅線、raylib API 陷阱、Panfrost 同步與離屏 FBO 紀律、3D 最佳化、系統 I/O 尖刺治理及 5 款應用 64 場景實測基準。',
  '這份參考回答：在質子 OS 的 RK3326 掌機（R36S 640×480、R36MAX2 1024×768）上，使用 Rust + raylib（含 `gizlet/rayui`）開發 2D/3D 應用與遊戲，如何穩定跑滿 60 FPS（≤ 16.67 ms/幀）。

# 一、硬體紅線與雙管線預算

R36S 與 R36MAX2 共用 Rockchip RK3326（四核心 Cortex-A35 1.5 GHz）、Mali-G31 MP2（Panfrost OpenGL ES 3.0 驅動）與低頻寬 DDR3，經 KMS/DRM 直出無合成器，由質子 OS Runtime 1 提供執行環境。

- **2D 動態 `rlgl` 頂點紅線：** **≤ 3,500 頂點/幀**（斜率約 4.5 µs/頂點；超過 ~3,700 頂點即跌出 16.67 ms）。在 Mali-G31 上優先砍總頂點數與同步 flush，其次才是減少貼圖切換——實測 77 次 draw + 2,552 頂點可穩鎖 60.0 FPS，而 34 次 draw + 10,692 頂點只有 21.6 FPS。
- **3D 靜態索引 VBO 紅線：** **≤ 22,000 三角形、≤ 35 draw/幀**，繪製到 **448×336**（4:3 且 16px 對齊）不透明離屏 FBO（每千面約 0.4–0.5 ms GPU；每次 draw 約 0.12–0.15 ms CPU）。
- **KMS 渲染批緩衝：** 必須配置 `rlLoadRenderBatch(24, 4096)`。raylib 預設的 1-buffer 批在幀中 flush 時會觸發 30–86 ms 同步卡頓。
- **停用 MSAA：** KMS 端關閉 `FLAG_MSAA_4X_HINT`（頻寬過高或建上下文失敗），抗鋸齒改用 2× SDF 貼圖或著色器。

# 二、2D 幾何、過繪與字型烘焙陷阱

- **`DrawRectangleRounded` 與多層陰影（130–1,500 頂點/卡 → 8–60 頂點）：** 圓角會展開四角三角帶，5 層陰影單卡高達 ~1,500 頂點，且 `RL_TRIANGLES` 打斷 `RL_QUADS` 合批。解方：固定尺寸卡片預烘 2× SDF `RoundedMask`（8 頂點）；通用 UI 建 **128×128 RGBA8 四象限 `ShapeAtlas`**（64 KB：抗鋸齒圓盤含 2×2 純白中心、九宮格 8-quad 柔陰影 = 32 頂點、小徑向光暈、5 角 SDF 星標 = 4 頂點），全部 UI 圖元走單貼圖 `RL_QUADS` 合批。
- **模態遮擋剔除與兩遍軟鍵盤：** 45 鍵軟鍵盤逐鍵交替畫底與字形會造成 ~90 次貼圖切換；不透明彈層下被完全擋住的卡片與全螢幕 Scrim 白畫 ~540k 像素過繪。改為先一批畫完所有鍵底、再依字號分組畫鍵面（90 → 3 draws）；不透明模態入場後跳過被遮擋元素，全螢幕 Scrim 挖空成四周 4 條細邊。
- **`DrawLineEx`、`DrawSplineLinear` 與圓帽（6 頂點/段，加圓帽 294 頂點/條）：** `DrawLineEx` 走 `RL_TRIANGLES`，兩端補 `DrawCircleV` 會再加 2×144 頂點。改用限幅 miter（`cos.max(0.4)`）的 4 頂點 `RL_QUADS` 綁定 `ShapeAtlas` 白點 UV，僅在 `thick >= 2.0 && thick_px >= 3.5` 時於兩端補 4 頂點圓盤。
- **`DrawRing`、`DrawCircleV` 與大面積光暈：** `DrawCircleV` 硬編碼 36 段 = 144 頂點/圓。空心圓環改用單批 SDF 著色器（4 頂點/圓，靠 `dFdx`/`dFdy` 還原像素半徑，跳過 `r < 1.5`）；中小圓與光暈（`r <= 200 px`）用 `ShapeAtlas` 單 Quad（4 頂點）；**超大背景光暈（`r > 200 px`）改用無貼圖 16 段 `RL_QUADS` 頂點色扇形（64 頂點、零貼圖取樣）**，避免大貼圖塞爆 Mali-G31 雙線性取樣頻寬。
- **`DrawRectangleRoundedLinesEx` 傳 `segments < 4` 自動細分暗坑（`rshapes.c:1194`）：** 傳入 `< 4` 會觸發 `SMOOTH_CIRCLE_ERROR_RATE = 0.5` 自動細分，大圓角暴增到每角 12–20+ 段（單框 400+ 頂點）。下限必須 `>= 4`（建議 `((r_px * 0.25).ceil() as i32).clamp(4, 5)`）。
- **靜態點陣、QR Code 與高密度曲線：** QR Code（`TEXTURE_FILTER_POINT`）與平鋪波點背景（2 的冪 + `TEXTURE_WRAP_REPEAT`）預烘成單張 4 頂點貼圖；靜態高密度曲線在載入時執行一次閉合 Ramer-Douglas-Peucker（容差 0.20–0.25 px，砍 50%–95% 頂點）。
- **字型重建尖刺（50–380 ms）與描邊字：** 動畫改字號會每幀重光柵化，遇到未預種的 CJK/Phosphor 碼點會清空並重建全部字號圖集。啟動時以 `seed_text()` 預種全部已知碼點；分數彈出等動效固定字號改用 `rlPushMatrix`/`rlScalef`；DPI 量化到 0.1 檔（1024×768 取 `1.6` 而非 `2.0`，省 36% 顯存）；重描邊標題與緊湊 HUD 條（如 640×56，切勿開全螢幕 1024×768 FBO）預烘後做 CPU 反預乘 + 1px 外擴轉直通 Alpha。

# 三、Panfrost 同步阻塞與離屏 FBO 紀律

- **鐵律：對 GPU 仍可能讀取的 VBO 呼叫 `glBufferSubData` = 同步卡死（20–86 ms）。**
- **2D 動態批：** KMS 使用 `rlLoadRenderBatch(24, 4096)`，合併連續相同區域的 `BeginScissorMode`（20–30 次 → 1 次），`!changed` 時重用佈局。
- **3D 重複道具：** 嚴禁每幀 `UpdateMeshBuffer` 做 CPU 合批（Cortex-A35 變換加 Panfrost 同步反慢 6–9 ms）。保持靜態 Mesh VBO 不變，改用 Uniform 陣列（如 32 槽位姿/顏色）+ `gl_InstanceID` + `rlDrawVertexArrayElementsInstanced` 硬體實例化。
- **CPU 骨骼蒙皮動態 VBO：** Runtime 1 的 8-buffer GBM 佇列同時有 2–3 幀在途，雙緩衝（`[Mesh; 2]`）仍會撞同步。擴為 **4 槽環形緩衝（`[Mesh; 4]`）**，載入期無損去重 GLB 頂點並重用姿態 scratch 緩衝。
- **離屏 FBO 鐵律：所有 `BeginTextureMode()` 必須在 `BeginDrawing()` 之前完成。** 在主幀中途切 FBO 會迫使 Panfrost Tiler 把半成品主幀寫回 DDR 再重載（N 次中途 FBO = N+1 次 Pass）。
- **主 Pass 與縮圖 FBO 紀律：** 主 Pass 一律呼叫 `ClearBackground()`（避免 TBR 重載上一幀 DDR）；448×336 3D FBO 用 `rlDisableColorBlend()` 不透明貼滿主畫面；靜止暫停/結算頁直接重用凍結 FBO（0 draw、0 面）；慢速自轉微縮 3D FBO 限 1× 解析度（`<= 224 px`）、15 Hz 錯峰每幀最多重繪 1 顆。

# 四、3D 幾何、蒙皮與著色器最佳化

- **繞過 `DrawMesh()`：** `ffi::DrawMesh` 每次重算 `MatrixInvert`、綁定 12 個材質槽並在結束時 `glUseProgram(0)` / `glBindVertexArray(0)`（40–75 次佔 6–8 ms CPU）。用輕量直連 `rlgl` 作用域快取已綁定的 shader、VAO 與 0 號貼圖槽，單次繪製僅更新矩陣與變動 uniform。
- **逐頂點光照 + FP16 片元著色器：** 將卡通主光、天光、有限點光源與邊緣光移入頂點著色器，片元退化為貼圖取樣 × 顏色。GLES 片元用 `precision mediump float;` 解鎖 Mali-G31 的 2× FP16 吞吐（頂點與 UV 保留 `highp`，WebGL 1 加 `#ifdef GL_FRAGMENT_PRECISION_HIGH`）。**FP16 溢位陷阱（上限 65,504）：** 關閉點光源時不可用 `(0, 1000, 0)` 哨兵座標進 `length()`（平方溢位成 Inf/NaN），必須用 `if (lampCol.r > 0.0)` 短路。
- **減面與合批：** 掌機載入期執行保 UV/頂點色/骨骼組/邊界/繞序的最短邊折疊（`min_nrm_dot = 0.80`、`max_edge = 5.5%`，角色可減面 55–62%）；球面/遠景地形加粗粒度 SuperGroup 合批；稀化草麥並加寬葉片 1.25×；單骨骼頂點走 1-bone 快速路徑，遠距 NPC 跳過蒙皮，非焦點角色 30 Hz 交錯更新。

# 五、質子 OS、系統 I/O 尖刺與 GLES 3.0 生命週期

- **著色器多軌標頭：** 依 `rlGetVersion()` 選擇——桌面 GL 3.3（`#version 330`）、Runtime 1 GLES 3.0（`#version 300 es` + `precision highp float;`）、WebGL 1（`#version 100`，保留非實例化回退）。
- **延遲建立與結束順序：** GPU 圖集/FBO/著色器皆延遲至 `IsWindowReady()` 後建立，確保無視窗 `cargo test` 通過。結束時嚴格依序 `drop(app)` → 卸載自訂貼圖/FBO → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()`，自訂 shader 僅於 `id != 0 && id != rlGetShaderIdDefault()` 時卸載，避免 `SIGABRT`。
- **evdev 2 秒熱插拔尖刺（35–60 ms）：** 快取 `/dev/input` mtime 與忽略清單（`gizlet/device-input` > v1.4.1 已內建）。
- **`power_supply` / `thermal` sysfs I2C 阻塞（30–40 ms）：** 電量、溫度與效能面板輪詢移至背景執行緒（初始化先預讀初值，Drop 用 `Condvar` 結束）。
- **ALSA `InitAudioDevice`（~85 ms）/ `CloseAudioDevice`（~10 ms）：** 原生端把音訊初始化/播放/閒置關閉移到獨立背景執行緒（先查 `IsAudioDeviceReady()`）。
- **`rayui` / `device-input` 與應用層分工：** `gizlet/rayui` > v0.4.0 已內建 `ShapeAtlas`、24-buffer KMS 批、scissor 去重、佈局重用、幀前 Carousel FBO、模態剔除 + 兩遍鍵盤、非同步電量、背景音訊與 `RAYUI_PROFILE=1`。應用層仍須在 `seed_text()` 預種碼點、固定動效字號並守住頂點預算。
- **切勿裸跑二進位檔：** Runtime 1 將 Mesa/Panfrost/GBM/raylib 封裝在 SquashFS 中，裸跑會報 `Failed to create GBM device`。必須經 `/data/device/runtime/1/bin/gizlet-run <執行檔路徑> </dev/null` 啟動（傳執行檔而非目錄；SSH 下必加 `</dev/null`；裝置端切勿開 `PAN_MESA_DEBUG=trace`）。

# 六、實機剖析分診與實測基準（R36MAX2 · 5 款應用 64 場景）

先在實機量穩態視窗的 `work`（細分 `ctrl`/`lay`/`draw`）、`frame avg`（含 `EndDrawing()`）與 `worst`：

- **輕 CPU / 重幀（`work < 10 ms` 且 `frame > 17 ms`）：** GPU 頂點/面數/填充瓶頸。查 2D 頂點數（> ~3,700）、透明過繪、模態過繪，或 3D > 22k 面 / 未走 448×336 FBO。
- **重 CPU（`work ≈ frame`，20–120 ms）：** Panfrost 同步阻塞或每幀重複運算。查 24-buffer 批、scissor 去重、`UpdateMeshBuffer`、幀中 `BeginTextureMode`、`DrawMesh`。
- **均值 60 FPS 但 `worst` 飆到 35–245 ms：** 2s/5s `ctrl` 尖刺查 evdev/sysfs；首次按鍵 85 ms / 8s 抖動查音訊執行緒；換頁 35–245 ms 查未預種字型重建或懶烘 FBO。
- **驗收門檻：** 先於桌面 1024×768（開掌機 LOD）逐場景截圖比對（零破面、黑邊、錯位），再到 R36MAX2 跑穩態達 `avg <= 16.8 ms`、`worst <= 18 ms`、零週期尖刺。

R36MAX2 實測彙總（1024×768，1 ns hrtimer 核心 + 8-buffer Runtime 1）：

- **fInk（10 個 2D 向量場景）：** 16.0–41.1 FPS → 全鎖 **60.0 FPS**（最高 3.74×；QR Code `share` 62.3 → 16.68 ms，44 鍵 `name` 59.8 → 16.67 ms）。
- **Lean Workshop（12 個 2D 場景）：** 11.3–35.7 FPS → 全鎖 **60.0 FPS**（`worst <= 17.40 ms`；`journey` 88.3 → 16.66 ms，`map` 62 顆 `DrawCircleV` 51.6 → 16.67 ms）。
- **rayui gallery（14 個 UI 場景）：** 8.1–18.3 FPS → 全鎖 **60.0 FPS**（`worst <= 17.14 ms`；`dialog` 123.1 → 16.66 ms 提速 7.39×，3D `shelf-turn` 75.9 → 16.66 ms）。
- **Overeaten（16 個 3D+2D 場景）：** 20.6–43.2 FPS → **58.1–60.0 FPS**（`room-4` 67k → 22k 面、59 → 28 draws、48.6 → 16.8 ms，提速 2.90×）。
- **The Little Prince（12 個 3D+繪本場景）：** 9.6–43.0 FPS → **58.8–60.0 FPS**（`starmap` 104.0 → 16.7 ms 提速 6.25×，`title` 98 → 17 draws、41.0 → 16.7 ms）。

## 事實來源

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)'
FROM blog_posts
WHERE slug = 'agent-raylib-performance' AND translation_key = '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'Rust + raylib 携帯機パフォーマンスリファレンス（Mali-G31 / Panfrost）',
  'Gizlet OS 携帯機（R36S / R36MAX2）で 60 FPS を維持するためのハードウェア予算、raylib API の落とし穴、Panfrost 同期と FBO 規約、3D 最適化、OS I/O スパイク対策、5 アプリ 64 シーンの実測ベンチマークをまとめます。',
  '本リファレンスは、Gizlet OS の RK3326 携帯機（R36S 640×480、R36MAX2 1024×768）上で Rust + raylib（`gizlet/rayui` を含む）の 2D / 3D アプリ・ゲームを 60 FPS（≤ 16.67 ms/フレーム）に張り付かせるための定量基準と制約を定義します。

# 1. ハードウェア上限と 2 本のパイプライン予算

R36S と R36MAX2 はいずれも Rockchip RK3326（4× Cortex-A35 1.5 GHz）、Mali-G31 MP2（Panfrost OpenGL ES 3.0 ドライバ）、低帯域 DDR3、コンポジタなしの KMS/DRM 直出力（Gizlet OS Runtime 1）で動作します。

- **2D 動的 `rlgl` 頂点上限：** **≤ 3,500 頂点／フレーム**（傾き ≈ 4.5 µs／頂点、約 3,700 頂点で 16.67 ms を割り込みます）。Mali-G31 ではテクスチャ切替削減より総頂点数削減と同期 flush 回避が効きます（77 draw・2,552 頂点で 60.0 FPS に対し、34 draw・10,692 頂点は 21.6 FPS）。
- **3D 静的インデックス VBO 上限：** **≤ 22,000 三角形・≤ 35 draw／フレーム**を **448×336**（4:3・16px 整列）の不透明オフスクリーン FBO へ描画（1k tris あたり約 0.4–0.5 ms GPU、1 draw あたり約 0.12–0.15 ms CPU）。
- **KMS レンダーバッチ：** KMS では必ず `rlLoadRenderBatch(24, 4096)` を設定します。raylib 既定の 1-buffer はフレーム途中の flush ごとに 30–86 ms の同期停止を起こします。
- **MSAA 無効：** KMS では `FLAG_MSAA_4X_HINT` を有効にせず、2× SDF テクスチャ／シェーダーでアンチエイリアスを行います。

# 2. 2D ジオメトリ・オーバードロー・フォントの落とし穴

- **`DrawRectangleRounded` と多層影（130–1,500 v／カード → 8–60 v）：** 角丸は三角帯へ展開され 5 層影は 1 枚 ~1,500 v に達します。固定サイズカードは 2× SDF `RoundedMask`（8 v）、汎用 UI は **128×128 RGBA8 4 象限 `ShapeAtlas`**（64 KB：円盤＋2×2 白中心、9-slice 中抜き 8-quad 影 = 32 v、小グロー、5 頂点 SDF 星 = 4 v）で全 UI プリミティブを単一テクスチャ `RL_QUADS` バッチへ統一します。
- **モーダル遮蔽カリングと 2 パス画面キーボード：** 45 キーで背景と文字を交互に描くと ~90 回のテクスチャ切替が起き、不透明モーダル裏のカード＋全画面 Scrim が ~540k ピクセルの無駄描画を生みます。パス 1 で全キー背景、パス 2 でサイズ別グリフを描画（90 → 3 draws）し、不透明モーダル裏の完全遮蔽要素を飛ばして Scrim を外周 4 帯へくり抜きます。
- **`DrawLineEx`・`DrawSplineLinear` と丸キャップ（6 v／線分、キャップ込み 294 v）：** `RL_TRIANGLES` を避け、クランプ付きマイター（`cos.max(0.4)`）の 4 v `RL_QUADS`（`ShapeAtlas` 白 UV）を使い、`thick >= 2.0 && thick_px >= 3.5` のときだけ両端に 4 v 円盤を置きます。
- **`DrawRing`・`DrawCircleV` と大面積グロー：** `DrawCircleV` は 36 分割 = 144 v 固定です。中抜き円環は単一バッチ SDF シェーダー（4 v／円、`dFdx`/`dFdy` 計算、`r < 1.5` 省略）、中小円・小グロー（`r <= 200 px`）は `ShapeAtlas`（4 v）、**大背景グロー（`r > 200 px`）はテクスチャなしの 16 分割 `RL_QUADS` 頂点色扇形（64 v・テクスチャサンプル 0）**にしてバイリニア帯域飽和を避けます。
- **`DrawRectangleRoundedLinesEx` の `segments < 4` 自動細分化罠（`rshapes.c:1194`）：** `< 4` を渡すと自動細分化が走り 1 枠 400+ v に膨張します。必ず `>= 4`（推奨 `((r_px * 0.25).ceil() as i32).clamp(4, 5)`）をクランプします。
- **QR・ドット背景・高密度曲線：** QR（`TEXTURE_FILTER_POINT`）やタイル背景（2 の冪＋`TEXTURE_WRAP_REPEAT`）は 1 枚の 4 v テクスチャへ事前ベイクし、静的曲線は読込時に閉 Ramer-Douglas-Peucker（許容 0.20–0.25 px）で 50%–95% 削減します。
- **フォントアトラス再構築スパイク（50–380 ms）と縁取り文字：** アニメ中のサイズ変更や未登録 CJK／Phosphor 出現で全サイズ再生成が走ります。起動時に `seed_text()` で全既知コードポイントを先行登録し、演出拡大は `rlPushMatrix`/`rlScalef` を使用、DPI は 0.1 刻み（1024×768 は `1.6`、VRAM -36%）、縁取り見出しや小型 HUD 帯（640×56 等、全画面 FBO 禁止）はストレート Alpha（CPU 非乗算化＋1px 膨張）で事前ベイクします。

# 3. Panfrost 同期停止とオフスクリーン FBO 規約

- **鉄則：GPU が参照し得る VBO へ `glBufferSubData` を呼ぶと 20–86 ms の同期停止が発生します。**
- **2D 動的バッチ：** KMS で `rlLoadRenderBatch(24, 4096)` を使い、連続する同一 `BeginScissorMode` を統合（20–30 回 → 1 回）、`!changed` 時はレイアウトを再利用します。
- **3D 反復小道具：** 毎フレーム `UpdateMeshBuffer` で CPU バッチしてはいけません（+6–9 ms 悪化）。静的 Mesh VBO は不変のまま、Uniform 配列（32 スロット等）＋ `gl_InstanceID` ＋ `rlDrawVertexArrayElementsInstanced` でインスタンス描画します。
- **CPU スキニング動的 VBO：** Runtime 1 の 8-buffer GBM（2–3 フレーム滞留）では 2 重バッファ（`[Mesh; 2]`）でも同期します。**4 スロット循環バッファ（`[Mesh; 4]`）**へ拡張し、読込時に未インデックス GLB 頂点を重複排除します。
- **FBO 鉄則：すべての `BeginTextureMode()` は `BeginDrawing()` の前に完了させます。** メインフレーム途中で FBO を切り替えると Panfrost Tiler が途中結果を DDR へ退避・再読込します（途中 N 回 = N+1 パス）。
- **メインパスと縮小 FBO：** メインパスでは必ず `ClearBackground()` を呼び、448×336 3D FBO は `rlDisableColorBlend()` で不透明転送します。静止ポーズ／リザルト画面は凍結 FBO を再利用（0 draw・0 tris）し、回転ミニチュア FBO は 1× 解像度（`<= 224 px`）・15 Hz ずらしで 1 フレーム最大 1 個に制限します。

# 4. 3D メッシュ・スキニング・シェーダー最適化

- **`DrawMesh()` を迂回：** `ffi::DrawMesh` は毎 draw で `MatrixInvert`・12 スロット束縛・状態解除を行い 40–75 回で 6–8 ms 消費します。shader・VAO・0 番テクスチャをキャッシュする軽量 `rlgl` ラッパーで変換行列と変更 uniform のみ更新します。
- **頂点ライティング＋FP16 フラグメント：** 2 階調トゥーン主光・天空光・有限点光源・リムライトを頂点シェーダーへ移し、フラグメントはテクスチャ×色のみにします。GLES フラグメントに `precision mediump float;` を指定して Mali-G31 の 2× FP16 ALU を使います（頂点と UV は `highp`、WebGL 1 は `#ifdef GL_FRAGMENT_PRECISION_HIGH`）。**FP16 オーバーフロー注意（上限 65,504）：** 無効光源に `(0, 1000, 0)` のような遠点を入れて `length()` を計算すると二乗が溢れて Inf/NaN になるため `if (lampCol.r > 0.0)` で短絡します。
- **ポリゴン削減とバッチ化：** 読込時に UV・頂点色・ボーン組・境界・巻き順を保つ最短辺縮約（`min_nrm_dot = 0.80`、`max_edge = 5.5%`、55–62% 削減）、遠景地形の SuperGroup 化、草穂の間引き＋幅 1.25×、1-bone スキニング高速経路と遠方 NPC スキップ・30 Hz 交互更新を組み合わせます。

# 5. Gizlet OS・I/O スパイク・GLES 3.0 ライフサイクル

- **マルチバックエンドシェーダーヘッダー：** `rlGetVersion()` で分岐—デスクトップ GL 3.3（`#version 330`）、Runtime 1 GLES 3.0（`#version 300 es` + `precision highp float;`）、WebGL 1（`#version 100`、非インスタンスフォールバック）。
- **遅延初期化と終了順：** GPU 資源は `IsWindowReady()` 後に生成しヘッドレス `cargo test` を壊さないようにします。終了時は `SIGABRT` を防ぐため `drop(app)` → 自前テクスチャ/FBO 解放 → `rlSetRenderBatchActive(null)` → `rlUnloadRenderBatch(batch)` → `CloseWindow()` の順を守り、シェーダー解放は `id != 0 && id != rlGetShaderIdDefault()` のみ行います。
- **evdev 2 秒スパイク（35–60 ms）：** `/dev/input` の mtime と無視リストをキャッシュ（`gizlet/device-input` > v1.4.1 に内蔵）。
- **`power_supply` / `thermal` sysfs 停止（30–40 ms）：** バッテリー・温度・性能監視を別スレッドへ分離（初回先行読込＋Drop 時 `Condvar` 終了）。
- **ALSA `InitAudioDevice`（~85 ms）／`CloseAudioDevice`（~10 ms）：** ネイティブ環境ではオーディオ初期化・再生・待機終了を専用バックグラウンドスレッドで実行（先に `IsAudioDeviceReady()` を確認）。
- **責務分担：** `gizlet/rayui` > v0.4.0 は `ShapeAtlas`・24-buffer・scissor 統合・レイアウト再利用・事前 Carousel FBO・モーダル遮蔽＋2 パスキーボード・非同期バッテリー・背景オーディオ・`RAYUI_PROFILE=1` を内蔵します。アプリ側は `seed_text()` 先行登録、固定サイズ演出、頂点予算遵守を担当します。
- **バイナリの直実行禁止：** Runtime 1 は Mesa/Panfrost/GBM/raylib を SquashFS に同梱するため、直実行すると `Failed to create GBM device` で落ちます。必ず `/data/device/runtime/1/bin/gizlet-run <実行ファイルパス> </dev/null` で起動してください（SSH では DRM バックエンドの stdin 読込を防ぐため `</dev/null` 必須、端末上で `PAN_MESA_DEBUG=trace` は禁止）。

# 6. 実機プロファイリングと実測ベンチマーク（R36MAX2・5 アプリ 64 シーン）

実機で定常区間の `work`（`ctrl`/`lay`/`draw`）・`frame avg`（`EndDrawing()` 含む）・`worst` を測り、指紋から原因を特定します。

- **軽 CPU／重フレーム（`work < 10 ms` かつ `frame > 17 ms`）：** GPU 頂点／ポリゴン／フィル律速。2D 頂点（> ~3,700）、透過オーバードロー、モーダル遮蔽漏れ、3D > 22k tris や 448×336 FBO 未適用を確認。
- **重 CPU（`work ≈ frame`、20–120 ms）：** Panfrost 同期または毎フレーム再計算。24-buffer、scissor 統合、`UpdateMeshBuffer`、途中 `BeginTextureMode`、`DrawMesh` を確認。
- **平均 60 FPS で `worst` が 35–245 ms：** 2 秒／5 秒周期 `ctrl` は evdev／sysfs、初回入力 85 ms・8 秒後揺れはオーディオ、画面遷移 35–245 ms は未登録グリフ再構築または遅延 FBO ベイクを確認。
- **受入基準：** 先に PC で 1024×768（携帯機 LOD 有効）のスクリーンショットを目視比較し、その後 R36MAX2 実機で定常 `avg <= 16.8 ms`、`worst <= 18 ms`、周期スパイク 0 を確認します。

R36MAX2 実測結果（1024×768、1 ns hrtimer カーネル＋8-buffer Runtime 1）：

- **fInk（2D ベクター 10 シーン）：** 16.0–41.1 FPS → 全 10 シーン **60.0 FPS**（最大 3.74×；QR `share` 62.3 → 16.68 ms、44 キー `name` 59.8 → 16.67 ms）。
- **Lean Workshop（2D 12 シーン）：** 11.3–35.7 FPS → 全 12 シーン **60.0 FPS**（`worst <= 17.40 ms`；`journey` 88.3 → 16.66 ms、`map` 51.6 → 16.67 ms）。
- **rayui gallery（UI 14 シーン）：** 8.1–18.3 FPS → 全 14 シーン **60.0 FPS**（`worst <= 17.14 ms`；`dialog` 123.1 → 16.66 ms 7.39×、3D `shelf-turn` 75.9 → 16.66 ms）。
- **Overeaten（3D+2D 16 シーン）：** 20.6–43.2 FPS → **58.1–60.0 FPS**（`room-4` 67k → 22k tris、59 → 28 draws、48.6 → 16.8 ms、2.90×）。
- **The Little Prince（3D+絵本 12 シーン）：** 9.6–43.0 FPS → **58.8–60.0 FPS**（`starmap` 104.0 → 16.7 ms 6.25×、`title` 98 → 17 draws、41.0 → 16.7 ms）。

## 参照元ファイル

- [gizlet/skill — performance.md](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/performance.md)
- [gizlet/rayui](https://github.com/gizlet/rayui) · [gizlet/device-input](https://github.com/gizlet/device-input) · [gizlet/os](https://github.com/gizlet/os)
- [gizlet/overeaten](https://github.com/gizlet/overeaten) · [li3g/little-prince](https://github.com/li3g/little-prince)'
FROM blog_posts
WHERE slug = 'agent-raylib-performance' AND translation_key = '3c291861b156674344c48392f61fd67bea01f110d2f77ba777053593b6843a80' AND created_by = 'system:blog-guide';

-- agent-runtime (agents)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'agent-runtime',
  'Gizlet app and service runtime contract',
  'Exact paths, environment variables, Runtime 1 libraries, input resolution, power leases, printing, local AI gateway, shutdown signals, and web player sandbox rules.',
  'This reference answers what environment, filesystem paths, libraries, local services and lifecycle signals a Gizlet app or background service receives when launched on Gizlet OS, desktop Launchers, or the gizlet.io web player.

# 1. Foreground app environment (Gizlet OS)

Installed app packages live under `/data/device/packages/apps/<id>/` (shared by all profiles, treat as read-only). Each profile''s writable save directory lives at `/run/gizlet/profile/apps/<id>/` (survives updates and uninstalls).

When launched, the working directory is the package folder and these environment variables are set:

- **`GIZLET_APP_ID`** — Reverse-DNS package ID (e.g. `io.gizlet.overeaten`).
- **`GIZLET_APP_DIR`** — Installed package root directory (same as `cwd`).
- **`GIZLET_SAVE_DIR`** — Current profile''s writable save/data directory. Store all persistent user state here.
- **`GIZLET_LANG`** — Active profile language (`zh-CN`, `en`, etc.).
- **`GIZLET_SWAP_AB`** — `1` when A/B buttons are swapped, `0` otherwise.
- **`GIZLET_INPUT_CONFIG`** — Set by desktop Launchers (and optionally on Gizlet OS) pointing to the current profile''s `input.json` (version 1 schema from `gizlet/device-input`).

Dynamically linked executables run automatically through `/data/device/runtime/1/bin/gizlet-run`, providing Runtime 1''s glibc, Mesa 25.0 (Panfrost / llvmpipe), libdrm, OpenGL ES 3.0, `libraylib.so.600` (link with `-l:libraylib.so.600`), PDFium, and shared `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf` fonts. Static executables and scripts (e.g. `#!/usr/bin/bun`) run directly.

# 2. Exit signals and Home button

- Pressing **Home (Fn)** on a handheld closes the foreground app (or a service''s settings app) and returns to the Launcher.
- `gizlet run` sends **`SIGTERM`**, waits **3 seconds**, then sends **`SIGKILL`**. Save progress promptly on `SIGTERM`.
- **Select** and **Start** belong to the app—never reserve them for Launcher exit.

# 3. Input resolution

- Native Rust/C apps should use [gizlet/device-input](https://github.com/gizlet/device-input) (`gizlet-device-input` crate or C ABI), which resolves `GIZLET_INPUT_CONFIG`, `GIZLET_SWAP_AB`, evdev and desktop keys with one spec.
- Engine ports and shell launchers can query `/usr/bin/gizlet input resolve --json` or `--sh` (`eval "$(gizlet input resolve --sh)"`) to get `GIZLET_SWAP_AB_RESOLVED`, `GIZLET_GAMEPAD_<BUTTON>`, `GIZLET_KEYBOARD_<TARGET>`, and `GIZLET_DEADZONE_LEFT/RIGHT`.
- **Reserved desktop keys** (cannot be bound): Escape, Tab, F1–F12, and modifier keys.

# 4. Background services (`kind = "service"`)

Services are installed under `/data/device/packages/services/<id>/`, run by systemd as `root` with no display via `gizlet service exec <id>`, and require a full-screen `settings` binary (Gizlet OS v0.4.30+).

- **`GIZLET_SERVICE_ID`** — Service ID.
- **`GIZLET_SERVICE_DIR`** — Package folder (also `cwd`, treat as read-only).
- **`GIZLET_STATE_DIR`** (and `HOME`) — `/run/gizlet/profile/services/<id>` (mode `0700`, per profile, persists across updates and uninstalls).
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>` (mode `0700`, cleared on every start; keep sockets/PID files here).
- **Lifecycle:** Stay in foreground; logs on stdout/stderr go to journal (`gizlet service logs ID`). Crash restarts after 2 s (up to 5/min); exit 0 stops cleanly. Stop/update/uninstall sends `SIGTERM`, then `SIGKILL` after **15 seconds**. A new update that exits or fails within 3 s rolls back automatically.
- **Settings program:** Receives all four `GIZLET_SERVICE_*` / `STATE_DIR` / `RUNTIME_DIR` variables plus `GIZLET_LANG` and `GIZLET_SWAP_AB`, runs full-screen at 640×480 with gamepad input, and exits on Home (Fn).

# 5. Power leases (`/run/gizlet/power.sock`)

Apps playing video or audio without button input can connect to Unix socket `/run/gizlet/power.sock` (any user) and send one line per request; closing the socket releases the lease automatically:

- `awake` — Keeps screen on and blocks idle dimming/sleep; Power button still sleeps.
- `screen off` — Turns backlight off without sleeping; inputs still reach the app, and Power key sends the line `power` to the app instead of sleeping.
- `screen on` — Restores backlight while keeping `power` key delivery (send `awake` to return Power key to the OS).
- `release` — Releases the lease so normal idle timers resume.
- `sleep` — Sleeps immediately.
- At 3% battery while discharging, `gizlet-power` sends `battery-low` and revokes all leases.

# 6. Network printing (`gizlet print`)

Apps submit PDFs (up to 64 MB) to the profile''s default IPP Everywhere / AirPrint printer via CLI:

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 7. Built-in local AI gateway (`http://127.0.0.1:8766/v1`)

Point any OpenAI SDK at `baseURL: "http://127.0.0.1:8766/v1"` with any non-empty `apiKey` (e.g. `"gizlet"`). Supported endpoints: `GET /v1/models`, `POST /v1/chat/completions` (JSON or SSE `stream: true`), `GET /v1/audio/voices?model=...`, `POST /v1/audio/speech`, `POST /v1/audio/transcriptions` (request body ≤ 1 MiB, audio upload ≤ 26 MiB).

- Use model **`gizlet/test`** for free fixed test replies, voice `gizlet`, a WAV chime, and fixed transcription without OpenRouter credits.
- Error format: `{"error": {"type", "code", "message"}}` (`message` is already localized to the profile language). Key codes: `403 ai_disabled`, `401 account_required`, `401 account_expired`, `403 openrouter_unlinked`, `402 insufficient_credits`, `429 rate_limited`, `503 offline`, `502 upstream_error`, `413 request_too_large`, `403 forbidden_origin`.
- Requests carrying browser `Origin` or non-`none` `Sec-Fetch-Site` are rejected (`403 forbidden_origin`).

# 8. Web player sandbox (`wasm32-unknown-emscripten`)

- Served under `/play/github.com/<owner>/<repo>/<tag>/` in an iframe sandboxed **without `allow-same-origin`** (no cookies, `localStorage`, or IndexedDB).
- Reference package assets with relative paths; the only site-root import is `/sdk/input/1.js` (`gizlet/device-input`).
- Read logical gamepad state via `guest().poll()` (never read DOM keyboard events directly—the outer player owns focus and user remappings from `/controllers`).
- Persist saves via `guest().storage` after awaiting `guest().ready`.

## Source files

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)',
  'en',
  'agents',
  '["runtime","environment","ai","input","agents"]',
  'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51',
  'agent-runtime',
  'Gizlet app and service runtime contract',
  'Exact paths, environment variables, Runtime 1 libraries, input resolution, power leases, printing, local AI gateway, shutdown signals, and web player sandbox rules.',
  'This reference answers what environment, filesystem paths, libraries, local services and lifecycle signals a Gizlet app or background service receives when launched on Gizlet OS, desktop Launchers, or the gizlet.io web player.

# 1. Foreground app environment (Gizlet OS)

Installed app packages live under `/data/device/packages/apps/<id>/` (shared by all profiles, treat as read-only). Each profile''s writable save directory lives at `/run/gizlet/profile/apps/<id>/` (survives updates and uninstalls).

When launched, the working directory is the package folder and these environment variables are set:

- **`GIZLET_APP_ID`** — Reverse-DNS package ID (e.g. `io.gizlet.overeaten`).
- **`GIZLET_APP_DIR`** — Installed package root directory (same as `cwd`).
- **`GIZLET_SAVE_DIR`** — Current profile''s writable save/data directory. Store all persistent user state here.
- **`GIZLET_LANG`** — Active profile language (`zh-CN`, `en`, etc.).
- **`GIZLET_SWAP_AB`** — `1` when A/B buttons are swapped, `0` otherwise.
- **`GIZLET_INPUT_CONFIG`** — Set by desktop Launchers (and optionally on Gizlet OS) pointing to the current profile''s `input.json` (version 1 schema from `gizlet/device-input`).

Dynamically linked executables run automatically through `/data/device/runtime/1/bin/gizlet-run`, providing Runtime 1''s glibc, Mesa 25.0 (Panfrost / llvmpipe), libdrm, OpenGL ES 3.0, `libraylib.so.600` (link with `-l:libraylib.so.600`), PDFium, and shared `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf` fonts. Static executables and scripts (e.g. `#!/usr/bin/bun`) run directly.

# 2. Exit signals and Home button

- Pressing **Home (Fn)** on a handheld closes the foreground app (or a service''s settings app) and returns to the Launcher.
- `gizlet run` sends **`SIGTERM`**, waits **3 seconds**, then sends **`SIGKILL`**. Save progress promptly on `SIGTERM`.
- **Select** and **Start** belong to the app—never reserve them for Launcher exit.

# 3. Input resolution

- Native Rust/C apps should use [gizlet/device-input](https://github.com/gizlet/device-input) (`gizlet-device-input` crate or C ABI), which resolves `GIZLET_INPUT_CONFIG`, `GIZLET_SWAP_AB`, evdev and desktop keys with one spec.
- Engine ports and shell launchers can query `/usr/bin/gizlet input resolve --json` or `--sh` (`eval "$(gizlet input resolve --sh)"`) to get `GIZLET_SWAP_AB_RESOLVED`, `GIZLET_GAMEPAD_<BUTTON>`, `GIZLET_KEYBOARD_<TARGET>`, and `GIZLET_DEADZONE_LEFT/RIGHT`.
- **Reserved desktop keys** (cannot be bound): Escape, Tab, F1–F12, and modifier keys.

# 4. Background services (`kind = "service"`)

Services are installed under `/data/device/packages/services/<id>/`, run by systemd as `root` with no display via `gizlet service exec <id>`, and require a full-screen `settings` binary (Gizlet OS v0.4.30+).

- **`GIZLET_SERVICE_ID`** — Service ID.
- **`GIZLET_SERVICE_DIR`** — Package folder (also `cwd`, treat as read-only).
- **`GIZLET_STATE_DIR`** (and `HOME`) — `/run/gizlet/profile/services/<id>` (mode `0700`, per profile, persists across updates and uninstalls).
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>` (mode `0700`, cleared on every start; keep sockets/PID files here).
- **Lifecycle:** Stay in foreground; logs on stdout/stderr go to journal (`gizlet service logs ID`). Crash restarts after 2 s (up to 5/min); exit 0 stops cleanly. Stop/update/uninstall sends `SIGTERM`, then `SIGKILL` after **15 seconds**. A new update that exits or fails within 3 s rolls back automatically.
- **Settings program:** Receives all four `GIZLET_SERVICE_*` / `STATE_DIR` / `RUNTIME_DIR` variables plus `GIZLET_LANG` and `GIZLET_SWAP_AB`, runs full-screen at 640×480 with gamepad input, and exits on Home (Fn).

# 5. Power leases (`/run/gizlet/power.sock`)

Apps playing video or audio without button input can connect to Unix socket `/run/gizlet/power.sock` (any user) and send one line per request; closing the socket releases the lease automatically:

- `awake` — Keeps screen on and blocks idle dimming/sleep; Power button still sleeps.
- `screen off` — Turns backlight off without sleeping; inputs still reach the app, and Power key sends the line `power` to the app instead of sleeping.
- `screen on` — Restores backlight while keeping `power` key delivery (send `awake` to return Power key to the OS).
- `release` — Releases the lease so normal idle timers resume.
- `sleep` — Sleeps immediately.
- At 3% battery while discharging, `gizlet-power` sends `battery-low` and revokes all leases.

# 6. Network printing (`gizlet print`)

Apps submit PDFs (up to 64 MB) to the profile''s default IPP Everywhere / AirPrint printer via CLI:

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 7. Built-in local AI gateway (`http://127.0.0.1:8766/v1`)

Point any OpenAI SDK at `baseURL: "http://127.0.0.1:8766/v1"` with any non-empty `apiKey` (e.g. `"gizlet"`). Supported endpoints: `GET /v1/models`, `POST /v1/chat/completions` (JSON or SSE `stream: true`), `GET /v1/audio/voices?model=...`, `POST /v1/audio/speech`, `POST /v1/audio/transcriptions` (request body ≤ 1 MiB, audio upload ≤ 26 MiB).

- Use model **`gizlet/test`** for free fixed test replies, voice `gizlet`, a WAV chime, and fixed transcription without OpenRouter credits.
- Error format: `{"error": {"type", "code", "message"}}` (`message` is already localized to the profile language). Key codes: `403 ai_disabled`, `401 account_required`, `401 account_expired`, `403 openrouter_unlinked`, `402 insufficient_credits`, `429 rate_limited`, `503 offline`, `502 upstream_error`, `413 request_too_large`, `403 forbidden_origin`.
- Requests carrying browser `Origin` or non-`none` `Sec-Fetch-Site` are rejected (`403 forbidden_origin`).

# 8. Web player sandbox (`wasm32-unknown-emscripten`)

- Served under `/play/github.com/<owner>/<repo>/<tag>/` in an iframe sandboxed **without `allow-same-origin`** (no cookies, `localStorage`, or IndexedDB).
- Reference package assets with relative paths; the only site-root import is `/sdk/input/1.js` (`gizlet/device-input`).
- Read logical gamepad state via `guest().poll()` (never read DOM keyboard events directly—the outer player owns focus and user remappings from `/controllers`).
- Persist saves via `guest().storage` after awaiting `guest().ready`.

## Source files

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)',
  'en',
  'agents',
  '["runtime","environment","ai","input","agents"]',
  'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51',
  (unixepoch() - 25) * 1000, (unixepoch() - 25) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 25) * 1000, (unixepoch() - 25) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'agent-runtime' OR published_slug = 'agent-runtime');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  'Gizlet 应用与服务运行环境约定',
  '应用和后台服务在质子 OS、桌面启动器和网页播放器中运行时拿到的目录、环境变量、Runtime 1 动态库、输入解析、电源 socket、打印、本机 AI 网关和退出信号规范。',
  '这篇参考回答：一个 Gizlet 应用或后台服务在质子 OS、桌面启动器或 gizlet.io 网页播放器里启动时，会拿到哪些目录、环境变量、系统库、本机接口、生命周期信号和沙箱约束。

# 一、前台应用运行环境（质子 OS）

已安装的应用包位于 `/data/device/packages/apps/<id>/`（所有档案共用，按只读对待）；当前档案的可写存档目录位于 `/run/gizlet/profile/apps/<id>/`（更新和卸载都会保留）。

启动时工作目录为包根目录，并注入以下环境变量：

- **`GIZLET_APP_ID`** — 反向域名包 ID（如 `io.gizlet.overeaten`）。
- **`GIZLET_APP_DIR`** — 已安装包根目录（与 `cwd` 相同）。
- **`GIZLET_SAVE_DIR`** — 当前档案的可写数据/存档目录，所有用户持久数据都写在这里。
- **`GIZLET_LANG`** — 当前档案语言（如 `zh-CN`、`en`）。
- **`GIZLET_SWAP_AB`** — 开启 A/B 互换时为 `1`，否则为 `0`。
- **`GIZLET_INPUT_CONFIG`** — 桌面启动器（或质子 OS 可选）传入当前档案的 `input.json` 路径（`gizlet/device-input` v1 规范）。

动态链接的可执行文件会自动经 `/data/device/runtime/1/bin/gizlet-run` 启动，获得 Runtime 1 里的 glibc、Mesa 25.0（Panfrost / llvmpipe）、libdrm、OpenGL ES 3.0、`libraylib.so.600`（链接参数 `-l:libraylib.so.600`）、PDFium 以及共用字体 `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf`。静态二进制和脚本（如 `#!/usr/bin/bun`）直接运行。

# 二、退出信号与 Home 键

- 掌机上按 **Home（Fn）** 键会关闭前台应用（或服务的设置程序）并返回启动器。
- `gizlet run` 会先发送 **`SIGTERM`**，等待 **3 秒**后若仍未退出则发送 **`SIGKILL`**。务必在收到 `SIGTERM` 时及时落盘存档。
- **Select** 和 **Start** 归应用使用，不要拿来做退出到启动器的热键。

# 三、输入解析

- 原生 Rust/C 应用应统一使用 [gizlet/device-input](https://github.com/gizlet/device-input)（`gizlet-device-input` crate 或 C ABI），用同一套规范解析 `GIZLET_INPUT_CONFIG`、`GIZLET_SWAP_AB`、evdev 与桌面键位。
- 引擎移植和 shell 启动脚本可调用 `/usr/bin/gizlet input resolve --json` 或 `--sh`（`eval "$(gizlet input resolve --sh)"`），直接拿到 `GIZLET_SWAP_AB_RESOLVED`、`GIZLET_GAMEPAD_<BUTTON>`、`GIZLET_KEYBOARD_<TARGET>` 和 `GIZLET_DEADZONE_LEFT/RIGHT`。
- **桌面系统保留键**（禁止绑定）：Escape、Tab、F1–F12 及修饰键。

# 四、后台服务（`kind = "service"`）

服务安装在 `/data/device/packages/services/<id>/`，由 systemd 经 `gizlet service exec <id>` 以 `root` 无显示运行；质子 OS v0.4.30+ 强制要求服务包附带全屏 `settings` 设置程序。

- **`GIZLET_SERVICE_ID`** — 服务 ID。
- **`GIZLET_SERVICE_DIR`** — 包目录（也是 `cwd`，按只读对待）。
- **`GIZLET_STATE_DIR`**（及 `HOME`） — `/run/gizlet/profile/services/<id>`（权限 `0700`，按档案独立，更新和卸载均保留）。
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>`（权限 `0700`，每次启动清空；放 socket 和 PID 文件）。
- **生命周期：** 保持前台运行；stdout/stderr 进 systemd journal（`gizlet service logs ID`）。崩溃 2 秒后重启（每分钟最多 5 次）；退出码 0 正常停止。停止/更新/卸载先发 `SIGTERM`，**15 秒**后发 `SIGKILL`。更新后若 3 秒内退出或失败会自动回滚到旧版。
- **设置程序：** 获得上述 4 个环境变量加上 `GIZLET_LANG` 与 `GIZLET_SWAP_AB`，640×480 全屏手柄操作，按 Home（Fn）返回。

# 五、电源租约（`/run/gizlet/power.sock`）

播放音视频等长时间无按键操作的应用，可连接 Unix socket `/run/gizlet/power.sock`（任意用户可连），按行发送指令；连接关闭即自动释放租约：

- `awake` — 保持常亮不自动暗屏和休眠；按电源键仍正常休眠。
- `screen off` — 关背光但不休眠；输入仍发给应用，按电源键不再休眠而是向应用发送一行 `power`。
- `screen on` — 重新点亮背光且继续向应用传递 `power`（发 `awake` 把电源键交还系统）。
- `release` — 释放租约，恢复正常自动休眠计时。
- `sleep` — 立即休眠。
- 电池放电跌至 3% 时，`gizlet-power` 会发送 `battery-low` 并收回所有租约。

# 六、网络打印（`gizlet print`）

应用可通过 CLI 向当前档案默认的 IPP Everywhere / AirPrint 打印机提交 PDF（最大 64 MB）：

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 七、本机内置 AI 网关（`http://127.0.0.1:8766/v1`）

把任意 OpenAI SDK 的 `baseURL` 设为 `http://127.0.0.1:8766/v1`、`apiKey` 传任意非空字符串（如 `"gizlet"`）。支持端点：`GET /v1/models`、`POST /v1/chat/completions`（JSON 或 SSE `stream: true`）、`GET /v1/audio/voices?model=...`、`POST /v1/audio/speech`、`POST /v1/audio/transcriptions`（请求体 ≤ 1 MiB，音频上传 ≤ 26 MiB）。

- 开发和测试用免费模型 **`gizlet/test`**：无需 OpenRouter 余额即可返回固定回复、音色 `gizlet`、短 WAV 提示音和固定转写文本。
- 错误格式：`{"error": {"type", "code", "message"}}`（`message` 已按当前档案语言本地化，可直接展示）。常见错误码：`403 ai_disabled`、`401 account_required`、`401 account_expired`、`403 openrouter_unlinked`、`402 insufficient_credits`、`429 rate_limited`、`503 offline`、`502 upstream_error`、`413 request_too_large`、`403 forbidden_origin`。
- 携带浏览器 `Origin` 或非 `none` `Sec-Fetch-Site` 的请求会被直接拒绝（`403 forbidden_origin`）。

# 八、网页播放器沙箱（`wasm32-unknown-emscripten`）

- 游戏文件在 `/play/github.com/<owner>/<repo>/<tag>/` 下提供，运行于**不含 `allow-same-origin`** 的沙箱 iframe（无 cookie、`localStorage` 或 IndexedDB）。
- 包内资源一律用相对路径；唯一允许引用的站点根路径是 `/sdk/input/1.js`（`gizlet/device-input`）。
- 通过 `guest().poll()` 读取逻辑手柄状态（不要直接监听 DOM 键盘事件，焦点和 `/controllers` 改键由外层播放器接管）。
- 等待 `guest().ready` 后，通过 `guest().storage` 读写存档。

## 事实来源

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)'
FROM blog_posts
WHERE slug = 'agent-runtime' AND translation_key = 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  'Gizlet 應用程式與服務執行環境約定',
  '應用程式與背景服務在質子 OS、桌面啟動器和網頁播放器執行時取得的目錄、環境變數、Runtime 1 動態函式庫、輸入解析、電源 socket、列印、本機 AI 閘道與結束訊號規範。',
  '這份參考回答：Gizlet 應用程式或背景服務在質子 OS、桌面啟動器或 gizlet.io 網頁播放器啟動時，會取得哪些目錄、環境變數、系統函式庫、本機介面、生命週期訊號與沙箱限制。

# 一、前景應用程式執行環境（質子 OS）

已安裝的套件位於 `/data/device/packages/apps/<id>/`（所有檔案共用，視為唯讀）；目前檔案的可寫存檔目錄位於 `/run/gizlet/profile/apps/<id>/`（更新與解除安裝都會保留）。

啟動時工作目錄為套件根目錄，並注入以下環境變數：

- **`GIZLET_APP_ID`** — 反向網域套件 ID（例如 `io.gizlet.overeaten`）。
- **`GIZLET_APP_DIR`** — 已安裝套件根目錄（與 `cwd` 相同）。
- **`GIZLET_SAVE_DIR`** — 目前檔案的可寫資料／存檔目錄，所有使用者持久資料都寫入此處。
- **`GIZLET_LANG`** — 目前檔案語言（如 `zh-TW`、`en`）。
- **`GIZLET_SWAP_AB`** — 開啟 A/B 互換時為 `1`，否則為 `0`。
- **`GIZLET_INPUT_CONFIG`** — 桌面啟動器（或質子 OS 選用）傳入目前檔案的 `input.json` 路徑（`gizlet/device-input` v1 規格）。

動態連結的執行檔會自動透過 `/data/device/runtime/1/bin/gizlet-run` 啟動，取得 Runtime 1 內的 glibc、Mesa 25.0（Panfrost / llvmpipe）、libdrm、OpenGL ES 3.0、`libraylib.so.600`（連結參數 `-l:libraylib.so.600`）、PDFium 以及共用字型 `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf`。靜態執行檔與指令碼（如 `#!/usr/bin/bun`）直接執行。

# 二、結束訊號與 Home 鍵

- 掌機按下 **Home（Fn）** 鍵會關閉前景程式（或服務的設定程式）並返回啟動器。
- `gizlet run` 會先送出 **`SIGTERM`**，等待 **3 秒**後若尚未結束再送 **`SIGKILL`**。請在收到 `SIGTERM` 時立刻存檔。
- **Select** 與 **Start** 歸應用程式使用，不可保留為離開至啟動器的熱鍵。

# 三、輸入解析

- 原生 Rust/C 應用應統一使用 [gizlet/device-input](https://github.com/gizlet/device-input)（`gizlet-device-input` crate 或 C ABI），以同一套規則解析 `GIZLET_INPUT_CONFIG`、`GIZLET_SWAP_AB`、evdev 與桌面按鍵。
- 引擎移植與 shell 啟動腳本可呼叫 `/usr/bin/gizlet input resolve --json` 或 `--sh`（`eval "$(gizlet input resolve --sh)"`），直接取得 `GIZLET_SWAP_AB_RESOLVED`、`GIZLET_GAMEPAD_<BUTTON>`、`GIZLET_KEYBOARD_<TARGET>` 與 `GIZLET_DEADZONE_LEFT/RIGHT`。
- **桌面系統保留鍵**（不可綁定）：Escape、Tab、F1–F12 與修飾鍵。

# 四、背景服務（`kind = "service"`）

服務安裝於 `/data/device/packages/services/<id>/`，由 systemd 透過 `gizlet service exec <id>` 以 `root` 無畫面執行；質子 OS v0.4.30+ 強制要求服務套件附帶全螢幕 `settings` 設定程式。

- **`GIZLET_SERVICE_ID`** — 服務 ID。
- **`GIZLET_SERVICE_DIR`** — 套件目錄（也是 `cwd`，視為唯讀）。
- **`GIZLET_STATE_DIR`**（及 `HOME`） — `/run/gizlet/profile/services/<id>`（權限 `0700`，依檔案獨立，更新與解除安裝皆保留）。
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>`（權限 `0700`，每次啟動清空；存放 socket 與 PID 檔）。
- **生命週期：** 保持前景執行；stdout/stderr 進入 systemd journal（`gizlet service logs ID`）。當機 2 秒後重啟（每分鐘最多 5 次）；結束碼 0 正常停止。停止/更新/解除安裝先送 `SIGTERM`，**15 秒**後送 `SIGKILL`。更新若於 3 秒內離開或失敗會自動回滾舊版。
- **設定程式：** 取得上述 4 個環境變數加上 `GIZLET_LANG` 與 `GIZLET_SWAP_AB`，於 640×480 全螢幕以手把操作，按 Home（Fn）返回。

# 五、電源租約（`/run/gizlet/power.sock`）

播放影音等長時間無按鍵操作的應用程式可連接 Unix socket `/run/gizlet/power.sock`（任意使用者皆可），每行一筆指令；關閉連線即自動釋放租約：

- `awake` — 保持常亮不自動暗螢幕與休眠；按電源鍵仍正常休眠。
- `screen off` — 關背光但不休眠；輸入仍交給應用程式，電源鍵改為送出一行 `power` 給應用程式而非休眠。
- `screen on` — 重新開啟背光並維持傳遞 `power`（送出 `awake` 將電源鍵交回系統）。
- `release` — 釋放租約，恢復原本的閒置休眠計時。
- `sleep` — 立即休眠。
- 電量放電降至 3% 時，`gizlet-power` 會送出 `battery-low` 並收回所有租約。

# 六、網路列印（`gizlet print`）

應用程式可透過 CLI 向目前檔案預設的 IPP Everywhere / AirPrint 印表機送出 PDF（最大 64 MB）：

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 七、本機內建 AI 閘道（`http://127.0.0.1:8766/v1`）

將任意 OpenAI SDK 的 `baseURL` 設為 `http://127.0.0.1:8766/v1`、`apiKey` 傳任意非空字串（如 `"gizlet"`）。支援端點：`GET /v1/models`、`POST /v1/chat/completions`（JSON 或 SSE `stream: true`）、`GET /v1/audio/voices?model=...`、`POST /v1/audio/speech`、`POST /v1/audio/transcriptions`（請求主體 ≤ 1 MiB，音訊上傳 ≤ 26 MiB）。

- 開發與測試使用免費模型 **`gizlet/test`**：不需 OpenRouter 餘額即可回傳固定內容、音色 `gizlet`、短 WAV 提示音與固定轉寫文字。
- 錯誤格式：`{"error": {"type", "code", "message"}}`（`message` 已依目前檔案語言在地化）。常見錯誤碼：`403 ai_disabled`、`401 account_required`、`401 account_expired`、`403 openrouter_unlinked`、`402 insufficient_credits`、`429 rate_limited`、`503 offline`、`502 upstream_error`、`413 request_too_large`、`403 forbidden_origin`。
- 帶有瀏覽器 `Origin` 或非 `none` `Sec-Fetch-Site` 的請求一律拒絕（`403 forbidden_origin`）。

# 八、網頁播放器沙箱（`wasm32-unknown-emscripten`）

- 遊戲檔案於 `/play/github.com/<owner>/<repo>/<tag>/` 提供，執行於**不含 `allow-same-origin`** 的沙箱 iframe（無 cookie、`localStorage` 或 IndexedDB）。
- 套件內資產一律使用相對路徑；唯一允許引用的站點根路徑是 `/sdk/input/1.js`（`gizlet/device-input`）。
- 透過 `guest().poll()` 讀取邏輯手把狀態（切勿直接監聽 DOM 鍵盤事件，焦點與 `/controllers` 改鍵由外層播放器管理）。
- 等待 `guest().ready` 後，透過 `guest().storage` 讀寫存檔。

## 事實來源

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)'
FROM blog_posts
WHERE slug = 'agent-runtime' AND translation_key = 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'Gizlet アプリ＆サービス ランタイム契約',
  'Gizlet OS・デスクトップランチャー・Web プレイヤーで起動されたアプリやサービスが受け取るディレクトリ、環境変数、Runtime 1 ライブラリ、入力解決、電源リース、印刷、ローカル AI ゲートウェイ、終了シグナルの仕様です。',
  '本リファレンスは、Gizlet OS・デスクトップランチャー・gizlet.io Web プレイヤー上でアプリまたはバックグラウンドサービスが起動されたときに与えられるディレクトリ、環境変数、ライブラリ、ローカル API、ライフサイクルシグナル、サンドボックス制約を定義します。

# 1. フォアグラウンドアプリの実行環境（Gizlet OS）

インストール済みパッケージは `/data/device/packages/apps/<id>/`（全プロフィール共有・読み取り専用扱い）、現在プロフィールの書き込み可能セーブ領域は `/run/gizlet/profile/apps/<id>/`（更新・アンインストール後も保持）に置かれます。

起動時のカレントディレクトリはパッケージ直下で、次の環境変数が設定されます。

- **`GIZLET_APP_ID`** — 逆ドメインのパッケージ ID（例：`io.gizlet.overeaten`）。
- **`GIZLET_APP_DIR`** — インストール済みパッケージのルート（`cwd` と同じ）。
- **`GIZLET_SAVE_DIR`** — 現在プロフィールの書き込み先ディレクトリ。永続データはすべてここに保存します。
- **`GIZLET_LANG`** — 現在プロフィールの言語（`en`、`zh-CN` 等）。
- **`GIZLET_SWAP_AB`** — A/B 入替が有効なら `1`、無効なら `0`。
- **`GIZLET_INPUT_CONFIG`** — デスクトップランチャー（または Gizlet OS の任意設定）が渡す現在プロフィールの `input.json` パス（`gizlet/device-input` v1 仕様）。

動的リンクの実行ファイルは `/data/device/runtime/1/bin/gizlet-run` 経由で自動起動され、Runtime 1 の glibc、Mesa 25.0（Panfrost / llvmpipe）、libdrm、OpenGL ES 3.0、`libraylib.so.600`（`-l:libraylib.so.600` でリンク）、PDFium、共有フォント `GizletSans-Regular.ttf` / `GizletSans-Bold.ttf` を利用できます。静的バイナリやスクリプト（`#!/usr/bin/bun` 等）はそのまま実行されます。

# 2. 終了シグナルと Home ボタン

- 携帯機で **Home（Fn）** を押すとフォアグラウンドアプリ（またはサービスの設定画面）を終了してランチャーへ戻ります。
- `gizlet run` は **`SIGTERM`** を送り、**3 秒後**にまだ動いていれば **`SIGKILL`** を送ります。`SIGTERM` を受け取ったらすぐセーブしてください。
- **Select** と **Start** はアプリ側が自由に使えます。

# 3. 入力解決

- ネイティブ Rust/C アプリは [gizlet/device-input](https://github.com/gizlet/device-input)（`gizlet-device-input` クレートまたは C ABI）を使い、`GIZLET_INPUT_CONFIG`・`GIZLET_SWAP_AB`・evdev・PC キーを単一仕様で解決します。
- エンジン移植や起動スクリプトは `/usr/bin/gizlet input resolve --json` または `--sh`（`eval "$(gizlet input resolve --sh)"`）で `GIZLET_SWAP_AB_RESOLVED`、`GIZLET_GAMEPAD_<BUTTON>`、`GIZLET_KEYBOARD_<TARGET>`、`GIZLET_DEADZONE_LEFT/RIGHT` を取得できます。
- **PC 予約キー（割り当て不可）：** Escape、Tab、F1〜F12、修飾キー。

# 4. バックグラウンドサービス（`kind = "service"`）

サービスは `/data/device/packages/services/<id>/` に配置され、systemd が `gizlet service exec <id>` 経由で画面なし・`root` 権限で起動します。Gizlet OS v0.4.30 以降では全画面の `settings` プログラム同梱が必須です。

- **`GIZLET_SERVICE_ID`** — サービス ID。
- **`GIZLET_SERVICE_DIR`** — パッケージフォルダ（`cwd` と同じ・読み取り専用扱い）。
- **`GIZLET_STATE_DIR`**（および `HOME`） — `/run/gizlet/profile/services/<id>`（`0700`、プロフィールごとに分離、更新・削除時も保持）。
- **`GIZLET_RUNTIME_DIR`** — `/run/gizlet-services/<id>`（`0700`、起動ごとに空になる。ソケットや PID を配置）。
- **ライフサイクル：** フォアグラウンドで動作し、stdout/stderr は journal（`gizlet service logs ID`）へ記録されます。異常終了は 2 秒後に再起動（最大 5 回／分）、終了コード 0 は正常停止。停止・更新・削除時は `SIGTERM` 後 **15 秒**で `SIGKILL`。更新版が 3 秒以内に終了・失敗すると旧版へ自動ロールバックします。
- **設定プログラム：** 上記 4 変数に加え `GIZLET_LANG`・`GIZLET_SWAP_AB` を受け取り、640×480 全画面のコントローラー UI として動作し Home（Fn）で終了します。

# 5. 電源リース（`/run/gizlet/power.sock`）

動画・音声再生など操作なしに動くアプリは Unix ソケット `/run/gizlet/power.sock`（全ユーザー接続可）へ 1 行ずつ要求を送れます。接続が切れるとリースは自動解放されます。

- `awake` — 減光と自動スリープを禁止（電源キーによるスリープは有効）。
- `screen off` — スリープせずバックライトを消灯。入力はアプリへ届き、電源キー押下時はスリープせず `power` 行が送られます。
- `screen on` — バックライトを再点灯し、`power` 通知を維持（`awake` を送ると電源キーを OS へ戻します）。
- `release` — リースを解除し、通常のスリープタイマーへ戻します。
- `sleep` — 即座にスリープします。
- 放電中のバッテリー残量が 3% に達すると、`gizlet-power` は `battery-low` を送って全リースを終了します。

# 6. ネットワーク印刷（`gizlet print`）

アプリは現在プロフィール既定の IPP Everywhere / AirPrint プリンターへ PDF（最大 64 MB）を投入できます。

- `gizlet print submit FILE.pdf|- [--printer NAME] [--title TEXT] [--copies 1-99] [--media A4] [--sides ...] [--color color|monochrome] [--quality draft|normal|high] [--wait] [--json]`
- `gizlet print status JOB [--json]` · `gizlet print cancel JOB` · `gizlet print printers [--json]`

# 7. 組み込みローカル AI ゲートウェイ（`http://127.0.0.1:8766/v1`）

任意の OpenAI SDK で `baseURL: "http://127.0.0.1:8766/v1"`、空でない任意の `apiKey`（例：`"gizlet"`）を指定します。対応エンドポイントは `GET /v1/models`、`POST /v1/chat/completions`（JSON または SSE `stream: true`）、`GET /v1/audio/voices?model=...`、`POST /v1/audio/speech`、`POST /v1/audio/transcriptions`（リクエスト上限 1 MiB、音声上限 26 MiB）。

- 開発・テストには無料の **`gizlet/test`** モデルを使います（OpenRouter 残高不要で固定応答、音声 `gizlet`、WAV チャイム、固定文字起こしを返します）。
- エラー形式：`{"error": {"type", "code", "message"}}`（`message` は現在プロフィールの言語にローカライズ済み）。主なコード：`403 ai_disabled`、`401 account_required`、`401 account_expired`、`403 openrouter_unlinked`、`402 insufficient_credits`、`429 rate_limited`、`503 offline`、`502 upstream_error`、`413 request_too_large`、`403 forbidden_origin`。
- ブラウザの `Origin` または `none` 以外の `Sec-Fetch-Site` を含む要求は拒否されます（`403 forbidden_origin`）。

# 8. Web プレイヤーサンドボックス（`wasm32-unknown-emscripten`）

- `/play/github.com/<owner>/<repo>/<tag>/` から配信され、**`allow-same-origin` なし**のサンドボックス iframe で動作します（Cookie・`localStorage`・IndexedDB 不可）。
- パッケージ内ファイルはすべて相対パスで参照し、唯一のルート参照は `/sdk/input/1.js`（`gizlet/device-input`）です。
- 論理ゲームパッド状態は `guest().poll()` で取得します（フォーカスと `/controllers` の割り当ては外側のプレイヤーが管理するため、DOM キーボードイベントは直接読まないでください）。
- `guest().ready` の完了を待ってから `guest().storage` でセーブを読み書きします。

## 参照元ファイル

- [gizlet/os — launcher/README.md](https://github.com/gizlet/os/blob/main/launcher/README.md)
- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — README.md (AI for apps)](https://github.com/gizlet/gizlet/blob/main/README.md#ai-for-apps)
- [gizlet/device-input](https://github.com/gizlet/device-input)'
FROM blog_posts
WHERE slug = 'agent-runtime' AND translation_key = 'ee55a4a706c14dd2831fd372ae112da7dc21c89e16e40db4a298a36b6177dc51' AND created_by = 'system:blog-guide';

-- agent-gizlet-toml (agents)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'agent-gizlet-toml',
  'gizlet.toml and manifest.json field reference',
  'Complete schema, valid values, package naming, subcategory IDs, web package rules, and minimal valid examples for gizlet.toml and manifest.json.',
  'This reference answers what fields, types, constraints and package filenames `gizlet.toml` (repository root) and `manifest.json` (inside each `.gzl` ZIP) require to pass Gizlet Store checks.

# 1. Minimal valid `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

Unknown keys are rejected (`parseGizletToml` in `src/schema.ts`). All repository paths are relative to repo root, `/`-separated, no empty/`.`/`..` segments, characters `[A-Za-z0-9._+-]`, mirrored up to **10 MiB** per art file.

# 2. Top-level `gizlet.toml` fields

- **`id`** *(required)* — Reverse-DNS lowercase identifier (`io.gizlet.example`). Immutable once published; devices store saves under it.
- **`name`** *(required)* — Display name, ≤ 80 chars.
- **`version`** *(required)* — Plain base version with **no `-` or `+` suffix** (e.g. `0.1.0` or `1.20.4.5`). Stable tag is `v<version>`; dev tag is `v<version>-<prerelease>` (up to 64 chars without `v`). The release''s version in package names and `manifest.json` must equal the tag without `v`.
- **`kind`** *(optional, default `"app"`)* — `"app"` (foreground program) or `"service"` (systemd background program; omit `category`).
- **`category`** *(optional, default `"app"`)* — `"game"` or `"app"` for foreground apps. Services omit this field.
- **`description`** *(optional, ≤ 500 chars)* — Required for public listing in Explore.
- **`subcategories`** *(optional)* — Array of valid IDs matching `kind` / `category` (unknown or mismatched IDs are rejected; `tags` is deprecated). For `category = "game"`: `action`, `adventure`, `arcade`, `puzzle`, `platformer`, `rpg`, `racing`, `shooter`, `strategy`, `sports`, `simulation`, `casual`, `emulator`. For `category = "app"`: `media`, `reading`, `productivity`, `learning`, `utility`, `developer`. For `kind = "service"`: `network`, `sync`, `server`.
- **`color`** *(optional)* — `#RRGGBB` hex color for cartridge shell, page header and launcher tile.
- **`license`** *(optional, ≤ 64 chars)* — SPDX expression (e.g. `MIT`, `Apache-2.0 OR MIT`).
- **`runtime`** *(optional, default `1`)* — Gizlet runtime generation required by dynamically linked entries (`1` is the only valid generation today).
- **`publish`** *(optional, default `true`)* — Set `false` to keep the gizlet out of all public lists (Explore, Store search, featured, developer page) while keeping its direct page, link install and updates active.
- **`icon`** *(optional, required for listing)* — Square PNG/JPEG/WebP, ≥ 256×256, full-bleed (no pre-rounded corners).
- **`cover`** *(optional)* — 16:9 image, ≥ 1280×720.
- **`pattern`** *(optional)* — Seamless 512×512 PNG/WebP tile with transparency (repeated at 128 px on cards, 256 px on page header).
- **`screenshots`** *(optional)* — Up to 8 paths to 4:3 images (640×480 or 1280×960).
- **`[names]` / `[descriptions]`** *(optional)* — Localized maps keyed by locale tag (`en`, `zh-CN`, `zh-TW`, `ja`, ...).
- **`[about]`** *(optional)* — Per-locale repo paths to Markdown files rendered on the Store page.
- **`[links]`** *(optional)* — `https://` URLs (≤ 300 chars) on their service''s domain: `website`, `x`, `bluesky`, `mastodon`, `youtube`, `twitch`, `discord`, `bilibili`, `weibo`, `xiaohongshu`, `itch`, `steam`, `patreon`, `kofi`, `afdian`.
- **`[[controls]]`** *(optional, ≤ 12)* — `button` (`dpad`, `a`, `b`, `x`, `y`, `l`, `r`, `start`, `select`), `action` (≤ 60 chars), optional `actions` map per locale.
- **`web_play`** *(optional boolean)* — Only for public apps *without* a web package to open `https://OWNER.github.io/REPO/`. Omit when shipping a `wasm32-unknown-emscripten` package.

# 3. `[[packages]]` and `.gzl` naming

Declare 1 to 32 unique `(target, tier)` pairs:

- **`target`** — Target triple, e.g. `aarch64-unknown-linux-gnu`, `aarch64-unknown-linux-musl`, `x86_64-unknown-linux-gnu`, `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-pc-windows-msvc`, or `wasm32-unknown-emscripten`.
- **`tier`** — `"lite"` (runs on every device, required for R36S/R36MAX2) or `"full"`.
- **`entry`** — Canonical relative path inside the `.gzl` to the executable (or hosted `.wasm` module ≤ 4 MiB with zero imports on macOS/Windows, or `index.html` for `wasm32-unknown-emscripten`).
- **`settings`** *(required for `kind = "service"` on Gizlet OS v0.4.30+, forbidden for apps)* — Relative path inside the `.gzl` to the service''s full-screen settings executable.

Release asset filename format:

```
<id>-<release-version>-<target>-<tier>.gzl
```

Every `.gzl` is a stored/deflated ZIP (no symlinks, devices, setuid, encryption or ZIP64) containing `manifest.json` and `CHECKSUMS` (`<sha256-hex>  <path>` for every other file) at the archive root. Web packages (`wasm32-unknown-emscripten`) are capped at **512 MiB**.

# 4. `manifest.json` schemas

- **Schema 1** (`"schema": 1` or omitted): `kind` omitted or `"app"`.
- **Schema 2** (`"schema": 2`): `kind` required (`"app"` or `"service"`). Mandatory for services.
- Include device-facing fields only (`schema`, `kind`, `id`, `name`, `names`, `version`, `description`, `descriptions`, `category`, `color`, `runtime`, `target`, `tier`, `entry`, `settings`, `icon` as an in-package path). Omit Store-only fields (`subcategories`, `tags`, `cover`, `screenshots`, `about`, `controls`, `license`, `publish`).
- Store verification fails any package whose `version` does not match the release tag, whose `kind`/`id`/`name`/`runtime`/`target`/`tier`/`entry`/`settings` disagree with `gizlet.toml`, whose `CHECKSUMS` fail, or whose `entry` is not a valid executable for `target`.

## Source files

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)',
  'en',
  'agents',
  '["gizlet-toml","manifest","packaging","agents"]',
  'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74',
  'agent-gizlet-toml',
  'gizlet.toml and manifest.json field reference',
  'Complete schema, valid values, package naming, subcategory IDs, web package rules, and minimal valid examples for gizlet.toml and manifest.json.',
  'This reference answers what fields, types, constraints and package filenames `gizlet.toml` (repository root) and `manifest.json` (inside each `.gzl` ZIP) require to pass Gizlet Store checks.

# 1. Minimal valid `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

Unknown keys are rejected (`parseGizletToml` in `src/schema.ts`). All repository paths are relative to repo root, `/`-separated, no empty/`.`/`..` segments, characters `[A-Za-z0-9._+-]`, mirrored up to **10 MiB** per art file.

# 2. Top-level `gizlet.toml` fields

- **`id`** *(required)* — Reverse-DNS lowercase identifier (`io.gizlet.example`). Immutable once published; devices store saves under it.
- **`name`** *(required)* — Display name, ≤ 80 chars.
- **`version`** *(required)* — Plain base version with **no `-` or `+` suffix** (e.g. `0.1.0` or `1.20.4.5`). Stable tag is `v<version>`; dev tag is `v<version>-<prerelease>` (up to 64 chars without `v`). The release''s version in package names and `manifest.json` must equal the tag without `v`.
- **`kind`** *(optional, default `"app"`)* — `"app"` (foreground program) or `"service"` (systemd background program; omit `category`).
- **`category`** *(optional, default `"app"`)* — `"game"` or `"app"` for foreground apps. Services omit this field.
- **`description`** *(optional, ≤ 500 chars)* — Required for public listing in Explore.
- **`subcategories`** *(optional)* — Array of valid IDs matching `kind` / `category` (unknown or mismatched IDs are rejected; `tags` is deprecated). For `category = "game"`: `action`, `adventure`, `arcade`, `puzzle`, `platformer`, `rpg`, `racing`, `shooter`, `strategy`, `sports`, `simulation`, `casual`, `emulator`. For `category = "app"`: `media`, `reading`, `productivity`, `learning`, `utility`, `developer`. For `kind = "service"`: `network`, `sync`, `server`.
- **`color`** *(optional)* — `#RRGGBB` hex color for cartridge shell, page header and launcher tile.
- **`license`** *(optional, ≤ 64 chars)* — SPDX expression (e.g. `MIT`, `Apache-2.0 OR MIT`).
- **`runtime`** *(optional, default `1`)* — Gizlet runtime generation required by dynamically linked entries (`1` is the only valid generation today).
- **`publish`** *(optional, default `true`)* — Set `false` to keep the gizlet out of all public lists (Explore, Store search, featured, developer page) while keeping its direct page, link install and updates active.
- **`icon`** *(optional, required for listing)* — Square PNG/JPEG/WebP, ≥ 256×256, full-bleed (no pre-rounded corners).
- **`cover`** *(optional)* — 16:9 image, ≥ 1280×720.
- **`pattern`** *(optional)* — Seamless 512×512 PNG/WebP tile with transparency (repeated at 128 px on cards, 256 px on page header).
- **`screenshots`** *(optional)* — Up to 8 paths to 4:3 images (640×480 or 1280×960).
- **`[names]` / `[descriptions]`** *(optional)* — Localized maps keyed by locale tag (`en`, `zh-CN`, `zh-TW`, `ja`, ...).
- **`[about]`** *(optional)* — Per-locale repo paths to Markdown files rendered on the Store page.
- **`[links]`** *(optional)* — `https://` URLs (≤ 300 chars) on their service''s domain: `website`, `x`, `bluesky`, `mastodon`, `youtube`, `twitch`, `discord`, `bilibili`, `weibo`, `xiaohongshu`, `itch`, `steam`, `patreon`, `kofi`, `afdian`.
- **`[[controls]]`** *(optional, ≤ 12)* — `button` (`dpad`, `a`, `b`, `x`, `y`, `l`, `r`, `start`, `select`), `action` (≤ 60 chars), optional `actions` map per locale.
- **`web_play`** *(optional boolean)* — Only for public apps *without* a web package to open `https://OWNER.github.io/REPO/`. Omit when shipping a `wasm32-unknown-emscripten` package.

# 3. `[[packages]]` and `.gzl` naming

Declare 1 to 32 unique `(target, tier)` pairs:

- **`target`** — Target triple, e.g. `aarch64-unknown-linux-gnu`, `aarch64-unknown-linux-musl`, `x86_64-unknown-linux-gnu`, `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-pc-windows-msvc`, or `wasm32-unknown-emscripten`.
- **`tier`** — `"lite"` (runs on every device, required for R36S/R36MAX2) or `"full"`.
- **`entry`** — Canonical relative path inside the `.gzl` to the executable (or hosted `.wasm` module ≤ 4 MiB with zero imports on macOS/Windows, or `index.html` for `wasm32-unknown-emscripten`).
- **`settings`** *(required for `kind = "service"` on Gizlet OS v0.4.30+, forbidden for apps)* — Relative path inside the `.gzl` to the service''s full-screen settings executable.

Release asset filename format:

```
<id>-<release-version>-<target>-<tier>.gzl
```

Every `.gzl` is a stored/deflated ZIP (no symlinks, devices, setuid, encryption or ZIP64) containing `manifest.json` and `CHECKSUMS` (`<sha256-hex>  <path>` for every other file) at the archive root. Web packages (`wasm32-unknown-emscripten`) are capped at **512 MiB**.

# 4. `manifest.json` schemas

- **Schema 1** (`"schema": 1` or omitted): `kind` omitted or `"app"`.
- **Schema 2** (`"schema": 2`): `kind` required (`"app"` or `"service"`). Mandatory for services.
- Include device-facing fields only (`schema`, `kind`, `id`, `name`, `names`, `version`, `description`, `descriptions`, `category`, `color`, `runtime`, `target`, `tier`, `entry`, `settings`, `icon` as an in-package path). Omit Store-only fields (`subcategories`, `tags`, `cover`, `screenshots`, `about`, `controls`, `license`, `publish`).
- Store verification fails any package whose `version` does not match the release tag, whose `kind`/`id`/`name`/`runtime`/`target`/`tier`/`entry`/`settings` disagree with `gizlet.toml`, whose `CHECKSUMS` fail, or whose `entry` is not a valid executable for `target`.

## Source files

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)',
  'en',
  'agents',
  '["gizlet-toml","manifest","packaging","agents"]',
  'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74',
  (unixepoch() - 35) * 1000, (unixepoch() - 35) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 35) * 1000, (unixepoch() - 35) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'agent-gizlet-toml' OR published_slug = 'agent-gizlet-toml');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  'gizlet.toml 与 manifest.json 字段参考',
  'gizlet.toml 和 .gzl 包内 manifest.json 的完整字段、取值约束、子分类 ID、包命名规则、网页包限制和最小可用示例。',
  '这篇参考回答：仓库根目录的 `gizlet.toml` 和每个 `.gzl` ZIP 包内的 `manifest.json` 必须包含哪些字段、取值范围和命名规则才能通过 Gizlet Store 检查。

# 一、最小可用 `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

解析器会直接拒绝未知字段（见 `src/schema.ts` 的 `parseGizletToml`）。所有仓库相对路径用 `/` 分隔，不允许空段、`.`、`..`，字符限于 `[A-Za-z0-9._+-]`，单个图片素材上限 **10 MiB**。

# 二、`gizlet.toml` 顶层字段

- **`id`** *(必填)* — 全小写反向域名标识（`io.gizlet.example`）。发布后永不更改，设备按它存放存档。
- **`name`** *(必填)* — 展示名称，≤ 80 字符。
- **`version`** *(必填)* — **不带 `-` 或 `+` 后缀**的基础版本号（如 `0.1.0`、`1.20.4.5`）。稳定版 tag 为 `v<version>`，开发版 tag 为 `v<version>-<prerelease>`（去 `v` 后 ≤ 64 字符）。包文件名和 `manifest.json` 里的版本必须等于 tag 去掉 `v`。
- **`kind`** *(可选，默认 `"app"`)* — `"app"`（前台应用）或 `"service"`（systemd 后台服务，服务不写 `category`）。
- **`category`** *(可选，默认 `"app"`)* — 前台应用取 `"game"` 或 `"app"`；服务省略。
- **`description`** *(可选，≤ 500 字符)* — 缺省将保持未上架状态，不能进入 Explore。
- **`subcategories`** *(可选)* — 必须与 `kind` / `category` 匹配的 ID 列表（未知或跨类 ID 直接报错；`tags` 已废弃）。`category = "game"`：`action`、`adventure`、`arcade`、`puzzle`、`platformer`、`rpg`、`racing`、`shooter`、`strategy`、`sports`、`simulation`、`casual`、`emulator`；`category = "app"`：`media`、`reading`、`productivity`、`learning`、`utility`、`developer`；`kind = "service"`：`network`、`sync`、`server`。
- **`color`** *(可选)* — `#RRGGBB` 十六进制主色，用于卡带外壳、详情页顶栏和启动器。
- **`license`** *(可选，≤ 64 字符)* — SPDX 表达式（如 `MIT`、`Apache-2.0 OR MIT`）。
- **`runtime`** *(可选，默认 `1`)* — 动态链接入口所需的运行时版本（目前仅 `1`）。
- **`publish`** *(可选，默认 `true`)* — 设为 `false` 会隐藏于所有公开列表（Explore、搜索、精选、开发者页），但直链页、按链安装和更新保持正常。
- **`icon`** *(可选，上架必填)* — 正方形 PNG/JPEG/WebP，≥ 256×256，满幅构图不裁圆角。
- **`cover`** *(可选)* — 16:9 图片，≥ 1280×720。
- **`pattern`** *(可选)* — 512×512 带透明通道的无缝平铺 PNG/WebP（卡带每 128 px、页面顶栏每 256 px 重复）。
- **`screenshots`** *(可选)* — 最多 8 张 4:3 实机截图（640×480 或 1280×960）。
- **`[names]` / `[descriptions]`** *(可选)* — 按语言标签映射（`en`、`zh-CN`、`zh-TW`、`ja` 等）。
- **`[about]`** *(可选)* — 按语言标签指向仓库内的 Markdown 介绍文件。
- **`[links]`** *(可选)* — `https://` 链接（≤ 300 字符，须对应服务域名）：`website`、`x`、`bluesky`、`mastodon`、`youtube`、`twitch`、`discord`、`bilibili`、`weibo`、`xiaohongshu`、`itch`、`steam`、`patreon`、`kofi`、`afdian`。
- **`[[controls]]`** *(可选，≤ 12 条)* — `button`（`dpad`、`a`、`b`、`x`、`y`、`l`、`r`、`start`、`select`）、`action`（≤ 60 字符）及可选的多语言 `actions`。
- **`web_play`** *(可选布尔值)* — 仅用于*没有*网页包的公开应用，设为 `true` 时在卡带打开 `https://OWNER.github.io/REPO/`。有 `wasm32-unknown-emscripten` 包时无需设置。

# 三、`[[packages]]` 与 `.gzl` 命名

声明 1 到 32 组唯一的 `(target, tier)` 组合：

- **`target`** — 目标三元组，如 `aarch64-unknown-linux-gnu`、`aarch64-unknown-linux-musl`、`x86_64-unknown-linux-gnu`、`aarch64-apple-darwin`、`x86_64-apple-darwin`、`x86_64-pc-windows-msvc`、`wasm32-unknown-emscripten`。
- **`tier`** — `"lite"`（所有设备通用，R36S / R36MAX2 必须为 `lite`）或 `"full"`。
- **`entry`** — 包内相对路径：原生可执行文件、桌面托管 `.wasm` 模块（≤ 4 MiB 且零导入），或 `wasm32-unknown-emscripten` 的 `index.html`。
- **`settings`** *(质子 OS v0.4.30+ 服务必填，应用禁止)* — 包内服务全屏设置程序的相对路径。

Release 资产文件名固定为：

```
<id>-<release-version>-<target>-<tier>.gzl
```

`.gzl` 必须是存储或 Deflate 压缩的标准 ZIP（拒绝符号链接、设备文件、setuid、加密和 ZIP64），根目录包含 `manifest.json` 和 `CHECKSUMS`（其余每个文件一行 `<sha256-hex>  <path>`）。网页包体积上限 **512 MiB**。

# 四、`manifest.json` Schema

- **Schema 1**（`"schema": 1` 或省略）：`kind` 省略或为 `"app"`。
- **Schema 2**（`"schema": 2`）：必须声明 `kind`（`"app"` 或 `"service"`）；服务强制使用 Schema 2。
- 仅保留面向设备的字段（`schema`、`kind`、`id`、`name`、`names`、`version`、`description`、`descriptions`、`category`、`color`、`runtime`、`target`、`tier`、`entry`、`settings`，以及包内路径的 `icon`）；省略商店专用字段（`subcategories`、`tags`、`cover`、`screenshots`、`about`、`controls`、`license`、`publish`）。
- 凡 `version` 与 tag 不一致，或 `kind`/`id`/`name`/`runtime`/`target`/`tier`/`entry`/`settings` 与 `gizlet.toml` 不一致、或 `CHECKSUMS` 校验失败、或 `entry` 非对应目标可执行文件，Store 检查均直接失败。

## 事实来源

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)'
FROM blog_posts
WHERE slug = 'agent-gizlet-toml' AND translation_key = 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  'gizlet.toml 與 manifest.json 欄位參考',
  'gizlet.toml 與 .gzl 套件內 manifest.json 的完整欄位、取值規範、子分類 ID、檔名規則、網頁套件限制與最小可用範例。',
  '這份參考回答：倉庫根目錄的 `gizlet.toml` 與每個 `.gzl` ZIP 套件內的 `manifest.json` 必須具備哪些欄位、限制與檔名規則，才能通過 Gizlet Store 檢查。

# 一、最小可用 `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

解析器會拒絕未知鍵（見 `src/schema.ts` 的 `parseGizletToml`）。所有倉庫相對路徑以 `/` 分隔，禁止空段、`.`、`..`，字元限 `[A-Za-z0-9._+-]`，單一圖片素材上限 **10 MiB**。

# 二、`gizlet.toml` 頂層欄位

- **`id`** *(必填)* — 全小寫反向網域識別碼（`io.gizlet.example`）。發佈後不可變更，裝置依此存放存檔。
- **`name`** *(必填)* — 顯示名稱，≤ 80 字元。
- **`version`** *(必填)* — **不帶 `-` 或 `+` 後綴**的基礎版本號（如 `0.1.0`、`1.20.4.5`）。穩定版 tag 為 `v<version>`，開發版 tag 為 `v<version>-<prerelease>`（去 `v` 後 ≤ 64 字元）。套件檔名與 `manifest.json` 的版本必須等於 tag 去掉 `v`。
- **`kind`** *(選填，預設 `"app"`)* — `"app"`（前景應用）或 `"service"`（systemd 背景服務，服務不寫 `category`）。
- **`category`** *(選填，預設 `"app"`)* — 前景應用取 `"game"` 或 `"app"`；服務省略。
- **`description`** *(選填，≤ 500 字元)* — 缺少此欄會維持未上架，無法進入 Explore。
- **`subcategories`** *(選填)* — 必須符合 `kind` / `category` 的 ID 陣列（未知或跨類 ID 直接報錯；`tags` 已淘汰）。`category = "game"`：`action`、`adventure`、`arcade`、`puzzle`、`platformer`、`rpg`、`racing`、`shooter`、`strategy`、`sports`、`simulation`、`casual`、`emulator`；`category = "app"`：`media`、`reading`、`productivity`、`learning`、`utility`、`developer`；`kind = "service"`：`network`、`sync`、`server`。
- **`color`** *(選填)* — `#RRGGBB` 十六進位主色，用於卡帶外殼、頁面標頭與啟動器。
- **`license`** *(選填，≤ 64 字元)* — SPDX 表達式（如 `MIT`、`Apache-2.0 OR MIT`）。
- **`runtime`** *(選填，預設 `1`)* — 動態連結入口需要的執行階段版本（目前僅 `1`）。
- **`publish`** *(選填，預設 `true`)* — 設為 `false` 可將作品移出所有公開清單（Explore、搜尋、精選、開發者頁），但直連頁、按連結安裝與更新仍有效。
- **`icon`** *(選填，上架必填)* — 正方形 PNG/JPEG/WebP，≥ 256×256，滿版構圖不預裁圓角。
- **`cover`** *(選填)* — 16:9 圖片，≥ 1280×720。
- **`pattern`** *(選填)* — 512×512 帶透明通道的無縫平鋪 PNG/WebP（卡帶每 128 px、頁面標頭每 256 px 重複）。
- **`screenshots`** *(選填)* — 最多 8 張 4:3 實機截圖（640×480 或 1280×960）。
- **`[names]` / `[descriptions]`** *(選填)* — 依語言標籤對應（`en`、`zh-CN`、`zh-TW`、`ja` 等）。
- **`[about]`** *(選填)* — 依語言標籤指向倉庫中的 Markdown 介紹檔。
- **`[links]`** *(選填)* — `https://` 網址（≤ 300 字元，須屬對應服務網域）：`website`、`x`、`bluesky`、`mastodon`、`youtube`、`twitch`、`discord`、`bilibili`、`weibo`、`xiaohongshu`、`itch`、`steam`、`patreon`、`kofi`、`afdian`。
- **`[[controls]]`** *(選填，≤ 12 筆)* — `button`（`dpad`、`a`、`b`、`x`、`y`、`l`、`r`、`start`、`select`）、`action`（≤ 60 字元）及選用的多語言 `actions`。
- **`web_play`** *(選填布林值)* — 僅用於*沒有*網頁套件的公開應用，設為 `true` 時在卡帶開啟 `https://OWNER.github.io/REPO/`。附帶 `wasm32-unknown-emscripten` 套件時無須設定。

# 三、`[[packages]]` 與 `.gzl` 命名

宣告 1 到 32 組唯一的 `(target, tier)` 組合：

- **`target`** — 目標三元組，如 `aarch64-unknown-linux-gnu`、`aarch64-unknown-linux-musl`、`x86_64-unknown-linux-gnu`、`aarch64-apple-darwin`、`x86_64-apple-darwin`、`x86_64-pc-windows-msvc`、`wasm32-unknown-emscripten`。
- **`tier`** — `"lite"`（所有裝置皆可執行，R36S / R36MAX2 必須為 `lite`）或 `"full"`。
- **`entry`** — 套件內相對路徑：原生執行檔、桌面託管 `.wasm` 模組（≤ 4 MiB 且零匯入），或 `wasm32-unknown-emscripten` 的 `index.html`。
- **`settings`** *(質子 OS v0.4.30+ 服務必填，應用禁止)* — 套件內服務全螢幕設定程式的相對路徑。

Release 資產檔名固定為：

```
<id>-<release-version>-<target>-<tier>.gzl
```

`.gzl` 須為儲存或 Deflate 壓縮的標準 ZIP（拒絕符號連結、裝置檔、setuid、加密與 ZIP64），根目錄包含 `manifest.json` 與 `CHECKSUMS`（其餘每個檔案一行 `<sha256-hex>  <path>`）。網頁套件大小上限 **512 MiB**。

# 四、`manifest.json` Schema

- **Schema 1**（`"schema": 1` 或省略）：`kind` 省略或為 `"app"`。
- **Schema 2**（`"schema": 2`）：必填 `kind`（`"app"` 或 `"service"`）；服務強制使用 Schema 2。
- 僅保留裝置端欄位（`schema`、`kind`、`id`、`name`、`names`、`version`、`description`、`descriptions`、`category`、`color`、`runtime`、`target`、`tier`、`entry`、`settings` 以及套件內路徑的 `icon`）；省略商店專用欄位（`subcategories`、`tags`、`cover`、`screenshots`、`about`、`controls`、`license`、`publish`）。
- 凡 `version` 與 tag 不符、欄位與 `gizlet.toml` 不一致、`CHECKSUMS` 驗證失敗，或 `entry` 非目標架構執行檔，Store 檢查皆會失敗。

## 事實來源

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)'
FROM blog_posts
WHERE slug = 'agent-gizlet-toml' AND translation_key = 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'gizlet.toml・manifest.json フィールドリファレンス',
  'gizlet.toml と各 .gzl パッケージ内の manifest.json の全フィールド仕様、有効なサブカテゴリ ID、パッケージ命名規則、Web パッケージ制約、最小有効サンプルをまとめます。',
  '本リファレンスは、リポジトリ直下の `gizlet.toml` と各 `.gzl` ZIP 内の `manifest.json` が Gizlet Store の検証を通過するために必要な全フィールド・制約・ファイル名規則を定義します。

# 1. 最小の有効な `gizlet.toml`

```toml
id = "io.gizlet.example"
name = "Example Game"
version = "0.1.0"
category = "game"
description = "One or two sentences describing the game."
subcategories = ["arcade"]
color = "#7b4dff"
license = "MIT"
runtime = 1
icon = "store/icon.png"

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
entry = "bin/example"
```

未知のキーはエラーになります（`src/schema.ts` の `parseGizletToml`）。リポジトリ内パスはルートからの `/` 区切り相対パスで、空要素・`.`・`..` は不可、使用可能文字は `[A-Za-z0-9._+-]`、画像アセットは 1 ファイル最大 **10 MiB** です。

# 2. `gizlet.toml` トップレベルフィールド

- **`id`** *(必須)* — 小文字の逆ドメイン識別子（`io.gizlet.example`）。公開後は変更不可で、端末のセーブ保存先に使われます。
- **`name`** *(必須)* — 表示名、80 文字以内。
- **`version`** *(必須)* — **`-` や `+` の付かない**基本バージョン（例：`0.1.0`、`1.20.4.5`）。安定版タグは `v<version>`、開発版タグは `v<version>-<prerelease>`（`v` を除き 64 文字以内）。パッケージ名と `manifest.json` の `version` はタグから `v` を除いた値と一致する必要があります。
- **`kind`** *(任意、既定 `"app"`)* — `"app"`（フォアグラウンドアプリ）または `"service"`（systemd 常駐サービス、`category` は省略）。
- **`category`** *(任意、既定 `"app"`)* — フォアグラウンドアプリは `"game"` または `"app"`。サービスは省略します。
- **`description`** *(任意、500 文字以内)* — Explore 掲載には必須です。
- **`subcategories`** *(任意)* — `kind`／`category` に対応する ID 配列（未知または別カテゴリの ID は拒否、`tags` は非推奨）。`category = "game"`：`action`、`adventure`、`arcade`、`puzzle`、`platformer`、`rpg`、`racing`、`shooter`、`strategy`、`sports`、`simulation`、`casual`、`emulator`；`category = "app"`：`media`、`reading`、`productivity`、`learning`、`utility`、`developer`；`kind = "service"`：`network`、`sync`、`server`。
- **`color`** *(任意)* — `#RRGGBB` 形式のテーマ色。
- **`license`** *(任意、64 文字以内)* — SPDX 式（例：`MIT`、`Apache-2.0 OR MIT`）。
- **`runtime`** *(任意、既定 `1`)* — 動的リンク実行ファイルが要求する Gizlet ランタイム世代（現在は `1` のみ）。
- **`publish`** *(任意、既定 `true`)* — `false` にすると Explore・検索・注目・開発者ページなど全一覧から非表示になりますが、直リンクと更新は継続します。
- **`icon`** *(任意、掲載時必須)* — 正方形 PNG/JPEG/WebP、256×256 以上、角丸なしのフルブリード。
- **`cover`** *(任意)* — 16:9 画像、1280×720 以上。
- **`pattern`** *(任意)* — 透過付き 512×512 シームレス PNG/WebP（カードでは 128 px、ヘッダーでは 256 px 周期）。
- **`screenshots`** *(任意)* — 最大 8 枚の 4:3 実機画像（640×480 または 1280×960）。
- **`[names]` / `[descriptions]`** *(任意)* — 言語タグごとのマップ（`en`、`zh-CN`、`zh-TW`、`ja` 等）。
- **`[about]`** *(任意)* — 言語タグごとのリポジトリ内 Markdown パス。
- **`[links]`** *(任意)* — 各サービス公式ドメインの `https://` URL（300 文字以内）：`website`、`x`、`bluesky`、`mastodon`、`youtube`、`twitch`、`discord`、`bilibili`、`weibo`、`xiaohongshu`、`itch`、`steam`、`patreon`、`kofi`、`afdian`。
- **`[[controls]]`** *(任意、最大 12 件)* — `button`（`dpad`、`a`、`b`、`x`、`y`、`l`、`r`、`start`、`select`）、`action`（60 文字以内）、言語別 `actions`。
- **`web_play`** *(任意真偽値)* — Web パッケージを*持たない*公開アプリで `https://OWNER.github.io/REPO/` を開くときのみ `true`。`wasm32-unknown-emscripten` パッケージがある場合は不要です。

# 3. `[[packages]]` と `.gzl` 命名

一意な `(target, tier)` の組を 1〜32 件宣言します。

- **`target`** — `aarch64-unknown-linux-gnu`、`aarch64-unknown-linux-musl`、`x86_64-unknown-linux-gnu`、`aarch64-apple-darwin`、`x86_64-apple-darwin`、`x86_64-pc-windows-msvc`、`wasm32-unknown-emscripten` 等。
- **`tier`** — `"lite"`（全端末共通、R36S / R36MAX2 は `lite` 必須）または `"full"`。
- **`entry`** — パッケージ内の実行ファイル相対パス（macOS/Windows のホスト型 `.wasm` は 4 MiB 以下・インポート 0、Web パッケージは `index.html`）。
- **`settings`** *(Gizlet OS v0.4.30+ のサービスで必須、アプリでは不可)* — サービス設定プログラムの相対パス。

リリースアセットのファイル名規則：

```
<id>-<release-version>-<target>-<tier>.gzl
```

`.gzl` は無圧縮または Deflate の標準 ZIP（シンボリックリンク・デバイス・setuid・暗号化・ZIP64 不可）で、ルートに `manifest.json` と `CHECKSUMS`（他全ファイルの `<sha256-hex>  <path>`）を置きます。Web パッケージの上限は **512 MiB** です。

# 4. `manifest.json` スキーマ

- **Schema 1**（`"schema": 1` または省略）：`kind` は省略または `"app"`。
- **Schema 2**（`"schema": 2`）：`kind`（`"app"` または `"service"`）が必須。サービスは Schema 2 必須。
- 端末向けフィールドのみ含め（`schema`、`kind`、`id`、`name`、`names`、`version`、`description`、`descriptions`、`category`、`color`、`runtime`、`target`、`tier`、`entry`、`settings`、パッケージ内パスの `icon`）、ストア専用フィールド（`subcategories`、`tags`、`cover`、`screenshots`、`about`、`controls`、`license`、`publish`）は省きます。
- タグと `version` の不一致、`gizlet.toml` との不整合、`CHECKSUMS` 失敗、`entry` のターゲット不一致があれば Store 検証は失敗します。

## 参照元ファイル

- [gizlet/gizlet — docs/gizlet-toml.md](https://github.com/gizlet/gizlet/blob/main/docs/gizlet-toml.md)
- [gizlet/gizlet — src/schema.ts](https://github.com/gizlet/gizlet/blob/main/src/schema.ts) · [src/check.ts](https://github.com/gizlet/gizlet/blob/main/src/check.ts) · [src/categories.ts](https://github.com/gizlet/gizlet/blob/main/src/categories.ts)'
FROM blog_posts
WHERE slug = 'agent-gizlet-toml' AND translation_key = 'e7238ba26fdeb8d8d53dd48f8ff436a253311048fc5e1ae77fccacd839937a74' AND created_by = 'system:blog-guide';

-- agent-repo-map (agents)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, category, tags, translation_key,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_category, published_tags, published_translation_key,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'agent-repo-map',
  'Gizlet repository map',
  'Where each part of Gizlet lives under github.com/gizlet, which repository owns each contract, and which files to inspect instead of guessing.',
  'This reference answers which repository under `github.com/gizlet` owns each piece of the Gizlet platform and which exact files to read when debugging or building.

# 1. Core services and website

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — The Cloudflare Worker serving `gizlet.io`: Store registry, R2 package mirroring & checks, Better Auth + Neon Postgres accounts, Fame & cards, blog, cloud profiles, web player (`/play/...`), and OS/desktop update discovery. Read `docs/gizlet-toml.md` (package spec), `src/schema.ts` (TOML parser), `src/check.ts` (package validator), `src/categories.ts` (subcategories), `src/api.ts` (API routes), and `README.md`.
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — Self-hostable nginx + Go S3-cache Docker image for regional mirrors (e.g. `gizlet.cc`), rewriting URLs and OS manifests transparently.
- **Service status:** Live uptime probes for `gizlet.io` and `gizlet.cc` are published at `https://status.gizlet.io`.

# 2. Operating system and Launchers

- **[gizlet/os](https://github.com/gizlet/os)** — Gizlet OS: read-only Debian trixie arm64 rootfs, RK3326 R36S V30 / R36MAX2 SD card images (`targets/sd_image/`), Runtime 1 (`runtime/` — glibc, Mesa/Panfrost, `libraylib.so.600`, Gizlet Sans), handheld Launcher + `gizlet` CLI (`launcher/`), and AI gateway (`services/ai/`). Read `README.md`, `launcher/README.md`, and `runtime/README.md`.
- **[gizlet/macos](https://github.com/gizlet/macos)** — Native Swift/SwiftUI Gizlet Launcher for macOS 14+ (Apple Silicon & Intel): Store, Library, Profiles, SDL 3 controller remapping, signed self-updates, and SD card flashing. Read `README.md`.
- **[gizlet/windows](https://github.com/gizlet/windows)** — C# / .NET 10 WinUI 3 Gizlet Launcher for Windows 11 x64 (`src/Gizlet.Core`, `src/Gizlet.Launcher`, elevated Native AOT `src/Gizlet.FlashHelper`). Read `README.md`.

# 3. Shared workflows, libraries and agent skills

- **[gizlet/skill](https://github.com/gizlet/skill)** — Agent skills (`skills/gizlet-dev`, `skills/gizlet-flash`, `skills/gizlet-desktop`), project validator (`skills/gizlet-dev/scripts/check-project.py`), Store CI workflow template (`skills/gizlet-dev/assets/store-ci.yml`), and hosted WebAssembly game host (`skills/gizlet-dev/assets/hosted-game/`).
- **[gizlet/.github](https://github.com/gizlet/.github)** — Organization reusable workflows called via `@latest`: `store-channels.yml` (dev/stable Store publishing via OIDC), `version` action, PR triage, gated CI, and Codex review.
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — Declarative Rust + raylib controller-first UI library used by the Launcher and native apps (dark/light tokens, `ShapeAtlas`, KMS 24-buffer batch, off-thread UI sounds). Showcase at `rayui.gizlet.io`.
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — Single source of truth (`spec/cases.json`) for keyboard and gamepad mapping across Rust (`gizlet-device-input` crate + C ABI), Web (`/sdk/input/1.js`, `guest()` / `connectFrame`), and Flutter (`gizlet_device_input`).
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — CLI and `flutter-pi` DRM/KMS runtime packager for Flutter apps on Gizlet OS (published to pub.dev).

# 4. Reference apps, games and services

Inspect these real repositories instead of inventing conventions:

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — Flagship 3D Rust + raylib game shipping all channels: handheld `.gzl`, macOS & Windows `.gzl` + standalone DMG/EXE, `wasm32-unknown-emscripten` web player package, GitHub Pages, and hosted `.wasm`.
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — Minimal reference third-party `rayui` app showcasing every component and design token.
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 3D Rust + raylib glTF/skinning app shipping handheld, macOS and Windows packages.
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — Rust + raylib LAN dashboard app (`src/server.rs`, `rayui`).
- **[gizlet/live](https://github.com/gizlet/live)** — Reference Flutter + `flutter_gizlet` media app (includes `tool/ci.sh` and `flutter-pi` input/media patches).
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — Reference background service (`kind = "service"`, manifest schema 2): Go daemon + Rust/rayui full-screen `settings` app.
- **[gizlet/browser](https://github.com/gizlet/browser)** — WPE WebKit DRM/KMS single-page handheld browser.
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**, **[gizlet/retroarch](https://github.com/gizlet/retroarch)**, **[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**, **[gizlet/roms](https://github.com/gizlet/roms)** — Emulation Center and `publish = false` emulator packages plus empty ROM folder template.
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — Bazel-built C++ game port with bundled Debian runtime.
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — Open-source USB accessory firmware for MCU boards (ESP32-S3 BLE controller).
- **Archived experiments (do not copy workflows blindly):** `gizlet/tuxemon` (Python/Pygame example), `gizlet/tanks-of-freedom-ii` (documents Godot 4 running at ~0.8–1.5 FPS on R36S).

## Source files

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)',
  'en',
  'agents',
  '["repositories","architecture","agents"]',
  '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81',
  'agent-repo-map',
  'Gizlet repository map',
  'Where each part of Gizlet lives under github.com/gizlet, which repository owns each contract, and which files to inspect instead of guessing.',
  'This reference answers which repository under `github.com/gizlet` owns each piece of the Gizlet platform and which exact files to read when debugging or building.

# 1. Core services and website

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — The Cloudflare Worker serving `gizlet.io`: Store registry, R2 package mirroring & checks, Better Auth + Neon Postgres accounts, Fame & cards, blog, cloud profiles, web player (`/play/...`), and OS/desktop update discovery. Read `docs/gizlet-toml.md` (package spec), `src/schema.ts` (TOML parser), `src/check.ts` (package validator), `src/categories.ts` (subcategories), `src/api.ts` (API routes), and `README.md`.
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — Self-hostable nginx + Go S3-cache Docker image for regional mirrors (e.g. `gizlet.cc`), rewriting URLs and OS manifests transparently.
- **Service status:** Live uptime probes for `gizlet.io` and `gizlet.cc` are published at `https://status.gizlet.io`.

# 2. Operating system and Launchers

- **[gizlet/os](https://github.com/gizlet/os)** — Gizlet OS: read-only Debian trixie arm64 rootfs, RK3326 R36S V30 / R36MAX2 SD card images (`targets/sd_image/`), Runtime 1 (`runtime/` — glibc, Mesa/Panfrost, `libraylib.so.600`, Gizlet Sans), handheld Launcher + `gizlet` CLI (`launcher/`), and AI gateway (`services/ai/`). Read `README.md`, `launcher/README.md`, and `runtime/README.md`.
- **[gizlet/macos](https://github.com/gizlet/macos)** — Native Swift/SwiftUI Gizlet Launcher for macOS 14+ (Apple Silicon & Intel): Store, Library, Profiles, SDL 3 controller remapping, signed self-updates, and SD card flashing. Read `README.md`.
- **[gizlet/windows](https://github.com/gizlet/windows)** — C# / .NET 10 WinUI 3 Gizlet Launcher for Windows 11 x64 (`src/Gizlet.Core`, `src/Gizlet.Launcher`, elevated Native AOT `src/Gizlet.FlashHelper`). Read `README.md`.

# 3. Shared workflows, libraries and agent skills

- **[gizlet/skill](https://github.com/gizlet/skill)** — Agent skills (`skills/gizlet-dev`, `skills/gizlet-flash`, `skills/gizlet-desktop`), project validator (`skills/gizlet-dev/scripts/check-project.py`), Store CI workflow template (`skills/gizlet-dev/assets/store-ci.yml`), and hosted WebAssembly game host (`skills/gizlet-dev/assets/hosted-game/`).
- **[gizlet/.github](https://github.com/gizlet/.github)** — Organization reusable workflows called via `@latest`: `store-channels.yml` (dev/stable Store publishing via OIDC), `version` action, PR triage, gated CI, and Codex review.
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — Declarative Rust + raylib controller-first UI library used by the Launcher and native apps (dark/light tokens, `ShapeAtlas`, KMS 24-buffer batch, off-thread UI sounds). Showcase at `rayui.gizlet.io`.
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — Single source of truth (`spec/cases.json`) for keyboard and gamepad mapping across Rust (`gizlet-device-input` crate + C ABI), Web (`/sdk/input/1.js`, `guest()` / `connectFrame`), and Flutter (`gizlet_device_input`).
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — CLI and `flutter-pi` DRM/KMS runtime packager for Flutter apps on Gizlet OS (published to pub.dev).

# 4. Reference apps, games and services

Inspect these real repositories instead of inventing conventions:

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — Flagship 3D Rust + raylib game shipping all channels: handheld `.gzl`, macOS & Windows `.gzl` + standalone DMG/EXE, `wasm32-unknown-emscripten` web player package, GitHub Pages, and hosted `.wasm`.
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — Minimal reference third-party `rayui` app showcasing every component and design token.
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 3D Rust + raylib glTF/skinning app shipping handheld, macOS and Windows packages.
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — Rust + raylib LAN dashboard app (`src/server.rs`, `rayui`).
- **[gizlet/live](https://github.com/gizlet/live)** — Reference Flutter + `flutter_gizlet` media app (includes `tool/ci.sh` and `flutter-pi` input/media patches).
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — Reference background service (`kind = "service"`, manifest schema 2): Go daemon + Rust/rayui full-screen `settings` app.
- **[gizlet/browser](https://github.com/gizlet/browser)** — WPE WebKit DRM/KMS single-page handheld browser.
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**, **[gizlet/retroarch](https://github.com/gizlet/retroarch)**, **[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**, **[gizlet/roms](https://github.com/gizlet/roms)** — Emulation Center and `publish = false` emulator packages plus empty ROM folder template.
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — Bazel-built C++ game port with bundled Debian runtime.
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — Open-source USB accessory firmware for MCU boards (ESP32-S3 BLE controller).
- **Archived experiments (do not copy workflows blindly):** `gizlet/tuxemon` (Python/Pygame example), `gizlet/tanks-of-freedom-ii` (documents Godot 4 running at ~0.8–1.5 FPS on R36S).

## Source files

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)',
  'en',
  'agents',
  '["repositories","architecture","agents"]',
  '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81',
  (unixepoch() - 45) * 1000, (unixepoch() - 45) * 1000, 'system:blog-guide', 'system:blog-guide', 'system:blog-guide', (unixepoch() - 45) * 1000, (unixepoch() - 45) * 1000
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'agent-repo-map' OR published_slug = 'agent-repo-map');

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-CN',
  'Gizlet 仓库地图',
  'github.com/gizlet 下每个仓库放什么、各自负责哪块规范，以及排错或开发时该直接读哪个文件。',
  '这篇参考回答：`github.com/gizlet` 组织下的每个仓库分别负责什么，遇到问题或做开发时该直接去读哪份文件，不用靠猜。

# 一、核心服务与网站

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — 运行 `gizlet.io` 的 Cloudflare Worker：Store 注册表、R2 镜像与包检查、Better Auth + Neon Postgres 账号、Fame 与卡片、博客、云档案、网页播放器（`/play/...`），以及 OS 与桌面启动器版本发现。关键文件：`docs/gizlet-toml.md`（包规范）、`src/schema.ts`、`src/check.ts`、`src/categories.ts`、`src/api.ts`、`README.md`。
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — 可自建的区域镜像容器镜像（nginx + Go S3 缓存助手，例如 `gizlet.cc`），自动代理并改写 URL 与 OS 清单。
- **服务状态：** `gizlet.io` 和 `gizlet.cc` 的实时可用性探测页面位于 `https://status.gizlet.io`。

# 二、操作系统与各端启动器

- **[gizlet/os](https://github.com/gizlet/os)** — 质子 OS：只读 Debian trixie arm64 底座、RK3326 R36S V30 / R36MAX2 系统卡镜像（`targets/sd_image/`）、Runtime 1（`runtime/`：glibc、Mesa/Panfrost、`libraylib.so.600`、Gizlet Sans）、掌机启动器与 `gizlet` CLI（`launcher/`）、内置 AI 网关（`services/ai/`）。关键文件：`README.md`、`launcher/README.md`、`runtime/README.md`。
- **[gizlet/macos](https://github.com/gizlet/macos)** — 原生 Swift/SwiftUI macOS 启动器（macOS 14+，Apple 芯片与 Intel）：商店、游戏库、档案、SDL 3 手柄改键、签名自更新和 TF 卡烧录。读 `README.md`。
- **[gizlet/windows](https://github.com/gizlet/windows)** — C# / .NET 10 WinUI 3 Windows 11 x64 启动器（`src/Gizlet.Core`、`src/Gizlet.Launcher`、提权 Native AOT 写卡助手 `src/Gizlet.FlashHelper`）。读 `README.md`。

# 三、共享工作流、基础库与 Agent Skill

- **[gizlet/skill](https://github.com/gizlet/skill)** — Agent 技能（`skills/gizlet-dev`、`skills/gizlet-flash`、`skills/gizlet-desktop`）、项目检查脚本（`skills/gizlet-dev/scripts/check-project.py`）、Store CI 模板（`skills/gizlet-dev/assets/store-ci.yml`）和托管 WebAssembly 宿主（`skills/gizlet-dev/assets/hosted-game/`）。
- **[gizlet/.github](https://github.com/gizlet/.github)** — 组织可复用工作流（通过 `@latest` 调用）：`store-channels.yml`（OIDC 通道发布）、`version` action、PR triage、门控 CI 和 Codex 审查。
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — 启动器和原生应用使用的声明式 Rust + raylib 手柄 UI 库（深浅 token、`ShapeAtlas`、KMS 24-buffer 批、后台音效）；组件展示站 `rayui.gizlet.io`。
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — 键盘和手柄按键映射的唯一规范（`spec/cases.json`），覆盖 Rust（`gizlet-device-input` crate + C ABI）、Web（`/sdk/input/1.js` 的 `guest()` / `connectFrame`）和 Flutter（`gizlet_device_input`）。
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — 将 Flutter 应用打包为质子 OS ARM64 包的 CLI 与 `flutter-pi` DRM/KMS 运行器（发布在 pub.dev）。

# 四、参考应用、游戏与服务

写新项目直接对照这些真实仓库，不要凭空猜约定：

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — 全渠道样板 3D Rust + raylib 游戏：掌机 `.gzl`、macOS/Windows `.gzl` 与独立 DMG/EXE、`wasm32-unknown-emscripten` 网页包、GitHub Pages 与托管 `.wasm`。
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — 最小第三方 `rayui` 示例应用，展示全部组件与设计 token。
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 3D Rust + raylib glTF/骨骼蒙皮应用，覆盖掌机、macOS、Windows 三端。
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — Rust + raylib 局域网服务应用（`src/server.rs`、`rayui`）。
- **[gizlet/live](https://github.com/gizlet/live)** — Flutter + `flutter_gizlet` 参考应用（含 `tool/ci.sh` 与 `flutter-pi` 手柄/媒体补丁）。
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — 后台服务参考实现（`kind = "service"`、manifest schema 2）：Go 守护进程 + Rust/rayui 全屏 `settings` 设置程序。
- **[gizlet/browser](https://github.com/gizlet/browser)** — 基于 WPE WebKit DRM/KMS 的掌机单页浏览器。
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**、**[gizlet/retroarch](https://github.com/gizlet/retroarch)**、**[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**、**[gizlet/roms](https://github.com/gizlet/roms)** — 模拟器中心、`publish = false` 模拟器包与空 ROM 目录模板。
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — 基于 Bazel 和自带 Debian 运行时的 C++ 游戏移植。
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — MCU 开发板 USB 配件开源固件（ESP32-S3 BLE 控制器）。
- **已归档实验（切勿盲抄）：** `gizlet/tuxemon`（Python/Pygame 打包示例）、`gizlet/tanks-of-freedom-ii`（记录 Godot 4 在 R36S 上仅约 0.8–1.5 FPS）。

## 事实来源

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)'
FROM blog_posts
WHERE slug = 'agent-repo-map' AND translation_key = '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  'Gizlet 倉庫地圖',
  'github.com/gizlet 下各個倉庫的職責、所屬規格，以及開發或除錯時應直接閱讀的檔案。',
  '這份參考回答：`github.com/gizlet` 組織下的每個倉庫分別負責什麼，開發或除錯時該直接讀哪份檔案，不要憑猜測。

# 一、核心服務與網站

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — 運行 `gizlet.io` 的 Cloudflare Worker：Store 註冊表、R2 鏡像與套件檢查、Better Auth + Neon Postgres 帳號、Fame 與卡片、部落格、雲端檔案、網頁播放器（`/play/...`），以及 OS 與桌面啟動器版本探索。關鍵檔案：`docs/gizlet-toml.md`、`src/schema.ts`、`src/check.ts`、`src/categories.ts`、`src/api.ts`、`README.md`。
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — 可自架的區域鏡像容器映像（nginx + Go S3 快取助手，如 `gizlet.cc`），自動代理並改寫網址與 OS 清單。
- **服務狀態：** `gizlet.io` 與 `gizlet.cc` 的即時可用性探測頁面位於 `https://status.gizlet.io`。

# 二、作業系統與各端啟動器

- **[gizlet/os](https://github.com/gizlet/os)** — 質子 OS：唯讀 Debian trixie arm64 底座、RK3326 R36S V30 / R36MAX2 系統卡映像（`targets/sd_image/`）、Runtime 1（`runtime/`：glibc、Mesa/Panfrost、`libraylib.so.600`、Gizlet Sans）、掌機啟動器與 `gizlet` CLI（`launcher/`）、內建 AI 閘道（`services/ai/`）。關鍵檔案：`README.md`、`launcher/README.md`、`runtime/README.md`。
- **[gizlet/macos](https://github.com/gizlet/macos)** — 原生 Swift/SwiftUI macOS 啟動器（macOS 14+，Apple 晶片與 Intel）：商店、遊戲庫、檔案、SDL 3 手把改鍵、簽署自更新與 TF 卡寫入。閱讀 `README.md`。
- **[gizlet/windows](https://github.com/gizlet/windows)** — C# / .NET 10 WinUI 3 Windows 11 x64 啟動器（`src/Gizlet.Core`、`src/Gizlet.Launcher`、提權 Native AOT 寫卡助手 `src/Gizlet.FlashHelper`）。閱讀 `README.md`。

# 三、共用工作流程、函式庫與 Agent Skill

- **[gizlet/skill](https://github.com/gizlet/skill)** — Agent 技能（`skills/gizlet-dev`、`skills/gizlet-flash`、`skills/gizlet-desktop`）、專案檢查腳本（`skills/gizlet-dev/scripts/check-project.py`）、Store CI 範本（`skills/gizlet-dev/assets/store-ci.yml`）與託管 WebAssembly 宿主（`skills/gizlet-dev/assets/hosted-game/`）。
- **[gizlet/.github](https://github.com/gizlet/.github)** — 組織可重複使用工作流程（透過 `@latest` 呼叫）：`store-channels.yml`（OIDC 通道發佈）、`version` action、PR triage、門控 CI 與 Codex 審查。
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — 啟動器與原生應用使用的宣告式 Rust + raylib 手把 UI 函式庫（深淺 token、`ShapeAtlas`、KMS 24-buffer 批、背景音效）；展示站 `rayui.gizlet.io`。
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — 鍵盤與手把按鍵對應的唯一規格（`spec/cases.json`），涵蓋 Rust（`gizlet-device-input` crate + C ABI）、Web（`/sdk/input/1.js` 的 `guest()` / `connectFrame`）與 Flutter（`gizlet_device_input`）。
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — 將 Flutter 應用打包為質子 OS ARM64 套件的 CLI 與 `flutter-pi` DRM/KMS 執行器（發佈於 pub.dev）。

# 四、參考應用、遊戲與服務

開發新專案請直接對照這些真實倉庫：

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — 全通道範本 3D Rust + raylib 遊戲：掌機 `.gzl`、macOS/Windows `.gzl` 與獨立 DMG/EXE、`wasm32-unknown-emscripten` 網頁套件、GitHub Pages 與託管 `.wasm`。
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — 最小第三方 `rayui` 範例應用，展示全部元件與設計 token。
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 3D Rust + raylib glTF/骨骼蒙皮應用，同時發佈掌機、macOS、Windows 三端。
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — Rust + raylib 區網服務應用（`src/server.rs`、`rayui`）。
- **[gizlet/live](https://github.com/gizlet/live)** — Flutter + `flutter_gizlet` 參考應用（含 `tool/ci.sh` 與 `flutter-pi` 手把／媒體修補）。
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — 背景服務參考實作（`kind = "service"`、manifest schema 2）：Go 常駐程式 + Rust/rayui 全螢幕 `settings` 設定程式。
- **[gizlet/browser](https://github.com/gizlet/browser)** — 基於 WPE WebKit DRM/KMS 的掌機單頁瀏覽器。
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**、**[gizlet/retroarch](https://github.com/gizlet/retroarch)**、**[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**、**[gizlet/roms](https://github.com/gizlet/roms)** — 模擬器中心、`publish = false` 模擬器套件與空 ROM 目錄範本。
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — 以 Bazel 與自帶 Debian 執行環境建置的 C++ 遊戲移植。
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — MCU 開發板 USB 配件開源韌體（ESP32-S3 BLE 控制器）。
- **已封存實驗（切勿盲抄）：** `gizlet/tuxemon`（Python/Pygame 打包範例）、`gizlet/tanks-of-freedom-ii`（記錄 Godot 4 在 R36S 上僅約 0.8–1.5 FPS）。

## 事實來源

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)'
FROM blog_posts
WHERE slug = 'agent-repo-map' AND translation_key = '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81' AND created_by = 'system:blog-guide';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'Gizlet リポジトリマップ',
  'github.com/gizlet 配下の各リポジトリの役割、担当する仕様、開発・調査時に推測せず直接読むべきファイルを一覧化します。',
  '本リファレンスは、`github.com/gizlet` の各リポジトリがプラットフォームのどこを担当し、調査・実装時にどのファイルを直接読むべきかを示します。

# 1. コアサービスと Web サイト

- **[gizlet/gizlet](https://github.com/gizlet/gizlet)** — `gizlet.io` を動かす Cloudflare Worker。Store レジストリ、R2 ミラーとパッケージ検証、Better Auth + Neon Postgres アカウント、Fame・カード、ブログ、クラウドプロフィール、Web プレイヤー（`/play/...`）、OS／デスクトップ更新配信を担当。必読：`docs/gizlet-toml.md`、`src/schema.ts`、`src/check.ts`、`src/categories.ts`、`src/api.ts`、`README.md`。
- **[gizlet/gizlet-mirror](https://github.com/gizlet/gizlet-mirror)** — 地域ミラー（`gizlet.cc` 等）向けの nginx + Go S3 キャッシュコンテナ。URL と OS マニフェストを透過的に書き換えます。
- **稼働監視：** `gizlet.io` と `gizlet.cc` の稼働状況は `https://status.gizlet.io` で公開されています。

# 2. OS と各ランチャー

- **[gizlet/os](https://github.com/gizlet/os)** — Gizlet OS 本体：読み取り専用 Debian trixie arm64 ベース、RK3326 R36S V30 / R36MAX2 カードイメージ（`targets/sd_image/`）、Runtime 1（`runtime/`：glibc・Mesa/Panfrost・`libraylib.so.600`・Gizlet Sans）、携帯機ランチャー＆`gizlet` CLI（`launcher/`）、組み込み AI ゲートウェイ（`services/ai/`）。必読：`README.md`、`launcher/README.md`、`runtime/README.md`。
- **[gizlet/macos](https://github.com/gizlet/macos)** — macOS 14+（Apple シリコン／Intel）向け Swift/SwiftUI ランチャー。ストア、ライブラリ、プロフィール、SDL 3 入力設定、署名済み自動更新、SD カード書き込みを担当（`README.md`）。
- **[gizlet/windows](https://github.com/gizlet/windows)** — Windows 11 x64 向け C# / .NET 10 WinUI 3 ランチャー（`src/Gizlet.Core`、`src/Gizlet.Launcher`、管理者権限 Native AOT の `src/Gizlet.FlashHelper`、`README.md`）。

# 3. 共有ワークフロー・ライブラリ・スキル

- **[gizlet/skill](https://github.com/gizlet/skill)** — エージェント用スキル（`skills/gizlet-dev`、`skills/gizlet-flash`、`skills/gizlet-desktop`）、プロジェクト検証（`skills/gizlet-dev/scripts/check-project.py`）、Store CI テンプレート（`skills/gizlet-dev/assets/store-ci.yml`）、ホスト型 WebAssembly ゲームホスト（`skills/gizlet-dev/assets/hosted-game/`）。
- **[gizlet/.github](https://github.com/gizlet/.github)** — `@latest` で参照する再利用ワークフロー：`store-channels.yml`（OIDC による Dev／Stable 公開）、`version` アクション、PR triage、ゲート CI、Codex レビュー。
- **[gizlet/rayui](https://github.com/gizlet/rayui)** — ランチャーとネイティブアプリが使う宣言的 Rust + raylib コントローラー向け UI ライブラリ（`ShapeAtlas`、KMS 24-buffer、背景オーディオ）。ショーケースは `rayui.gizlet.io`。
- **[gizlet/device-input](https://github.com/gizlet/device-input)** — キーボード／ゲームパッド割り当ての唯一の定義（`spec/cases.json`）。Rust（`gizlet-device-input`＋C ABI）、Web（`/sdk/input/1.js` の `guest()` / `connectFrame`）、Flutter（`gizlet_device_input`）を提供。
- **[gizlet/flutter_gizlet](https://github.com/gizlet/flutter_gizlet)** — Flutter アプリを Gizlet OS 向け ARM64 パッケージにする CLI と `flutter-pi` DRM/KMS ランナー（pub.dev 公開）。

# 4. リファレンスとなるアプリ・ゲーム・サービス

規約を推測せず、以下の実コードを参照してください。

- **[gizlet/overeaten](https://github.com/gizlet/overeaten)** — 全チャネル対応の 3D Rust + raylib リファレンスゲーム（携帯機・macOS・Windows `.gzl`、単体 DMG/EXE、`wasm32-unknown-emscripten` Web パッケージ、GitHub Pages、ホスト `.wasm`）。
- **[gizlet/rayui-gallery](https://github.com/gizlet/rayui-gallery)** — 最小のサードパーティ `rayui` アプリ見本。
- **[gizlet/models-viewer](https://github.com/gizlet/models-viewer)** — 携帯機・macOS・Windows 向けの 3D glTF／スキニング Rust + raylib アプリ。
- **[gizlet/bud-office](https://github.com/gizlet/bud-office)** — LAN サーバー内蔵の Rust + raylib アプリ（`src/server.rs`、`rayui`）。
- **[gizlet/live](https://github.com/gizlet/live)** — Flutter + `flutter_gizlet` リファレンス（`tool/ci.sh` と `flutter-pi` 入力・動画パッチを含む）。
- **[gizlet/tailscale](https://github.com/gizlet/tailscale)** — バックグラウンドサービス（`kind = "service"`、manifest schema 2）の見本：Go デーモン＋Rust/rayui 全画面 `settings` アプリ。
- **[gizlet/browser](https://github.com/gizlet/browser)** — WPE WebKit DRM/KMS 単一ページ携帯機ブラウザ。
- **[gizlet/emulation-center](https://github.com/gizlet/emulation-center)**、**[gizlet/retroarch](https://github.com/gizlet/retroarch)**、**[gizlet/ppsspp](https://github.com/gizlet/ppsspp)**、**[gizlet/roms](https://github.com/gizlet/roms)** — エミュレーター管理、`publish = false` パッケージ、空 ROM フォルダ構成テンプレート。
- **[gizlet/supertux](https://github.com/gizlet/supertux)** — Bazel と同梱 Debian ランタイムによる C++ 移植例。
- **[gizlet/otg-device](https://github.com/gizlet/otg-device)** — MCU 基板向けオープンソース USB アクセサリファームウェア（ESP32-S3 BLE）。
- **アーカイブ済み実験（そのまま流用しないこと）：** `gizlet/tuxemon`（Python/Pygame 例）、`gizlet/tanks-of-freedom-ii`（R36S 上で Godot 4 が約 0.8–1.5 FPS にとどまる検証記録）。

## 参照元ファイル

- [gizlet/os — README.md (Related repositories)](https://github.com/gizlet/os/blob/main/README.md#related-repositories)
- [gizlet/gizlet — README.md](https://github.com/gizlet/gizlet/blob/main/README.md)
- [gizlet/skill](https://github.com/gizlet/skill)'
FROM blog_posts
WHERE slug = 'agent-repo-map' AND translation_key = '131aa8c4208b6473f34c2445d87d1682fc769cc45031bc6bdac22b7f08e23e81' AND created_by = 'system:blog-guide';
