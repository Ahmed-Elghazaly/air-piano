import { AudioEngine } from '../audio/AudioEngine';
import { renderTake } from '../audio/offlineRender';
import { CAMERA_MESSAGES, classifyCameraError, type CameraProblem } from '../core/cameraErrors';
import { GestureEngine, type GestureEvent, type GestureResult } from '../core/gestureEngine';
import type { TrackingFrame } from '../core/hand';
import { INSTRUMENTS, isInstrumentName } from '../core/instrumentInfo';
import {
  autoWhiteCount,
  findKey,
  keyAtPointer,
  keyInAir,
  padLayout,
  pianoLayout,
  type KeyboardLayout,
} from '../core/keyboard';
import { writeMidiFile } from '../core/midiFile';
import { noteName, octaveOf, pitchClassName, pitchHue, SCALES, scaleNotes } from '../core/music';
import { Recorder, type Take } from '../core/recorder';
import {
  HIGHEST_C,
  LOWEST_C,
  loadSettings,
  parseSettings,
  saveSettings,
  type LayoutChoice,
  type Settings,
} from '../core/settings';
import { commandForCode, noteForCode, type Command } from '../core/shortcuts';
import { coverTransform, videoToStage } from '../core/viewport';
import { encodeWav } from '../core/wav';
import { GhostPerformer, type StageInfo } from '../ghost/performer';
import { SCORES } from '../ghost/scores';
import { Effects } from '../render/effects';
import { airRect, keyRect, toKeyboardU } from '../render/layoutGeometry';
import { Stage, type CursorView } from '../render/Stage';
import { cameraContext, prefersReducedMotion, softwareWebGl } from '../tracking/capabilities';
import { HandTracker, TrackerError } from '../tracking/HandTracker';
import { formatClock, takeFileName } from './files';
import { Replayer } from './replayer';
import { fillSelect, saveFile, getElements, keyBelongsToControl, toast, type Elements } from './ui';

type Mode = 'intro' | 'free' | 'camera' | 'demo';

/** Ghost hands are fed to the detector at a camera-like 30 frames per second. */
const GHOST_FRAME_MS = 1000 / 30;
const LOOP_PAUSE_S = 1.8;

/**
 * Wires everything together: input sources (camera, ghost hands, computer
 * keyboard, pointer, take replay) all end in noteOn/noteOff, which drive the
 * sound, the lit keys, the light ribbons and the recorder in one place.
 */
export class App {
  private readonly el: Elements = getElements();
  private settings: Settings = loadSettings(safeStorage());
  private readonly effects = new Effects(prefersReducedMotion());
  private readonly stage = new Stage(this.el.canvas, this.effects);
  private audio: AudioEngine | null = null;
  private layout: KeyboardLayout = pianoLayout(48, 15);
  private mode: Mode = 'intro';

  private engine = new GestureEngine((p) => p);
  private result: GestureResult = { events: [], cursors: [], hands: [] };
  private tracker: HandTracker | null = null;
  private cameraBusy = false;

  private ghost: GhostPerformer | null = null;
  private ghostScore = 0;
  private ghostStart = 0;
  private ghostLastFrame = 0;
  private ghostAudible = false;

  /** owner (finger, key, pointer…) → the MIDI note it holds */
  private readonly held = new Map<string, number>();
  private readonly lit = new Map<number, { since: number; velocity: number; count: number }>();
  private readonly recorder = new Recorder();
  private take: Take | null = null;
  private replayer: Replayer | null = null;
  private notesPlayed = 0;
  private sustainKey = false;
  private sustainLatch = false;

  private handsSeenAt = 0;
  private handsLostAt = 0;
  private firstPressAt = 0;
  private blackHintShown = false;
  private showDiag = false;
  private lastDiag = 0;

