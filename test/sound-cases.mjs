export const sounds = [
  'playLaser', 'playPhaser', 'playTorpedo', 'playMissile',
  'playExplosion', 'playHit', 'playShieldHit', 'playWarp', 'playHyperspace',
  'playDock', 'playClick', 'playBeep', 'playAlert', 'playCriticalAlert',
  'playVictory', 'playLevelComplete', 'playDefeat', 'playGameOver',
  'playCoin', 'playPickup', 'playPowerUp', 'playJump', 'playTone',
];

export function play(engine, sound) {
  if (sound === 'playTone') engine.playTone(440);
  else engine[sound]();
}
