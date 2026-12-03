import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AudioEngine } from '../dist/index.js';
import { MockAudioContext, mockAudioContext } from './audio-context.mjs';
import { play, sounds } from './sound-cases.mjs';

mockAudioContext();

const volume = 0.65;

function record(method, ...args) {
  const engine = new AudioEngine({ volume });
  engine[method](...args);
  return MockAudioContext.instances.at(-1);
}

function stopTime(source) {
  if (source.kind === 'bufferSource' && source.stops.length === 0) {
    assert.equal(source.loop, false, 'a buffer without an explicit stop must not loop');
    assert.ok(source.buffer, 'the buffer source has audio data');
    return source.starts[0] + source.buffer.duration;
  }
  assert.equal(source.stops.length, 1, 'source has a scheduled stop');
  return source.stops[0];
}

function assertAutomation(events, start, stop) {
  assert.ok(events.length > 0, 'an initial automation point is scheduled');
  assert.equal(events[0].type, 'set');
  assert.equal(events[0].time, start);
  let previousTime = start;
  for (const { time, value } of events) {
    assert.ok(Number.isFinite(value), `non-finite value ${value}`);
    assert.ok(time >= previousTime && time <= stop, `event at ${time} falls outside its schedule`);
    previousTime = time;
  }
}

function assertSoundGraph(ctx, nodes = ctx.nodes) {
  const sources = nodes.filter(({ kind }) => kind === 'oscillator' || kind === 'bufferSource');
  assert.ok(sources.length > 0, 'the sound creates a source');
  const reached = new Set();

  for (const source of sources) {
    assert.equal(source.starts.length, 1);
    const [start] = source.starts;
    const stop = stopTime(source);
    assert.ok(Number.isFinite(start) && start >= ctx.currentTime, `invalid start ${start}`);
    assert.ok(Number.isFinite(stop) && stop > start, `invalid stop ${stop} for start ${start}`);

    const path = new Set();
    for (let node = source; node !== ctx.destination; [node] = node.connections) {
      assert.ok(nodes.includes(node) && !path.has(node), 'routing stays within this sound and has no cycles');
      // The README leaves topology open. Check the current one-output routes.
      assert.equal(node.connections.length, 1, `${node.kind} has a route to the destination`);
      path.add(node);
      reached.add(node);
    }

    const gains = [...path].filter(({ kind }) => kind === 'gain');
    assert.ok(gains.length > 0, 'the source is routed through its volume envelope');
    for (const node of gains) {
      const { events } = node.gain;
      assertAutomation(events, start, stop);
      assert.ok(events.some(({ value }) => value > 0), 'the gain envelope has an audible segment');
      for (const { value } of events) {
        assert.ok(value >= 0 && value <= volume, `gain ${value} is outside [0, ${volume}]`);
      }
      // The README gives no threshold. Allow a quiet nonzero exponential endpoint.
      assert.ok(events.at(-1).value <= volume * 0.02, 'the envelope ends near zero');
    }

    for (const { frequency } of path) {
      if (!frequency) continue;
      assertAutomation(frequency.events, start, stop);
      assert.ok(frequency.events.every(({ value }) => value > 0), 'frequencies must be positive');
    }
  }

  assert.equal(reached.size, nodes.length, 'all created nodes are on a source-to-destination path');
  return sources;
}

function frequencies(oscillator) {
  return oscillator.frequency.events.map(({ value }) => value);
}

function assertPitchDirection(pitches, direction) {
  assert.ok(pitches.length >= 2, 'there are distinct pitches to compare');
  for (let i = 1; i < pitches.length; i++) {
    const difference = pitches[i] - pitches[i - 1];
    assert.ok(difference * direction > 0, `unexpected pitch direction in ${pitches.join(', ')} Hz`);
  }
}

// Built-in waveforms are not specified by the README. Record the current
// oscillator choices as part of the requested scheduling coverage.
const sweeps = [
  ['playLaser', ['sawtooth'], -1],
  ['playTorpedo', ['sine'], -1],
  ['playHit', ['square'], -1],
  ['playShieldHit', ['triangle'], -1],
  ['playWarp', ['sine', 'sawtooth'], 1],
  ['playDock', ['sine'], -1],
  ['playJump', ['sine'], 1],
  ['playPowerUp', ['sine', 'triangle'], 1],
];

