# Thin Air

**A piano you play in thin air.** Your camera follows both hands, right in the browser. Hover over a key, tap a finger down like you're tapping a table, and hear the note. Hold it to hold the note; tap harder to play louder.

![Ghost hands playing Minuet in G: light ribbons rise from the keys as notes are struck](docs/images/hero.jpg)

**[Try the demo page](https://claude.ai/artifact/D2rnagjcggkh9UVedmr6wc)** (that page runs in a sandboxed frame that blocks cameras, so it opens on the ghost-hands demo, keyboard and touch; run it locally for the camera, see [Quick start](#quick-start)).

No server, no uploads, no samples. Hand tracking runs on your device with MediaPipe; every sound is synthesised from a small physical model; the page's security policy stops it talking to anything but its own origin.

|                                                             |                                                                          |                                                             |
| ----------------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| ![The start screen on a phone](docs/images/phone-intro.jpg) | ![Ghost hands playing Ode to Joy on a phone](docs/images/phone-demo.jpg) | ![Real hand tracking from a camera](docs/images/camera.jpg) |

---

## Contents

- [What you can do](#what-you-can-do)
- [Quick start](#quick-start)
- [How to play](#how-to-play)
- [How it works, in one minute](#how-it-works-in-one-minute)
- [The interesting problems](#the-interesting-problems)
- [Tech stack and why](#tech-stack-and-why)
- [Project layout](#project-layout)
- [Scripts](#scripts)
- [Testing](#testing)
- [Browser support and graceful failure](#browser-support-and-graceful-failure)
- [Privacy](#privacy)
- [Accessibility](#accessibility)
- [Limitations and ideas](#limitations-and-ideas)
- [Licence](#licence)

Deep dives in [`docs/`](docs): [Gesture pipeline](docs/GESTURES.md) · [Sound without samples](docs/SOUND.md) · [Architecture](docs/ARCHITECTURE.md)

---

## What you can do

- **Play with ten fingers, no touching.** Both hands are tracked; each finger plays the key it is aiming at, with velocity from how fast it moved. Chords, repeated notes and holds all work.
- **See where you'll land.** A ring on each fingertip glows in the key's colour and fills as you bend; a beam joins it to its key.
- **Piano or scale pads.** A real keyboard (black keys: raise your hand above the dotted line), or wide pads for one scale (major, minor, pentatonic, minor pentatonic, blues) in any key, so every note is in key.
- **Three sample-free instruments:** a grand piano with inharmonic strings and hammer thump, an FM electric piano, and a glass celesta. Sustain pedal, reverb.
- **Record a take**, play it back, and save it as a **MIDI file** (opens in any DAW) or a **WAV** rendered offline through the same audio graph.
- **Watch the ghost hands.** Two simulated hands play _Ode to Joy_ and _Minuet in G_ through the very same gesture detector your hands use, so the demo is a live test of the pipeline, not a recording.
- **Also plays without a camera:** computer keyboard (`A W S E D F T G…`) and multi-touch.
- **Diagnostics** (`` ` `` key): tracking frame rate, inference time, GPU/CPU path, video size, audio latency, voices.

## Quick start

Requirements: Node.js 20.19 or newer (22 recommended, see `.nvmrc`).

```bash
npm install
npm run dev
```

Open the address Vite prints (usually <http://localhost:5173>). The first run downloads MediaPipe's hand model (7.8 MB) into `public/models/` and checks its SHA-256.

**The camera needs a secure page.** Browsers only share the camera with `https://` pages and `localhost`, so the dev server works as is. To try it on your phone, serve it over https (for example `npx vite --host` behind a tunnel, or deploy `dist/` to any static host such as GitHub Pages or Netlify). Embedded inside another site, the camera works only if the embedding page allows it (`<iframe allow="camera">`); otherwise Thin Air says so and offers the demo.

To build and preview the production site:

```bash
npm run build
npm run preview
```

## How to play

1. **Raise both hands**, palms towards the camera, fingers up, about an arm's length away, in good light.
2. **Aim** by moving a hand left and right. Each fingertip's ring takes the colour of the key below it.
3. **Tap** a finger forward and down, quickly, like tapping a table. The ring fills as you bend; a full ring plays. Faster is louder.
4. **Hold** the finger bent to hold the note; straighten it to let go.
5. **Black keys:** on the piano layout, raise your hand above the dotted line. Or pick a scale and forget about them.

| Key                         | Does                                                          |
| --------------------------- | ------------------------------------------------------------- |
| `A`–`;` and `W E T Y U O P` | Play like a piano (on pads: the home row, then the row above) |
| `Space` (hold)              | Sustain pedal                                                 |
| `Z` `X` or `←` `→`          | Octave down / up                                              |
| `R`                         | Start or stop recording (piano layout)                        |
| `?` · `` ` `` · `Esc`       | Help · diagnostics · close                                    |

## How it works, in one minute

```
camera ─▶ MediaPipe Hand Landmarker (WebAssembly + WebGL, on device)
              │ 21 landmarks per hand, image + metric 3D
              ▼
        HandAssociator ── stable id per hand
              ▼
        finger flexion (joint angles on 3D landmarks: position- and rotation-invariant)
              ▼
        1€ filter ── smooth when still, instant when moving
              ▼
        FingerTapDetector ── adaptive rest pose · threshold + speed · hysteresis · re-arm · onset aim
              ▼
        coupled-finger check ── ignore the ring finger the middle finger dragged along
              ▼
        press(velocity, aim) ─▶ keyInAir ─▶ noteOn ─▶ Web Audio · light ribbons · recorder
```

## The interesting problems

**Detecting a tap with no table.** Fingertip height on screen changes with distance, tilt and posture, so Thin Air ignores it. It measures how _bent_ each finger is from MediaPipe's metric 3D landmarks (unchanged by moving or turning the hand; tested to six decimals), then looks for a bend that is both big enough (28° past that finger's own resting pose) and fast enough (185°/s). The resting pose adapts, quickly when a finger straightens and slowly when it drifts bent, so a relaxed, half-curled hand plays fine and slowly closing your hand never plays. Details: [docs/GESTURES.md](docs/GESTURES.md).

**Hitting the key you meant.** A finger's tip slides as it bends, so the key is chosen from where the tip was _just before the movement started_: exactly the key that was glowing.

**Fingers aren't independent.** Tendons link them; a hard middle-finger tap drags the ring finger along. A press is dropped when a neighbour is clearly more bent _and still moving_, which keeps chords and trills working.

**Black keys without depth.** A webcam sees left and right well and depth poorly, so height chooses the row: above the dotted line you're on the black keys, which are wider targets in the air than they look.

**Proving it works without a person.** `src/ghost/` is a kinematic hand that outputs the same 21 landmarks as MediaPipe, plus a planner that decides which finger plays each note and when to move the hand. It plays both demo pieces through the real pipeline, and the test suite requires every note, in order, per hand, within a frame of the score, including on a portrait phone and with 1 mm of jitter on every joint. The end-to-end tests then feed real hand photos through Chromium's fake camera into the real MediaPipe model and wait for notes.

**A piano with no samples.** Inharmonic, stretched partials (Fletcher's _B_), a hammer-position spectrum, two-stage decay, detuned unison strings and a hammer thump, rendered with recursive oscillators in a Web Worker before you play. Details: [docs/SOUND.md](docs/SOUND.md).

**"Nothing leaves your device", enforced.** MediaPipe Tasks 1.5 posts usage metrics to Google once a minute. Production builds ship a Content-Security-Policy with `connect-src 'self'`, so the browser refuses that and every other outside request, and an end-to-end test checks no request leaves the page. See [Privacy](#privacy).

## Tech stack and why

| Choice                                                         | Why                                                                                                                                                                         |
| -------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **TypeScript (strict)**, no framework                          | A canvas app with a handful of controls; a framework would add weight and no clarity. `noUncheckedIndexedAccess` catches the landmark-index bugs this kind of code invites. |
| **MediaPipe Hand Landmarker** (Tasks Vision 1.5)               | Accurate 21-point hands with metric world coordinates, two hands, GPU and CPU paths, runs fully on device. Loaded only when the camera starts.                              |
| **Canvas 2D**                                                  | Runs on every phone. Glows use additive blending instead of `shadowBlur`, which is slow on mobile GPUs.                                                                     |
| **Web Audio + a Web Worker**                                   | Notes are pre-rendered off the main thread; a press only starts a buffer, so latency is the hardware's. `OfflineAudioContext` renders WAVs through the same graph.          |
| **Vite 8**                                                     | Fast dev server; a tiny plugin serves MediaPipe's WebAssembly from the app's own origin and copies it into builds; another adds the CSP.                                    |
| **Vitest 5 + Playwright**                                      | Pure logic is unit-tested with coverage thresholds; the browser parts are tested in Chromium with a fake camera.                                                            |
| **ESLint (typescript-eslint strict, type-checked) + Prettier** | One style, and the type-aware rules catch floating promises and unnecessary conditions.                                                                                     |

## Project layout

```
src/
  core/        pure logic: hand geometry, 1€ filter, tap detector, gesture engine, hand ids,
               keyboard layouts, music theory, settings, shortcuts, viewport, recorder, MIDI, WAV
  ghost/       kinematic hand model, performance planner, demo scores
  audio/       note synthesis + reverb (pure), render worker, Web Audio graph, live + offline engines
  tracking/    camera + MediaPipe, result conversion, capability checks
  render/      effects simulation, stage geometry, palette, canvas renderer
  app/         the controller, DOM wiring, take replay, file names
tests/         unit tests (Vitest)
e2e/           browser tests (Playwright)
scripts/       model download with checksum, fake-camera video builder
docs/          deep dives and screenshots
```

## Scripts

| Script                              | Does                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `npm run dev`                       | Dev server (downloads the model first if needed)                                 |
| `npm run build` / `npm run preview` | Production build in `dist/` / serve it                                           |
| `npm run build:artifact`            | Relative-path, unminified build in `dist-artifact/` for hosting under a sub-path |
| `npm run check`                     | Types, lint, formatting, unit tests with coverage thresholds (what CI runs)      |
| `npm test` · `npm run coverage`     | Unit tests · with coverage                                                       |
| `npm run test:e2e`                  | Builds, serves and runs the Playwright tests                                     |
| `npm run fetch:model`               | Downloads and verifies the hand model                                            |

## Testing

**88 unit tests** in 12 files (Vitest), covering 99% of lines in the logic they target, with thresholds enforced in CI. Highlights:

- The ghost hands play both pieces through the full pipeline note-perfect: at 30 fps, on a portrait phone, and with 1 mm joint jitter at 24 fps over three seeds.
- Tap detection: slow curls never play, small twitches never play, relaxed half-bent hands still work, fast repeats work, a held key with ±8° wobble plays once, faster taps are louder.
- Finger flexion is unchanged when the whole hand moves and turns; coupled fingers are suppressed but chords aren't.
- Synthesis: every instrument is finite, normalised, decays to exact silence and sounds at its fundamental; piano partials sit at their stretched frequencies (checked with a Goertzel filter).
- The MIDI writer matches the spec's variable-length examples and orders note-offs before note-ons at the same tick; WAV headers and clipping; settings validation of untrusted storage.

**9 end-to-end tests** in Chromium (Playwright): clean start with the attract loop, the demo playing notes, keyboard and touch play, a recorded take downloading as valid MIDI and WAV, settings persisting, **the camera and real MediaPipe model starting with no request leaving the page**, a cross-origin embed without camera permission showing the right message, a phone layout, and **real hand photos on a fake camera producing real notes**.

```bash
npm run check
npm run test:e2e                                   # uses Playwright's Chromium
scripts/make-hand-video.sh /tmp/hands.y4m          # optional: needs curl + ffmpeg
HAND_VIDEO=/tmp/hands.y4m npm run test:e2e         # adds the real-hands test
CHROMIUM_PATH=/path/to/chrome npm run test:e2e     # use an installed browser
```

## Browser support and graceful failure

Built and tested in Chromium (desktop and phone-sized). It uses standard APIs that current Chrome, Edge, Safari and Firefox support (`getUserMedia`, WebAssembly, Web Audio, Web Workers); `requestVideoFrameCallback` is used where available, with a `requestAnimationFrame` fallback.

| If…                                                                                    | Then                                                                                                             |
| -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| there's no camera, permission is declined, the camera is busy, or the page isn't https | a specific explanation, and the demo and keys still work                                                         |
| the page is embedded without camera permission                                         | "The camera is blocked here", detected through the Permissions Policy, with the advice to open it in its own tab |
| WebGL is missing or software-only                                                      | MediaPipe's CPU path is used (several times faster than software GL)                                             |
| workers or downloads are blocked                                                       | notes render on first use / a message explains the download                                                      |
| a hand disappears for a frame                                                          | held notes survive for 160 ms                                                                                    |

## Privacy

- Video is processed on your device and never uploaded, stored or recorded. Only the notes you play are recorded, and only when you press Record.
- MediaPipe's runtime and model are served from the app's own origin: no CDN.
- Production builds set `Content-Security-Policy: connect-src 'self'` (and friends), so the browser refuses every request to another origin. This blocks the usage metrics that MediaPipe Tasks 1.5 otherwise sends to Google (task type and timings, not images). The e2e suite checks that no request leaves the page while the camera runs and when it stops.
- Settings are kept in `localStorage`; nothing else is stored.

## Accessibility

- Fully playable without a camera, by keyboard or touch; every control is a real button or select with a label.
- Visible focus rings; Space stays the sustain pedal unless a button was focused from the keyboard.
- Status hints are an ARIA live region; camera problems are announced as alerts.
- `prefers-reduced-motion` turns off sparks and UI animation.

## Limitations and ideas

- **Tuned on synthetic hands and sample photos.** The thresholds come from the kinematic hand, MediaPipe's sample photos, and the published behaviour of the model; they have not yet been tuned on many real people. The sensitivity slider is there for that, and the diagnostics panel shows what the tracker sees.
- **Latency adds up:** camera exposure and transport (often 30–60 ms), inference (~10–20 ms on a laptop GPU), about one frame in the detector, then audio output latency. Fine for melodies; fast passages feel it.
- **Depth is ignored on purpose.** A webcam's depth estimate is too noisy to press "into" a key; bending is far more reliable. A depth camera would allow a true surface.
- Ideas: a per-player calibration screen that learns each finger's rest and tap; MIDI output to hardware with Web MIDI; a learn-a-song mode that lights the next key; recording the ghost-hand video for sharing.

## Licence

MIT, see [LICENSE](LICENSE). Third-party components and their licences are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
