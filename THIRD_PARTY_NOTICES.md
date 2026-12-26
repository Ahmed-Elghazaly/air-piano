# Third-party notices

Thin Air's own code is MIT licensed (see `LICENSE`). It ships or uses:

| Component                                                                                                                                             | Use                                                                                                  | Licence                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [MediaPipe Tasks Vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) 1.5.0 (JavaScript and WebAssembly runtime)                            | Hand tracking, bundled and served from the app's origin                                              | Apache 2.0 (its `LICENSE` and `NOTICE` files list the libraries inside the runtime) |
| [MediaPipe Hand Landmarker model](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (`hand_landmarker.task`, float16, version 1) | Downloaded at build time by `scripts/fetch-model.mjs`, checksum-pinned, served from the app's origin | Apache 2.0                                                                          |
| [Outfit](https://github.com/Outfitio/Outfit-Fonts) via `@fontsource-variable/outfit`                                                                  | Interface font                                                                                       | SIL Open Font License 1.1                                                           |

**About MediaPipe's metrics.** MediaPipe's notice says its Tasks APIs send
usage metrics (not input data) to Google. In Thin Air's production builds the
page's Content-Security-Policy blocks all requests to other origins, so these
are not sent. See `docs/ARCHITECTURE.md`, "Privacy, enforced".

**Test data.** The optional end-to-end camera test builds a video from two of
MediaPipe's public sample photos (`victory.jpg`, `pointing_up.jpg`), downloaded
by `scripts/make-hand-video.sh` when the test is run. They are not included
in the repository or the app.

**Music.** The demo pieces are Beethoven's _Ode to Joy_ (1824) and the
_Minuet in G_ attributed to Christian Petzold (c. 1725), both in the public
domain, arranged here in simplified form.

Development tools (Vite, TypeScript, Vitest, Playwright, ESLint, Prettier) are
not shipped in the built app.
