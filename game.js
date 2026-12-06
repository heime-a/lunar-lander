/**
 * LUNAR LANDER (1979 Atari Arcade Recreation)
 *
 * Faithful 60Hz fixed-timestep arcade simulation featuring:
 * - Authentic 1979 DVG monochrome XY vector Lunar Module, jagged scrolling lunar mountains,
 *   blinking 2X/3X/4X/5X landing pads, and automatic close-up terrain ZOOM on approach
 * - True fuel-based arcade economy (750 fuel per coin, insert coin mid-flight for +750 fuel,
 *   +50 bonus fuel for Perfect Landings, -100 fuel penalty on crash)
 * - Authentic 4 Atari missions: TRAINING, CADET, PRIME (rotational inertia), COMMAND
 * - Proportional 0..100% rocket throttle (vertical touch lever, analog triggers, ramped keys)
 *   plus dedicated ABORT emergency auto-leveling burn button
 * - Live Atari telemetry HUD: SCORE, TIME, FUEL, ALTITUDE, HORIZONTAL & VERTICAL SPEED
 * - Attract mode autopilot demo & persistent Top-10 High Scores with 3-letter initial entry
 */
(function (global) {
  'use strict';

  const Vectors = global.LunarVectors || (typeof require === 'function' ? require('./vectors.js') : null);
  const LunarAudio = global.LunarAudio || (typeof require === 'function' ? require('./audio.js') : null);

  const {
    LOGICAL_WIDTH: W,
    LOGICAL_HEIGHT: H,
    LANDER_FOOT_Y,
    LANDER_FOOT_HALF_W,
    LANDER_TOP_Y,
    LANDER_DEBRIS_SEGMENTS,
    VectorRenderer
  } = Vectors;

  const FIXED_DT = 1 / 60;
  const WORLD_WIDTH = 3072; // 3 full screens of seamless wrapping lunar terrain
  const COIN_FUEL = 750;
  const LOW_FUEL_THRESHOLD = 200;
  const PERFECT_FUEL_BONUS = 50;
  const CRASH_FUEL_PENALTY = 100;
  const MAX_ANGLE = Math.PI / 2; // Authentic 1979 Atari +/-90 deg clamp
  const HIGH_SCORE_KEY = 'lunar_lander_1979_high_scores_v1';
  const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ';

  // HUD velocity scaling: 1.0 logical px/frame -> 20 ft/s on authentic Atari HUD
  const SPEED_HUD_SCALE = 20;

  // Authentic 4 Atari Lunar Lander Mission profiles
  const MISSIONS = [
    {
      id: 0,
      name: 'TRAINING MISSION',
      shortName: 'TRAINING',
      gravity: 0.019,
      thrustPower: 0.058,
      rotInertia: false,
      rotSpeed: 0.036,
      rotAccel: 0.0022,
      fuelRate: 0.24,
      padWidthScale: 1.15,
      wind: 0
    },
    {
      id: 1,
      name: 'CADET MISSION',
      shortName: 'CADET',
      gravity: 0.025,
      thrustPower: 0.064,
      rotInertia: false,
      rotSpeed: 0.038,
      rotAccel: 0.0024,
      fuelRate: 0.28,
      padWidthScale: 1.0,
      wind: 0
    },
    {
      id: 2,
      name: 'PRIME MISSION',
      shortName: 'PRIME',
      gravity: 0.030,
      thrustPower: 0.070,
      rotInertia: true,
      rotSpeed: 0.055,
      rotAccel: 0.0019,
      fuelRate: 0.31,
      padWidthScale: 0.92,
      wind: 0
    },
    {
      id: 3,
      name: 'COMMAND MISSION',
      shortName: 'COMMAND',
      gravity: 0.035,
      thrustPower: 0.075,
      rotInertia: true,
      rotSpeed: 0.060,
      rotAccel: 0.0020,
      fuelRate: 0.34,
      padWidthScale: 0.84,
      wind: 0.0018
    }
  ];

  const CRASH_QUIPS = [
    'YOU JUST CREATED A TWO MILE CRATER',
    'AUXILIARY FUEL TANKS DESTROYED',
    'THAT WAS NOT A SOFT LANDING',
    'MISSION CONTROL LOST TELEMETRY',
    'LUNAR MODULE DESTROYED ON IMPACT'
  ];

  // ---------------------------------------------------------------------------
  // Utility helpers
  // ---------------------------------------------------------------------------
  function wrapWorldX(x) {
    let r = x % WORLD_WIDTH;
    if (r < 0) r += WORLD_WIDTH;
    return r;
  }

  function shortestWrappedDeltaX(fromX, toX) {
    let dx = toX - fromX;
    if (dx > WORLD_WIDTH / 2) dx -= WORLD_WIDTH;
    if (dx < -WORLD_WIDTH / 2) dx += WORLD_WIDTH;
    return dx;
  }

  function clamp(val, min, max) {
    return val < min ? min : (val > max ? max : val);
  }

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function formatTime(totalSeconds) {
    const secs = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function formatNumber(n, pad) {
    const val = Math.max(0, Math.round(n));
    return pad ? String(val).padStart(pad, '0') : String(val);
  }

  // ---------------------------------------------------------------------------
  // Procedural Authentic 1979 Jagged Lunar Mountain Range & Landing Pads
  // ---------------------------------------------------------------------------
  function generateTerrain(seed, padWidthScale) {
    const rng = mulberry32(seed || 197908);
    const scale = padWidthScale || 1.0;

    // 7 varied landing zones distributed across the 3072-unit seamless lunar horizon
    const padSpecs = [
      { cx: 250,  mult: 2, baseW: 94,  minY: 615, maxY: 685 },
      { cx: 660,  mult: 4, baseW: 54,  minY: 540, maxY: 665 },
      { cx: 1090, mult: 3, baseW: 72,  minY: 575, maxY: 680 },
      { cx: 1520, mult: 5, baseW: 42,  minY: 640, maxY: 706 }, // Deep tight canyon 5X!
      { cx: 1960, mult: 2, baseW: 98,  minY: 605, maxY: 675 },
      { cx: 2410, mult: 4, baseW: 52,  minY: 485, maxY: 590 }, // High mountain ridge 4X!
      { cx: 2810, mult: 5, baseW: 44,  minY: 625, maxY: 702 }  // Craggy crater 5X!
    ];

    const pads = padSpecs.map((spec, idx) => {
      const jitterX = (rng() - 0.5) * 90;
      const w = Math.round(Math.max(36, spec.baseW * scale));
      const cx = clamp(spec.cx + jitterX, 110, WORLD_WIDTH - 110);
      const y = Math.round(spec.minY + rng() * (spec.maxY - spec.minY));
      return {
        id: idx,
        x1: Math.round(cx - w / 2),
        x2: Math.round(cx + w / 2),
        cx: Math.round(cx),
        y,
        width: w,
        mult: spec.mult
      };
    }).sort((a, b) => a.x1 - b.x1);

    // Ensure non-overlapping margins between adjacent pads
    for (let i = 1; i < pads.length; i++) {
      if (pads[i].x1 < pads[i - 1].x2 + 120) {
        const shift = (pads[i - 1].x2 + 120) - pads[i].x1;
        pads[i].x1 += shift;
        pads[i].x2 += shift;
        pads[i].cx += shift;
      }
    }

    const points = [];
    const startEdgeY = Math.round(520 + rng() * 110);
    points.push({ x: 0, y: startEdgeY });

    // Build craggy Atari vector mountain ridges between each pad
    function addMountainSpan(xStart, yStart, xEnd, yEnd, highPeakBias) {
      const span = xEnd - xStart;
      if (span <= 24) return;
      const numSegs = Math.max(3, Math.round(span / (38 + rng() * 24)));
      const peakIdx = Math.max(1, Math.min(numSegs - 1, Math.floor(numSegs * (0.3 + rng() * 0.4))));
      const peakY = highPeakBias
        ? Math.round(375 + rng() * 95)
        : Math.round(420 + rng() * 145);

      for (let i = 1; i < numSegs; i++) {
        const t = i / numSegs;
        const x = Math.round(xStart + span * t + (rng() - 0.5) * (span / numSegs) * 0.35);
        const clampedX = clamp(x, xStart + 10, xEnd - 10);
        // Arch up toward peakIdx then drop down cleanly to pad rim
        const baseLine = yStart + (yEnd - yStart) * t;
        const ridgeEnvelope = 1 - Math.abs(i - peakIdx) / Math.max(1, numSegs * 0.65);
        const lift = Math.max(0, ridgeEnvelope) * (baseLine - peakY);
        const crag = (rng() - 0.5) * 76;
        const y = Math.round(clamp(baseLine - lift + crag, 365, 718));
        if (clampedX > points[points.length - 1].x + 6) {
          points.push({ x: clampedX, y });
        }
      }
    }

    let cursorX = 0;
    let cursorY = startEdgeY;

    for (let i = 0; i < pads.length; i++) {
      const pad = pads[i];
      const dramatic = pad.mult >= 4;
      addMountainSpan(cursorX, cursorY, pad.x1, pad.y, dramatic);
      // Exact horizontal landing pad vertices
      points.push({ x: pad.x1, y: pad.y, padId: pad.id });
      points.push({ x: pad.x2, y: pad.y, padId: pad.id });
      cursorX = pad.x2;
      cursorY = pad.y;
    }

    // Wrap cleanly back to WORLD_WIDTH at startEdgeY so horizontal scrolling is seamless!
    addMountainSpan(cursorX, cursorY, WORLD_WIDTH, startEdgeY, true);
    points.push({ x: WORLD_WIDTH, y: startEdgeY });

    // Generate twinkling background stars above the mountain horizon
    const stars = [];
    for (let i = 0; i < 85; i++) {
      stars.push({
        x: rng() * WORLD_WIDTH,
        y: 88 + rng() * 320,
        phase: rng() * Math.PI * 2,
        brightness: 0.28 + rng() * 0.45
      });
    }

    return { points, pads, stars, width: WORLD_WIDTH };
  }

  /**
   * Sample terrain height, slope, and active landing pad at any world X coordinate.
   */
  function sampleTerrainAt(terrain, rawX) {
    const x = wrapWorldX(rawX);
    const pts = terrain.points;

    // Binary search for segment [pts[lo], pts[lo+1]] containing x
    let lo = 0;
    let hi = pts.length - 2;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (x < pts[mid].x) {
        hi = mid - 1;
      } else if (x > pts[mid + 1].x) {
        lo = mid + 1;
      } else {
        lo = mid;
        break;
      }
    }
    const idx = clamp(lo, 0, pts.length - 2);
    const p1 = pts[idx];
    const p2 = pts[idx + 1];
    const dx = Math.max(0.0001, p2.x - p1.x);
    const t = clamp((x - p1.x) / dx, 0, 1);
    const y = p1.y + (p2.y - p1.y) * t;
    const slope = (p2.y - p1.y) / dx;

    let pad = null;
    for (let i = 0; i < terrain.pads.length; i++) {
      const p = terrain.pads[i];
      if (x >= p.x1 - 3 && x <= p.x2 + 3) {
        pad = p;
        break;
      }
    }

    return { y, slope, pad };
  }

  /**
   * Evaluate touchdown outcome according to authentic 1979 Atari Lunar Lander rules.
   */
  function evaluateLanding(lander, terrain, mission) {
    const angleDeg = Math.abs(lander.angle) * (180 / Math.PI);
    const vy = Math.abs(lander.vy);
    const vx = Math.abs(lander.vx);

    const cos = Math.cos(lander.angle);
    const sin = Math.sin(lander.angle);
    const scale = lander.scale || 1.0;

    const leftFootX = lander.x + (-LANDER_FOOT_HALF_W * cos - LANDER_FOOT_Y * sin) * scale;
    const rightFootX = lander.x + (LANDER_FOOT_HALF_W * cos - LANDER_FOOT_Y * sin) * scale;

    const leftSample = sampleTerrainAt(terrain, leftFootX);
    const rightSample = sampleTerrainAt(terrain, rightFootX);
    const centerSample = sampleTerrainAt(terrain, lander.x);

    const onSamePad = !!(leftSample.pad && rightSample.pad && leftSample.pad.id === rightSample.pad.id);
    const pad = onSamePad ? leftSample.pad : null;
    const flatRoughGround = !pad && Math.abs(leftSample.slope) <= 0.14 && Math.abs(rightSample.slope) <= 0.14 && Math.abs(leftSample.y - rightSample.y) <= 3.5;

    // Slight forgiveness in Training mode
    const trainBonus = mission && mission.id === 0 ? 1.15 : 1.0;

    if (pad) {
      if (angleDeg <= 7.5 * trainBonus && vy <= 1.25 * trainBonus && vx <= 0.85 * trainBonus) {
        return {
          grade: 'perfect',
          points: 50 * pad.mult,
          fuelDelta: PERFECT_FUEL_BONUS,
          pad,
          title: 'CONGRATULATIONS',
          subtitle: 'A PERFECT LANDING',
          detail: `${50 * pad.mult} POINTS   +${PERFECT_FUEL_BONUS} FUEL UNITS`
        };
      }
      if (angleDeg <= 14.5 * trainBonus && vy <= 2.15 * trainBonus && vx <= 1.45 * trainBonus) {
        const hardFuel = mission && mission.id === 0 ? 15 : 0;
        return {
          grade: 'hard',
          points: 15 * pad.mult,
          fuelDelta: hardFuel,
          pad,
          title: 'HARD LANDING',
          subtitle: 'LANDING GEAR DAMAGED',
          detail: hardFuel > 0
            ? `${15 * pad.mult} POINTS   +${hardFuel} FUEL UNITS`
            : `${15 * pad.mult} POINTS`
        };
      }
    } else if (flatRoughGround) {
      if (angleDeg <= 6.5 && vy <= 1.1 && vx <= 0.65) {
        return {
          grade: 'hard',
          points: 15,
          fuelDelta: 0,
          pad: null,
          title: 'SAFE LANDING OFF PAD',
          subtitle: 'NO PAD MULTIPLIER',
          detail: '15 POINTS'
        };
      }
    }

    const quip = CRASH_QUIPS[Math.floor(Math.abs(lander.x + lander.y * 7)) % CRASH_QUIPS.length];
    return {
      grade: 'crash',
      points: 5,
      fuelDelta: -CRASH_FUEL_PENALTY,
      pad: centerSample.pad,
      title: 'YOU CRASHED',
      subtitle: quip,
      detail: `${CRASH_FUEL_PENALTY} FUEL UNITS LOST`
    };
  }

  // ---------------------------------------------------------------------------
  // High Score Persistence
  // ---------------------------------------------------------------------------
  function loadHighScores() {
    const defaults = [
      { initials: 'EL ', score: 2450 },
      { initials: 'RL ', score: 1900 },
      { initials: 'ATA', score: 1550 },
      { initials: 'RI ', score: 1200 },
      { initials: 'LEM', score: 950 },
      { initials: 'DVG', score: 750 },
      { initials: 'APO', score: 600 },
      { initials: 'LLO', score: 450 },
      { initials: 'MAX', score: 300 },
      { initials: 'ACE', score: 150 }
    ];
    try {
      if (!global.localStorage) return defaults;
      const raw = global.localStorage.getItem(HIGH_SCORE_KEY);
      if (!raw) return defaults;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) return defaults;
      return parsed
        .filter((e) => e && typeof e.score === 'number' && typeof e.initials === 'string')
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
    } catch (_) {
      return defaults;
    }
  }

  function saveHighScores(list) {
    try {
      if (!global.localStorage) return;
      global.localStorage.setItem(HIGH_SCORE_KEY, JSON.stringify(list.slice(0, 10)));
    } catch (_) {
      // Ignore quota / privacy mode errors
    }
  }

  // ---------------------------------------------------------------------------
  // Main 1979 Atari Lunar Lander Arcade Engine
  // ---------------------------------------------------------------------------
  class LunarLanderGame {
    constructor(canvas, options) {
      this.headless = !!(options && options.headless);
      this.renderer = canvas ? new VectorRenderer(canvas) : null;
      this.audio = !this.headless && LunarAudio ? new LunarAudio() : {
        unlock() {},
        setMuted() {},
        setThrust() {},
        setRotating() {},
        stopAllContinuous() {},
        playLowFuelBeep() {},
        playExplosion() {},
        playLanding() {},
        playAbort() {},
        playCoin() {},
        playBlip() {},
        muted: false
      };

      this.highScores = loadHighScores();
      this.missionIdx = 0; // Default: TRAINING MISSION
      this.credits = 0;

      // Mode: 'ATTRACT' | 'PLAYING' | 'RESULT' | 'GAME_OVER' | 'HIGH_SCORE_ENTRY'
      this.mode = 'ATTRACT';
      this.paused = false;

      // Session telemetry
      this.score = 0;
      this.fuel = 0;
      this.elapsedSeconds = 0;
      this.landingsCount = 0;
      this.sectorSeed = 197908;

      // Timers & counters
      this.frameCount = 0;
      this.attractTimer = 0;
      this.attractShowScores = false;
      this.resultTimer = 0;
      this.resultInfo = null;
      this.gameOverTimer = 0;
      this.lowFuelBeepTimer = 0;
      this.outOfFuelWarning = false;

      // World & entities
      this.terrain = generateTerrain(this.sectorSeed, this.mission.padWidthScale);
      this.lander = null;
      this.debris = [];
      this.particles = [];
      this.abortTimer = 0;

      // Authentic Atari DVG Zoom Camera state
      this.zoom = 1.0;
      this.zoomTarget = 1.0;
      this.isZoomed = false;
      this.camX = 512;
      this.camY = H / 2;

      // Guarded restart
      this.restartArmed = false;
      this.restartArmTimer = 0;

      // High-score entry state
      this.hsEntry = null;

      // Input state
      this.keyState = {};
      this.touchState = { left: false, right: false, abort: false, throttle: 0 };
      this.keyboardThrottle = 0;
      this.prevInput = { left: false, right: false, abort: false, start: false, coin: false, mission: false };
      this.gamepadConnected = false;

      // Spawn attract autopilot lander
      this._spawnLander(true);

      this.lastTimestamp = 0;
      this.accumulator = 0;
      this._loop = this._loop.bind(this);

      if (!this.headless && typeof document !== 'undefined') {
        this._bindEvents();
        this._syncMissionUi();
        requestAnimationFrame(this._loop);
      }
    }

    get mission() {
      return MISSIONS[this.missionIdx] || MISSIONS[0];
    }

    get highScore() {
      return this.highScores.length > 0 ? this.highScores[0].score : 0;
    }

    // -------------------------------------------------------------------------
    // Arcade Coin, Mission & Session Flow
    // -------------------------------------------------------------------------
    insertCoin() {
      this.audio.unlock();
      this.audio.playCoin();

      // Authentic 1979 Atari Lunar Lander: inserting a coin mid-flight immediately buys +750 fuel!
      if (this.mode === 'PLAYING' || this.mode === 'RESULT') {
        this.fuel += COIN_FUEL;
        this.outOfFuelWarning = false;
        return;
      }

      this.credits = Math.min(99, this.credits + 1);
      this.attractShowScores = false;
      this.attractTimer = 0;
    }

    cycleMission(delta) {
      this.audio.unlock();
      this.audio.playBlip();
      const step = delta === -1 ? -1 : 1;
      this.missionIdx = (this.missionIdx + step + MISSIONS.length) % MISSIONS.length;
      this._syncMissionUi();
      if (this.mode === 'ATTRACT') {
        this.terrain = generateTerrain(this.sectorSeed, this.mission.padWidthScale);
        this._spawnLander(true);
      }
    }

    startGame() {
      this.audio.unlock();
      this.audio.playBlip();
      this.paused = false;
      this._setRestartArmed(false);
      this._syncPauseUi();

      const coinsUsed = Math.max(1, this.credits);
      this.credits = 0;

      this.score = 0;
      this.fuel = coinsUsed * COIN_FUEL;
      this.elapsedSeconds = 0;
      this.landingsCount = 0;
      this.outOfFuelWarning = false;
      this.resultInfo = null;
      this.resultTimer = 0;
      this.hsEntry = null;

      this.sectorSeed = (Date.now() & 0xfffffff) ^ 0x1979;
      this.terrain = generateTerrain(this.sectorSeed, this.mission.padWidthScale);
      this.mode = 'PLAYING';
      this._spawnLander(false);
    }

    _nextSector() {
      this.sectorSeed = (this.sectorSeed + 7919) >>> 0;
      this.terrain = generateTerrain(this.sectorSeed, this.mission.padWidthScale);
      this.mode = 'PLAYING';
      this.resultInfo = null;
      this._spawnLander(false);
    }

    _spawnLander(isAttract) {
      // Choose an interesting starting X slightly upwind of a 2X/3X pad
      const targetPad = this.terrain.pads[isAttract ? 0 : (this.landingsCount % this.terrain.pads.length)];
      const spawnX = wrapWorldX((targetPad ? targetPad.cx : 400) - 240);
      this.lander = {
        x: spawnX,
        y: 122,
        vx: 1.55, // Authentic initial orbital horizontal velocity moving right!
        vy: 0.15,
        angle: 0,
        angVel: 0,
        thrust: 0,
        scale: 1.0,
        alive: true,
        landed: false,
        isAttract: !!isAttract,
        targetPadId: targetPad ? targetPad.id : 0
      };
      this.debris = [];
      this.particles = [];
      this.abortTimer = 0;
      this.keyboardThrottle = 0;

      // Reset camera cleanly to wide orbital overview
      this.zoom = 1.0;
      this.zoomTarget = 1.0;
      this.isZoomed = false;
      this.camX = wrapWorldX(spawnX + 180);
      this.camY = H / 2;
      this.audio.stopAllContinuous();
    }

    triggerAbort() {
      if (this.mode !== 'PLAYING' || this.paused || !this.lander || !this.lander.alive) return false;
      if (this.abortTimer > 0 || this.fuel <= 5) return false;
      this.abortTimer = 84; // ~1.4 seconds of emergency auto-leveling full thrust
      this.audio.playAbort();
      return true;
    }

    // -------------------------------------------------------------------------
    // Core 60Hz Fixed-Timestep Simulation
    // -------------------------------------------------------------------------
    step() {
      this.frameCount++;

      // Tick restart confirmation timeout
      if (this.restartArmed) {
        this.restartArmTimer--;
        if (this.restartArmTimer <= 0) {
          this._setRestartArmed(false);
        }
      }

      const inp = this._readInputs();

      // Handle start / coin / mission edge triggers
      if (inp.coinPressed) {
        this.insertCoin();
      }
      if (inp.missionPressed && (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER')) {
        this.cycleMission(1);
      }
      if (inp.startPressed) {
        if (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER') {
          this.startGame();
          return;
        } else if (this.mode === 'PLAYING') {
          this._togglePause();
          return;
        }
      }

      if (this.paused && this.mode === 'PLAYING') {
        this.audio.stopAllContinuous();
        return;
      }

      if (this.mode === 'HIGH_SCORE_ENTRY') {
        this._stepHighScoreEntry(inp);
        return;
      }

      if (this.mode === 'ATTRACT') {
        this._stepAttract();
        return;
      }

      if (this.mode === 'GAME_OVER') {
        this.audio.stopAllContinuous();
        this._stepDebrisAndParticles();
        this.gameOverTimer--;
        if (this.gameOverTimer <= 0) {
          this.mode = 'ATTRACT';
          this.attractShowScores = true;
          this.attractTimer = 0;
          this._spawnLander(true);
        }
        return;
      }

      if (this.mode === 'RESULT') {
        this.audio.stopAllContinuous();
        this._stepDebrisAndParticles();
        this.resultTimer--;
        if (this.resultTimer <= 0) {
          if (this.fuel <= 0) {
            this._enterGameOver();
          } else {
            this._nextSector();
          }
        }
        return;
      }

      // Active PLAYING mode
      this.elapsedSeconds += FIXED_DT;
      if (inp.abortPressed) {
        this.triggerAbort();
      }
      this._stepLanderPhysics(inp);
      this._stepDebrisAndParticles();
      this._updateCamera();
      this._updateLowFuelAlarm();
    }

    _stepAttract() {
      this.audio.stopAllContinuous();
      this.attractTimer++;
      if (this.attractTimer >= 540) {
        this.attractTimer = 0;
        this.attractShowScores = !this.attractShowScores;
      }

      if (!this.lander || !this.lander.alive || this.lander.landed) {
        this._stepDebrisAndParticles();
        if (this.frameCount % 180 === 0) {
          this.sectorSeed = (this.sectorSeed + 137) >>> 0;
          this.terrain = generateTerrain(this.sectorSeed, this.mission.padWidthScale);
          this._spawnLander(true);
        }
        return;
      }

      // Autopilot demo steers smoothly onto target landing pad
      const pad = this.terrain.pads[this.lander.targetPadId] || this.terrain.pads[0];
      const dx = shortestWrappedDeltaX(this.lander.x, pad.cx);
      const alt = this.getAltitude();

      const desiredVx = clamp(dx * 0.012, -1.6, 1.6);
      const vxErr = desiredVx - this.lander.vx;
      const desiredAngle = clamp(vxErr * 0.45, -0.52, 0.52);

      let left = false;
      let right = false;
      if (this.lander.angle < desiredAngle - 0.03) right = true;
      else if (this.lander.angle > desiredAngle + 0.03) left = true;

      const targetVy = alt < 40 ? 0.55 : (alt < 120 ? 0.9 : 1.35);
      let throttle = 0;
      if (this.lander.vy > targetVy || Math.abs(vxErr) > 0.35) {
        throttle = clamp((this.lander.vy - targetVy) * 1.1 + 0.48, 0.25, 0.92);
      }

      this._stepLanderPhysics({ left, right, throttle, abortPressed: false }, true);
      this._updateCamera();
    }

    _stepLanderPhysics(inp, isAttractDemo) {
      const lander = this.lander;
      if (!lander || !lander.alive) return;

      const m = this.mission;
      let throttle = inp.throttle || 0;
      let rotating = false;

      // Emergency ABORT overrides rotation & throttle to level out and climb!
      if (this.abortTimer > 0 && !isAttractDemo) {
        this.abortTimer--;
        // Auto-level smoothly toward upright (0 rad)
        const levelStep = 0.085;
        if (Math.abs(lander.angle) <= levelStep) {
          lander.angle = 0;
        } else {
          lander.angle -= Math.sign(lander.angle) * levelStep;
        }
        lander.angVel = 0;
        throttle = this.fuel > 0 ? 1.0 : 0;
      } else {
        // Rotation control (authentic +/- 90 deg clamp)
        const dir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
        rotating = dir !== 0;

        if (m.rotInertia && !isAttractDemo) {
          lander.angVel += dir * m.rotAccel;
          lander.angVel = clamp(lander.angVel, -m.rotSpeed, m.rotSpeed);
          lander.angle += lander.angVel;
          if (lander.angle < -MAX_ANGLE) {
            lander.angle = -MAX_ANGLE;
            lander.angVel = 0;
          } else if (lander.angle > MAX_ANGLE) {
            lander.angle = MAX_ANGLE;
            lander.angVel = 0;
          }
        } else {
          lander.angVel = dir * m.rotSpeed;
          lander.angle = clamp(lander.angle + lander.angVel, -MAX_ANGLE, MAX_ANGLE);
        }
      }

      // Fuel check & consumption (quantize into 8 crisp Atari thrust steps internally for feel)
      if (!isAttractDemo) {
        if (this.fuel <= 0) {
          throttle = 0;
          this.outOfFuelWarning = true;
        } else if (throttle > 0.02) {
          const step8 = Math.max(1, Math.min(8, Math.round(throttle * 8))) / 8;
          throttle = step8;
          const burn = step8 * m.fuelRate * (this.abortTimer > 0 ? 1.45 : 1.0);
          this.fuel = Math.max(0, this.fuel - burn);
          if (this.fuel <= 0) {
            this.outOfFuelWarning = true;
          }
        } else {
          throttle = 0;
        }
      }

      lander.thrust = throttle;

      // Apply thrust vector (angle = 0 thrusts straight UP, -Y)
      if (throttle > 0) {
        const accel = throttle * m.thrustPower;
        lander.vx += Math.sin(lander.angle) * accel;
        lander.vy -= Math.cos(lander.angle) * accel;
      }

      // Lunar gravity + optional Command mission high-altitude drift
      lander.vy += m.gravity;
      if (m.wind && !isAttractDemo && lander.y < 420) {
        lander.vx += Math.sin(this.frameCount * 0.008) * m.wind;
      }

      // Clamp terminal speeds so HUD digits stay clean and physics never tunnels
      lander.vx = clamp(lander.vx, -6.5, 6.5);
      lander.vy = clamp(lander.vy, -5.5, 6.5);

      // Integrate position with seamless horizontal lunar wrap
      lander.x = wrapWorldX(lander.x + lander.vx);
      lander.y += lander.vy;

      // Soft upper orbital ceiling (keep lander visible beneath HUD)
      if (lander.y < 68) {
        lander.y = 68;
        if (lander.vy < 0) lander.vy = 0;
      }

      // Drive proportional rocket engine & RCS audio
      if (!isAttractDemo) {
        this.audio.setThrust(throttle);
        this.audio.setRotating(rotating && this.fuel > 0);
      }

      // Check lunar surface contact across hull & both landing footpads
      if (this._checkTerrainContact()) {
        this._handleTouchdown(isAttractDemo);
      }
    }

    _checkTerrainContact() {
      const lander = this.lander;
      const cos = Math.cos(lander.angle);
      const sin = Math.sin(lander.angle);
      const s = lander.scale || 1.0;

      // Sample 5 hull/footpad contact points
      const probePoints = [
        [-LANDER_FOOT_HALF_W, LANDER_FOOT_Y],
        [LANDER_FOOT_HALF_W, LANDER_FOOT_Y],
        [0, LANDER_FOOT_Y],
        [-8, -7],
        [8, -7],
        [0, LANDER_TOP_Y]
      ];

      for (let i = 0; i < probePoints.length; i++) {
        const lx = probePoints[i][0] * s;
        const ly = probePoints[i][1] * s;
        const wx = lander.x + lx * cos - ly * sin;
        const wy = lander.y + lx * sin + ly * cos;
        const ground = sampleTerrainAt(this.terrain, wx);
        if (wy >= ground.y) {
          return true;
        }
      }
      return false;
    }

    _handleTouchdown(isAttractDemo) {
      const lander = this.lander;
      const outcome = evaluateLanding(lander, this.terrain, this.mission);

      if (isAttractDemo) {
        lander.thrust = 0;
        lander.vx = 0;
        lander.vy = 0;
        lander.landed = true;
        if (outcome.grade === 'crash') {
          lander.alive = false;
          this._spawnCrashDebris(lander);
        } else {
          const g = sampleTerrainAt(this.terrain, lander.x);
          lander.y = g.y - LANDER_FOOT_Y * (lander.scale || 1.0);
          lander.angle = 0;
        }
        return;
      }

      this.audio.stopAllContinuous();
      this.abortTimer = 0;
      this.score += outcome.points;
      this.fuel = Math.max(0, this.fuel + outcome.fuelDelta);
      this.resultInfo = outcome;
      this.resultTimer = 195; // ~3.25 seconds to read authentic Atari landing message
      this.mode = 'RESULT';

      if (outcome.grade === 'crash') {
        lander.alive = false;
        lander.thrust = 0;
        this.audio.playExplosion();
        this._spawnCrashDebris(lander);
      } else {
        this.landingsCount++;
        lander.landed = true;
        lander.thrust = 0;
        lander.vx = 0;
        lander.vy = 0;
        lander.angVel = 0;
        lander.angle = 0;
        const g = sampleTerrainAt(this.terrain, lander.x);
        lander.y = g.y - LANDER_FOOT_Y * (lander.scale || 1.0);
        this.audio.playLanding(outcome.grade);
        if (outcome.grade === 'hard') {
          this._spawnSparks(lander.x, g.y, 12);
        }
      }
    }

    _spawnCrashDebris(lander) {
      const cos = Math.cos(lander.angle);
      const sin = Math.sin(lander.angle);

      this.debris = LANDER_DEBRIS_SEGMENTS.map((seg) => {
        const mx = (seg.x1 + seg.x2) / 2;
        const my = (seg.y1 + seg.y2) / 2;
        const wx = lander.x + mx * cos - my * sin;
        const wy = lander.y + mx * sin + my * cos;
        const ang = Math.atan2(my - 4, mx) + (Math.random() - 0.5) * 0.8;
        const spd = 0.6 + Math.random() * 2.1;
        return {
          x: wx,
          y: wy,
          vx: Math.cos(ang) * spd + lander.vx * 0.25,
          vy: -Math.abs(Math.sin(ang) * spd) - Math.random() * 1.1,
          angle: lander.angle,
          spin: (Math.random() - 0.5) * 0.14,
          x1: seg.x1 - mx,
          y1: seg.y1 - my,
          x2: seg.x2 - mx,
          y2: seg.y2 - my,
          life: 145 + Math.floor(Math.random() * 45),
          maxLife: 190
        };
      });

      this._spawnSparks(lander.x, lander.y + 4, 28);
    }

    _spawnSparks(x, y, count) {
      for (let i = 0; i < count; i++) {
        const a = -Math.PI * Math.random(); // Upward hemisphere scatter off lunar surface
        const spd = 0.7 + Math.random() * 3.2;
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: 40 + Math.floor(Math.random() * 45),
          maxLife: 85
        });
      }
    }

    _stepDebrisAndParticles() {
      const g = this.mission.gravity * 0.55;
      for (let i = this.debris.length - 1; i >= 0; i--) {
        const d = this.debris[i];
        d.x = wrapWorldX(d.x + d.vx);
        d.y += d.vy;
        d.vy += g;
        d.angle += d.spin;
        d.life--;
        const ground = sampleTerrainAt(this.terrain, d.x);
        if (d.y > ground.y) {
          d.y = ground.y;
          d.vy *= -0.35;
          d.vx *= 0.6;
          d.spin *= 0.5;
        }
        if (d.life <= 0) this.debris.splice(i, 1);
      }

      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x = wrapWorldX(p.x + p.vx);
        p.y += p.vy;
        p.vy += g * 0.4;
        p.life--;
        if (p.life <= 0) this.particles.splice(i, 1);
      }
    }

    /**
     * Exact altitude of the lander's footpads above the lunar terrain directly underneath.
     */
    getAltitude() {
      if (!this.lander) return 0;
      const ground = sampleTerrainAt(this.terrain, this.lander.x);
      const footY = this.lander.y + LANDER_FOOT_Y * (this.lander.scale || 1.0);
      return Math.max(0, ground.y - footY);
    }

    /**
     * Authentic 1979 Atari Automatic Close-Up Terrain Zoom Camera.
     * Switches cleanly from Wide Overview (1.0x) to Close-Up (2.35x) on low approach,
     * with hysteresis so it never flickers at the threshold.
     */
    _updateCamera() {
      if (!this.lander) return;

      // Check terrain directly beneath AND nearby horizontal flanks so cliffs also trigger zoom
      const altCenter = this.getAltitude();
      const altLeft = Math.max(0, sampleTerrainAt(this.terrain, this.lander.x - 42).y - (this.lander.y + LANDER_FOOT_Y));
      const altRight = Math.max(0, sampleTerrainAt(this.terrain, this.lander.x + 42).y - (this.lander.y + LANDER_FOOT_Y));
      const minAlt = Math.min(altCenter, altLeft, altRight);

      if (!this.isZoomed && minAlt < 160) {
        this.isZoomed = true;
      } else if (this.isZoomed && minAlt > 225) {
        this.isZoomed = false;
      }

      this.zoomTarget = this.isZoomed ? 2.35 : 1.0;
      // Snappy yet smooth DVG zoom transition
      this.zoom += (this.zoomTarget - this.zoom) * 0.16;
      if (Math.abs(this.zoom - this.zoomTarget) < 0.005) {
        this.zoom = this.zoomTarget;
      }

      // Horizontal tracking: keep lander comfortably centered when zoomed,
      // or smoothly pan when approaching edges in wide overview
      const dxFromCam = shortestWrappedDeltaX(this.camX, this.lander.x);
      if (this.isZoomed) {
        this.camX = wrapWorldX(this.camX + dxFromCam * 0.18);
        const ground = sampleTerrainAt(this.terrain, this.lander.x);
        const targetCamY = clamp((this.lander.y + ground.y) * 0.5 + 10, 210, H - (H / (2 * this.zoom)) + 16);
        this.camY += (targetCamY - this.camY) * 0.18;
      } else {
        // Gentle edge deadzone in wide view so the mountain panorama feels expansive
        const deadzone = 210;
        if (dxFromCam > deadzone) {
          this.camX = wrapWorldX(this.camX + (dxFromCam - deadzone) * 0.22);
        } else if (dxFromCam < -deadzone) {
          this.camX = wrapWorldX(this.camX + (dxFromCam + deadzone) * 0.22);
        }
        this.camY += (H / 2 - this.camY) * 0.14;
      }
    }

    _updateLowFuelAlarm() {
      if (this.fuel > 0 && this.fuel < LOW_FUEL_THRESHOLD) {
        this.lowFuelBeepTimer--;
        if (this.lowFuelBeepTimer <= 0) {
          this.audio.playLowFuelBeep();
          // Pulses faster when critically low (< 75 fuel)
          this.lowFuelBeepTimer = this.fuel < 75 ? 26 : 48;
        }
      } else {
        this.lowFuelBeepTimer = 0;
      }
    }

    _enterGameOver() {
      this.audio.stopAllContinuous();
      const qualifies = this.score > 0 && (
        this.highScores.length < 10 ||
        this.score > this.highScores[this.highScores.length - 1].score
      );
      if (qualifies) {
        this.mode = 'HIGH_SCORE_ENTRY';
        this.hsEntry = {
          score: this.score,
          chars: [0, 0, 0],
          slot: 0,
          repeatTimer: 0
        };
      } else {
        this.mode = 'GAME_OVER';
        this.gameOverTimer = 260;
      }
    }

    _stepHighScoreEntry(inp) {
      this.audio.stopAllContinuous();
      if (!this.hsEntry) return;
      const e = this.hsEntry;

      if (inp.left || inp.right) {
        if (e.repeatTimer <= 0) {
          const dir = inp.right ? 1 : -1;
          e.chars[e.slot] = (e.chars[e.slot] + dir + ALPHABET.length) % ALPHABET.length;
          this.audio.playBlip();
          e.repeatTimer = 11;
        } else {
          e.repeatTimer--;
        }
      } else {
        e.repeatTimer = 0;
      }

      if (inp.abortPressed || inp.startPressed) {
        this._commitHighScoreLetter();
      }
    }

    _commitHighScoreLetter() {
      if (!this.hsEntry) return;
      this.audio.playBlip();
      if (this.hsEntry.slot < 2) {
        this.hsEntry.slot++;
      } else {
        const initials = this.hsEntry.chars.map((idx) => ALPHABET[idx]).join('');
        this.highScores.push({ initials, score: this.hsEntry.score });
        this.highScores.sort((a, b) => b.score - a.score);
        this.highScores = this.highScores.slice(0, 10);
        saveHighScores(this.highScores);
        this.hsEntry = null;
        this.mode = 'GAME_OVER';
        this.gameOverTimer = 220;
      }
    }

    // -------------------------------------------------------------------------
    // Input Aggregation (Keyboard + Gamepad + Ergonomic Touch Lever)
    // -------------------------------------------------------------------------
    _readInputs() {
      const k = this.keyState;
      const t = this.touchState;

      let left = !!(k.ArrowLeft || k.KeyA || t.left);
      let right = !!(k.ArrowRight || k.KeyD || t.right);
      let abortHeld = !!(k.ShiftLeft || k.ShiftRight || k.KeyB || t.abort);
      let startHeld = false;
      let coinHeld = false;
      let missionHeld = false;

      // Keyboard proportional ramp (Space/Up/W ramps smoothly 0.18->1.0, Down/S holds gentle 35% hover)
      const keyThrustUp = !!(k.ArrowUp || k.KeyW || k.Space);
      const keyHover = !!(k.ArrowDown || k.KeyS);
      if (keyThrustUp) {
        this.keyboardThrottle = this.keyboardThrottle < 0.18
          ? 0.22
          : Math.min(1.0, this.keyboardThrottle + 0.042);
      } else if (keyHover) {
        this.keyboardThrottle = 0.35;
      } else {
        this.keyboardThrottle = 0;
      }

      let throttle = Math.max(this.keyboardThrottle, t.throttle || 0);

      // Gamepad polling (Standard XInput, DualSense, Switch, CRKD ATOM)
      const pads = (typeof navigator !== 'undefined' && navigator.getGamepads) ? navigator.getGamepads() : [];
      let anyPad = false;
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad || !pad.connected) continue;
        anyPad = true;

        const axisX = pad.axes && pad.axes.length > 0 ? pad.axes[0] : 0;
        const dLeft = pad.buttons[14] && pad.buttons[14].pressed;
        const dRight = pad.buttons[15] && pad.buttons[15].pressed;
        if (axisX < -0.32 || dLeft) left = true;
        if (axisX > 0.32 || dRight) right = true;

        // Analog triggers (RT button 7 / LT button 6) give true 0..1 proportional throttle!
        const rtVal = pad.buttons[7] ? pad.buttons[7].value : 0;
        const ltVal = pad.buttons[6] ? pad.buttons[6].value : 0;
        if (rtVal > 0.06) throttle = Math.max(throttle, rtVal);
        if (ltVal > 0.06) throttle = Math.max(throttle, ltVal);

        // Face buttons A (0) or B (1) for ramped digital thrust
        const faceThrust = (pad.buttons[0] && pad.buttons[0].pressed) || (pad.buttons[1] && pad.buttons[1].pressed);
        if (faceThrust) {
          this.keyboardThrottle = Math.min(1.0, Math.max(0.24, this.keyboardThrottle + 0.042));
          throttle = Math.max(throttle, this.keyboardThrottle);
        }

        // Y (3) or X (2) triggers ABORT
        if ((pad.buttons[3] && pad.buttons[3].pressed) || (pad.buttons[2] && pad.buttons[2].pressed)) {
          abortHeld = true;
        }
        if (pad.buttons[9] && pad.buttons[9].pressed) startHeld = true;
        if (pad.buttons[8] && pad.buttons[8].pressed) coinHeld = true;
        if (pad.buttons[4] && pad.buttons[4].pressed) missionHeld = true;
      }

      if (anyPad !== this.gamepadConnected) {
        this._updateGamepadIndicator(anyPad);
      }

      const abortPressed = abortHeld && !this.prevInput.abort;
      const startPressed = startHeld && !this.prevInput.start;
      const coinPressed = coinHeld && !this.prevInput.coin;
      const missionPressed = missionHeld && !this.prevInput.mission;

      this.prevInput.left = left;
      this.prevInput.right = right;
      this.prevInput.abort = abortHeld;
      this.prevInput.start = startHeld;
      this.prevInput.coin = coinHeld;
      this.prevInput.mission = missionHeld;

      return { left, right, throttle, abortPressed, startPressed, coinPressed, missionPressed };
    }

    // -------------------------------------------------------------------------
    // Vector CRT Rendering
    // -------------------------------------------------------------------------
    render() {
      if (!this.renderer) return;
      const r = this.renderer;
      r.beginFrame();

      const blinkOn = ((this.frameCount >> 4) & 1) === 0;
      const fastBlink = ((this.frameCount >> 3) & 1) === 0;

      // 1. World Space (transformed by authentic DVG Wide/Close-Up Zoom Camera)
      r.pushCamera(this.camX, this.camY, this.zoom);
      this._renderStars(r);
      this._renderTerrainAndPads(r, blinkOn);
      this._renderLanderAndDebris(r);
      r.popCamera();

      // 2. Fixed Screen-Space Telemetry HUD & Arcade Overlays
      this._renderHud(r, fastBlink);
      this._renderOverlays(r, blinkOn, fastBlink);
    }

    _renderStars(r) {
      const invZ = 1 / this.zoom;
      const stars = this.terrain.stars;
      const offsets = [-WORLD_WIDTH, 0, WORLD_WIDTH];
      const viewHalfW = (W / 2) * invZ + 40;

      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const twinkle = s.brightness + Math.sin(this.frameCount * 0.04 + s.phase) * 0.14;
        for (let k = 0; k < offsets.length; k++) {
          const sx = s.x + offsets[k];
          if (Math.abs(sx - this.camX) <= viewHalfW) {
            r.drawDot(sx, s.y, 1.15 * invZ, clamp(twinkle, 0.15, 0.78));
          }
        }
      }
    }

    _renderTerrainAndPads(r, blinkOn) {
      const invZ = 1 / this.zoom;
      const lw = 1.45 * invZ;
      const pts = this.terrain.points;
      const pads = this.terrain.pads;
      const offsets = [-WORLD_WIDTH, 0, WORLD_WIDTH];

      for (let k = 0; k < offsets.length; k++) {
        const ox = offsets[k];
        // Quick cull of out-of-view wrapped copies
        const viewHalfW = (W / 2) * invZ + 120;
        if (ox + WORLD_WIDTH < this.camX - viewHalfW || ox > this.camX + viewHalfW) continue;

        // Draw jagged lunar horizon polyline
        const shifted = pts.map((p) => ({ x: p.x + ox, y: p.y }));
        r.drawPolyline(shifted, 0.88, lw);

        // Highlight flat landing pads + blinking multiplier labels underneath
        for (let i = 0; i < pads.length; i++) {
          const pad = pads[i];
          const px1 = pad.x1 + ox;
          const px2 = pad.x2 + ox;
          const pcx = pad.cx + ox;
          if (px2 < this.camX - viewHalfW || px1 > this.camX + viewHalfW) continue;

          // Bright double-intensity vector pad bar (blinks gently like 1979 DVG!)
          r.drawLine(px1, pad.y, px2, pad.y, blinkOn ? 1.0 : 0.72, lw * 1.9);
          // Subtle end tick marks on pad edges
          r.drawLine(px1, pad.y, px1, pad.y + 4 * invZ, 0.9, lw);
          r.drawLine(px2, pad.y, px2, pad.y + 4 * invZ, 0.9, lw);

          // Blinking multiplier indicator ("2X", "3X", "4X", "5X")
          if (blinkOn || this.isZoomed) {
            const fontSize = clamp(12.5 * invZ, 5.8, 13.5);
            r.drawText(`${pad.mult}X`, pcx, pad.y + 9 * invZ, fontSize, 'center', 0.95, lw * 0.95);
          }
        }
      }
    }

    _renderLanderAndDebris(r) {
      const offsets = [-WORLD_WIDTH, 0, WORLD_WIDTH];
      const invZ = 1 / this.zoom;

      if (this.lander && this.lander.alive) {
        const l = this.lander;
        for (let k = 0; k < offsets.length; k++) {
          const lx = l.x + offsets[k];
          if (Math.abs(lx - this.camX) < (W / 2) * invZ + 80) {
            r.drawLander(lx, l.y, l.angle, l.scale, l.thrust, this.frameCount, 1.0, this.zoom);
          }
        }
      }

      // Crash debris vector segments
      for (let i = 0; i < this.debris.length; i++) {
        const d = this.debris[i];
        const b = clamp(d.life / d.maxLife, 0.15, 1.0);
        const cos = Math.cos(d.angle);
        const sin = Math.sin(d.angle);
        const ax = d.x1 * cos - d.y1 * sin;
        const ay = d.x1 * sin + d.y1 * cos;
        const bx = d.x2 * cos - d.y2 * sin;
        const by = d.x2 * sin + d.y2 * cos;
        for (let k = 0; k < offsets.length; k++) {
          const ox = offsets[k];
          if (Math.abs(d.x + ox - this.camX) < (W / 2) * invZ + 80) {
            r.drawLine(d.x + ox + ax, d.y + ay, d.x + ox + bx, d.y + by, b, 1.45 * invZ);
          }
        }
      }

      // Impact sparks / dust dots
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const b = clamp(p.life / p.maxLife, 0.1, 1.0);
        for (let k = 0; k < offsets.length; k++) {
          const ox = offsets[k];
          if (Math.abs(p.x + ox - this.camX) < (W / 2) * invZ + 80) {
            r.drawDot(p.x + ox, p.y, 1.8 * invZ, b);
          }
        }
      }
    }

    _renderHud(r, fastBlink) {
      // Top-Left Authentic 1979 Atari Telemetry Block: SCORE / TIME / FUEL
      const leftLabelX = 28;
      const leftValX = 200;

      r.drawText('SCORE', leftLabelX, 24, 13, 'left', 0.86);
      r.drawText(formatNumber(this.score, 4), leftValX, 24, 13, 'right', 0.98);

      r.drawText('TIME', leftLabelX, 46, 13, 'left', 0.86);
      r.drawText(formatTime(this.elapsedSeconds), leftValX, 46, 13, 'right', 0.96);

      const lowFuel = this.mode === 'PLAYING' && this.fuel < LOW_FUEL_THRESHOLD;
      if (!lowFuel || fastBlink) {
        r.drawText('FUEL', leftLabelX, 68, 13, 'left', lowFuel ? 1.0 : 0.86);
        r.drawText(formatNumber(this.fuel, 4), leftValX, 68, 13, 'right', 0.98);
      }

      // Top-Right Authentic 1979 Atari Telemetry Block: ALTITUDE / HORIZONTAL SPEED / VERTICAL SPEED
      const rightLabelX = W - 295;
      const rightValX = W - 36;

      const altFt = Math.round(this.getAltitude() * 2.2);
      const vxHud = this.lander ? Math.round(Math.abs(this.lander.vx) * SPEED_HUD_SCALE) : 0;
      const vyHud = this.lander ? Math.round(Math.abs(this.lander.vy) * SPEED_HUD_SCALE) : 0;
      const vxArrow = this.lander && Math.abs(this.lander.vx) > 0.04 ? (this.lander.vx > 0 ? ' >' : ' <') : '  ';
      const vyArrow = this.lander && Math.abs(this.lander.vy) > 0.04 ? (this.lander.vy > 0 ? ' v' : ' ^') : '  ';

      r.drawText('ALTITUDE', rightLabelX, 24, 13, 'left', 0.86);
      r.drawText(formatNumber(altFt, 4), rightValX, 24, 13, 'right', 0.96);

      r.drawText('HORIZONTAL SPEED', rightLabelX, 46, 13, 'left', 0.86);
      r.drawText(`${formatNumber(vxHud, 2)}${vxArrow}`, rightValX, 46, 13, 'right', 0.96);

      r.drawText('VERTICAL SPEED', rightLabelX, 68, 13, 'left', 0.86);
      r.drawText(`${formatNumber(vyHud, 2)}${vyArrow}`, rightValX, 68, 13, 'right', 0.96);

      // Center subtle mission & thrust gauge readout when actively playing
      if (this.mode === 'PLAYING' || this.mode === 'RESULT') {
        r.drawText(this.mission.shortName, W / 2, 24, 11, 'center', 0.65);

        // Compact vector proportional thrust bar right under mission name
        const barW = 92;
        const barX = W / 2 - barW / 2;
        const barY = 46;
        const t = this.lander ? this.lander.thrust : 0;
        r.drawLine(barX, barY, barX + barW, barY, 0.35, 1.2);
        if (t > 0.01) {
          r.drawLine(barX, barY, barX + barW * t, barY, 0.98, 2.8);
        }
        r.drawText(this.abortTimer > 0 ? 'ABORT BURN!' : `THRUST ${Math.round(t * 100)}`, W / 2, 54, 10, 'center', this.abortTimer > 0 ? 1.0 : 0.72);
      }

      // Authentic low-fuel / out-of-fuel center flash warning
      if (this.mode === 'PLAYING' && this.fuel <= 0 && fastBlink) {
        r.drawText('OUT OF FUEL', W / 2, 112, 20, 'center', 1.0);
        r.drawText('INSERT COIN FOR EXTRA FUEL', W / 2, 142, 12, 'center', 0.85);
      } else if (this.mode === 'PLAYING' && this.fuel < LOW_FUEL_THRESHOLD && fastBlink) {
        r.drawText('LOW ON FUEL', W / 2, 112, 17, 'center', 0.98);
      }

      // Authentic copyright footer
      r.drawText('© 1979 ATARI INC', W / 2, H - 22, 11, 'center', 0.68);
    }

    _renderOverlays(r, blinkOn, fastBlink) {
      if (this.mode === 'ATTRACT') {
        if (this.attractShowScores) {
          r.drawText('HIGH SCORES', W / 2, 132, 24, 'center', 1.0);
          for (let i = 0; i < this.highScores.length; i++) {
            const entry = this.highScores[i];
            const y = 186 + i * 36;
            const rankStr = String(i + 1).padStart(2, ' ') + '.';
            r.drawText(rankStr, 330, y, 17, 'right', 0.9);
            r.drawText(formatNumber(entry.score, 4), 550, y, 17, 'right', 0.96);
            r.drawText(entry.initials, 615, y, 17, 'left', 0.96);
          }
          if (blinkOn) {
            r.drawText('PRESS START', W / 2, 590, 18, 'center', 0.96);
          }
        } else {
          r.drawText('LUNAR LANDER', W / 2, 165, 36, 'center', 1.0);
          r.drawText(this.mission.name, W / 2, 224, 16, 'center', 0.88);

          if (blinkOn) {
            r.drawText(this.credits > 0 ? 'PRESS START' : 'INSERT COINS OR PRESS START', W / 2, 274, 18, 'center', 0.98);
          }

          const creditMsg = this.credits > 0
            ? `${this.credits} CREDIT${this.credits > 1 ? 'S' : ''}  (${this.credits * COIN_FUEL} FUEL)`
            : '1 COIN  750 FUEL UNITS';
          r.drawText(creditMsg, W / 2, 316, 13, 'center', 0.8);
          r.drawText('HIGH SCORE  ' + formatNumber(this.highScore, 4), W / 2, 348, 12, 'center', 0.72);
        }
      } else if (this.mode === 'RESULT' && this.resultInfo) {
        r.drawText(this.resultInfo.title, W / 2, 178, 26, 'center', 1.0);
        r.drawText(this.resultInfo.subtitle, W / 2, 218, 16, 'center', 0.94);
        r.drawText(this.resultInfo.detail, W / 2, 252, 15, 'center', 0.92);
        if (this.fuel <= 0 && fastBlink) {
          r.drawText('OUT OF FUEL - INSERT COIN TO CONTINUE', W / 2, 294, 13, 'center', 0.95);
        }
      } else if (this.mode === 'GAME_OVER') {
        r.drawText('GAME OVER', W / 2, 245, 32, 'center', 1.0);
        r.drawText(`FINAL SCORE  ${formatNumber(this.score, 4)}`, W / 2, 302, 18, 'center', 0.94);
        r.drawText(`SUCCESSFUL LANDINGS  ${this.landingsCount}`, W / 2, 336, 14, 'center', 0.85);
        if (this.gameOverTimer < 200 && blinkOn) {
          r.drawText('PRESS START TO PLAY AGAIN', W / 2, 386, 15, 'center', 0.92);
        }
      } else if (this.mode === 'HIGH_SCORE_ENTRY' && this.hsEntry) {
        r.drawText('YOUR SCORE IS ONE OF THE TEN BEST', W / 2, 176, 18, 'center', 0.98);
        r.drawText('PLEASE ENTER YOUR INITIALS', W / 2, 218, 18, 'center', 0.96);
        r.drawText('ROTATE TO SELECT LETTER', W / 2, 262, 14, 'center', 0.84);
        r.drawText('PRESS ABORT OR ENTER TO CONFIRM', W / 2, 294, 14, 'center', 0.84);

        const startX = W / 2 - 76;
        for (let i = 0; i < 3; i++) {
          const cx = startX + i * 76;
          const ch = ALPHABET[this.hsEntry.chars[i]];
          const isCurrent = i === this.hsEntry.slot;
          if (ch !== ' ') {
            r.drawText(ch, cx, 396, 40, 'center', isCurrent ? 1.0 : 0.9);
          }
          if (!isCurrent || blinkOn) {
            r.drawText('_', cx, 410, 40, 'center', isCurrent ? 1.0 : 0.65);
          }
        }
      }

      if (this.paused && this.mode === 'PLAYING') {
        r.drawText('PAUSED', W / 2, H / 2 - 44, 28, 'center', 1.0);
        r.drawText('P OR START TO RESUME', W / 2, H / 2 + 4, 14, 'center', 0.88);
        r.drawText('R OR SELECT TO RESTART', W / 2, H / 2 + 32, 14, 'center', 0.82);
        r.drawText('LEFT/RIGHT:ROTATE  UP/RT:THRUST  SHIFT/Y:ABORT', W / 2, H / 2 + 72, 11, 'center', 0.68);
      }
    }

    // -------------------------------------------------------------------------
    // Main Animation Loop (60Hz fixed timestep)
    // -------------------------------------------------------------------------
    _loop(timestamp) {
      if (!this.lastTimestamp) this.lastTimestamp = timestamp;
      let delta = (timestamp - this.lastTimestamp) / 1000;
      this.lastTimestamp = timestamp;
      if (delta > 0.12) delta = 0.12;
      this.accumulator += delta;

      while (this.accumulator >= FIXED_DT) {
        this.step();
        this.accumulator -= FIXED_DT;
      }

      this.render();
      requestAnimationFrame(this._loop);
    }

    // -------------------------------------------------------------------------
    // Guarded Restart, Pause, Mute, CRT & Gamepad Indicator Helpers
    // -------------------------------------------------------------------------
    _setRestartArmed(armed) {
      this.restartArmed = !!armed;
      this.restartArmTimer = armed ? 180 : 0;
      if (typeof document === 'undefined') return;
      const btn = document.getElementById('btn-restart');
      if (btn) {
        btn.classList.toggle('armed', this.restartArmed);
        btn.textContent = this.restartArmed ? 'CONFIRM?' : 'RESTART';
      }
    }

    _requestRestart() {
      if (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER' || this.paused) {
        this._setRestartArmed(false);
        this.startGame();
        return;
      }
      if (this.restartArmed) {
        this._setRestartArmed(false);
        this.startGame();
      } else {
        this._setRestartArmed(true);
      }
    }

    _togglePause() {
      if (this.mode !== 'PLAYING') return;
      this.paused = !this.paused;
      if (this.paused) this.audio.stopAllContinuous();
      this._syncPauseUi();
    }

    _syncPauseUi() {
      if (typeof document === 'undefined') return;
      const btn = document.getElementById('btn-pause');
      if (btn) {
        btn.classList.toggle('active', this.paused);
        btn.textContent = this.paused ? 'RESUME' : 'PAUSE';
      }
    }

    _syncMissionUi() {
      if (typeof document === 'undefined') return;
      const btn = document.getElementById('btn-mission');
      if (btn) {
        btn.textContent = `MODE: ${this.mission.shortName}`;
      }
    }

    _toggleMute() {
      this.audio.unlock();
      this.audio.setMuted(!this.audio.muted);
      const btn = document.getElementById('btn-sound');
      if (btn) {
        btn.textContent = this.audio.muted ? 'SFX: OFF' : 'SFX';
        btn.classList.toggle('active', !this.audio.muted);
      }
    }

    _toggleCRT() {
      if (!this.renderer) return;
      this.renderer.crtEnabled = !this.renderer.crtEnabled;
      document.body.classList.toggle('crt-off', !this.renderer.crtEnabled);
      const btn = document.getElementById('btn-crt');
      if (btn) {
        btn.textContent = this.renderer.crtEnabled ? 'CRT' : 'CRT: OFF';
        btn.classList.toggle('active', this.renderer.crtEnabled);
      }
    }

    _updateGamepadIndicator(connected) {
      this.gamepadConnected = !!connected;
      if (typeof document === 'undefined') return;
      const badge = document.getElementById('gamepad-status');
      if (badge) {
        badge.classList.toggle('hidden', !this.gamepadConnected);
      }
    }

    // -------------------------------------------------------------------------
    // Keyboard, Cabinet Buttons & Multi-Touch Proportional Lever Bindings
    // -------------------------------------------------------------------------
    _bindEvents() {
      const preventKeys = new Set([
        'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab'
      ]);

      global.addEventListener('keydown', (e) => {
        if (preventKeys.has(e.code)) e.preventDefault();
        this.audio.unlock();

        if (this.mode === 'HIGH_SCORE_ENTRY' && this.hsEntry) {
          if (e.repeat) return;
          if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            const upper = e.key.toUpperCase();
            const idx = ALPHABET.indexOf(upper);
            if (idx !== -1 && e.code !== 'Space') {
              this.hsEntry.chars[this.hsEntry.slot] = idx;
              this._commitHighScoreLetter();
              return;
            }
          }
          if (e.code === 'Enter') {
            this._commitHighScoreLetter();
            return;
          }
          if (e.code === 'Backspace' && this.hsEntry.slot > 0) {
            this.hsEntry.slot--;
            return;
          }
          if (e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
            this.keyState[e.code] = true;
          }
          return;
        }

        this.keyState[e.code] = true;
        if (e.repeat) return;

        if (e.code === 'Digit5' || e.code === 'KeyC') {
          this.insertCoin();
        } else if (e.code === 'Digit1' || (e.code === 'Enter' && (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER'))) {
          if (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER') {
            this.startGame();
          }
        } else if (e.code === 'Tab' || e.code === 'KeyV') {
          if (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER') {
            this.cycleMission(1);
          }
        } else if (e.code === 'KeyR') {
          this._requestRestart();
        } else if (e.code === 'KeyP' || e.code === 'Escape') {
          this._togglePause();
        } else if (e.code === 'KeyM') {
          this._toggleMute();
        } else if (e.code === 'KeyG') {
          this._toggleCRT();
        }
      });

      global.addEventListener('keyup', (e) => {
        this.keyState[e.code] = false;
      });

      global.addEventListener('blur', () => {
        for (const k in this.keyState) this.keyState[k] = false;
        this.touchState.left = false;
        this.touchState.right = false;
        this.touchState.abort = false;
        this.touchState.throttle = 0;
        this._syncThrottleLeverUi(0);
        this.audio.stopAllContinuous();
      });

      global.addEventListener('resize', () => {
        if (this.renderer) this.renderer.resize();
      });

      // Top cabinet bar buttons
      const btnCoin = document.getElementById('btn-coin');
      const btnStart = document.getElementById('btn-start');
      const btnMission = document.getElementById('btn-mission');
      const btnPause = document.getElementById('btn-pause');
      const btnRestart = document.getElementById('btn-restart');
      const btnSound = document.getElementById('btn-sound');
      const btnCrt = document.getElementById('btn-crt');
      const btnTouch = document.getElementById('btn-touch');
      const touchDeck = document.getElementById('touch-deck');

      if (btnCoin) btnCoin.addEventListener('click', () => { this.insertCoin(); btnCoin.blur(); });
      if (btnStart) btnStart.addEventListener('click', () => {
        if (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER' || this.paused) {
          this.startGame();
        }
        btnStart.blur();
      });
      if (btnMission) btnMission.addEventListener('click', () => {
        if (this.mode === 'ATTRACT' || this.mode === 'GAME_OVER') {
          this.cycleMission(1);
        } else {
          // Cycle mission and inform subtly via button text for next run
          this.cycleMission(1);
        }
        btnMission.blur();
      });
      if (btnPause) btnPause.addEventListener('click', () => { this._togglePause(); btnPause.blur(); });
      if (btnRestart) btnRestart.addEventListener('click', () => { this._requestRestart(); btnRestart.blur(); });
      if (btnSound) btnSound.addEventListener('click', () => { this._toggleMute(); btnSound.blur(); });
      if (btnCrt) btnCrt.addEventListener('click', () => { this._toggleCRT(); btnCrt.blur(); });

      global.addEventListener('gamepadconnected', () => this._updateGamepadIndicator(true));
      global.addEventListener('gamepaddisconnected', () => {
        const pads = navigator.getGamepads ? navigator.getGamepads() : [];
        let any = false;
        for (let i = 0; i < pads.length; i++) {
          if (pads[i] && pads[i].connected) { any = true; break; }
        }
        this._updateGamepadIndicator(any);
      });

      if (btnTouch && touchDeck) {
        const isTouch = ('ontouchstart' in global) || (navigator.maxTouchPoints > 0);
        if (isTouch) {
          touchDeck.classList.remove('hidden');
          btnTouch.classList.add('active');
        }
        btnTouch.addEventListener('click', () => {
          touchDeck.classList.toggle('hidden');
          btnTouch.classList.toggle('active', !touchDeck.classList.contains('hidden'));
          btnTouch.blur();
        });
      }

      // Multi-touch buttons (LEFT, RIGHT, ABORT)
      const arcadeButtons = document.querySelectorAll('.arcade-btn[data-control]');
      arcadeButtons.forEach((btn) => {
        const ctrl = btn.getAttribute('data-control');
        const activePointers = new Set();

        const setDown = (e) => {
          e.preventDefault();
          this.audio.unlock();
          activePointers.add(e.pointerId);
          if (btn.setPointerCapture) btn.setPointerCapture(e.pointerId);
          this.touchState[ctrl] = true;
          btn.classList.add('pressed');
        };

        const setUp = (e) => {
          e.preventDefault();
          activePointers.delete(e.pointerId);
          if (activePointers.size === 0) {
            this.touchState[ctrl] = false;
            btn.classList.remove('pressed');
          }
        };

        btn.addEventListener('pointerdown', setDown);
        btn.addEventListener('pointerup', setUp);
        btn.addEventListener('pointercancel', setUp);
      });

      // Authentic 1979 Vertical Proportional THRUST LEVER (springs back to 0 on release!)
      const throttleTrack = document.getElementById('thrust-lever');
      if (throttleTrack) {
        let activePointerId = null;

        const updateFromPointer = (clientY) => {
          const rect = throttleTrack.getBoundingClientRect();
          const padY = 12;
          const usableH = Math.max(20, rect.height - padY * 2);
          const norm = 1 - ((clientY - (rect.top + padY)) / usableH);
          const val = clamp(norm, 0, 1);
          this.touchState.throttle = val < 0.04 ? 0 : val;
          this._syncThrottleLeverUi(this.touchState.throttle);
        };

        throttleTrack.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          this.audio.unlock();
          activePointerId = e.pointerId;
          if (throttleTrack.setPointerCapture) throttleTrack.setPointerCapture(e.pointerId);
          throttleTrack.classList.add('active');
          updateFromPointer(e.clientY);
        });

        throttleTrack.addEventListener('pointermove', (e) => {
          if (e.pointerId !== activePointerId) return;
          e.preventDefault();
          updateFromPointer(e.clientY);
        });

        const releaseLever = (e) => {
          if (e.pointerId !== activePointerId) return;
          e.preventDefault();
          activePointerId = null;
          throttleTrack.classList.remove('active');
          this.touchState.throttle = 0;
          this._syncThrottleLeverUi(0);
        };

        throttleTrack.addEventListener('pointerup', releaseLever);
        throttleTrack.addEventListener('pointercancel', releaseLever);
      }
    }

    _syncThrottleLeverUi(level) {
      if (typeof document === 'undefined') return;
      const fill = document.getElementById('thrust-fill');
      const handle = document.getElementById('thrust-handle');
      const pct = Math.round(clamp(level, 0, 1) * 100);
      if (fill) fill.style.height = `${pct}%`;
      if (handle) handle.style.bottom = `calc(${pct}% - 12px)`;
    }
  }

  // Boot on DOM ready
  function boot() {
    if (typeof document === 'undefined') return;
    const canvas = document.getElementById('game-canvas');
    if (canvas) {
      global.lunarLanderGame = new LunarLanderGame(canvas);
    }

    // Register offline Service Worker (HTTP/HTTPS only) with auto-reload on update
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator &&
        (global.location.protocol === 'https:' || global.location.protocol === 'http:')) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        global.location.reload();
      });
      navigator.serviceWorker.register('./sw.js', { scope: './' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    }

    // One-tap PWA install prompt button
    let deferredInstallPrompt = null;
    const btnInstall = document.getElementById('btn-install');

    global.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (btnInstall) btnInstall.classList.remove('hidden');
    });

    global.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      if (btnInstall) btnInstall.classList.add('hidden');
    });

    if (btnInstall) {
      btnInstall.addEventListener('click', () => {
        btnInstall.blur();
        if (!deferredInstallPrompt) return;
        deferredInstallPrompt.prompt();
        deferredInstallPrompt.userChoice.finally(() => {
          deferredInstallPrompt = null;
          btnInstall.classList.add('hidden');
        });
      });
    }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot);
    } else {
      boot();
    }
  }

  const exportsObj = {
    LunarLanderGame,
    MISSIONS,
    WORLD_WIDTH,
    COIN_FUEL,
    LOW_FUEL_THRESHOLD,
    PERFECT_FUEL_BONUS,
    CRASH_FUEL_PENALTY,
    generateTerrain,
    sampleTerrainAt,
    evaluateLanding
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  global.LunarLanderEngine = exportsObj;
})(typeof window !== 'undefined' ? window : globalThis);
