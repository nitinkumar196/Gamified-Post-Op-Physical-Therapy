// Voice coach: speaks short cues and shows them in the on-screen speech bubble.
// Cues are throttled per key so the patient isn't nagged every frame.
// Everything said goes through tr(), so cues come out in the chosen language.
import { tr, langInfo } from './i18n.js';

export { countWord } from './i18n.js';

export class Coach {
  constructor({ onCue = () => {}, enabled = true } = {}) {
    this.onCue = onCue;
    this.enabled = enabled;
    this.last = new Map();
    this.voice = null;
    this.hasVoice = true;
    if ('speechSynthesis' in window) {
      this.pickVoice();
      speechSynthesis.addEventListener?.('voiceschanged', () => this.pickVoice());
    }
  }

  /** Choose the best installed voice for the current language. */
  pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const want = langInfo().voice;              // e.g. 'hi-IN'
    const base = want.split('-')[0];            // e.g. 'hi'
    const voices = speechSynthesis.getVoices();
    const norm = (l) => (l || '').replace('_', '-').toLowerCase();
    this.voice = voices.find((v) => norm(v.lang) === want.toLowerCase()) ||
                 voices.find((v) => norm(v.lang).startsWith(base)) ||
                 (base === 'en' ? voices.find((v) => norm(v.lang).startsWith('en')) : null) || null;
    // If the voice list hasn't loaded yet we can't tell; assume yes until it has.
    this.hasVoice = !voices.length || !!this.voice;
  }

  /** Returns true if the cue was delivered (not throttled). */
  say(text, { key = text, gap = 3000, speak = true } = {}) {
    const now = performance.now();
    if (now - (this.last.get(key) ?? -Infinity) < gap) return false;
    this.last.set(key, now);
    const said = tr(text);
    this.onCue(said);
    if (this.enabled && speak && 'speechSynthesis' in window) {
      speechSynthesis.cancel(); // latest cue wins: feedback must be timely
      const u = new SpeechSynthesisUtterance(said);
      u.lang = langInfo().voice;
      if (this.voice) u.voice = this.voice;
      u.rate = 0.95;
      speechSynthesis.speak(u);
    }
    return true;
  }

  stop() { if ('speechSynthesis' in window) speechSynthesis.cancel(); }
}
