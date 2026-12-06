/**
 * Authentic 1979 Atari Lunar Lander DVG (Digital Vector Generator) shapes,
 * stroke font, directional indicators, and monochrome XY CRT phosphor renderer.
 */
(function (global) {
  'use strict';

  // Logical DVG display space (4:3 horizontal monochrome XY monitor: 1024x768)
  const LOGICAL_WIDTH = 1024;
  const LOGICAL_HEIGHT = 768;

  // Authentic Apollo Lunar Module (LM) geometry centered at (0, 0)
  // Upright orientation = 0 rad (nose up -Y, engine nozzle & footpads down +Y)
  const LANDER_FOOT_Y = 14;
  const LANDER_FOOT_HALF_W = 12;
  const LANDER_TOP_Y = -13;

  const LANDER_STROKES = [
    // Octagonal ascent stage cabin
    [[-5, -13], [5, -13], [8, -9], [8, -3], [5, 0], [-5, 0], [-8, -3], [-8, -9], [-5, -13]],
    // Forward triangular viewport window accent
    [[-3, -9], [3, -9], [0, -6], [-3, -9]],
    // Rectangular descent stage hull
    [[-9, 0], [9, 0], [9, 6], [-9, 6], [-9, 0]],
    // Engine bell nozzle underneath descent stage
    [[-3.5, 6], [-5.5, 10.5], [5.5, 10.5], [3.5, 6]],
    // Left landing leg strut + cross-brace + horizontal footpad
    [[-8, 5], [-12, 14]],
    [[-9, 2], [-10.6, 10.5]],
    [[-14.5, 14], [-9.5, 14]],
    // Right landing leg strut + cross-brace + horizontal footpad
    [[8, 5], [12, 14]],
    [[9, 2], [10.6, 10.5]],
    [[9.5, 14], [14.5, 14]]
  ];

  // 10 crisp vector segments spawned when the Lunar Module breaks apart on impact
  const LANDER_DEBRIS_SEGMENTS = [
    { x1: -5, y1: -13, x2: 5, y2: -13 },
    { x1: 5, y1: -13, x2: 8, y2: -3 },
    { x1: -5, y1: -13, x2: -8, y2: -3 },
    { x1: -9, y1: 0, x2: 9, y2: 0 },
    { x1: -9, y1: 6, x2: 9, y2: 6 },
    { x1: -9, y1: 0, x2: -9, y2: 6 },
    { x1: 9, y1: 0, x2: 9, y2: 6 },
    { x1: -8, y1: 5, x2: -12, y2: 14 },
    { x1: 8, y1: 5, x2: 12, y2: 14 },
    { x1: -5.5, y1: 10.5, x2: 5.5, y2: 10.5 }
  ];

  // Authentic 1979 Atari DVG Vector Stroke Font (0..4 X by 0..6 Y)
  // Includes vector arrow glyphs: '<' (left), '>' (right), '^' (up), 'v' (down)
  const VECTOR_FONT = {
    '0': [[[0, 0], [4, 0], [4, 6], [0, 6], [0, 0]]],
    '1': [[[2, 0], [2, 6]]],
    '2': [[[0, 0], [4, 0], [4, 3], [0, 3], [0, 6], [4, 6]]],
    '3': [[[0, 0], [4, 0], [4, 6], [0, 6]], [[0, 3], [4, 3]]],
    '4': [[[0, 0], [0, 3], [4, 3]], [[4, 0], [4, 6]]],
    '5': [[[4, 0], [0, 0], [0, 3], [4, 3], [4, 6], [0, 6]]],
    '6': [[[4, 0], [0, 0], [0, 6], [4, 6], [4, 3], [0, 3]]],
    '7': [[[0, 0], [4, 0], [4, 6]]],
    '8': [[[0, 0], [4, 0], [4, 6], [0, 6], [0, 0]], [[0, 3], [4, 3]]],
    '9': [[[4, 3], [0, 3], [0, 0], [4, 0], [4, 6], [0, 6]]],

    'A': [[[0, 6], [0, 2], [2, 0], [4, 2], [4, 6]], [[0, 4], [4, 4]]],
    'B': [[[0, 6], [0, 0], [3, 0], [4, 1], [4, 2], [3, 3], [0, 3]], [[3, 3], [4, 4], [4, 5], [3, 6], [0, 6]]],
    'C': [[[4, 0], [0, 0], [0, 6], [4, 6]]],
    'D': [[[0, 0], [0, 6], [3, 6], [4, 5], [4, 1], [3, 0], [0, 0]]],
    'E': [[[4, 0], [0, 0], [0, 6], [4, 6]], [[0, 3], [3, 3]]],
    'F': [[[4, 0], [0, 0], [0, 6]], [[0, 3], [3, 3]]],
    'G': [[[4, 1], [4, 0], [0, 0], [0, 6], [4, 6], [4, 3], [2, 3]]],
    'H': [[[0, 0], [0, 6]], [[4, 0], [4, 6]], [[0, 3], [4, 3]]],
    'I': [[[0, 0], [4, 0]], [[2, 0], [2, 6]], [[0, 6], [4, 6]]],
    'J': [[[4, 0], [4, 5], [3, 6], [1, 6], [0, 5], [0, 4]]],
    'K': [[[0, 0], [0, 6]], [[4, 0], [0, 3], [4, 6]]],
    'L': [[[0, 0], [0, 6], [4, 6]]],
    'M': [[[0, 6], [0, 0], [2, 2.5], [4, 0], [4, 6]]],
    'N': [[[0, 6], [0, 0], [4, 6], [4, 0]]],
    'O': [[[0, 0], [4, 0], [4, 6], [0, 6], [0, 0]]],
    'P': [[[0, 6], [0, 0], [4, 0], [4, 3], [0, 3]]],
    'Q': [[[0, 0], [4, 0], [4, 5], [3, 6], [0, 6], [0, 0]], [[2.5, 4.5], [4.2, 6.2]]],
    'R': [[[0, 6], [0, 0], [4, 0], [4, 3], [0, 3]], [[2, 3], [4, 6]]],
    'S': [[[4, 0], [0, 0], [0, 3], [4, 3], [4, 6], [0, 6]]],
    'T': [[[0, 0], [4, 0]], [[2, 0], [2, 6]]],
    'U': [[[0, 0], [0, 6], [4, 6], [4, 0]]],
    'V': [[[0, 0], [2, 6], [4, 0]]],
    'W': [[[0, 0], [0, 6], [2, 3.5], [4, 6], [4, 0]]],
    'X': [[[0, 0], [4, 6]], [[4, 0], [0, 6]]],
    'Y': [[[0, 0], [2, 3], [4, 0]], [[2, 3], [2, 6]]],
    'Z': [[[0, 0], [4, 0], [0, 6], [4, 6]]],

    ' ': [],
    '_': [[[0, 6.2], [4, 6.2]]],
    '-': [[[0.5, 3], [3.5, 3]]],
    '+': [[[2, 1], [2, 5]], [[0.3, 3], [3.7, 3]]],
    '.': [[[1.8, 5.5], [2.2, 5.5], [2.2, 6], [1.8, 6], [1.8, 5.5]]],
    ',': [[[2.2, 5.2], [1.6, 6.4]]],
    ':': [[[1.8, 1.5], [2.2, 1.5], [2.2, 2], [1.8, 2]], [[1.8, 4.5], [2.2, 4.5], [2.2, 5], [1.8, 5]]],
    '/': [[[0, 6], [4, 0]]],
    '!': [[[2, 0], [2, 4.2]], [[1.8, 5.5], [2.2, 5.5], [2.2, 6], [1.8, 6]]],
    '(': [[[3, 0], [1, 1.5], [1, 4.5], [3, 6]]],
    ')': [[[1, 0], [3, 1.5], [3, 4.5], [1, 6]]],
    // Directional velocity arrows (authentic Atari HUD arrows)
    '<': [[[4, 3], [0, 3]], [[1.6, 1.4], [0, 3], [1.6, 4.6]]],
    '>': [[[0, 3], [4, 3]], [[2.4, 1.4], [4, 3], [2.4, 4.6]]],
    '^': [[[2, 6], [2, 0]], [[0.4, 1.8], [2, 0], [3.6, 1.8]]],
    'v': [[[2, 0], [2, 6]], [[0.4, 4.2], [2, 6], [3.6, 4.2]]],
    '©': [
      [[1, 0], [3, 0], [4, 1], [4, 5], [3, 6], [1, 6], [0, 5], [0, 1], [1, 0]],
      [[3, 1.8], [1.5, 1.8], [1.2, 2.3], [1.2, 3.7], [1.5, 4.2], [3, 4.2]]
    ]
  };

  // ---------------------------------------------------------------------------
  // VectorRenderer: Monochrome XY CRT display with phosphor glow & DVG zoom
  // ---------------------------------------------------------------------------
  class VectorRenderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: false });
      this.crtEnabled = true;
      this.dpr = 1;
      this.resize();
    }

    resize() {
      const dpr = Math.min((global.devicePixelRatio || 1), 2);
      this.canvas.width = Math.round(LOGICAL_WIDTH * dpr);
      this.canvas.height = Math.round(LOGICAL_HEIGHT * dpr);
      this.dpr = dpr;
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.ctx.fillStyle = '#000000';
      this.ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    }

    beginFrame() {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      if (this.crtEnabled) {
        // Subtle crisp white/blue-white P4 phosphor persistence
        ctx.fillStyle = 'rgba(0, 0, 0, 0.86)';
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      } else {
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      }

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
    }

    /**
     * Push a camera viewport transform for DVG wide/close-up zoom rendering.
     * Maps world (camX, camY) -> screen center (LOGICAL_WIDTH/2, LOGICAL_HEIGHT/2) at scale `zoom`.
     */
    pushCamera(camX, camY, zoom) {
      const ctx = this.ctx;
      ctx.save();
      ctx.translate(LOGICAL_WIDTH / 2, LOGICAL_HEIGHT / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-camX, -camY);
    }

    popCamera() {
      this.ctx.restore();
    }

    /**
     * Stroke the current path with monochrome XY CRT phosphor glow.
     */
    _strokeGlow(lineWidth, brightness, tint) {
      const ctx = this.ctx;
      const b = brightness === undefined ? 1.0 : brightness;

      if (this.crtEnabled) {
        const haloRgb = tint === 'amber' ? '255, 210, 140' : '175, 225, 255';
        const coreRgb = tint === 'amber' ? '255, 245, 220' : '246, 252, 255';
        ctx.strokeStyle = `rgba(${haloRgb}, ${(0.32 * b).toFixed(3)})`;
        ctx.lineWidth = lineWidth * 2.4;
        ctx.shadowColor = `rgba(${haloRgb}, ${(0.84 * b).toFixed(3)})`;
        ctx.shadowBlur = 8;
        ctx.stroke();

        ctx.shadowBlur = 2;
        ctx.shadowColor = `rgba(255, 255, 255, ${(0.95 * b).toFixed(3)})`;
        ctx.strokeStyle = `rgba(${coreRgb}, ${b.toFixed(3)})`;
        ctx.lineWidth = lineWidth * 0.92;
        ctx.stroke();
      } else {
        ctx.shadowBlur = 0;
        ctx.strokeStyle = `rgba(255, 255, 255, ${b.toFixed(3)})`;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      }
    }

    drawStrokes(strokes, x, y, angle, scale, brightness, closePath, lineWidthOverride) {
      const ctx = this.ctx;
      const b = brightness === undefined ? 1.0 : brightness;
      const s = scale === undefined ? 1.0 : scale;
      const a = angle || 0;

      ctx.save();
      ctx.translate(x, y);
      if (a !== 0) ctx.rotate(a);
      if (s !== 1.0) ctx.scale(s, s);

      const lineW = lineWidthOverride !== undefined
        ? lineWidthOverride
        : (1.55 / Math.max(0.35, s)) * Math.min(1.0, s * 0.72 + 0.35);

      ctx.beginPath();
      for (let i = 0; i < strokes.length; i++) {
        const pts = strokes[i];
        if (!pts || pts.length < 2) continue;
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let j = 1; j < pts.length; j++) {
          ctx.lineTo(pts[j][0], pts[j][1]);
        }
        if (closePath) ctx.closePath();
      }

      this._strokeGlow(lineW, b);
      ctx.restore();
    }

    drawPolyline(points, brightness, lineWidth) {
      if (!points || points.length < 2) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      for (let i = 1; i < points.length; i++) {
        ctx.lineTo(points[i].x, points[i].y);
      }
      this._strokeGlow(lineWidth || 1.5, brightness === undefined ? 0.95 : brightness);
      ctx.restore();
    }

    drawLine(x1, y1, x2, y2, brightness, lineWidth) {
      const ctx = this.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      this._strokeGlow(lineWidth || 1.5, brightness === undefined ? 1.0 : brightness);
      ctx.restore();
    }

    drawDot(x, y, radius, brightness) {
      const ctx = this.ctx;
      const r = radius || 1.6;
      const b = brightness === undefined ? 1.0 : brightness;
      ctx.save();
      if (this.crtEnabled) {
        ctx.fillStyle = `rgba(185, 232, 255, ${(0.38 * b).toFixed(3)})`;
        ctx.shadowColor = `rgba(200, 240, 255, ${b.toFixed(3)})`;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(x, y, r * 1.45, 0, Math.PI * 2);
        ctx.fill();

        ctx.shadowBlur = 2;
        ctx.fillStyle = `rgba(255, 255, 255, ${b.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.shadowBlur = 0;
        ctx.fillStyle = `rgba(255, 255, 255, ${b.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    /**
     * Draw the Apollo Lunar Module with authentic proportional flickering vector exhaust plume.
     * `angle` = 0 means upright, positive tilts clockwise (right), negative tilts counter-clockwise (left).
     * `thrust` = 0..1 proportional throttle.
     */
    drawLander(x, y, angle, scale, thrust, frameCount, brightness, zoom) {
      const invZoom = 1 / Math.max(0.8, zoom || 1);
      const lw = 1.45 * invZoom / Math.max(0.5, scale || 1);

      this.drawStrokes(LANDER_STROKES, x, y, angle, scale, brightness, false, lw);

      if (thrust > 0.03) {
        // Authentic 1979 Lunar Lander stepped flicker proportional exhaust plume
        const flicker = ((frameCount % 2) === 0 ? 1.0 : 0.78) + ((frameCount * 17) % 5) * 0.04;
        const flameLen = (6 + thrust * 28) * flicker;
        const flameHalfW = 2.6 + thrust * 2.8;

        const outerPlume = [
          [[-flameHalfW, 10.8], [0, 10.8 + flameLen], [flameHalfW, 10.8]]
        ];
        this.drawStrokes(outerPlume, x, y, angle, scale, Math.min(1, 0.72 + thrust * 0.28), false, lw);

        // Inner high-intensity plume core at medium/high thrust
        if (thrust > 0.35) {
          const innerPlume = [
            [[-flameHalfW * 0.5, 10.8], [0, 10.8 + flameLen * 0.58], [flameHalfW * 0.5, 10.8]]
          ];
          this.drawStrokes(innerPlume, x, y, angle, scale, 1.0, false, lw * 0.85);
        }
      }
    }

    /**
     * Render text using the 1979 Atari DVG vector stroke font.
     * Preserves lowercase 'v' for the downward velocity arrow glyph.
     */
    drawText(text, x, y, size, align, brightness, lineWidthOverride) {
      const raw = String(text);
      const scale = (size || 16) / 6;
      const charW = 4 * scale;
      const spacing = 2.15 * scale;
      const step = charW + spacing;
      const totalW = raw.length > 0 ? (raw.length - 1) * step + charW : 0;

      let startX = x;
      if (align === 'center') startX = x - totalW / 2;
      else if (align === 'right') startX = x - totalW;

      const b = brightness === undefined ? 0.96 : brightness;
      const ctx = this.ctx;

      ctx.save();
      ctx.beginPath();

      for (let i = 0; i < raw.length; i++) {
        const ch = raw[i] === 'v' ? 'v' : raw[i].toUpperCase();
        const glyph = VECTOR_FONT[ch];
        if (!glyph || glyph.length === 0) continue;

        const gx = startX + i * step;
        for (let s = 0; s < glyph.length; s++) {
          const stroke = glyph[s];
          if (stroke.length < 2) continue;
          ctx.moveTo(gx + stroke[0][0] * scale, y + stroke[0][1] * scale);
          for (let p = 1; p < stroke.length; p++) {
            ctx.lineTo(gx + stroke[p][0] * scale, y + stroke[p][1] * scale);
          }
        }
      }

      const lw = lineWidthOverride !== undefined
        ? lineWidthOverride
        : Math.max(1.05, Math.min(2.0, scale * 0.44));
      this._strokeGlow(lw, b);
      ctx.restore();
    }
  }

  const exportsObj = {
    LOGICAL_WIDTH,
    LOGICAL_HEIGHT,
    LANDER_FOOT_Y,
    LANDER_FOOT_HALF_W,
    LANDER_TOP_Y,
    LANDER_STROKES,
    LANDER_DEBRIS_SEGMENTS,
    VECTOR_FONT,
    VectorRenderer
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exportsObj;
  }
  global.LunarVectors = exportsObj;
})(typeof window !== 'undefined' ? window : globalThis);