  start(): void {
    this.buildControls();
    this.bindEvents();
    this.resize();
    new ResizeObserver(() => {
      this.resize();
    }).observe(this.el.app);
    const params = new URLSearchParams(location.search);
    // Some hosts (such as an embedded preview) don't allow the camera at all:
    // say so up front and lead with the demo instead of letting the button fail.
    if (cameraContext().policyAllows === false) this.explainNoCamera();
    // The start screen plays the demo silently behind the card.
    this.startGhost(0, false);
    if (params.has('demo')) this.enterDemo(false);
    else if (params.has('keys')) this.enterFree();
    requestAnimationFrame((t) => {
      this.loop(t);
    });
  }

  // ───────────────────────────── notes ─────────────────────────────

  private noteOn(owner: string, midi: number, velocity: number, silent = false): void {
    const now = performance.now();
    this.noteOff(owner);
    this.held.set(owner, midi);
    const prev = this.lit.get(midi);
    this.lit.set(midi, { since: now, velocity, count: (prev?.count ?? 0) + 1 });
    const key = findKey(this.layout, midi);
    if (key) {
      const r = keyRect(this.stage.geometry, key);
      this.effects.strike(owner, midi, pitchHue(midi), velocity, r.x0, r.x1, this.stage.geometry.top, now);
    }
    if (silent) return;
    this.audio?.noteOn(owner, midi, velocity);
    this.recorder.noteOn(midi, velocity, now);
    this.notesPlayed++;
    this.el.app.dataset.notes = String(this.notesPlayed);
    if (key?.black) this.blackHintShown = true;
  }

  private noteOff(owner: string): void {
    const midi = this.held.get(owner);
    if (midi === undefined) return;
    const now = performance.now();
    this.held.delete(owner);
    this.audio?.noteOff(owner);
    this.effects.release(owner, now);
    const l = this.lit.get(midi);
    if (l && --l.count <= 0) this.lit.delete(midi);
    if (![...this.held.values()].includes(midi)) this.recorder.noteOff(midi, now);
  }

  private releaseAllNotes(): void {
    for (const owner of [...this.held.keys()]) this.noteOff(owner);
    this.lit.clear();
    this.effects.releaseAll(performance.now());
  }

  private handleGestures(events: readonly GestureEvent[], silent: boolean): void {
    const g = this.stage.geometry;
    for (const e of events) {
      const owner = `hand${e.handId}:${e.finger}`;
      if (e.kind === 'release') {
        this.noteOff(owner);
        continue;
      }
      const key = keyInAir(this.layout, toKeyboardU(g, e.x), e.y < g.splitY);
      if (!key) continue;
      if (!this.firstPressAt) this.firstPressAt = performance.now();
      this.noteOn(owner, key.midi, e.velocity, silent);
      if (!silent) this.el.app.dataset.lastNote = `${key.label} ${e.finger}`;
    }
  }

  // ─────────────────────────── frame loop ───────────────────────────

  private loop(now: number): void {
    if (this.ghost && now - this.ghostLastFrame >= GHOST_FRAME_MS) {
      this.ghostLastFrame = now;
      const cycle = this.ghost.score.length + LOOP_PAUSE_S;
      const t = ((now - this.ghostStart) / 1000) % cycle;
      if (t < GHOST_FRAME_MS / 1000 && now - this.ghostStart > 1000) this.releaseAllNotes();
      this.processFrame(this.ghost.frameAt(t, now), !this.ghostAudible);
    }
    if (this.replayer) {
      const { events, done } = this.replayer.due(now);
      for (const e of events) {
        if (e.on) this.noteOn(`replay:${e.midi}`, e.midi, e.velocity);
        else this.noteOff(`replay:${e.midi}`);
      }
      if (done) this.stopReplay();
    }
    this.updateHints(now);
    this.stage.draw({
      now,
      layout: this.layout,
      lit: this.lit,
      hands: this.result.hands,
      cursors: this.cursorViews(),
      video: this.tracker?.video ?? null,
      showCamera: this.settings.showCamera,
      showSkeleton: this.settings.showSkeleton,
      showLabels: this.settings.showLabels,
      ghost: this.ghost !== null,
      dimmed: this.mode === 'intro',
    });
    if (this.showDiag && now - this.lastDiag > 250) this.updateDiagnostics(now);
    requestAnimationFrame((t) => {
      this.loop(t);
    });
  }