for (const [method, waveforms, direction] of sweeps) {
  test(`${method} routes an enveloped pitch sweep to the destination`, () => {
    const sources = assertSoundGraph(record(method));
    assert.deepEqual(sources.map(({ type }) => type).sort(), [...waveforms].sort());
    for (const source of sources) {
      assertPitchDirection(frequencies(source), direction);
      assert.ok(source.frequency.events.some(({ type }) => type !== 'set'), 'the pitch sweeps between values');
    }
    if (method === 'playTorpedo') {
      // Use a broad bass range since the docstring only promises a deep thump.
      assert.ok(frequencies(sources[0]).every((hz) => hz < 250));
    }
  });
}

test('laser and torpedo honor their duration options and documented defaults', () => {
  for (const [method, defaultDuration] of [['playLaser', 0.15], ['playTorpedo', 0.3]]) {
    for (const duration of [undefined, 0.47]) {
      const [source] = assertSoundGraph(record(method, duration));
      assert.ok(Math.abs(stopTime(source) - source.starts[0] - (duration ?? defaultDuration)) < 1e-12, method);
    }
  }
});

test('explosion routes a decaying noise buffer through a low-pass filter', () => {
  const ctx = record('playExplosion');
  const [source] = assertSoundGraph(ctx);
  assert.deepEqual(ctx.sources.map(({ kind }) => kind), ['bufferSource']);
  assert.ok(ctx.buffers.includes(source.buffer));
  const [filter] = source.connections;
  // The filter and its cutoff sweep are implementation choices for the burst.
  assert.equal(filter.type, 'lowpass');
  assertPitchDirection(frequencies(filter), -1);

  const samples = source.buffer.getChannelData(0);
  assert.ok(samples.every((sample) => Number.isFinite(sample) && Math.abs(sample) <= 1));
  assert.ok(samples.some((sample) => sample < 0) && samples.some((sample) => sample > 0));
  const quarter = Math.floor(samples.length / 4);
  const energy = (segment) => segment.reduce((total, sample) => total + sample ** 2, 0);
  assert.ok(quarter > 0 && energy(samples.slice(0, quarter)) > energy(samples.slice(-quarter)));
});

test('click has one pitch and beep has two distinct tones', () => {
  const click = assertSoundGraph(record('playClick'));
  const beep = assertSoundGraph(record('playBeep'));
  for (const sources of [click, beep]) {
    assert.deepEqual(sources.map(({ type }) => type), ['sine']);
  }
  assert.equal(frequencies(click[0]).length, 1);
  assert.equal(new Set(frequencies(beep[0])).size, 2);
  assert.ok(stopTime(click[0]) - click[0].starts[0] < stopTime(beep[0]) - beep[0].starts[0]);
});

function assertPulses(method, ...args) {
  const pulses = assertSoundGraph(record(method, ...args));
  let previousStop = -Infinity;
  for (const pulse of pulses) {
    assert.equal(pulse.type, 'square');
    assert.ok(pulse.starts[0] > previousStop, 'there is a pause between alert pulses');
    previousStop = stopTime(pulse);
  }
  return pulses.length;
}

test('alert schedules its default and requested numbers of pulses', () => {
  assert.equal(assertPulses('playAlert'), 3);
  for (const count of [1, 5, 8]) {
    assert.equal(assertPulses('playAlert', count), count);
  }
  // The critical alert promises more urgency. Its exact count is unspecified.
  assert.ok(assertPulses('playCriticalAlert') > assertPulses('playAlert'));
});

function noteNumber(hz) {
  return Math.round(69 + 12 * Math.log2(hz / 440));
}

function scheduledNotes(sources) {
  return sources.map((source, i) => {
    if (i > 0) assert.ok(source.starts[0] > sources[i - 1].starts[0]);
    const pitches = frequencies(source);
    assert.equal(pitches.length, 1);
    return pitches[0];
  });
}

