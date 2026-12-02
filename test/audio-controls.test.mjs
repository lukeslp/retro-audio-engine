import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { AudioEngine } from '../dist/index.js';

const originalAudioContext = globalThis.AudioContext;

class MockAudioParam {
  values = [];

  setValueAtTime(value) {
    this.values.push(value);
  }

  linearRampToValueAtTime(value) {
    this.values.push(value);
  }

  exponentialRampToValueAtTime(value) {
    assert.ok(value > 0, 'exponential ramp targets must be positive');
    this.values.push(value);
  }
}

class MockAudioContext {
  static instances = [];
  static deferResume = false;
  currentTime = 0;
  sampleRate = 8000;
  state = 'suspended';
  destination = {};
  gains = [];
  starts = 0;
  resumeCalls = 0;

  constructor() {
    MockAudioContext.instances.push(this);
  }

  resume() {
    this.resumeCalls++;
    return new Promise((resolve) => {
      this.finishResume = () => {
        this.state = 'running';
        resolve();
      };
      if (!MockAudioContext.deferResume) this.finishResume();
    });
  }

  createOscillator() {
    return {
      frequency: new MockAudioParam(),
      connect() {},
      start: () => { this.starts++; },
      stop() {},
    };
  }

  createGain() {
    const gain = new MockAudioParam();
    this.gains.push(gain);
    return { gain, connect() {} };
  }

  createBuffer(channels, length) {
    return { getChannelData: () => new Float32Array(length) };
  }

  createBufferSource() {
    return this.createOscillator();
  }

  createBiquadFilter() {
    return { frequency: new MockAudioParam(), connect() {} };
  }
}

const sounds = [
  'playLaser', 'playPhaser', 'playTorpedo', 'playMissile',
  'playExplosion', 'playHit', 'playShieldHit', 'playWarp', 'playHyperspace',
  'playDock', 'playClick', 'playBeep', 'playAlert', 'playCriticalAlert',
  'playVictory', 'playLevelComplete', 'playDefeat', 'playGameOver',
  'playCoin', 'playPickup', 'playPowerUp', 'playJump', 'playTone',
];

function play(engine, sound) {
  if (sound === 'playTone') engine.playTone(440);
  else engine[sound]();
}

beforeEach(() => {
  MockAudioContext.instances = [];
  MockAudioContext.deferResume = false;
  globalThis.AudioContext = MockAudioContext;
});

after(() => {
  if (originalAudioContext === undefined) delete globalThis.AudioContext;
  else globalThis.AudioContext = originalAudioContext;
});

test('all sounds stay silent at zero volume', () => {
  for (const sound of sounds) {
    for (const useSetter of [false, true]) {
      const engine = new AudioEngine({ volume: useSetter ? 0.3 : 0 });
      if (useSetter) engine.setVolume(0);
      const start = MockAudioContext.instances.length;
      play(engine, sound);
      const contexts = MockAudioContext.instances.slice(start);
      assert.ok(contexts.every((ctx) => ctx.starts === 0), sound);
    }
  }
});

test('setting volume to zero silences subsequent sounds and restoring it works', () => {
  const engine = new AudioEngine();
  engine.playClick();
  const [ctx] = MockAudioContext.instances;
  const initialStarts = ctx.starts;
  engine.setVolume(0);
  for (const sound of sounds) play(engine, sound);
  assert.equal(ctx.starts, initialStarts);
  engine.setVolume(0.5);
  engine.playWarp();
  assert.ok(ctx.starts > initialStarts);
});

test('every gain envelope scales with volume, including warp and decay endpoints', () => {
  for (const sound of sounds) {
    const envelopes = [1, 0.5, 0.001].map((volume) => {
      play(new AudioEngine({ volume }), sound);
      const ctx = MockAudioContext.instances.at(-1);
      assert.ok(ctx.starts > 0, sound);
      return ctx.gains.flatMap((gain) => gain.values);
    });
    for (const [index, volume] of [[1, 0.5], [2, 0.001]]) {
      assert.equal(envelopes[index].length, envelopes[0].length, sound);
      envelopes[index].forEach((value, i) => {
        assert.ok(Math.abs(value - envelopes[0][i] * volume) < 1e-12, sound);
      });
    }
  }
});

test('disabled sounds do not initialize audio or schedule playback', () => {
  const engine = new AudioEngine({ enabled: false });
  for (const sound of sounds) play(engine, sound);
  assert.equal(MockAudioContext.instances.length, 0);
  engine.setEnabled(true);
  engine.playClick();
  assert.equal(MockAudioContext.instances.length, 1);
});

test('resume initializes audio before the first sound and waits for it', async () => {
  MockAudioContext.deferResume = true;
  const engine = new AudioEngine();
  let finished = false;
  const pending = engine.resume().then(() => { finished = true; });
  const [ctx] = MockAudioContext.instances;
  assert.ok(ctx, 'resume must create the context');
  assert.equal(ctx.resumeCalls, 1);
  await Promise.resolve();
  assert.equal(finished, false);
  ctx.finishResume();
  await pending;
  assert.equal(finished, true);
  await engine.resume();
  engine.playClick();
  assert.equal(ctx.resumeCalls, 1);
  assert.equal(MockAudioContext.instances.length, 1);
});

test('resume also resumes an existing suspended context', async () => {
  const engine = new AudioEngine();
  engine.playClick();
  const [ctx] = MockAudioContext.instances;
  ctx.state = 'suspended';
  await engine.resume();
  assert.equal(ctx.state, 'running');
  assert.equal(ctx.resumeCalls, 2);
  assert.equal(MockAudioContext.instances.length, 1);
});
