/**
 * Automated verification suite for LUNAR LANDER (1979 Atari Arcade).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const engine = require('./game.js');
const {
  LunarLanderGame,
  MISSIONS,
  WORLD_WIDTH,
  COIN_FUEL,
  PERFECT_FUEL_BONUS,
  CRASH_FUEL_PENALTY,
  generateTerrain,
  sampleTerrainAt,
  evaluateLanding
} = engine;

function testPwaAndManifest() {
  console.log('Testing: Fullscreen PWA manifest, icons, and SW cache isolation...');
  const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
  assert(html.includes('<link rel="manifest" href="manifest.webmanifest">'), 'index.html must link manifest.webmanifest');
  assert(html.includes('id="thrust-lever"'), 'index.html must include proportional thrust lever');

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.webmanifest'), 'utf8'));
  assert.strictEqual(manifest.display, 'fullscreen', 'Manifest must use fullscreen display mode');
  assert.strictEqual(manifest.scope, './', 'Manifest must scope to ./');
  assert(manifest.icons.some((i) => i.purpose === 'any') && manifest.icons.some((i) => i.purpose === 'maskable'), 'Manifest must provide any and maskable icons');

  for (const icon of manifest.icons) {
    const p = path.join(__dirname, icon.src);
    assert(fs.existsSync(p) && fs.statSync(p).size > 100, `Missing or empty icon: ${icon.src}`);
  }

  // Verify sw.js only deletes lunar-lander-1979-* caches
  const swCode = fs.readFileSync(path.join(__dirname, 'sw.js'), 'utf8');
  const deleted = [];
  let activateHandler = null;
  vm.runInNewContext(swCode, {
    self: {
      addEventListener: (type, fn) => { if (type === 'activate') activateHandler = fn; },
      skipWaiting: () => {},
      clients: { claim: () => {} }
    },
    caches: {
      keys: () => Promise.resolve(['lunar-lander-1979-v0', 'lunar-lander-1979-v1', 'asteroids-1979-v4']),
      delete: (k) => { deleted.push(k); return Promise.resolve(true); }
    },
    Promise
  });

  let pWait = null;
  activateHandler({ waitUntil: (p) => { pWait = p; } });
  return pWait.then(() => {
    assert.deepStrictEqual(deleted, ['lunar-lander-1979-v0'], 'SW must only clean old lunar-lander-1979-* caches');
    console.log('PASS: Fullscreen PWA manifest, icons, and SW isolation verified.');
  });
}

function testTerrainGenerator() {
  console.log('Testing: Seamless wrapping lunar terrain & landing pads...');
  const terrain = generateTerrain(197908, 1.0);
  assert.strictEqual(terrain.width, WORLD_WIDTH);
  assert(terrain.pads.length >= 6, 'Terrain must contain multiple landing pads');
  assert(terrain.pads.some((p) => p.mult === 5), 'Terrain must include high-value 5X landing pads');
  assert(terrain.pads.some((p) => p.mult === 2), 'Terrain must include wide 2X landing pads');

  // Verify seamless horizontal wrap at x=0 and x=WORLD_WIDTH
  const leftEdge = sampleTerrainAt(terrain, 0);
  const rightEdge = sampleTerrainAt(terrain, WORLD_WIDTH - 0.001);
  assert(Math.abs(leftEdge.y - rightEdge.y) < 1.0, 'Terrain must wrap seamlessly across WORLD_WIDTH');

  // Verify landing pads are strictly flat
  for (const pad of terrain.pads) {
    const s1 = sampleTerrainAt(terrain, pad.x1 + 2);
    const s2 = sampleTerrainAt(terrain, pad.x2 - 2);
    assert.strictEqual(Math.round(s1.y), pad.y, 'Pad start must be flat');
    assert.strictEqual(Math.round(s2.y), pad.y, 'Pad end must be flat');
    assert.strictEqual(s1.pad.id, pad.id, 'Pad sampling must detect pad');
  }
  console.log('PASS: Seamless wrapping lunar terrain and pads verified.');
}

function testLandingGrading() {
  console.log('Testing: Perfect landing, hard landing, and crash evaluation...');
  const terrain = generateTerrain(197908, 1.0);
  const pad5 = terrain.pads.find((p) => p.mult === 5);
  assert(pad5, 'Need 5X pad for test');

  // 1. Perfect landing on 5X pad -> 250 points + 50 bonus fuel
  const perfect = evaluateLanding({
    x: pad5.cx, y: pad5.y - 14, vx: 0.2, vy: 0.7, angle: 0.02, scale: 1.0
  }, terrain, MISSIONS[1]);
  assert.strictEqual(perfect.grade, 'perfect');
  assert.strictEqual(perfect.points, 250);
  assert.strictEqual(perfect.fuelDelta, PERFECT_FUEL_BONUS);

  // 2. Hard landing on 5X pad -> 75 points
  const hard = evaluateLanding({
    x: pad5.cx, y: pad5.y - 14, vx: 0.5, vy: 1.75, angle: 0.16, scale: 1.0
  }, terrain, MISSIONS[1]);
  assert.strictEqual(hard.grade, 'hard');
  assert.strictEqual(hard.points, 75);

  // 3. Fast crash -> 5 consolation points, -100 fuel penalty
  const crash = evaluateLanding({
    x: pad5.cx, y: pad5.y - 14, vx: 2.5, vy: 3.4, angle: 0.4, scale: 1.0
  }, terrain, MISSIONS[1]);
  assert.strictEqual(crash.grade, 'crash');
  assert.strictEqual(crash.points, 5);
  assert.strictEqual(crash.fuelDelta, -CRASH_FUEL_PENALTY);
  console.log('PASS: Perfect, hard, and crash landing grading verified.');
}

function testPhysicsZoomAbortAndCoinFuel() {
  console.log('Testing: Physics, rotation clamp, coin-for-fuel, ABORT burn, and auto-zoom...');
  const game = new LunarLanderGame(null, { headless: true });
  game.startGame();

  assert.strictEqual(game.mode, 'PLAYING');
  assert.strictEqual(game.fuel, COIN_FUEL);

  // Mid-flight insert coin immediately adds +750 fuel
  game.insertCoin();
  assert.strictEqual(game.fuel, COIN_FUEL * 2);

  // Proportional thrust burns fuel and opposes gravity
  const fuelBefore = game.fuel;
  const vyBefore = game.lander.vy;
  game.touchState.throttle = 1.0;
  for (let i = 0; i < 15; i++) game.step();
  assert(game.fuel < fuelBefore, 'Thrusting must consume fuel');
  assert(game.lander.vy < vyBefore, 'Full upward thrust must overcome lunar gravity');
  game.touchState.throttle = 0;

  // Authentic +/-90 degree rotation clamp
  game.touchState.right = true;
  for (let i = 0; i < 120; i++) game.step();
  assert(game.lander.angle <= Math.PI / 2 + 1e-6 && game.lander.angle > 1.4, 'Angle must clamp at +90 deg');
  game.touchState.right = false;

  // Emergency ABORT auto-levels the lander and fires full thrust
  const ok = game.triggerAbort();
  assert.strictEqual(ok, true, 'ABORT must activate when fuel available');
  for (let i = 0; i < 30; i++) game.step();
  assert(Math.abs(game.lander.angle) < 0.05, 'ABORT must auto-level the Lunar Module upright');
  assert(game.lander.thrust > 0.9, 'ABORT must engage full emergency thrust');

  // Auto-zoom triggers on low altitude (< 160) and stays zoomed until > 225 (hysteresis)
  game.abortTimer = 0;
  const pad = game.terrain.pads[0];
  game.lander.x = pad.cx;
  game.lander.y = pad.y - 100; // Alt = 86 < 160
  game.lander.vx = 0;
  game.lander.vy = 0;
  game._updateCamera();
  assert.strictEqual(game.isZoomed, true, 'Low altitude must trigger close-up DVG zoom');

  game.lander.y = pad.y - 205; // Alt = 191 (inside hysteresis band 160..225)
  game._updateCamera();
  assert.strictEqual(game.isZoomed, true, 'Zoom must remain active inside hysteresis band');

  game.lander.y = pad.y - 290; // Alt = 276 > 225
  game._updateCamera();
  assert.strictEqual(game.isZoomed, false, 'High altitude must return to wide overview');

  // Prime mission rotational momentum check
  game.missionIdx = 2; // PRIME MISSION
  game.startGame();
  game.touchState.right = true;
  for (let i = 0; i < 20; i++) game.step();
  game.touchState.right = false;
  const angAfterRelease = game.lander.angle;
  game.step();
  assert(game.lander.angle > angAfterRelease, 'PRIME mission must preserve rotational momentum after key release');

  console.log('PASS: Physics, fuel economy, ABORT burn, auto-zoom hysteresis, and Prime inertia verified.');
}

async function runAll() {
  await testPwaAndManifest();
  testTerrainGenerator();
  testLandingGrading();
  testPhysicsZoomAbortAndCoinFuel();
  console.log('\nALL 1979 LUNAR LANDER TESTS PASSED!');
}

runAll().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
