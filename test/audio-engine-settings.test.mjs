import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AudioEngine } from '../dist/index.js';
import { MockAudioContext, mockAudioContext } from './audio-context.mjs';
import { play, sounds } from './sound-cases.mjs';

mockAudioContext();

test('instances expose independent volume and enabled settings', () => {
  const sfx = new AudioEngine({ volume: 0.5 });
  const ui = new AudioEngine({ volume: 0.3, enabled: false });
  const defaults = new AudioEngine();
  assert.equal(defaults.getVolume(), 0.3);
  assert.equal(defaults.isEnabled(), true);
  assert.equal(sfx.getVolume(), 0.5);
  assert.equal(ui.getVolume(), 0.3);
  assert.equal(ui.isEnabled(), false);
  assert.equal(MockAudioContext.instances.length, 0);

  sfx.setVolume(0.8);
  sfx.setEnabled(false);
  ui.setEnabled(true);
  assert.equal(sfx.getVolume(), 0.8);
  assert.equal(sfx.isEnabled(), false);
  assert.equal(ui.getVolume(), 0.3);
  assert.equal(ui.isEnabled(), true);
  ui.playClick();
  sfx.setEnabled(true);
  sfx.playClick();
  assert.equal(MockAudioContext.instances.length, 2);
  assert.ok(MockAudioContext.instances.every((ctx) => ctx.starts === 1));
});

test('volume and mute changes only affect newly triggered sounds', () => {
  const engine = new AudioEngine({ volume: 0.8 });
  engine.playClick();
  const [ctx] = MockAudioContext.instances;
  const [playing] = ctx.sources;
  const [playingGain] = ctx.gains;
  const originalValue = playingGain.gain.value;
  const originalEvents = playingGain.gain.events.map((event) => ({ ...event }));
  const originalStops = [...playing.stops];
  const originalNodes = [...ctx.nodes];
  const originalConnections = originalNodes.map((node) => [...node.connections]);

  engine.setVolume(0.2);
  assert.equal(playingGain.gain.value, originalValue);
  assert.deepEqual(playingGain.gain.events, originalEvents);
  engine.setEnabled(false);
  for (const sound of sounds) play(engine, sound);
  assert.deepEqual(ctx.nodes, originalNodes);
  assert.equal(ctx.starts, 1);
  assert.equal(playingGain.gain.value, originalValue);
  assert.deepEqual(playingGain.gain.events, originalEvents);
  assert.deepEqual(playing.stops, originalStops);
  assert.deepEqual(originalNodes.map((node) => node.connections), originalConnections);

  engine.setEnabled(true);
  engine.playClick();
  assert.equal(ctx.starts, 2);
  assert.deepEqual(playingGain.gain.events, originalEvents);
  assert.ok(ctx.gains[1].gain.events[0].value < originalEvents[0].value);
});

test('the default singleton lazily resumes on its first gesture-triggered sound', async () => {
  const { audioEngine } = await import('../dist/index.js?singleton');
  assert.equal(MockAudioContext.instances.length, 0);
  audioEngine.playClick();
  const [ctx] = MockAudioContext.instances;
  assert.ok(ctx, 'the first sound initializes audio');
  assert.equal(ctx.resumeCalls, 1);
  assert.equal(ctx.state, 'running');
  assert.ok(ctx.starts > 0);
  audioEngine.playClick();
  assert.equal(MockAudioContext.instances.length, 1);
  assert.equal(ctx.resumeCalls, 1);
});

test('a pre-gesture sound allows playback once the browser permits resume', () => {
  MockAudioContext.deferResume = true;
  const engine = new AudioEngine();
  engine.playClick();
  const [ctx] = MockAudioContext.instances;
  assert.equal(ctx.state, 'suspended');

  // The browser decides when audio becomes audible. The README does not say
  // whether sounds requested before a gesture are queued or discarded.
  MockAudioContext.deferResume = false;
  const previousStarts = ctx.starts;
  engine.playClick();
  assert.equal(ctx.state, 'running');
  assert.ok(ctx.starts > previousStarts);
  assert.equal(MockAudioContext.instances.length, 1);
});

test('import, playback and resume are safe without AudioContext', async () => {
  // The README is silent about missing Web Audio. Exercise the graceful
  // fallback without requiring a specific warning or retry policy.
  delete globalThis.AudioContext;
  const warn = console.warn;
  console.warn = () => {};
  try {
    const { audioEngine: serverEngine } = await import('../dist/index.js?no-audio-context');
    for (const sound of sounds) {
      assert.doesNotThrow(() => play(serverEngine, sound), sound);
    }
    await assert.doesNotReject(() => serverEngine.resume());
  } finally {
    console.warn = warn;
  }
});

test('setVolume keeps volumes in range and leaves in-range values alone', () => {
  const engine = new AudioEngine();
  for (const [requested, expected] of [[0, 0], [0.25, 0.25], [1, 1], [1.5, 1], [100, 1], [-0.5, 0], [-100, 0]]) {
    engine.setVolume(requested);
    // The docstring documents 0 (silent) to 1 (full); the clamp is the implementation's choice.
    assert.equal(engine.getVolume(), expected, `setVolume(${requested})`);
  }
  assert.equal(new AudioEngine({ volume: 0.7 }).getVolume(), 0.7);
});
