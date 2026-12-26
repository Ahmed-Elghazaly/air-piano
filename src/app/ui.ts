/** Typed lookups for the elements in index.html, and small DOM helpers. */
function byId<T extends HTMLElement>(id: string, type: { new (): T }): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) throw new Error(`#${id} is missing or not a ${type.name}`);
  return el;
}

export function getElements() {
  return {
    app: byId('app', HTMLDivElement),
    canvas: byId('stage', HTMLCanvasElement),
    instrument: byId('instrument', HTMLSelectElement),
    layout: byId('layout', HTMLSelectElement),
    rootField: byId('rootField', HTMLLabelElement),
    root: byId('root', HTMLSelectElement),
    octDown: byId('octDown', HTMLButtonElement),
    octUp: byId('octUp', HTMLButtonElement),
    octLabel: byId('octLabel', HTMLSpanElement),
    sustain: byId('sustain', HTMLButtonElement),
    record: byId('record', HTMLButtonElement),
    takeTools: byId('takeTools', HTMLDivElement),
    playTake: byId('playTake', HTMLButtonElement),
    saveMidi: byId('saveMidi', HTMLButtonElement),
    saveWav: byId('saveWav', HTMLButtonElement),
    cameraBtn: byId('cameraBtn', HTMLButtonElement),
    demoBtn: byId('demoBtn', HTMLButtonElement),
    settingsBtn: byId('settingsBtn', HTMLButtonElement),
    helpBtn: byId('helpBtn', HTMLButtonElement),
    hint: byId('hint', HTMLParagraphElement),
    demoBar: byId('demoBar', HTMLDivElement),
    demoTitle: byId('demoTitle', HTMLElement),
    demoComposer: byId('demoComposer', HTMLSpanElement),
    demoNext: byId('demoNext', HTMLButtonElement),
    demoStop: byId('demoStop', HTMLButtonElement),
    intro: byId('intro', HTMLElement),
    introCamera: byId('introCamera', HTMLButtonElement),
    introDemo: byId('introDemo', HTMLButtonElement),
    introKeys: byId('introKeys', HTMLButtonElement),
    camError: byId('camError', HTMLDivElement),
    camErrorTitle: byId('camErrorTitle', HTMLElement),
    camErrorBody: byId('camErrorBody', HTMLParagraphElement),
    help: byId('help', HTMLElement),
    settings: byId('settings', HTMLElement),
    range: byId('range', HTMLSelectElement),
    sensitivity: byId('sensitivity', HTMLInputElement),
    sensOut: byId('sensOut', HTMLOutputElement),
    reverb: byId('reverb', HTMLInputElement),
    revOut: byId('revOut', HTMLOutputElement),
    useThumbs: byId('useThumbs', HTMLInputElement),
    showCamera: byId('showCamera', HTMLInputElement),
    showSkeleton: byId('showSkeleton', HTMLInputElement),
    showLabels: byId('showLabels', HTMLInputElement),
    diagBtn: byId('diagBtn', HTMLButtonElement),
    diag: byId('diag', HTMLPreElement),
    toast: byId('toast', HTMLDivElement),
  };
}

export type Elements = ReturnType<typeof getElements>;

export function fillSelect(select: HTMLSelectElement, options: readonly (readonly [string, string])[], value: string) {
  select.replaceChildren(
    ...options.map(([v, label]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = label;
      return o;
    }),
  );
  select.value = value;
}

let toastTimer = 0;
export function toast(el: HTMLElement, message: string, ms = 3800): void {
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    el.classList.remove('show');
  }, ms);
}

interface HostDownloads {
  save(request: { filename: string; data: Blob }): Promise<unknown>;
}
interface ArtifactHost {
  use(name: string): Promise<unknown>;
}

/**
 * Saves a file. Inside a Claude artifact, where pages can't start downloads,
 * it goes through the host's `downloads` capability (the viewer confirms);
 * anywhere else, through a temporary `<a download>` link.
 * Resolves to false if the file could not be offered or the viewer declined.
 */
export async function saveFile(blob: Blob, name: string): Promise<boolean> {
  const host = (window as Window & { claude?: ArtifactHost }).claude;
  if (host && typeof host.use === 'function') {
    try {
      const downloads = (await host.use('downloads')) as HostDownloads | null;
      if (downloads && typeof downloads.save === 'function') {
        await downloads.save({ filename: name, data: blob });
        return true;
      }
    } catch {
      return false;
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
    return true;
  } catch {
    return false;
  }
}

/**
 * True when a key press is meant for a form control rather than the piano:
 * anything typed into a select, and arrows or Space on a slider or checkbox.
 */
export function keyBelongsToControl(target: EventTarget | null, code: string): boolean {
  if (target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return true;
  // A button focused from the keyboard keeps Space and Enter; one that was
  // merely clicked doesn't, so Space stays the sustain pedal.
  if (target instanceof HTMLButtonElement)
    return (code === 'Space' || code === 'Enter') && target.matches(':focus-visible');
  if (!(target instanceof HTMLInputElement)) return false;
  if (target.type === 'range') return code.startsWith('Arrow') || code === 'Home' || code === 'End';
  if (target.type === 'checkbox') return code === 'Space';
  return true;
}
