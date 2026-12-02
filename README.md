# retro-audio-engine

Procedural game sound effects via Web Audio API. No external files: phasers, explosions, alerts, victory fanfares synthesized on the fly.

## Installation

The package is not on the npm registry. Install it from this repository:

```bash
npm install github:lukeslp/retro-audio-engine
```

npm builds the TypeScript source during install. Bug reports and questions go to
[issues](https://github.com/lukeslp/retro-audio-engine/issues).

## Quick Start

```typescript
import { audioEngine } from 'retro-audio-engine';

audioEngine.playLaser();
audioEngine.playExplosion();
audioEngine.playVictory();

audioEngine.setVolume(0.5);
audioEngine.setEnabled(false); // mute
```

Volume zero silences newly triggered sounds. Volume and enabled settings do not
change sounds already playing.

## Sounds

**Weapons**
```typescript
audioEngine.playLaser();      // sci-fi beam
audioEngine.playTorpedo();    // deep launch thump
```

**Impacts**
```typescript
audioEngine.playExplosion();  // white noise burst
audioEngine.playHit();        // punchy damage
audioEngine.playShieldHit();  // metallic deflection
```

**Movement**
```typescript
audioEngine.playWarp();       // hyperspace sweep
audioEngine.playDock();       // gentle landing
audioEngine.playJump();       // platform bounce
```

**UI**
```typescript
audioEngine.playClick();      // select
audioEngine.playBeep();       // notification
audioEngine.playAlert(3);     // warning pulses
```

**Game State**
```typescript
audioEngine.playVictory();    // triumphant fanfare
audioEngine.playDefeat();     // sad game over
audioEngine.playCoin();       // pickup jingle
audioEngine.playPowerUp();    // shimmer
```

**Custom**
```typescript
audioEngine.playTone(440, 0.2, 'sine');
// frequency (Hz), duration (s), waveform
```

## Multiple Instances

```typescript
import { AudioEngine } from 'retro-audio-engine';

const sfx = new AudioEngine({ volume: 0.5 });
const ui = new AudioEngine({ volume: 0.3 });
```

## Browser Autoplay

Browsers block audio until user interaction. The engine resumes audio automatically when you trigger your first sound from a click handler:

```typescript
button.addEventListener('click', () => {
  audioEngine.playClick();
}, { once: true });
```

Or call `await audioEngine.resume();` from a user interaction handler to initialize
and resume audio before playing the first sound.

## Parameters

```typescript
audioEngine.playLaser(0.3);   // duration in seconds
audioEngine.playAlert(5);     // number of pulses
audioEngine.playTone(880, 0.5, 'square');
// waveforms: 'sine' | 'square' | 'sawtooth' | 'triangle'
```

## Game Integration

```typescript
import { audioEngine } from 'retro-audio-engine';

class Game {
  onShoot() { audioEngine.playLaser(); }
  onHit(killed: boolean) {
    killed ? audioEngine.playExplosion() : audioEngine.playHit();
  }
  onCoin() { audioEngine.playCoin(); }
  onGameOver(won: boolean) {
    won ? audioEngine.playVictory() : audioEngine.playDefeat();
  }
}
```

## Development

```bash
npm ci
npm run check
npm test
```

`npm test` builds the library and runs audio-control tests with a mock Web Audio
context. Audible output and browser autoplay behavior still require browser testing.

## License

MIT © Luke Steuber
