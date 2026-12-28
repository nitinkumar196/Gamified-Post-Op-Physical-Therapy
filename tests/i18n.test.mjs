// Run with:  node --test "tests/*.test.mjs"
// Every phrase the patient can see or hear must exist in Hindi and Kannada.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HI } from '../js/lang/hi.js';
import { KN } from '../js/lang/kn.js';
import { EXERCISES } from '../js/exercises.js';
import { SAFETY } from '../js/setup.js';
import { MILESTONES } from '../js/garden.js';
import { tr, setLang } from '../js/i18n.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

function phrases() {
  const out = new Set();
  // tr('...') / tr("...") literals in the code (ternaries are listed separately below)
  for (const f of ['js/app.js', 'js/garden.js', 'js/camera.js', 'js/exercises.js', 'js/overlay.js']) {
    for (const m of read(f).matchAll(/tr\(\s*(['"])((?:(?!\1).)+)\1/g)) out.add(m[2]);
  }
  // Strings chosen by a ternary inside tr(...)
  for (const f of ['js/app.js']) {
    for (const m of read(f).matchAll(/tr\(([^()]*\?[^()]*)\)/g)) {
      for (const q of m[1].matchAll(/'([^']+)'/g)) out.add(q[1]);
    }
  }
  // Messages produced by rules (form checks, position checks)
  for (const f of ['js/exercises.js', 'js/setup.js']) {
    for (const m of read(f).matchAll(/msg(?:: | = facing === 0 \? )'([^']+)'/g)) out.add(m[1]);
  }
  // Sign-in error messages returned by friendlyError()
  const fe = read('js/app.js').split('function friendlyError')[1]?.split('return m;')[0] ?? '';
  for (const m of fe.matchAll(/return '([^']+)'/g)) out.add(m[1]);
  // Pain positions, joint names and turn prompts, picked while the app runs
  const app = read('js/app.js');
  for (const m of app.matchAll(/'(Recorded near[^']+|Turn (?:to face|side-on)[^']+)'/g)) out.add(m[1]);
  for (const m of (app.match(/JOINT_NAMES = \{([^}]+)\}/)?.[1] ?? '').matchAll(/'([^']+)'/g)) out.add(m[1]);
  out.add('Take a small step forward');
  out.add('Take a small step back');
  // Static page text
  for (const m of read('index.html').matchAll(/data-i18n[^>]*>([^<]+)</g)) out.add(m[1].trim());
  for (const m of read('index.html').matchAll(/placeholder="([^"]+)" data-i18n-placeholder/g)) out.add(m[1]);
  // Exercise text
  for (const d of Object.values(EXERCISES)) {
    [d.name, d.short, d.view, d.why, d.intro, ...d.setup, ...Object.values(d.cues)].forEach((x) => out.add(x));
  }
  Object.values(SAFETY).flat().forEach((x) => out.add(x));
  for (const m of MILESTONES) { out.add(m.label); }
  out.delete('');
  return [...out].filter((x) => /[a-zA-Z]/.test(x) && !x.includes('${'));
}

for (const [code, table] of [['hi', HI], ['kn', KN]]) {
  test(`${code}: every phrase has a translation`, () => {
    const missing = phrases().filter((p) => !(p in table));
    assert.deepEqual(missing, [], `missing ${code} translations:\n${missing.join('\n')}`);
  });

  test(`${code}: placeholders survive translation`, () => {
    for (const [en, local] of Object.entries(table)) {
      const want = (en.match(/\{\w+\}/g) || []).sort().join();
      const got = (local.match(/\{\w+\}/g) || []).sort().join();
      assert.equal(got, want, `"${en}" → "${local}"`);
    }
  });
}

test('tr() fills placeholders and falls back to English', () => {
  setLang('hi');
  assert.equal(tr('Day {n}', { n: 5 }), 'दिन 5');
  assert.equal(tr('A phrase with no translation'), 'A phrase with no translation');
  setLang('kn');
  assert.equal(EXERCISES.kneeExtension.goal(155), 'ಮೊಣಕಾಲನ್ನು 155°ವರೆಗೆ ನೇರ ಮಾಡಿ');
  setLang('en');
  assert.equal(EXERCISES.kneeExtension.goal(155), 'Straighten your knee to 155°');
});
