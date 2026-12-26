# From landmarks to notes: the gesture pipeline

This is the part of Thin Air that has to be right. A camera at arm's length
gives you 21 slightly jittery points per hand, 30 times a second, with no
idea where the "table" is. The pipeline turns that into presses you can
trust, with velocity, in about one camera frame.

All of it is pure TypeScript in `src/core/`, with no DOM, so it runs the same
in the browser, in unit tests, and when the ghost hands play.

```
TrackingFrame ─▶ HandAssociator ─▶ per finger: flexion ─▶ 1€ filter ─▶ FingerTapDetector ─▶ coupling check ─▶ GestureEvent
 (21 landmarks     stable hand ids      (world landmarks,     (smooth when      (adaptive rest,          (drop dragged        press / release
  per hand)                             degrees)              still, quick      hysteresis, speed,       neighbours)          + velocity + aim
                                                              when moving)      re-arm, onset aim)
```

## 1. Which hand is which: `HandAssociator`

MediaPipe returns hands in no fixed order. If the order flips while you hold
a chord, every held note would be released and struck again. Each hand is
matched to the nearest hand of the previous frames (greedy, by palm centre,
within 0.3 of the screen); new or long-lost hands get new ids. A hand that
vanishes for one or two frames keeps its notes for 160 ms before they are
released, so a single dropped frame never cuts a note.

## 2. How bent is a finger: `fingerFlexion`

A press is defined by _bending_, not by position. Fingertip height on screen
depends on how you hold your hand, how far you are from the camera and how
it is tilted; joint angles don't. Flexion is the sum of the bend at each
joint, measured on MediaPipe's **world landmarks** (metric 3D, centred on the
hand), so it is unchanged by moving, turning or tilting the hand. The unit
test `does not change when the whole hand turns or moves` checks this to six
decimal places.

For the four fingers the first segment is measured against the wrist→knuckle
line, so bending at the knuckle counts. The thumb's base moves with the palm,
so only its two outer joints count, and thumbs are off by default because
they are the noisiest finger to track.

## 3. Smoothing: the 1€ filter

Raw angles jitter by a few degrees. A fixed low-pass filter would either leave
the jitter or lag the tap. The [1€ filter](https://gery.casiez.net/1euro/)
(Casiez et al., CHI 2012) raises its cut-off with speed: heavy smoothing while
a finger rests, almost none while it moves fast. It smooths both the bend and
the fingertip position used for aiming.

## 4. Tap detection: `FingerTapDetector`

Each finger has a small state machine (`up` / `down`) with these rules:

| Rule                                                                                                                                                 | Why                                                                                                                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Adaptive rest pose.** The resting bend follows a finger that straightens within about 0.25 s, and one that drifts more bent only over about 1.2 s. | A relaxed hand is half curled, and everyone's is different. Slowly closing your hand moves the rest pose with it instead of playing.                      |
| **Press = 28° past rest** (scaled by the sensitivity slider; ring finger and thumb need a little more).                                              | Big enough to beat tracking noise, small enough to feel like a tap.                                                                                       |
| **Minimum speed, 185°/s**, measured from where the movement began.                                                                                   | Separates a tap from a slow curl. A slow, deep curl never plays (tested).                                                                                 |
| **Velocity from speed.** 185°/s is soft, 5× that is full.                                                                                            | Tap harder, play louder: real dynamics from a camera.                                                                                                     |
| **Aim at the onset.** The key is chosen from where the fingertip was _just before the bend started_, not where it ends up.                           | The tip moves down and sideways as the finger bends; aiming at the start means you hit the key you were hovering over, which is the one that was glowing. |
| **Hysteresis.** Release when back below half the threshold, or 65% of the threshold up from the deepest point.                                       | No stutter around the threshold, and fast repeats work without fully straightening.                                                                       |
| **Re-arm.** After a release, a new press must rise 60% of the threshold above the lowest point since.                                                | Jitter while a key is held can't fake a second note (tested with ±8° wobble).                                                                             |
| **Refractory 60 ms.**                                                                                                                                | A last guard against double triggers.                                                                                                                     |

The ring around each fingertip on screen is the detector's `progress`: it
fills as the finger bends towards the threshold, so you can learn the gesture
by watching it.

## 5. Fingers that are only dragged along

Fingers share tendons: a hard tap with the middle finger pulls the ring
finger part of the way. A candidate press is dropped (and its later release
is silent) when another finger on the same hand is pressed, at least
1/0.62 ≈ 1.6× as bent, **and still moving at a comparable speed**. The speed
condition matters: in a trill or a held chord the other finger has stopped, so
nothing is suppressed. Both cases are unit-tested.

## 6. From a press to a key

The app maps the aim point to the keyboard (`keyInAir`). A camera sees left
and right far better than depth, so on the piano layout **height picks the
row**: a fingertip above the dotted line aims at the black key under it, if
there is one, and anywhere else at the white key below. Black keys are
treated as 0.9 of a white key wide in the air, wider than they are drawn,
because nothing sits beside them up there. The scale layouts avoid the
question entirely: every pad is in key.

## How it is tested

- **Unit tests** drive each stage with synthetic curves (`tests/tapDetector.test.ts`,
  `tests/gestureEngine.test.ts`).
- **The ghost-hands test** (`tests/ghostPipeline.test.ts`) plays both demo
  pieces with the kinematic hand from `src/ghost/` through the whole pipeline
  and requires every note, in order, per hand, on time: noise-free at 30 fps,
  on a portrait phone, and with 1 mm of independent jitter on every joint at
  24 fps across three random seeds.
- **End to end**, Chromium's fake camera plays a video made of MediaPipe's own
  sample photos, the real MediaPipe model tracks the hand, and the test
  waits for real notes (`e2e/app.spec.ts`, "real hands on camera play real notes").

Measured on the ghost hands (from the start of the finger's movement to the
press event, 1 mm noise): about 35 ms on average at 30 fps, about 25 ms at 60 fps.
Add the camera's own latency and the audio output latency for the total.
