# Sound without samples

Thin Air ships no recordings. Each note is synthesised once, from a small
physical model, into a buffer (`src/audio/instruments.ts`); playback then
only adds your touch. All synthesis functions are pure and deterministic, so
they are unit-tested, run in a Web Worker, and render a take to WAV exactly
as it sounded live.

## Grand piano

- **Inharmonic partials.** A stiff steel string's overtones are stretched:
  partial _n_ sounds at _n·f₀·√(1 + B·n²)_ (Fletcher). _B_ grows towards the
  treble. A test checks that the rendered 6th partial is at the stretched
  frequency, not at 6·f₀.
- **Hammer position.** The hammer strikes about ⅛ of the way along the string,
  which weakens partials near multiples of 8: amplitude ∝ |sin(nπ/7.6)| / n.
- **Two-stage decay.** Real piano notes fall quickly at first ("prompt sound")
  then ring on ("aftersound"); each partial is a sum of two exponentials, and
  higher partials die faster. Bass notes ring for up to 8 s.
- **Detuned unisons.** Most notes have two strings a fraction of a cent
  apart; their slow beating is what makes a held piano note feel alive.
- **Hammer thump.** A few milliseconds of filtered noise, DC-blocked.
- **Efficiency.** Partials use a recursive oscillator
  (_y[n] = 2cos ω·y[n−1] − y[n−2]_): one multiply-add per sample instead of a
  `Math.sin`, and each partial stops once it is 80 dB down. A note renders in
  about 40 ms on a laptop, in a worker, before you play it.

## Electric piano

Two-operator FM, the classic tine piano: a sine whose phase is pushed by
another sine at the same frequency, with the push (modulation index) fading
over a third of a second, plus a short metallic "tine" partial at 14·f₀.

## Glass celesta

The vibration modes of a free–free metal bar (ratios 1 : 2.756 : 5.404 : 8.933),
each doubled with a slightly detuned twin for shimmer.

## Touch, damper and room

At playback (`src/audio/graph.ts`), each note is

```
buffer → low-pass (cut-off rises with velocity) → gain (velocity^1.5) → pan (low left, high right)
```

so harder taps are both louder and brighter, as on a real piano. Letting go
drops the damper: an exponential fade whose time depends on the instrument
and register. The sustain pedal (Space, or the Sustain button) keeps released
notes ringing. Striking a key again restarts its string, and a 40-voice limit
steals the oldest released voice first.

The room is a synthetic impulse response (`src/audio/reverb.ts`): a 14 ms
pre-delay, nine early reflections, then a stereo noise tail that decays by
60 dB over about 2.2 s and darkens as it fades, normalised to unit energy so
the reverb slider means the same at every setting. A limiter keeps chords
from clipping.

## Export

- **MIDI**: a format-0 Standard MIDI File written by `src/core/midiFile.ts`,
  with the instrument's General MIDI program and real velocities. Opens in
  any DAW or notation app.
- **WAV**: the take is rendered faster than real time with an
  `OfflineAudioContext` through the same graph as live play, then encoded as
  16-bit stereo PCM by `src/core/wav.ts`.
