# Architecture

Thin Air is a single-page TypeScript app with no framework and no server.
It is split so that everything with logic in it is pure and tested, and the
browser-only glue is thin.

```
                 ┌──────────────── input sources ────────────────┐
 camera ─▶ HandTracker (MediaPipe, on device) ─┐                 │
 ghost hands ─▶ GhostPerformer (kinematic hand) ┴─▶ TrackingFrame ─▶ GestureEngine ─▶ press / release
 computer keyboard ─▶ shortcuts.ts ─────────────────────────────────────────────────────┐
 pointer / touch ─▶ keyAtPointer ───────────────────────────────────────────────────────┤
 take replay ─▶ Replayer ───────────────────────────────────────────────────────────────┤
                                                                                         ▼
                                                                         App.noteOn / noteOff (one place)
                                                                         ├─▶ AudioEngine (Web Audio)
                                                                         ├─▶ Effects (ribbons, sparks)
                                                                         ├─▶ lit keys
                                                                         └─▶ Recorder ─▶ MIDI / WAV
                                                         Stage (Canvas 2D) draws everything, every animation frame
```

Every way of playing ends in the same two methods, so sound, visuals and
recording can't disagree, and the demo exercises exactly the code your hands
do. A note is owned by whoever started it (`hand2:middle`, `key:KeyA`,
`pointer:7`, `replay:60`), so releasing a finger never ends a note held by
another finger, key or touch.

## Folders

| Folder          | What                                                                                                                                                                                               | DOM?                                      |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `src/core/`     | Hand geometry, 1€ filter, tap detector, gesture engine, hand ids, keyboard layouts, music theory, settings, shortcuts, viewport maths, recorder, MIDI and WAV writers, camera error classification | No                                        |
| `src/ghost/`    | The kinematic hand model, the performance planner and the two demo scores                                                                                                                          | No                                        |
| `src/audio/`    | Note synthesis and reverb (pure), the render worker, the Web Audio graph, the live engine and the offline renderer                                                                                 | `instruments.ts` and `reverb.ts` are pure |
| `src/tracking/` | Camera + MediaPipe wrapper, result conversion, capability checks                                                                                                                                   | `convert.ts` is pure                      |
| `src/render/`   | Effects simulation and geometry (pure), the canvas renderer                                                                                                                                        | `Stage.ts` only                           |
| `src/app/`      | The controller, DOM lookups, take replay, file names                                                                                                                                               | `App.ts`, `ui.ts`                         |

## Coordinate spaces

There are three, and each conversion lives in one function:

1. **Video space**: MediaPipe's 0..1 across the raw camera frame.
   `toObservations` mirrors x, because players expect a mirror.
2. **Display space**: 0..1 across the mirrored frame. The video is drawn
   "cover"-cropped, so `coverTransform` + `videoToStage` map it to…
3. **Stage space**: 0..1 across the canvas. Hit-testing, the ghost hands and
   all drawing use this. `stageGeometry` says where the keyboard and the
   sharps line are in it; the ghost hands are generated directly in it.

## Timing

- The tracker runs on `requestVideoFrameCallback`: one inference per new
  camera frame, no repeats, no gaps. Gestures are processed inside that
  callback, not on the next animation frame, which saves up to 16 ms.
- Drawing runs on `requestAnimationFrame` and only reads state.
- Ghost hands are fed to the detector at a camera-like 30 fps.
- Notes are rendered in a Web Worker ahead of time (`AudioEngine.warm`), so a
  key press only starts an `AudioBufferSourceNode`.

## Loading

The first screen needs about 64 kB of JavaScript (23 kB gzipped). MediaPipe's
JavaScript (166 kB), its WebAssembly runtime (13.8 MB, 3.9 MB gzipped) and
the hand model (7.8 MB) load only when you start the camera. All of them are
served from the app's own origin: no CDN, works offline after the first visit,
and works in sandboxes that block outside requests. The model's SHA-256 is
pinned in `scripts/fetch-model.mjs`.

## Privacy, enforced

Camera frames go from a `<video>` element straight into WebAssembly/WebGL and
are never sent anywhere. That is not just a promise: production builds carry a
Content-Security-Policy with `connect-src 'self'`, so the browser refuses any
request to another origin. This matters because MediaPipe Tasks 1.5 tries to
POST usage metrics (task type, timings; not images) to a Google endpoint once
a minute and when closed. The CSP blocks it, and the end-to-end test "the
camera and hand-tracking model start, and nothing leaves the device" checks
that no request leaves the page.

## Failure modes

| Situation                                     | What happens                                                                                               |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| No camera, declined, busy, insecure page      | A specific message (`CAMERA_MESSAGES`) and the demo and keys still work                                    |
| Embedded in a frame without camera permission | Detected via the Permissions Policy, explained as "blocked here", with a pointer to open it in its own tab |
| No GPU, or software WebGL                     | MediaPipe's CPU (WebAssembly) path is used; it is several times faster than software GL                    |
| Workers blocked                               | Notes render on the main thread the first time they are played                                             |
| Downloads blocked                             | A message instead of a silent failure                                                                      |
| A hand drops out for a frame                  | Its notes are held for 160 ms before release                                                               |
| Tab hidden                                    | All notes stop                                                                                             |
