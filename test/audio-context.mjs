import assert from 'node:assert/strict';
import { afterEach, beforeEach } from 'node:test';

export function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let value = Math.imul(seed ^ (seed >>> 15), seed | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

class MockAudioParam {
  events = [];

  constructor(value) {
    this.value = value;
  }

  setValueAtTime(value, time) {
    this.events.push({ type: 'set', value, time });
  }

  linearRampToValueAtTime(value, time) {
    this.events.push({ type: 'linear', value, time });
  }

  exponentialRampToValueAtTime(value, time) {
    assert.ok(value > 0, 'exponential ramp targets must be positive');
    this.events.push({ type: 'exponential', value, time });
  }
}

class MockAudioNode {
  connections = [];

  constructor(kind) {
    this.kind = kind;
  }

  connect(destination) {
    this.connections.push(destination);
    return destination;
  }

  disconnect() {
    this.connections.length = 0;
  }
}

class MockSource extends MockAudioNode {
  starts = [];
  stops = [];

  start(time) {
    this.starts.push(time);
  }

  stop(time) {
    this.stops.push(time);
  }
}

class MockAudioBuffer {
  constructor(channels, length, sampleRate) {
    this.channels = Array.from({ length: channels }, () => new Float32Array(length));
    this.duration = this.channels[0].length / sampleRate;
  }

  getChannelData(channel) {
    return this.channels[channel];
  }
}

export class MockAudioContext {
  static instances = [];
  static deferResume = false;
  currentTime = 12.5;
  sampleRate = 8000;
  state = 'suspended';
  destination = {};
  nodes = [];
  buffers = [];
  resumeCalls = 0;
  pendingResumes = [];

  constructor() {
    MockAudioContext.instances.push(this);
  }

  get sources() {
    return this.nodes.filter((node) => node instanceof MockSource);
  }

  get starts() {
    return this.sources.reduce((total, source) => total + source.starts.length, 0);
  }

  get gains() {
    return this.nodes.filter((node) => node.kind === 'gain');
  }

  resume() {
    this.resumeCalls++;
    return new Promise((resolve) => {
      this.pendingResumes.push(resolve);
      if (!MockAudioContext.deferResume) this.finishResume();
    });
  }

  finishResume() {
    this.state = 'running';
    for (const resolve of this.pendingResumes.splice(0)) resolve();
  }

  recordNode(node) {
    this.nodes.push(node);
    return node;
  }

  createOscillator() {
    const oscillator = new MockSource('oscillator');
    oscillator.type = 'sine';
    oscillator.frequency = new MockAudioParam(440);
    return this.recordNode(oscillator);
  }

  createGain() {
    const node = new MockAudioNode('gain');
    node.gain = new MockAudioParam(1);
    return this.recordNode(node);
  }

  createBuffer(channels, length, sampleRate) {
    const buffer = new MockAudioBuffer(channels, length, sampleRate);
    this.buffers.push(buffer);
    return buffer;
  }

  createBufferSource() {
    const source = new MockSource('bufferSource');
    source.buffer = null;
    source.loop = false;
    return this.recordNode(source);
  }

  createBiquadFilter() {
    const filter = new MockAudioNode('filter');
    filter.type = 'lowpass';
    filter.frequency = new MockAudioParam(350);
    return this.recordNode(filter);
  }
}

export function mockAudioContext() {
  const originalAudioContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext');
  const originalRandom = Math.random;

  beforeEach(() => {
    MockAudioContext.instances = [];
    MockAudioContext.deferResume = false;
    globalThis.AudioContext = MockAudioContext;
    Math.random = seededRandom(0xe710510);
  });

  afterEach(() => {
    if (originalAudioContext) {
      Object.defineProperty(globalThis, 'AudioContext', originalAudioContext);
    } else {
      delete globalThis.AudioContext;
    }
    Math.random = originalRandom;
  });
}