  private processFrame(frame: TrackingFrame, silent: boolean): void {
    this.result = this.engine.update(frame);
    this.handleGestures(this.result.events, silent);
    const n = this.result.hands.length;
    this.el.app.dataset.hands = String(n);
    const now = performance.now();
    if (n > 0 && !this.handsSeenAt) this.handsSeenAt = now;
    if (n === 0) {
      if (!this.handsLostAt) this.handsLostAt = now;
      if (now - this.handsLostAt > 1500) this.handsSeenAt = 0;
    } else this.handsLostAt = 0;
  }

  private cursorViews(): CursorView[] {
    const g = this.stage.geometry;
    return this.result.cursors.map((c) => {
      const held = c.down ? this.held.get(`hand${c.handId}:${c.finger}`) : undefined;
      const midi = held ?? (c.down ? null : (keyInAir(this.layout, toKeyboardU(g, c.x), c.y < g.splitY)?.midi ?? null));
      return { ...c, midi };
    });
  }

  // ───────────────────────────── modes ─────────────────────────────

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.el.app.dataset.mode = mode;
    this.el.intro.hidden = mode !== 'intro';
    this.el.demoBar.hidden = mode !== 'demo';
    this.el.cameraBtn.textContent = mode === 'camera' ? 'Stop camera' : 'Start camera';
    this.el.cameraBtn.classList.toggle('primary', mode !== 'camera');
    this.el.demoBtn.setAttribute('aria-pressed', String(mode === 'demo'));
    this.el.hint.textContent = '';
    this.hintUntil = 0;
  }

  private enterFree(): void {
    this.stopGhost();
    this.stopCamera();
    this.setMode('free');
    this.rebuildLayout();
  }

  private enterDemo(withSound: boolean): void {
    this.stopCamera();
    this.setMode('demo');
    if (withSound) void this.ensureAudio();
    this.startGhost(this.ghostScore, true);
    if (!withSound) this.flashHint('Tap anywhere to hear the ghost hands play.');
  }

  private startGhost(index: number, audible: boolean): void {
    this.releaseAllNotes();
    this.ghostScore = (index + SCORES.length) % SCORES.length;
    const score = SCORES[this.ghostScore]!;
    this.layout = pianoLayout(score.lowMidi, score.whiteCount);
    this.updateKeyboardControls();
    this.engine = new GestureEngine((p) => p, { sensitivity: 0.5, useThumbs: false });
    this.ghost = new GhostPerformer(score, this.stageInfo());
    this.ghostStart = performance.now();
    this.ghostAudible = audible;
    this.el.demoTitle.textContent = score.title;
    this.el.demoComposer.textContent = `by ${score.composer}`;
    this.audio?.warm(this.layout.keys.map((k) => k.midi));
  }

  private stopGhost(): void {
    if (!this.ghost) return;
    this.ghost = null;
    this.releaseAllNotes();
    this.result = { events: [], cursors: [], hands: [] };
  }

  private stageInfo(): StageInfo {
    const g = this.stage.geometry;
    const layout = this.layout;
    return {
      aspect: g.aspect,
      splitY: g.splitY,
      keyWidth: g.width / layout.whiteCount,
      target: (midi) => {
        const key = findKey(layout, midi);
        if (!key) return null;
        const r = airRect(g, layout, key);
        return { x: (r.x0 + r.x1) / 2, halfWidth: (r.x1 - r.x0) / 2, sharpZone: key.black };
      },
    };
  }

  private async startCamera(): Promise<void> {
    if (this.cameraBusy || this.tracker) return;
    this.cameraBusy = true;
    void this.ensureAudio();
    this.el.app.dataset.camera = 'loading';
    this.el.camError.hidden = true;
    this.el.cameraBtn.disabled = true;
    this.el.introCamera.disabled = true;
    this.flashHint('Starting the camera…', 60_000);
    try {
      const tracker = await HandTracker.start({
        assetBase: import.meta.env.BASE_URL,
        onFrame: (f) => {
          if (this.mode === 'camera') this.processFrame(f, false);
        },
        onStatus: (m) => {
          this.flashHint(m, 60_000);
        },
        preferCpu: softwareWebGl() || new URLSearchParams(location.search).get('delegate') === 'cpu',
      });
      this.stopGhost();
      this.tracker = tracker;
      this.engine = new GestureEngine((p) => this.videoMapper(p), {
        sensitivity: this.settings.sensitivity,
        useThumbs: this.settings.useThumbs,
      });
      this.handsSeenAt = 0;
      this.firstPressAt = 0;
      this.setMode('camera');
      this.rebuildLayout();
      this.el.app.dataset.camera = 'on';
    } catch (err) {
      const problem: CameraProblem =
        err instanceof TrackerError ? 'tracker-failed' : classifyCameraError(err, cameraContext());
      this.el.app.dataset.camera = `error:${problem}`;
      console.warn('Camera could not start:', problem, err);
      this.showCameraProblem(problem);
    } finally {
      this.cameraBusy = false;
      this.el.cameraBtn.disabled = false;
      this.el.introCamera.disabled = false;
    }
  }

  private explainNoCamera(): void {
    const msg = CAMERA_MESSAGES['blocked-by-page'];
    this.el.camErrorTitle.textContent = msg.title;
    this.el.camErrorBody.textContent = `${msg.body} The demo, keyboard and touch play all work here.`;
    this.el.camError.hidden = false;
    this.el.app.dataset.camera = 'error:blocked-by-page';
    this.el.introCamera.classList.remove('primary');
    this.el.introDemo.classList.add('primary');
    this.el.introDemo.parentElement?.prepend(this.el.introDemo);
  }

  private showCameraProblem(problem: CameraProblem): void {
    const msg = CAMERA_MESSAGES[problem];
    this.el.hint.textContent = '';
    this.hintUntil = 0;
    if (this.mode === 'intro') {
      this.el.camErrorTitle.textContent = msg.title;
      this.el.camErrorBody.textContent = msg.body;
      this.el.camError.hidden = false;
      this.el.introDemo.focus();
    } else {
      toast(this.el.toast, `${msg.title}. ${msg.body}`, 7000);
    }
  }

  private stopCamera(): void {
    if (!this.tracker) return;
    this.tracker.stop();
    this.tracker = null;
    this.handleGestures(this.engine.releaseAll(performance.now()), false);
    this.result = { events: [], cursors: [], hands: [] };
    this.el.app.dataset.camera = 'off';
    this.el.app.dataset.hands = '0';
  }

  /** Display-space landmark → stage space, through the same cover crop the video is drawn with. */
  private videoMapper(p: { x: number; y: number }): { x: number; y: number } {
    const v = this.tracker?.video;
    const { width, height } = this.stage.size;
    if (!v || !v.videoWidth) return p;
    return videoToStage(p, coverTransform(v.videoWidth, v.videoHeight, width, height), width, height);
  }

  private async ensureAudio(): Promise<void> {
    if (!this.audio) {
      this.audio = AudioEngine.create(this.settings.instrument, this.settings.reverb);
      if (!this.audio) {
        toast(this.el.toast, 'This browser has no Web Audio, so Thin Air can only show the notes.');
        return;
      }
      this.audio.warm(this.layout.keys.map((k) => k.midi));
    }
    try {
      await this.audio.resume();
    } catch {
      // Resumed on the next gesture instead.
    }
    if (this.mode === 'demo') this.ghostAudible = true;
  }

  // ──────────────────────────── layout ─────────────────────────────

  private rebuildLayout(): void {
    if (this.ghost) return; // the demo uses its score's keyboard
    const s = this.settings;
    const count = s.range === 'auto' ? autoWhiteCount(this.stage.size.width) : s.range;
    const layout =
      s.layout === 'piano'
        ? pianoLayout(s.lowC, count)
        : padLayout(scaleNotes(s.root, s.layout, s.lowC + s.root, count));
    const same =
      layout.kind === this.layout.kind &&
      layout.keys.length === this.layout.keys.length &&
      layout.keys.every((k, i) => k.midi === this.layout.keys[i]?.midi);
    if (!same) {
      this.releaseAllNotes();
      this.layout = layout;
      this.audio?.warm(layout.keys.map((k) => k.midi));
    }
    this.updateKeyboardControls();
  }

  private updateKeyboardControls(): void {
    const s = this.settings;
    const lowest = this.layout.keys.reduce((m, k) => Math.min(m, k.midi), 127);
    this.el.octLabel.textContent =
      this.layout.kind === 'pads' ? `${pitchClassName(s.root)}${octaveOf(lowest)}` : noteName(lowest);
    this.el.rootField.hidden = s.layout === 'piano';
    const locked = this.ghost !== null && this.mode !== 'intro';
    this.el.octDown.disabled = locked || s.lowC <= LOWEST_C;
    this.el.octUp.disabled = locked || s.lowC >= HIGHEST_C;
    this.el.layout.disabled = locked;
    this.el.root.disabled = locked;
  }

  private update(patch: Partial<Settings>): void {
    this.settings = parseSettings({ ...this.settings, ...patch });
    saveSettings(safeStorage(), this.settings);
    this.audio?.setInstrument(this.settings.instrument);
    this.audio?.setReverb(this.settings.reverb);
    if (this.tracker)
      this.engine.setOptions({ sensitivity: this.settings.sensitivity, useThumbs: this.settings.useThumbs });
    this.rebuildLayout();
    this.syncControls();
    if (patch.instrument) this.audio?.warm(this.layout.keys.map((k) => k.midi));
  }

  private shiftOctave(dir: -1 | 1): void {
    if (this.ghost && this.mode === 'demo') return;
    this.update({ lowC: this.settings.lowC + 12 * dir });
  }

  // ─────────────────────────── recording ───────────────────────────

  private toggleRecord(): void {
    const now = performance.now();
    if (this.recorder.isRecording) {
      const take = this.recorder.stop(now, this.settings.instrument);
      this.el.record.setAttribute('aria-pressed', 'false');
      this.el.record.querySelector('.label')!.textContent = 'Record';
      if (take) {
        this.take = take;
        this.el.takeTools.hidden = false;
        toast(this.el.toast, `Recorded ${formatClock(take.duration)}. Play it back, or save it as MIDI or WAV.`);
      } else toast(this.el.toast, 'Nothing was played, so there is no take.');
      return;
    }
    this.stopReplay();
    void this.ensureAudio();
    for (const midi of this.held.values()) this.recorder.noteOff(midi, now);
    this.recorder.start(now);
    this.recordStart = now;
    this.el.record.setAttribute('aria-pressed', 'true');
  }

  private toggleReplay(): void {
    if (this.replayer) {
      this.stopReplay();
      return;
    }
    if (!this.take) return;
    void this.ensureAudio();
    if (this.recorder.isRecording) this.toggleRecord();
    this.audio?.setInstrument(this.take.instrument);
    this.replayer = new Replayer(this.take);
    this.replayer.start(performance.now());
    this.el.playTake.textContent = 'Stop';
  }

  private stopReplay(): void {
    if (!this.replayer) return;
    this.replayer = null;
    for (const owner of [...this.held.keys()]) if (owner.startsWith('replay:')) this.noteOff(owner);
    this.audio?.setInstrument(this.settings.instrument);
    this.el.playTake.textContent = 'Play take';
  }

  private async saveMidi(): Promise<void> {
    if (!this.take) return;
    const bytes = writeMidiFile(this.take.events, {
      program: INSTRUMENTS[this.take.instrument].gmProgram,
      trackName: `Thin Air · ${INSTRUMENTS[this.take.instrument].label}`,
    });
    const ok = await saveFile(new Blob([bytes], { type: 'audio/midi' }), takeFileName(new Date(), 'mid'));
    if (!ok) toast(this.el.toast, 'The MIDI file could not be saved here.');
  }

  private async saveWav(): Promise<void> {
    if (!this.take) return;
    const btn = this.el.saveWav;
    btn.disabled = true;
    btn.textContent = 'Rendering…';
    try {
      const { channels, sampleRate } = await renderTake(this.take, this.settings.reverb);
      const ok = await saveFile(
        new Blob([encodeWav(channels, sampleRate)], { type: 'audio/wav' }),
        takeFileName(new Date(), 'wav'),
      );
      if (!ok) toast(this.el.toast, 'The WAV file could not be saved here.');
    } catch (err) {
      console.warn(err);
      toast(this.el.toast, 'The take could not be rendered to audio in this browser.');
    } finally {
      btn.disabled = false;
      btn.textContent = 'WAV';
    }
  }

  // ───────────────────────────── hints ─────────────────────────────

  private hintUntil = 0;
  private recordStart = 0;

  private flashHint(text: string, ms = 4000): void {
    this.el.hint.textContent = text;
    this.hintUntil = performance.now() + ms;
  }

  private updateHints(now: number): void {
    if (this.recorder.isRecording) {
      const label = this.el.record.querySelector('.label')!;
      const text = `Stop · ${formatClock(now - this.recordStart)}`;
      if (label.textContent !== text) label.textContent = text;
    }
    if (now < this.hintUntil) return;
    let text = '';
    if (this.mode === 'camera') {
      if (!this.handsSeenAt) text = 'Raise your hands, palms towards the camera, fingers up.';
      else if (!this.firstPressAt && now - this.handsSeenAt > 2500)
        text = 'Hover over a key, then tap a finger down quickly, like tapping a table.';
      else if (
        this.firstPressAt &&
        !this.blackHintShown &&
        this.layout.kind === 'piano' &&
        now - this.firstPressAt > 12_000
      ) {
        this.blackHintShown = true;
        this.flashHint('Black keys: raise your hand above the dotted line, then tap.', 5000);
        return;
      }
    } else if (this.mode === 'free') {
      text = 'Play with A S D F… or touch the keys. Start the camera to play in the air.';
    }
    if (this.el.hint.textContent !== text) this.el.hint.textContent = text;
  }

  private updateDiagnostics(now: number): void {
    this.lastDiag = now;
    const t = this.tracker?.stats;
    const lines = [
      t
        ? `tracking  ${t.fps.toFixed(0)} fps · ${t.inferenceMs.toFixed(1)} ms/frame (${t.delegate}) · ${t.width}×${t.height}`
        : this.ghost
          ? 'tracking  ghost hands, 30 fps'
          : 'tracking  camera off',
      `hands     ${this.result.hands.length}`,
      this.audio
        ? `audio     ${this.audio.latencyMs.toFixed(0)} ms output latency · ${this.audio.activeVoices} voices · ${this.audio.ctx.sampleRate} Hz`
        : 'audio     not started',
      `notes     ${this.notesPlayed} played`,
    ];
    this.el.diag.textContent = lines.join('\n');
  }

  // ─────────────────────────── controls ────────────────────────────

  private buildControls(): void {
    const e = this.el;
    fillSelect(
      e.instrument,
      Object.entries(INSTRUMENTS).map(([k, v]) => [k, v.label] as const),
      this.settings.instrument,
    );
    fillSelect(
      e.layout,
      [['piano', 'Piano keys'] as const, ...Object.entries(SCALES).map(([k, v]) => [k, `${v.label} pads`] as const)],
      this.settings.layout,
    );
    fillSelect(
      e.root,
      Array.from({ length: 12 }, (_, i) => [String(i), pitchClassName(i)] as const),
      String(this.settings.root),
    );
    this.syncControls();
  }

  private syncControls(): void {
    const e = this.el;
    const s = this.settings;
    e.instrument.value = s.instrument;
    e.layout.value = s.layout;
    e.root.value = String(s.root);
    e.range.value = String(s.range);
    e.sensitivity.value = String(s.sensitivity);
    e.sensOut.textContent = `${Math.round(s.sensitivity * 100)}%`;
    e.reverb.value = String(s.reverb);
    e.revOut.textContent = `${Math.round(s.reverb * 100)}%`;
    e.useThumbs.checked = s.useThumbs;
    e.showCamera.checked = s.showCamera;
    e.showSkeleton.checked = s.showSkeleton;
    e.showLabels.checked = s.showLabels;
    this.updateKeyboardControls();
  }

  private bindEvents(): void {
    const e = this.el;
    const unlock = () => void this.ensureAudio();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });

    e.introCamera.addEventListener('click', () => void this.startCamera());
    e.introDemo.addEventListener('click', () => {
      this.enterDemo(true);
    });
    e.introKeys.addEventListener('click', () => {
      this.enterFree();
    });
    e.cameraBtn.addEventListener('click', () => {
      if (this.tracker) this.enterFree();
      else void this.startCamera();
    });
    e.demoBtn.addEventListener('click', () => {
      if (this.mode === 'demo') this.enterFree();
      else this.enterDemo(true);
    });
    e.demoNext.addEventListener('click', () => {
      this.startGhost(this.ghostScore + 1, true);
    });
    e.demoStop.addEventListener('click', () => {
      this.enterFree();
    });

    e.instrument.addEventListener('change', () => {
      if (isInstrumentName(e.instrument.value)) this.update({ instrument: e.instrument.value });
    });
    e.layout.addEventListener('change', () => {
      this.update({ layout: e.layout.value as LayoutChoice });
    });
    e.root.addEventListener('change', () => {
      this.update({ root: Number(e.root.value) });
    });
    e.range.addEventListener('change', () => {
      this.update({ range: parseSettings({ range: rangeValue(e.range.value) }).range });
    });
    e.sensitivity.addEventListener('input', () => {
      this.update({ sensitivity: Number(e.sensitivity.value) });
    });
    e.reverb.addEventListener('input', () => {
      this.update({ reverb: Number(e.reverb.value) });
    });
    e.useThumbs.addEventListener('change', () => {
      this.update({ useThumbs: e.useThumbs.checked });
    });
    e.showCamera.addEventListener('change', () => {
      this.update({ showCamera: e.showCamera.checked });
    });
    e.showSkeleton.addEventListener('change', () => {
      this.update({ showSkeleton: e.showSkeleton.checked });
    });
    e.showLabels.addEventListener('change', () => {
      this.update({ showLabels: e.showLabels.checked });
    });
    e.octDown.addEventListener('click', () => {
      this.shiftOctave(-1);
    });
    e.octUp.addEventListener('click', () => {
      this.shiftOctave(1);
    });
    e.sustain.addEventListener('click', () => {
      this.sustainLatch = !this.sustainLatch;
      this.applySustain();
    });
    e.record.addEventListener('click', () => {
      this.toggleRecord();
    });
    e.playTake.addEventListener('click', () => {
      this.toggleReplay();
    });
    e.saveMidi.addEventListener('click', () => {
      void this.saveMidi();
    });
    e.saveWav.addEventListener('click', () => void this.saveWav());

    e.helpBtn.addEventListener('click', () => {
      this.togglePanel(e.help);
    });
    e.settingsBtn.addEventListener('click', () => {
      this.togglePanel(e.settings);
    });
    e.diagBtn.addEventListener('click', () => {
      this.runCommand('diagnostics');
    });
    for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-close]')) {
      btn.addEventListener('click', () => {
        this.closePanels();
      });
    }

    window.addEventListener('keydown', (ev) => {
      this.onKey(ev, true);
    });
    window.addEventListener('keyup', (ev) => {
      this.onKey(ev, false);
    });
    window.addEventListener('blur', () => {
      this.releaseKeyboard();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.releaseAllNotes();
        this.audio?.panic();
      }
    });

    const canvas = e.canvas;
    canvas.addEventListener('pointerdown', (ev) => {
      this.onPointer(ev, 'down');
    });
    canvas.addEventListener('pointermove', (ev) => {
      this.onPointer(ev, 'move');
    });
    canvas.addEventListener('pointerup', (ev) => {
      this.onPointer(ev, 'up');
    });
    canvas.addEventListener('pointercancel', (ev) => {
      this.onPointer(ev, 'up');
    });
    canvas.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
    });
  }

  private togglePanel(panel: HTMLElement): void {
    const open = panel.hidden;
    this.closePanels();
    panel.hidden = !open;
    if (panel === this.el.settings) this.el.settingsBtn.setAttribute('aria-expanded', String(open));
    if (open) panel.querySelector<HTMLElement>('button, select, input')?.focus();
  }

  private closePanels(): void {
    this.el.help.hidden = true;
    this.el.settings.hidden = true;
    this.el.settingsBtn.setAttribute('aria-expanded', 'false');
  }

  private onKey(ev: KeyboardEvent, down: boolean): void {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (keyBelongsToControl(ev.target, ev.code) && ev.code !== 'Escape') return;
    const command = commandForCode(ev.code, this.layout);
    if (command) {
      ev.preventDefault();
      if (command === 'sustain') {
        if (ev.repeat) return;
        this.sustainKey = down;
        this.applySustain();
      } else if (down && !ev.repeat) this.runCommand(command);
      return;
    }
    if (this.mode === 'intro') return;
    const midi = noteForCode(ev.code, this.layout);
    if (midi === null) return;
    ev.preventDefault();
    if (ev.repeat) return;
    if (down) this.noteOn(`key:${ev.code}`, midi, 0.78);
    else this.noteOff(`key:${ev.code}`);
  }

  private releaseKeyboard(): void {
    for (const owner of [...this.held.keys()]) if (owner.startsWith('key:')) this.noteOff(owner);
    this.sustainKey = false;
    this.applySustain();
  }

  private runCommand(command: Command): void {
    switch (command) {
      case 'octaveDown':
        this.shiftOctave(-1);
        break;
      case 'octaveUp':
        this.shiftOctave(1);
        break;
      case 'record':
        this.toggleRecord();
        break;
      case 'help':
        this.togglePanel(this.el.help);
        break;
      case 'diagnostics':
        this.showDiag = !this.showDiag;
        this.el.diag.hidden = !this.showDiag;
        this.el.diagBtn.textContent = this.showDiag ? 'Hide tracking diagnostics' : 'Show tracking diagnostics';
        break;
      case 'close':
        this.closePanels();
        break;
      case 'sustain':
        break;
    }
  }

  private applySustain(): void {
    const on = this.sustainKey || this.sustainLatch;
    this.audio?.setSustain(on);
    this.el.sustain.setAttribute('aria-pressed', String(on));
  }

  private onPointer(ev: PointerEvent, phase: 'down' | 'move' | 'up'): void {
    const owner = `pointer:${ev.pointerId}`;
    if (phase === 'up') {
      this.noteOff(owner);
      return;
    }
    if (phase === 'move' && !this.held.has(owner)) return;
    const rect = this.el.canvas.getBoundingClientRect();
    const g = this.stage.geometry;
    const x = (ev.clientX - rect.left) / rect.width;
    const y = (ev.clientY - rect.top) / rect.height;
    const v = (y - g.top) / (g.bottom - g.top);
    const key = keyAtPointer(this.layout, toKeyboardU(g, x), v);
    if (phase === 'down') {
      if (!key) return;
      if (this.mode === 'intro') this.enterFree();
      ev.preventDefault();
      this.el.canvas.setPointerCapture(ev.pointerId);
    }
    if (!key) return;
    if (this.held.get(owner) === key.midi) return;
    // Further down the key is louder, as on a real keyboard's front edge.
    this.noteOn(owner, key.midi, 0.45 + 0.5 * Math.min(1, Math.max(0, v)));
  }

  private resize(): void {
    const r = this.el.app.getBoundingClientRect();
    const inset = parseFloat(getComputedStyle(this.el.app).getPropertyValue('--safe-bottom')) || 0;
    if (!this.stage.resize(r.width, r.height, inset)) return;
    if (this.ghost) {
      const t = performance.now() - this.ghostStart;
      this.ghost = new GhostPerformer(this.ghost.score, this.stageInfo());
      this.ghostStart = performance.now() - t;
    } else this.rebuildLayout();
  }
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const rangeValue = (v: string): unknown => (v === 'auto' ? 'auto' : Number(v));
