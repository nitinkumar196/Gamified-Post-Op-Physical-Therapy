// Translations for the patient app (English, Hindi, Kannada).
// Every phrase is looked up by its English text, so English needs no table
// and anything not yet translated simply stays in English.
// {name}-style placeholders are filled in after translation.
// NOTE: written for the prototype; have a native speaker (ideally a physio)
// review the medical wording before real patients use it.
import { HI } from './lang/hi.js';
import { KN } from './lang/kn.js';

export const LANGS = {
  en: { label: 'English', voice: 'en-IN', locale: 'en-IN' },
  hi: { label: 'हिन्दी', voice: 'hi-IN', locale: 'hi-IN' },
  kn: { label: 'ಕನ್ನಡ', voice: 'kn-IN', locale: 'kn-IN' },
};
const TABLES = { hi: HI, kn: KN };

let lang = 'en';

export function setLang(code) {
  lang = LANGS[code] ? code : 'en';
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
}
export const getLang = () => lang;
export const langInfo = () => LANGS[lang];

/** Translate an English phrase (with optional {placeholders}). */
export function tr(text, vars) {
  if (text == null) return text;
  const table = TABLES[lang];
  let s = (table && table[text]) ?? text;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] ?? m));
  return s;
}

/** Translate every element marked data-i18n, remembering its English text. */
export function translatePage(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.dataset.i18n ||= el.textContent.trim();
    el.textContent = tr(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-placeholder]')) {
    el.dataset.i18nPlaceholder ||= el.placeholder;
    el.placeholder = tr(el.dataset.i18nPlaceholder);
  }
  for (const el of root.querySelectorAll('[data-i18n-label]')) {
    el.dataset.i18nLabel ||= el.getAttribute('aria-label');
    el.setAttribute('aria-label', tr(el.dataset.i18nLabel));
  }
}

const NUMBERS = {
  en: ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'],
  hi: ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस',
    'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस', 'बीस'],
  kn: ['ಸೊನ್ನೆ', 'ಒಂದು', 'ಎರಡು', 'ಮೂರು', 'ನಾಲ್ಕು', 'ಐದು', 'ಆರು', 'ಏಳು', 'ಎಂಟು', 'ಒಂಬತ್ತು', 'ಹತ್ತು',
    'ಹನ್ನೊಂದು', 'ಹನ್ನೆರಡು', 'ಹದಿಮೂರು', 'ಹದಿನಾಲ್ಕು', 'ಹದಿನೈದು', 'ಹದಿನಾರು', 'ಹದಿನೇಳು', 'ಹದಿನೆಂಟು', 'ಹತ್ತೊಂಬತ್ತು', 'ಇಪ್ಪತ್ತು'],
};
/** Spoken rep count ("Three!") in the current language. */
export const countWord = (n) => NUMBERS[lang][n] ?? String(n);
