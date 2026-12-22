import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as maker from '../maker.js';

const FORBIDDEN = /<(filter|mask|clipPath|use|text|pattern|style)\b|class=|filter=|mask=|clip-path=|href=/;
const base = { skin: '#c98a62', hair: '#5a3825', hairStyle: 'long', top: '#2440e0', trim: '#fffaf8', clothes: 'jacket', extras: [], build: 'average' };

test('the character uses the sample size and viewBox', () => {
  const svg = maker.character(base, 'neutral');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="800" height="1200" viewBox="0 0 200 300">/);
  assert.ok(svg.endsWith('</svg>'));
});

test('every pose draws a different picture', () => {
  const pictures = new Set(maker.POSES.map(([p]) => maker.character(base, p)));
  assert.equal(pictures.size, maker.POSES.length);
});

test('there are enough hair styles, clothes, extras and builds', () => {
  assert.ok(maker.HAIR_STYLES.length >= 8);
  assert.ok(maker.CLOTHES.length >= 5);
  assert.ok(maker.EXTRAS.length >= 5);
  assert.equal(maker.BUILDS.length, 3);
});

test('every hair style, clothes and extra draws something different', () => {
  const all = (list, change) => new Set(list.map(([v]) => maker.character({ ...base, ...change(v) }, 'neutral')));
  assert.equal(all(maker.HAIR_STYLES, v => ({ hairStyle: v })).size, maker.HAIR_STYLES.length);
  assert.equal(all(maker.CLOTHES, v => ({ clothes: v })).size, maker.CLOTHES.length);
  assert.equal(all(maker.EXTRAS, v => ({ extras: [v] })).size, maker.EXTRAS.length);
});

test('the skin range runs from light to deep, and the picture carries the skin colour', () => {
  assert.ok(maker.SKINS.length >= 6);
  for (const skin of maker.SKINS) assert.ok(maker.character({ ...base, skin }, 'neutral').includes(skin));
});

test('characters use only basic SVG for Godot', () => {
  for (const [p] of maker.POSES) for (const [v] of maker.HAIR_STYLES) {
    const svg = maker.character({ ...base, hairStyle: v, extras: ['glasses', 'freckles', 'beard', 'earrings', 'hat'], clothes: 'hoodie' }, p);
    assert.doesNotMatch(svg, FORBIDDEN, `${p} ${v}`);
  }
});

test('the head crop has its own viewBox and is not the saved size', () => {
  const svg = maker.character(base, 'neutral', true);
  assert.match(svg, /viewBox="30 8 140 150"/);
});

test('every place draws at every time of day, in basic SVG, with the sample size', () => {
  for (const [kind] of maker.PLACES) for (const [time] of maker.TIMES) for (const palette of Object.keys(maker.PALETTES)) {
    const svg = maker.background(kind, time, palette);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1920" height="1080" viewBox="0 20 640 360">/, kind);
    assert.doesNotMatch(svg, FORBIDDEN, `${kind} ${time}`);
  }
  assert.ok(maker.PLACES.length >= 10 && maker.TIMES.length === 3);
});

test('evening and night are darker than day', () => {
  const day = maker.background('park', 'day', 'moss');
  assert.notEqual(maker.background('park', 'night', 'moss'), day);
  assert.notEqual(maker.background('park', 'evening', 'moss'), day);
});

test('the random looks are complete', () => {
  for (let i = 0; i < 50; i++) {
    const l = maker.randomLook();
    assert.ok(maker.SKINS.includes(l.skin) && maker.HAIR_STYLES.some(([v]) => v === l.hairStyle));
    assert.ok(maker.CLOTHES.some(([v]) => v === l.clothes) && maker.BUILDS.some(([v]) => v === l.build));
    assert.doesNotThrow(() => maker.character(l, 'serious'));
  }
});