for (const [method, waveform, direction] of [
  ['playVictory', 'sine', 1],
  ['playDefeat', 'sawtooth', -1],
  ['playCoin', 'sine', 1],
]) {
  test(`${method} schedules ordered notes at conventional pitches`, () => {
    const sources = assertSoundGraph(record(method));
    assert.ok(sources.every(({ type }) => type === waveform));
    const notes = scheduledNotes(sources);
    if (method === 'playCoin') assert.equal(notes.length, 2);
    assertPitchDirection(notes, direction);
    // Tuning is not specified. Allow whole-Hz rounding of equal-tempered notes.
    for (const hz of notes) {
      const equalTempered = 440 * 2 ** ((noteNumber(hz) - 69) / 12);
      assert.ok(Math.abs(hz - equalTempered) < 1, `${hz} Hz differs from ${equalTempered} Hz`);
    }
  });
}

test('defeat descends through G4, F4, E4 and C4, the notes its comment lists', () => {
  const notes = scheduledNotes(record('playDefeat').sources);
  assert.deepEqual(notes, [392, 349, 330, 262]);
  assert.deepEqual(notes.map(noteNumber), [67, 65, 64, 60]);
});

test('custom tone honors frequency, duration and each documented waveform', () => {
  for (const [frequency, duration, waveform] of [
    [440, 0.2, 'sine'],
    [880, 0.5, 'square'],
    [523.25, 0.37, 'sawtooth'],
    [220, 0.1, 'triangle'],
  ]) {
    const [source] = assertSoundGraph(record('playTone', frequency, duration, waveform));
    assert.equal(source.type, waveform);
    assert.deepEqual(frequencies(source), [frequency]);
    assert.ok(Math.abs(stopTime(source) - source.starts[0] - duration) < 1e-12, waveform);
  }
});

test('documented aliases schedule the same graph and automation as their canonical sounds', () => {
  const aliases = [
    ['playPhaser', 'playLaser', [0.32]],
    ['playMissile', 'playTorpedo', [0.41]],
    ['playHyperspace', 'playWarp', []],
    ['playLevelComplete', 'playVictory', []],
    ['playGameOver', 'playDefeat', []],
    ['playPickup', 'playCoin', []],
  ];
  for (const [alias, method, args] of aliases) {
    assert.deepEqual(record(alias, ...args).nodes, record(method, ...args).nodes, alias);
  }
});

test('rapid sound calls reuse the context and leave no retained nodes in the engine', () => {
  const engine = new AudioEngine({ volume });
  const finishedNodes = new Set();
  for (let i = 0; i < 15; i++) {
    for (const sound of sounds) {
      assert.doesNotThrow(() => play(engine, sound), sound);
      assert.equal(MockAudioContext.instances.length, 1, sound);
      const [ctx] = MockAudioContext.instances;
      const sources = assertSoundGraph(ctx);
      // This is a deliberately generous observation window for short effects.
      assert.ok(sources.every((source) => stopTime(source) < ctx.currentTime + 10), sound);
      // Drop the recorder's references before checking retention by the engine.
      for (const object of [...ctx.nodes.splice(0), ...ctx.buffers.splice(0)]) {
        assert.ok(!finishedNodes.has(object), `${sound} reuses an earlier sound's node or buffer`);
        finishedNodes.add(object);
      }
    }
  }

  // Walk ordinary object references to catch engine-owned retention. Native
  // Web Audio graph lifetime and garbage collection are outside the mock.
  const visited = new Set();
  const pending = [engine];
  while (pending.length > 0) {
    const object = pending.pop();
    if (!object || typeof object !== 'object' || visited.has(object)) continue;
    assert.ok(!finishedNodes.has(object), 'the engine retained a node or buffer from the burst');
    visited.add(object);
    if (object instanceof Map) {
      for (const [key, value] of object) pending.push(key, value);
    } else if (object instanceof Set) {
      for (const value of object) pending.push(value);
    } else {
      pending.push(...Object.values(object));
    }
  }
});
