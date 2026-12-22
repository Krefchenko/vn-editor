import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjust, fitOf, fitStyle, setFit } from '../fit.js';

test('a pose without a fit is drawn at size 1 and height 0', () => {
  assert.deepEqual(fitOf({ name: 'Smile', image: 'art/a.png' }), { size: 1, lift: 0 });
  assert.deepEqual(fitOf(undefined), { size: 1, lift: 0 });
  assert.equal(fitStyle(undefined), 'transform:translateY(0%) scale(1)');
});

test('the style keeps the feet on the line and moves the picture up for a positive lift', () => {
  assert.equal(fitStyle({ fit: { size: 0.8, lift: 10 } }), 'transform:translateY(-10%) scale(0.8)');
});

test('size steps by a tenth and stops at half and one and a half', () => {
  let fit = { size: 1, lift: 0 };
  fit = adjust(fit, 'size+');
  assert.equal(fit.size, 1.1);
  fit = adjust(fit, 'size-');
  fit = adjust(fit, 'size-');
  assert.equal(fit.size, 0.9);
  let small = { size: 0.5, lift: 0 };
  assert.equal(adjust(small, 'size-').size, 0.5);
  let big = { size: 1.5, lift: 0 };
  assert.equal(adjust(big, 'size+').size, 1.5);
});

test('height moves in fives and stops at -20 and 30', () => {
  assert.equal(adjust({ size: 1, lift: 0 }, 'lift+').lift, 5);
  assert.equal(adjust({ size: 1, lift: 0 }, 'lift-').lift, -5);
  assert.equal(adjust({ size: 1, lift: 30 }, 'lift+').lift, 30);
  assert.equal(adjust({ size: 1, lift: -20 }, 'lift-').lift, -20);
});

test('reset gives the default and keeps the other values untouched', () => {
  assert.deepEqual(adjust({ size: 1.3, lift: 15 }, 'reset'), { size: 1, lift: 0 });
  assert.deepEqual(adjust({ size: 1.3, lift: 15 }, 'lift-'), { size: 1.3, lift: 10 });
});

test('setFit stores a changed fit and leaves the default out of the story', () => {
  const pose = { name: 'Smile', image: 'art/a.png' };
  const set = setFit(pose, { size: 0.8, lift: 5 });
  assert.deepEqual(set.fit, { size: 0.8, lift: 5 });
  assert.equal(pose.fit, undefined);
  assert.equal(setFit(set, { size: 1, lift: 0 }).fit, undefined);
  assert.equal('fit' in setFit(set, { size: 1, lift: 0 }), false);
});
