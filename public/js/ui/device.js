// What a phone can do besides drawing. Every one of these may be missing or refused, for example inside another page's frame.

/** Short buzzes, see BUZZ. The browser ignores them until the page was touched once. */
export const canBuzz = typeof navigator.vibrate === 'function' && matchMedia('(any-pointer: coarse)').matches;
const BUZZ = { tap: 8, swing: 12, smash: 28, catch: [30, 40, 60], caught: [90, 50, 140], knock: 22, wave: [40, 30, 40], down: 160, ready: [15, 60, 15], shot: 18, hit: 14, blast: [60, 30, 90] };
export function buzz(name, settings) {
  if (canBuzz && settings.buzz) try { navigator.vibrate(BUZZ[name]); } catch { /* not allowed here */ }
}

/** Whether the page around this one forbids a feature. Asking first keeps the browser from logging an error; only Chromium tells. */
const refused = feature => document.featurePolicy?.allowsFeature(feature) === false;

/** Keeps the screen on while wanted. The system takes the lock back whenever the page is hidden. */
export class Wake {
  constructor() { this.wanted = false; this.lock = null; document.addEventListener('visibilitychange', () => this.apply()); }
  want(on) { if (this.wanted !== on) { this.wanted = on; this.apply(); } }
  async apply() {
    if (!this.wanted) { this.lock?.release().catch(() => {}); this.lock = null; return; }
    if (document.hidden || (this.lock && !this.lock.released) || refused('screen-wake-lock')) return;
    try { this.lock = await navigator.wakeLock.request('screen'); } catch { this.lock = null; }
    if (!this.wanted) this.apply();
  }
}

/** Calls back with true while the phone runs on the last of its battery. */
export async function watchBattery(low) {
  try {
    const battery = await navigator.getBattery(), tell = () => low(!battery.charging && battery.level <= 0.2);
    for (const type of ['levelchange', 'chargingchange']) battery.addEventListener(type, tell);
    tell();
  } catch { /* unknown */ }
}

export const canFill = () => !!(document.fullscreenEnabled ?? document.webkitFullscreenEnabled);
export const isFull = () => !!(document.fullscreenElement ?? document.webkitFullscreenElement);
/** iPhones only fill the screen when the game is opened from the home screen. */
export const isPhoneApple = /iPhone|iPod/.test(navigator.userAgent);
/** Call from a click or a key press only. Returns false when the browser or the page around this one refuses. */
export async function toggleFull() {
  const page = document.documentElement;
  try {
    if (isFull()) await (document.exitFullscreen ?? document.webkitExitFullscreen).call(document);
    else await (page.requestFullscreen ?? page.webkitRequestFullscreen).call(page, { navigationUI: 'hide' });
    return true;
  } catch { return false; }
}
