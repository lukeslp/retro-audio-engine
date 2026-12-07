import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AudioEngine } from '../dist/index.js';
import { MockAudioContext, mockAudioContext, seededRandom } from './audio-context.mjs';
import { play, sounds } from './sound-cases.mjs';

mockAudioContext();

const seed = 0xd8249b31;
const cases = 256;
const tolerance = 1e-12;

// The README and docstrings give no clamping or rejection policy outside [0, 1].

function gainValues(sound, volume, viaSetter, input) {
  const engine = new AudioEngine(viaSetter ? {} : { volume });
  if (viaSetter) engine.setVolume(volume);
  assert.doesNotThrow(() => play(engine, sound), input);
  const contexts = MockAudioContext.instances.splice(0);
  if (volume === 0) assert.ok(contexts.every((ctx) => ctx.starts === 0), input);
  return contexts.flatMap((ctx) => (
    ctx.gains.flatMap(({ gain }) => gain.events.map(({ value }) => value))
  ));
}

for (const sound of sounds) {
  test(`${sound} gain scales with seeded volume pairs`, () => {
    const random = seededRandom(seed);
    const caseMessage = (index, low, high, viaSetter) => (
      `seed=0x${seed.toString(16)}, case=${index}, sound=${sound}, `
      + `input=${JSON.stringify({ low, high, viaSetter })}`
    );
    const fullInput = caseMessage('reference', 1, 1, false);
    const full = gainValues(sound, 1, false, fullInput);
    assert.ok(full.length > 0 && full.some((value) => value > 0), fullInput);

    for (let i = 0; i < cases; i++) {
      const [a, b] = i < 2 ? [0, 1] : [random(), random()];
      const low = Math.min(a, b);
      const high = Math.max(a, b);
      const viaSetter = i % 2 !== 0;
      const input = caseMessage(i, low, high, viaSetter);
      const lower = gainValues(sound, low, viaSetter, input);
      const higher = gainValues(sound, high, viaSetter, input);

      for (const [volume, gains] of [[low, lower], [high, higher]]) {
        if (volume > 0) assert.equal(gains.length, full.length, input);
        for (const [index, gain] of gains.entries()) {
          const point = `${input}, volume=${volume}, gain[${index}]=${gain}`;
          assert.ok(Number.isFinite(gain) && gain >= 0 && gain <= volume, point);
          assert.ok(Math.abs(gain - full[index] * volume) <= tolerance, point);
        }
      }

      for (const [index, gain] of lower.entries()) {
        assert.ok(gain <= higher[index], `${input}, gain[${index}] decreased from ${gain} to ${higher[index]}`);
      }
    }
  });
}
