/* Shared bubble-orb backdrop for Agreed and Canada Money Calendar.
   Physics runs at a fixed 120Hz timestep. Rendering is requestAnimationFrame
   on a 30fps time grid, interpolating between sim states. Orbs use
   impulse-based collisions, a soft area-preserving squash, and a slow
   ambient flow. Reduced motion: orbs stay, but do not move. */
(function (root) {
  "use strict";

  var FPS = 30;
  var FRAME = 1000 / FPS;
  var SIM_HZ = 120;
  var SIM_DT = 1 / SIM_HZ;
  var MAX_STEPS = 8;
  var CAUSTIC = 384;
  var SPARKLE = 384;
  var MIN_SPEED = 6;
  var MAX_SPEED = 18;
  var REST = 0.88;
  var FRICTION = 0.10;
  var DRAG = 0.045;
  var FLOW = 0.85;
  var SLOP = 0.7;
  var CORRECT = 0.8;
  var TAU = Math.PI * 2;
  var RIM_PTS = 28;
  var MAX_ORBS = 10;
  var MIN_R_CSS = 14;
  var MERGE_SPEED = 5.5;
  var SPLIT_SPEED = 11;
  var SPLIT_MEAN = 30;
  var ABSORB_DUR = 0.5;
  var PAL = {
    violet: { r: 185, g: 168, b: 255 },
    indigo: { r: 91, g: 75, b: 255 },
    cyan: { r: 47, g: 184, b: 255 }
  };
  var SPECS = [
    { x: 0.10, y: 0.10, rf: 0.30, c: "violet" },
    { x: 0.88, y: 0.18, rf: 0.17, c: "cyan" },
    { x: 0.50, y: 0.34, rf: 0.11, c: "indigo" },
    { x: 0.10, y: 0.52, rf: 0.15, c: "cyan" },
    { x: 0.86, y: 0.62, rf: 0.12, c: "indigo" },
    { x: 0.55, y: 0.82, rf: 0.24, c: "violet" },
    { x: 0.12, y: 0.90, rf: 0.08, c: "cyan" }
  ];

  var PROF_N = 300;
  var S = {
    canvas: null, ctx: null, raf: 0, running: false, last: 0, sim: 0, sim0: 0,
    acc: 0, clock: 0, nextDraw: 0, alpha: 1, drawing: false, rsim: 0,
    orbs: [], causticA: null, causticB: null, causticC: null, sparkle: null,
    light: false, dpr: 1, w: 0, h: 0, prevW: 0, prevH: 0, prevDpr: 1,
    animate: true, collisions: 0, splits: 0, merges: 0, lastSplit: 0,
    bursts: [], glow: {},
    profiling: false, profI: 0, profN: 0, profStep: 0,
    profTimes: null, profDraw: null, profStepMs: null
  };

  function rgba(c, a) { return "rgba(" + c.r + "," + c.g + "," + c.b + "," + a + ")"; }
  function isLight() {
    try { return document.documentElement.getAttribute("data-theme") === "light"; } catch (e) { return false; }
  }
  function cssSpeed(spec) {
    var t = Math.max(0, Math.min(1, (spec.rf - 0.08) / 0.38));
    return MAX_SPEED - (MAX_SPEED - MIN_SPEED) * t;
  }
  function minR() { return MIN_R_CSS * (S.dpr || 1); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function ease(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  function blendAngle(a, b, t) {
    var d = b - a;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    return a + d * t;
  }

  function makeCaustic(size, variant) {
    var src = document.createElement("canvas");
    src.width = src.height = size;
    var ctx = src.getContext("2d");
    var img = ctx.createImageData(size, size);
    var d = img.data;
    var f1, f2, f3, warp, exp, cShift;
    if (variant === 1) { f1 = 5.2; f2 = 4.3; f3 = 3.6; warp = 0.18; exp = 2.0; cShift = 0.25; }
    else if (variant === 2) { f1 = 11.4; f2 = 9.6; f3 = 8.1; warp = 0.10; exp = 2.35; cShift = 0.85; }
    else { f1 = 7.6; f2 = 6.4; f3 = 5.2; warp = 0.14; exp = 2.15; cShift = 0.5; }
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        var u = x / size, v = y / size;
        var wx = u + warp * Math.sin((v * (f1 - 2.2) + 0.35 + variant) * TAU);
        var wy = v + warp * Math.sin((u * (f2 - 1.8) + 1.15 + variant * 0.7) * TAU);
        var a = Math.sin((wx * f1 + Math.sin(wy * (f2 * 0.6)) * 1.7) * TAU);
        var b = Math.sin((wy * f2 - wx * (f1 * 0.36)) * TAU);
        var e = Math.sin(((wx + wy) * f3 + wx * wy * 3.4) * TAU);
        var k = Math.pow(Math.abs(a * 0.50 + b * 0.30 + e * 0.24), exp);
        var m = 0.5 + 0.5 * Math.sin((u * 1.4 + v + cShift) * 6.2);
        var i = (y * size + x) * 4;
        d[i] = Math.round(47 + 138 * m);
        d[i + 1] = Math.round(184 - 14 * m);
        d[i + 2] = 255;
        d[i + 3] = Math.round(k * 230);
      }
    }
    ctx.putImageData(img, 0, 0);
    var out = document.createElement("canvas");
    out.width = out.height = size;
    var octx = out.getContext("2d");
    if (octx.filter !== undefined) octx.filter = variant === 2 ? "blur(0.7px)" : "blur(1.5px)";
    octx.drawImage(src, 0, 0);
    octx.filter = "none";
    return out;
  }

  function makeSparkle(size) {
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var ctx = c.getContext("2d");
    var n = 160;
    for (var i = 0; i < n; i++) {
      var seed = Math.sin((i + 1) * 12.9898) * 43758.5453; seed -= Math.floor(seed);
      var seed2 = Math.sin((i + 1) * 78.233) * 43758.5453; seed2 -= Math.floor(seed2);
      var seed3 = Math.sin((i + 1) * 39.346) * 43758.5453; seed3 -= Math.floor(seed3);
      var x = seed * size, y = seed2 * size;
      var rad = 0.4 + seed3 * 1.6;
      var a = 0.25 + seed * 0.75;
      var col = seed2 > 0.66 ? "255,255,255" : seed2 > 0.33 ? "185,168,255" : "47,184,255";
      var g = ctx.createRadialGradient(x, y, 0, x, y, rad * 2.2);
      g.addColorStop(0, "rgba(" + col + "," + a.toFixed(3) + ")");
      g.addColorStop(0.45, "rgba(" + col + "," + (a * 0.35).toFixed(3) + ")");
      g.addColorStop(1, "rgba(" + col + ",0)");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, rad * 2.2, 0, TAU); ctx.fill();
    }
    return c;
  }

  function ensureTextures() {
    if (S.causticA) return;
    S.causticA = makeCaustic(CAUSTIC, 0);
    S.causticB = makeCaustic(CAUSTIC, 1);
    S.causticC = makeCaustic(256, 2);
    S.sparkle = makeSparkle(SPARKLE);
  }

  function freshModes() {
    return [
      { n: 3, a: 0, v: 0, phase: 0, spin: 0, a0: 0, phase0: 0 },
      { n: 4, a: 0, v: 0, phase: 0, spin: 0, a0: 0, phase0: 0 },
      { n: 5, a: 0, v: 0, phase: 0, spin: 0, a0: 0, phase0: 0 }
    ];
  }

  function setVisuals(o) {
    o.visualR = o.r;
    o.mass = o.r * o.r;
  }

  function createOrb(opts) {
    var o = {
      x: opts.x, y: opts.y, vx: opts.vx || 0, vy: opts.vy || 0,
      r: opts.r, color: opts.color,
      splinter: !!opts.splinter,
      modes: opts.modes || freshModes(),
      impMag: 0, impT: 0, impNx: 1, impNy: 0,
      absorbing: null, pop: opts.pop || 0,
      ang: 0, spin: 0, sqA: 0, sqV: 0, sqAng: 0,
      x0: opts.x, y0: opts.y, r0: opts.r,
      ang0: 0, sqA0: 0, sqAng0: 0,
      rx: opts.x, ry: opts.y, rr: opts.r,
      rang: 0, rsqA: 0, rsqAng: 0
    };
    setVisuals(o);
    return o;
  }

  function modeByN(o, n) {
    for (var i = 0; i < o.modes.length; i++) if (o.modes[i].n === n) return o.modes[i];
    return o.modes[0];
  }

  function kickMode(o, n, impulse, phase, spin) {
    var m = modeByN(o, n);
    m.v += impulse;
    m.phase = blendAngle(m.phase, phase, 0.65);
    m.spin += spin;
  }

  /* Compress along the contact normal as a damped spring; glancing hits
     add smaller, spinning higher modes. Lighter orbs deform more. */
  function excite(o, nx, ny, relN, relT, otherMass) {
    var ang = Math.atan2(ny, nx);
    var cssN = Math.abs(relN) / (S.dpr || 1);
    var cssT = Math.abs(relT) / (S.dpr || 1);
    if (cssN + cssT < 1.6) return;
    var glancing = cssT / (cssN + cssT + 0.001);
    var massRatio = otherMass ? otherMass / (o.mass + otherMass) : 0.5;
    var strength = Math.min(1.05, (cssN / 13) * (0.45 + 1.1 * massRatio));
    var head = strength * (1 - 0.6 * glancing);
    var glance = strength * (0.2 + 0.7 * glancing);
    o.sqV += -head * 1.05;
    o.sqAng = blendAngle(o.sqAng, ang, 0.7);
    kickMode(o, 3, -glance * 0.72, ang, glancing * 2.2);
    kickMode(o, 4, -glance * 0.46, ang + 0.25, glancing * 3.0);
    if (glancing > 0.28) kickMode(o, 5, -glance * 0.30, ang, glancing * 3.6);
    o.impMag = Math.min(1, 0.3 + strength * 0.75);
    o.impT = 0;
    o.impNx = nx;
    o.impNy = ny;
  }

  function stepSquash(o, dt) {
    var omega = 6.2, zeta = 0.68;
    var acc = -omega * omega * o.sqA - 2 * zeta * omega * o.sqV;
    o.sqV += acc * dt;
    o.sqA += o.sqV * dt;
    if (o.sqA > 0.16) { o.sqA = 0.16; if (o.sqV > 0) o.sqV = 0; }
    if (o.sqA < -0.16) { o.sqA = -0.16; if (o.sqV < 0) o.sqV = 0; }
  }

  function stepModes(o, dt) {
    for (var i = 0; i < o.modes.length; i++) {
      var m = o.modes[i];
      m.phase += m.spin * dt;
      m.spin *= Math.exp(-dt * 1.35);
      var omega = 5.0 + m.n * 1.05;
      var zeta = 0.72;
      var acc = -omega * omega * m.a - 2 * zeta * omega * m.v;
      m.v += acc * dt;
      m.a += m.v * dt;
      if (m.a > 0.22) { m.a = 0.22; if (m.v > 0) m.v = 0; }
      if (m.a < -0.22) { m.a = -0.22; if (m.v < 0) m.v = 0; }
    }
  }

  function radiusAt(o, th) {
    var sqA = S.drawing ? o.rsqA : o.sqA;
    var sqAng = S.drawing ? o.rsqAng : o.sqAng;
    var A = 1 + sqA;
    if (A < 0.78) A = 0.78;
    if (A > 1.22) A = 1.22;
    var B = 1 / A;
    var c = Math.cos(th - sqAng), s = Math.sin(th - sqAng);
    var ell = 1 / Math.sqrt((c * c) / (A * A) + (s * s) / (B * B));
    var d = 0, modes = o.modes, alpha = S.alpha;
    for (var i = 0; i < modes.length; i++) {
      var m = modes[i];
      var amp = S.drawing ? m.a0 + (m.a - m.a0) * alpha : m.a;
      if (amp * amp < 1e-8) continue;
      var ph = S.drawing ? blendAngle(m.phase0, m.phase, alpha) : m.phase;
      d += amp * Math.cos(m.n * (th - ph));
    }
    if (d > 0.18) d = 0.18;
    if (d < -0.18) d = -0.18;
    var r = S.drawing ? o.rr : o.r;
    return r * ell * (1 + d);
  }

  function deformShift(o, out) {
    var a = S.drawing ? o.rsqA : o.sqA;
    var ang = S.drawing ? o.rsqAng : o.sqAng;
    var r = S.drawing ? o.rr : o.r;
    var s = a * r * 0.12;
    out.x = Math.cos(ang) * s;
    out.y = Math.sin(ang) * s;
    return out;
  }

  function clampVel(o) {
    if (o.absorbing) return;
    var sp = Math.sqrt(o.vx * o.vx + o.vy * o.vy);
    var max = MAX_SPEED * S.dpr;
    if (sp > max && sp > 0) { o.vx *= max / sp; o.vy *= max / sp; }
  }

  function flowAccel(o, axis) {
    var x = S.w > 0 ? o.x / S.w : 0;
    var y = S.h > 0 ? o.y / S.h : 0;
    var t = S.sim;
    var mag = FLOW * (S.dpr || 1);
    if (axis === 0) return Math.sin((y * 2.1 + t * 0.11) * TAU) * Math.cos((x * 1.3 + t * 0.07) * TAU) * mag;
    return Math.cos((x * 1.7 + t * 0.09) * TAU) * Math.sin((y * 1.4 + t * 0.13) * TAU) * mag;
  }

  function copyPrev() {
    var orbs = S.orbs, i, j, o, m;
    for (i = 0; i < orbs.length; i++) {
      o = orbs[i];
      o.x0 = o.x; o.y0 = o.y; o.r0 = o.r;
      o.ang0 = o.ang; o.sqA0 = o.sqA; o.sqAng0 = o.sqAng;
      for (j = 0; j < o.modes.length; j++) {
        m = o.modes[j];
        m.a0 = m.a; m.phase0 = m.phase;
      }
    }
    for (i = 0; i < S.bursts.length; i++) S.bursts[i].t0 = S.bursts[i].t;
    S.sim0 = S.sim;
  }

  function applyRender(alpha) {
    S.alpha = alpha;
    S.rsim = S.sim0 + (S.sim - S.sim0) * alpha;
    var orbs = S.orbs, i, o;
    for (i = 0; i < orbs.length; i++) {
      o = orbs[i];
      o.rx = o.x0 + (o.x - o.x0) * alpha;
      o.ry = o.y0 + (o.y - o.y0) * alpha;
      o.rr = o.r0 + (o.r - o.r0) * alpha;
      o.rang = o.ang0 + (o.ang - o.ang0) * alpha;
      o.rsqA = o.sqA0 + (o.sqA - o.sqA0) * alpha;
      o.rsqAng = blendAngle(o.sqAng0, o.sqAng, alpha);
    }
  }

  function addBurst(x, y, color, r) {
    var bits = [];
    var n = 22;
    for (var i = 0; i < n; i++) {
      var ang = (i / n) * TAU + (Math.random() - 0.5) * 0.4;
      bits.push({
        ang: ang,
        sp: (18 + Math.random() * 28) * S.dpr * (r / 80 + 0.5),
        size: (1.2 + Math.random() * 2.4) * S.dpr,
        a: 0.7 + Math.random() * 0.3,
        col: i % 3 === 0 ? "255,255,255" : (i % 3 === 1 ? color.r + "," + color.g + "," + color.b : "47,184,255")
      });
    }
    S.bursts.push({ x: x, y: y, t: 0, life: 0.7, bits: bits });
  }

  function canSplit(o, parts) {
    if (!o || o.absorbing) return false;
    parts = parts || 2;
    if (S.orbs.length + parts - 1 > MAX_ORBS) {
      if (S.orbs.length >= MAX_ORBS) return false;
      parts = 2;
    }
    var need = minR() * minR() * parts * 1.05;
    return o.r * o.r > need;
  }

  function doSplit(o, parts) {
    if (!parts) parts = Math.random() < 0.4 ? 3 : 2;
    if (S.orbs.length + parts - 1 > MAX_ORBS) parts = 2;
    if (!canSplit(o, parts)) return false;
    var area = o.r * o.r;
    var raw = [], sum = 0, i;
    for (i = 0; i < parts; i++) { raw[i] = 0.82 + Math.random() * 0.36; sum += raw[i]; }
    var base = Math.atan2(o.vy, o.vx) + 0.7;
    var pop = (8 + Math.random() * 6) * S.dpr;
    var children = [];
    var px = 0, py = 0;
    for (i = 0; i < parts; i++) {
      var ang = base + i * TAU / parts + (Math.random() - 0.5) * 0.28;
      var nr = Math.sqrt(area * (raw[i] / sum));
      var ch = createOrb({
        x: o.x + Math.cos(ang) * nr * 0.92,
        y: o.y + Math.sin(ang) * nr * 0.92,
        vx: o.vx + Math.cos(ang) * pop,
        vy: o.vy + Math.sin(ang) * pop,
        r: nr, color: o.color, splinter: true, pop: 1
      });
      ch.sqV += -0.7;
      ch.sqAng = ang;
      kickMode(ch, 3, -0.4, ang, 1.2);
      px += ch.mass * ch.vx; py += ch.mass * ch.vy;
      children.push(ch);
    }
    var tm = 0;
    for (i = 0; i < children.length; i++) tm += children[i].mass;
    var dpx = o.mass * o.vx - px, dpy = o.mass * o.vy - py;
    for (i = 0; i < children.length; i++) {
      children[i].vx += dpx / tm;
      children[i].vy += dpy / tm;
      clampVel(children[i]);
    }
    var idx = S.orbs.indexOf(o);
    if (idx < 0) return false;
    S.orbs.splice.apply(S.orbs, [idx, 1].concat(children));
    addBurst(o.x, o.y, o.color, o.r);
    S.splits++;
    S.lastSplit = S.sim;
    return true;
  }

  function maybeSplit(o, relN) {
    if (!S.animate) return;
    var cssN = Math.abs(relN) / (S.dpr || 1);
    if (cssN < SPLIT_SPEED) return;
    if (!canSplit(o, 2)) return;
    var wait = S.sim - S.lastSplit;
    var p = Math.max(0, Math.min(0.55, (wait - 10) / SPLIT_MEAN));
    if (Math.random() < p) doSplit(o, Math.random() < 0.4 ? 3 : 2);
  }

  function startAbsorb(small, big) {
    if (!small || !big || small === big) return;
    if (small.absorbing || big.absorbing) return;
    if (small.r > big.r) { var t = small; small = big; big = t; }
    small.absorbing = {
      target: big, t: 0, dur: ABSORB_DUR,
      x0: small.x, y0: small.y, r0: small.r,
      vx0: small.vx, vy0: small.vy
    };
  }

  function finishAbsorb(small) {
    var big = small.absorbing && small.absorbing.target;
    var idx = S.orbs.indexOf(small);
    if (idx >= 0) S.orbs.splice(idx, 1);
    if (!big || S.orbs.indexOf(big) < 0) return;
    var area = big.r * big.r + (small.absorbing.r0 * small.absorbing.r0);
    var px = big.mass * big.vx + small.mass * small.absorbing.vx0;
    var py = big.mass * big.vy + small.mass * small.absorbing.vy0;
    big.r = Math.sqrt(area);
    setVisuals(big);
    big.vx = px / big.mass;
    big.vy = py / big.mass;
    clampVel(big);
    big.sqV += -0.5;
    big.sqAng = Math.atan2(small.absorbing.y0 - big.y, small.absorbing.x0 - big.x);
    S.merges++;
  }

  function forceSplit() {
    if (!S.animate || !S.orbs.length) return false;
    var best = null, bestS = -1;
    for (var i = 0; i < S.orbs.length; i++) {
      var o = S.orbs[i];
      if (o.absorbing || !canSplit(o, 2)) continue;
      var on = o.x > o.r * 0.3 && o.x < S.w - o.r * 0.3 && o.y > o.r * 0.3 && o.y < S.h - o.r * 0.3;
      var score = o.r * (on ? 2.5 : 1);
      if (score > bestS) { bestS = score; best = o; }
    }
    if (!best) return false;
    var parts = best.r > 70 * (S.dpr || 1) ? 3 : 2;
    return doSplit(best, parts);
  }

  function separateOrbs() {
    var orbs = S.orbs, n = orbs.length, guard = 16;
    while (guard--) {
      var moved = false;
      for (var i = 0; i < n; i++) {
        for (var j = i + 1; j < n; j++) {
          var a = orbs[i], b = orbs[j];
          var dx = b.x - a.x, dy = b.y - a.y;
          var dist = Math.sqrt(dx * dx + dy * dy) || 0.0001;
          var min = a.r + b.r;
          if (dist >= min) continue;
          var nx = dx / dist, ny = dy / dist, overlap = min - dist;
          var inv = 1 / a.mass + 1 / b.mass;
          a.x -= nx * overlap * ((1 / a.mass) / inv);
          a.y -= ny * overlap * ((1 / a.mass) / inv);
          b.x += nx * overlap * ((1 / b.mass) / inv);
          b.y += ny * overlap * ((1 / b.mass) / inv);
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  function buildOrbs() {
    if (!S.canvas) return;
    var light = isLight();
    var min = Math.min(S.w, S.h) || 400;
    S.light = light;
    ensureTextures();
    var prev = S.orbs;
    var prevW = S.prevW || 0, prevH = S.prevH || 0;
    if (prev.length) {
      for (var i = 0; i < prev.length; i++) {
        var p = prev[i];
        if (prevW > 0 && prevH > 0) {
          p.x *= S.w / prevW;
          p.y *= S.h / prevH;
          p.vx *= S.w / prevW;
          p.vy *= S.h / prevH;
          p.r *= (S.w / prevW + S.h / prevH) * 0.5;
        }
        setVisuals(p);
        clampVel(p);
      }
      S.prevW = S.w; S.prevH = S.h; S.prevDpr = S.dpr;
      copyPrev();
      applyRender(1);
      return;
    }
    S.orbs = SPECS.map(function (spec, i) {
      var diam = Math.max(16, Math.round(spec.rf * min * S.dpr));
      var color = PAL[spec.c] || PAL.violet;
      var spd = cssSpeed(spec) * S.dpr;
      var ang = i * 2.399146 + 0.62;
      return createOrb({
        x: spec.x * S.w, y: spec.y * S.h,
        vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd,
        r: diam / 2, color: color
      });
    });
    S.prevW = S.w; S.prevH = S.h; S.prevDpr = S.dpr;
    separateOrbs();
    S.orbs.forEach(clampVel);
    copyPrev();
    applyRender(1);
  }

  function sizeCanvas() {
    if (!S.canvas) return;
    var dpr = Math.min(root.devicePixelRatio || 1, 1.5);
    var rect = S.canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round((rect.width || root.innerWidth || 1) * dpr));
    var h = Math.max(1, Math.round((rect.height || root.innerHeight || 1) * dpr));
    var changed = S.canvas.width !== w || S.canvas.height !== h || S.dpr !== dpr || S.light !== isLight() || S.w !== w || S.h !== h;
    if (changed) {
      S.canvas.width = w; S.canvas.height = h;
      S.w = w; S.h = h; S.dpr = dpr;
      buildOrbs();
    }
  }

  function bounceWalls(o) {
    if (o.absorbing) return;
    var slack = o.r * 0.35;
    var loX = -slack, hiX = S.w + slack, loY = -slack, hiY = S.h + slack;
    if (o.x < loX) {
      o.x = loX;
      if (o.vx < 0) {
        var s = -o.vx;
        o.vx = -o.vx * REST;
        o.vy *= (1 - FRICTION * 0.5);
        o.spin += o.vy * FRICTION * 0.015;
        excite(o, 1, 0, s, Math.abs(o.vy), o.mass);
      }
    } else if (o.x > hiX) {
      o.x = hiX;
      if (o.vx > 0) {
        var s2 = o.vx;
        o.vx = -o.vx * REST;
        o.vy *= (1 - FRICTION * 0.5);
        o.spin -= o.vy * FRICTION * 0.015;
        excite(o, -1, 0, s2, Math.abs(o.vy), o.mass);
      }
    }
    if (o.y < loY) {
      o.y = loY;
      if (o.vy < 0) {
        var s3 = -o.vy;
        o.vy = -o.vy * REST;
        o.vx *= (1 - FRICTION * 0.5);
        o.spin -= o.vx * FRICTION * 0.015;
        excite(o, 0, 1, s3, Math.abs(o.vx), o.mass);
      }
    } else if (o.y > hiY) {
      o.y = hiY;
      if (o.vy > 0) {
        var s4 = o.vy;
        o.vy = -o.vy * REST;
        o.vx *= (1 - FRICTION * 0.5);
        o.spin += o.vx * FRICTION * 0.015;
        excite(o, 0, -1, s4, Math.abs(o.vx), o.mass);
      }
    }
  }

  function correctPair(a, b) {
    var dx = b.x - a.x, dy = b.y - a.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var min = a.r + b.r;
    if (dist >= min) return false;
    if (dist < 0.0001) { dist = 0.0001; dx = min; dy = 0; }
    var nx = dx / dist, ny = dy / dist;
    var invA = 1 / a.mass, invB = 1 / b.mass, inv = invA + invB;
    var slop = SLOP * (S.dpr || 1);
    var corr = Math.max(0, (min - dist) - slop) * CORRECT;
    if (corr > 0) {
      a.x -= nx * corr * (invA / inv);
      a.y -= ny * corr * (invA / inv);
      b.x += nx * corr * (invB / inv);
      b.y += ny * corr * (invB / inv);
    }
    return true;
  }

  function collide(a, b, impulse) {
    if (a.absorbing || b.absorbing) return;
    var dx = b.x - a.x, dy = b.y - a.y;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var min = a.r + b.r;
    if (dist >= min) return;
    if (dist < 0.0001) { dist = 0.0001; dx = min; dy = 0; }
    var nx = dx / dist, ny = dy / dist;
    var rvx = a.vx - b.vx, rvy = a.vy - b.vy;
    var relN = rvx * nx + rvy * ny;
    var tx = -ny, ty = nx;
    var relT = rvx * tx + rvy * ty;
    var relSp = Math.sqrt(rvx * rvx + rvy * rvy);

    if (impulse && relSp < MERGE_SPEED * S.dpr && (a.splinter || b.splinter)) {
      startAbsorb(a, b);
      return;
    }

    var invA = 1 / a.mass, invB = 1 / b.mass, inv = invA + invB;
    var slop = SLOP * (S.dpr || 1);
    var corr = Math.max(0, (min - dist) - slop) * CORRECT;
    if (corr > 0) {
      a.x -= nx * corr * (invA / inv);
      a.y -= ny * corr * (invA / inv);
      b.x += nx * corr * (invB / inv);
      b.y += ny * corr * (invB / inv);
    }
    if (!impulse || relN <= 0) return;
    var j = (1 + REST) * relN / inv;
    a.vx -= j * invA * nx;
    a.vy -= j * invA * ny;
    b.vx += j * invB * nx;
    b.vy += j * invB * ny;
    var jt = relT / inv;
    var jtMax = Math.abs(j) * FRICTION;
    if (jt > jtMax) jt = jtMax;
    else if (jt < -jtMax) jt = -jtMax;
    a.vx -= jt * invA * tx;
    a.vy -= jt * invA * ty;
    b.vx += jt * invB * tx;
    b.vy += jt * invB * ty;
    a.spin -= (jt * invA / (a.r + 1e-6)) * 2;
    b.spin += (jt * invB / (b.r + 1e-6)) * 2;
    excite(a, -nx, -ny, relN, relT, b.mass);
    excite(b, nx, ny, relN, relT, a.mass);
    S.collisions++;
    maybeSplit(a.r >= b.r ? a : b, relN);
  }

  function step(dt) {
    var orbs = S.orbs, i, j, o, drag, ab, tgt, u;
    drag = Math.exp(-DRAG * dt);
    for (i = 0; i < orbs.length; i++) {
      o = orbs[i];
      if (o.absorbing) {
        ab = o.absorbing; tgt = ab.target;
        ab.t += dt;
        u = ease(ab.t / ab.dur);
        if (!tgt || S.orbs.indexOf(tgt) < 0) { o.absorbing = null; }
        else {
          o.x = lerp(ab.x0, tgt.x, u);
          o.y = lerp(ab.y0, tgt.y, u);
          o.r = ab.r0 * (1 - u);
          o.vx = tgt.vx; o.vy = tgt.vy;
          if (ab.t >= ab.dur) { finishAbsorb(o); i--; continue; }
        }
      } else {
        o.vx += flowAccel(o, 0) * dt;
        o.vy += flowAccel(o, 1) * dt;
        o.vx *= drag;
        o.vy *= drag;
        o.x += o.vx * dt;
        o.y += o.vy * dt;
        o.ang += o.spin * dt;
        o.spin *= Math.exp(-dt * 0.85);
      }
      stepSquash(o, dt);
      stepModes(o, dt);
      if (o.impMag > 0) {
        o.impT += dt;
        o.impMag *= Math.exp(-dt * 4.2);
        if (o.impMag < 0.02) o.impMag = 0;
      }
      if (o.pop > 0) {
        o.pop *= Math.exp(-dt * 5.5);
        if (o.pop < 0.02) o.pop = 0;
      }
    }
    orbs = S.orbs;
    for (i = 0; i < orbs.length; i++) bounceWalls(orbs[i]);
    for (i = 0; i < orbs.length; i++) {
      for (j = i + 1; j < orbs.length; j++) collide(orbs[i], orbs[j], true);
    }
    /* Second pass: positional correction only, so nothing left overlapping. */
    for (i = 0; i < orbs.length; i++) {
      for (j = i + 1; j < orbs.length; j++) {
        if (orbs[i].absorbing || orbs[j].absorbing) continue;
        correctPair(orbs[i], orbs[j]);
      }
    }
    for (i = 0; i < orbs.length; i++) clampVel(orbs[i]);
    for (i = S.bursts.length - 1; i >= 0; i--) {
      S.bursts[i].t += dt;
      if (S.bursts[i].t >= S.bursts[i].life) S.bursts.splice(i, 1);
    }
    S.sim += dt;
  }

  function glowSprite(color) {
    var key = color.r + "," + color.g + "," + color.b + (S.light ? "L" : "D");
    if (S.glow[key]) return S.glow[key];
    var size = 128;
    var c = document.createElement("canvas");
    c.width = c.height = size;
    var gctx = c.getContext("2d");
    var k = S.light ? 0.62 : 1;
    var g = gctx.createRadialGradient(size / 2, size / 2, size * 0.26, size / 2, size / 2, size * 0.5);
    g.addColorStop(0, rgba(color, 0.22 * k));
    g.addColorStop(0.5, rgba(color, 0.09 * k));
    g.addColorStop(1, rgba(color, 0));
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, size, size);
    S.glow[key] = c;
    return c;
  }

  function drawInterior(ctx, o, ox, oy) {
    var t = S.animate ? (S.drawing ? S.rsim : S.sim) : 0;
    var r = S.drawing ? o.rr : o.r;
    var ang = S.drawing ? o.rang : o.ang;
    var spin = 1 / (11 + r * 0.042);
    ctx.save();
    ctx.translate(ox, oy);
    ctx.globalCompositeOperation = "lighter";

    ctx.save();
    ctx.rotate(t * spin + ang);
    ctx.globalAlpha = S.light ? 0.26 : 0.36;
    var sA = r * 3.15;
    ctx.drawImage(S.causticA, -sA / 2, -sA / 2, sA, sA);
    ctx.restore();

    ctx.save();
    ctx.rotate(-t * spin * 0.72 - 0.5);
    ctx.globalAlpha = S.light ? 0.16 : 0.24;
    var sB = r * 2.55;
    ctx.drawImage(S.causticB, -sB / 2, -sB / 2, sB, sB);
    ctx.restore();

    if (r > 36) {
      ctx.save();
      ctx.rotate(t * spin * 1.35 + 0.9);
      ctx.globalAlpha = S.light ? 0.12 : 0.18;
      var sC = r * (r > 80 ? 2.1 : 1.8);
      ctx.drawImage(S.causticC, -sC / 2, -sC / 2, sC, sC);
      ctx.restore();
    }

    ctx.save();
    ctx.rotate(-t * spin * 0.28);
    ctx.globalAlpha = S.light ? 0.22 : 0.32;
    var sS = r * (r > 80 ? 3.4 : r > 40 ? 2.8 : 2.2);
    ctx.drawImage(S.sparkle, -sS / 2, -sS / 2, sS, sS);
    ctx.restore();

    ctx.restore();
  }

  function pathAt(ctx, o, scale) {
    var n = RIM_PTS, s = scale || 1;
    for (var i = 0; i <= n; i++) {
      var th = (i % n) / n * TAU;
      var rad = radiusAt(o, th) * s;
      var x = Math.cos(th) * rad, y = Math.sin(th) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }

  function strokeRim(ctx, o) {
    var r = S.drawing ? o.rr : o.r;
    var light = S.light;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    /* Soft fade (same deformed path) so the edge blends into the interior, not a hard ring. */
    ctx.beginPath();
    pathAt(ctx, o, 1);
    var fade = ctx.createLinearGradient(-r, -r, r, r);
    fade.addColorStop(0, rgba(o.color, light ? 0.12 : 0.16));
    fade.addColorStop(0.45, "rgba(255,255,255," + (light ? 0.05 : 0.08) + ")");
    fade.addColorStop(1, rgba(o.color, light ? 0.07 : 0.10));
    ctx.strokeStyle = fade;
    ctx.lineWidth = Math.max(1.0, r * 0.032);
    ctx.stroke();
    /* Thin lit rim: about one-third the previous width, much lower contrast. */
    ctx.beginPath();
    pathAt(ctx, o, 1);
    var rim = ctx.createLinearGradient(-r, -r, r, r);
    rim.addColorStop(0, "rgba(255,255,255," + (light ? 0.14 : 0.18) + ")");
    rim.addColorStop(0.4, rgba(o.color, light ? 0.14 : 0.18));
    rim.addColorStop(1, rgba(o.color, light ? 0.05 : 0.08));
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(0.5, r * 0.018);
    ctx.stroke();
  }

  function drawHighlights(ctx, o, sh) {
    var r = S.drawing ? o.rr : o.r, light = S.light;
    var hx = -r * 0.30 + sh.x, hy = -r * 0.34 + sh.y, hr = r * 0.33;
    var hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, hr);
    hg.addColorStop(0, "rgba(255,255,255," + (light ? 0.88 : 0.82) + ")");
    hg.addColorStop(0.22, "rgba(255,255,255," + (light ? 0.38 : 0.30) + ")");
    hg.addColorStop(0.55, rgba(o.color, 0.10));
    hg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hg;
    ctx.beginPath();
    ctx.ellipse(hx, hy, hr * 0.82, hr * 0.52, -0.5, 0, TAU);
    ctx.fill();
    var hx2 = -r * 0.12 + sh.x, hy2 = -r * 0.46 + sh.y, hr2 = r * 0.10;
    var hg2 = ctx.createRadialGradient(hx2, hy2, 0, hx2, hy2, hr2);
    hg2.addColorStop(0, "rgba(255,255,255," + (light ? 0.90 : 0.78) + ")");
    hg2.addColorStop(0.35, "rgba(255,255,255,0.28)");
    hg2.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hg2;
    ctx.beginPath();
    ctx.ellipse(hx2, hy2, hr2 * 0.7, hr2 * 0.38, -0.35, 0, TAU);
    ctx.fill();
    var hx3 = r * 0.26 + sh.x, hy3 = r * 0.30 + sh.y, hr3 = r * 0.09;
    var hg3 = ctx.createRadialGradient(hx3, hy3, 0, hx3, hy3, hr3);
    hg3.addColorStop(0, "rgba(255,255,255,0.34)");
    hg3.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = hg3;
    ctx.beginPath(); ctx.arc(hx3, hy3, hr3, 0, TAU); ctx.fill();
  }

  function drawBursts(ctx) {
    for (var i = 0; i < S.bursts.length; i++) {
      var b = S.bursts[i];
      var bt = S.drawing && b.t0 != null ? b.t0 + (b.t - b.t0) * S.alpha : b.t;
      var u = bt / b.life;
      var fade = (1 - u) * (1 - u);
      for (var j = 0; j < b.bits.length; j++) {
        var p = b.bits[j];
        var x = b.x + Math.cos(p.ang) * p.sp * bt;
        var y = b.y + Math.sin(p.ang) * p.sp * bt;
        var rad = p.size * (1 + u * 1.4);
        var g = ctx.createRadialGradient(x, y, 0, x, y, rad * 2);
        var a = p.a * fade;
        g.addColorStop(0, "rgba(" + p.col + "," + a.toFixed(3) + ")");
        g.addColorStop(1, "rgba(" + p.col + ",0)");
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(x, y, rad * 2, 0, TAU); ctx.fill();
      }
    }
  }

  var _sh = { x: 0, y: 0 };

  /* Every layer (glow, fill, interior, highlight, rim) uses the same deformed
     path. There is exactly one outline: the deformed rim stroke. */
  function drawFrame() {
    if (!S.ctx) return;
    var ctx = S.ctx;
    ctx.clearRect(0, 0, S.w, S.h);
    if (!S.orbs.length) return;
    S.drawing = true;
    for (var i = 0; i < S.orbs.length; i++) {
      var o = S.orbs[i];
      deformShift(o, _sh);
      var r = o.rr;
      var k = S.light ? 0.62 : 1;
      ctx.save();
      ctx.translate(o.rx, o.ry);

      /* Soft glow from a pre-rendered sprite — no per-frame blur, no hard ring. */
      var gs = r * 2.7;
      ctx.drawImage(glowSprite(o.color), -gs / 2, -gs / 2, gs, gs);

      ctx.beginPath();
      pathAt(ctx, o, 1);
      var g = ctx.createRadialGradient(-r * 0.14 + _sh.x, -r * 0.18 + _sh.y, r * 0.03, _sh.x, _sh.y, r * 1.05);
      g.addColorStop(0, rgba(o.color, 0.16 * k));
      g.addColorStop(0.22, rgba(o.color, 0.28 * k));
      g.addColorStop(0.55, rgba(o.color, 0.40 * k));
      g.addColorStop(0.80, rgba(o.color, 0.24 * k));
      g.addColorStop(0.94, rgba(o.color, 0.10 * k));
      g.addColorStop(1, rgba(o.color, 0.03 * k));
      ctx.fillStyle = g;
      ctx.fill();

      ctx.save();
      ctx.beginPath();
      pathAt(ctx, o, 1);
      ctx.clip();
      drawInterior(ctx, o, _sh.x, _sh.y);
      drawHighlights(ctx, o, _sh);
      ctx.restore();

      strokeRim(ctx, o);
      ctx.restore();
    }
    if (S.bursts.length) {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      drawBursts(ctx);
      ctx.restore();
    }
    S.drawing = false;
  }

  function recordFrame(now, drawMs, stepMs) {
    if (!S.profiling || !S.profTimes) return;
    var i = S.profI % PROF_N;
    S.profTimes[i] = now;
    S.profDraw[i] = drawMs;
    S.profStepMs[i] = stepMs;
    S.profI++;
    if (S.profN < PROF_N) S.profN++;
  }

  function loop(now) {
    if (!S.running) return;
    S.raf = requestAnimationFrame(loop);
    if (!S.clock) {
      S.clock = now;
      S.acc = 0;
      S.nextDraw = now;
      copyPrev();
      applyRender(1);
      drawFrame();
      recordFrame(now, 0, 0);
      return;
    }
    var frameDt = now - S.clock;
    S.clock = now;
    if (frameDt > 100) frameDt = 100;
    if (frameDt < 0) frameDt = 0;

    var stepMs = 0, t0, steps;
    if (S.animate) {
      S.acc += frameDt / 1000;
      steps = 0;
      t0 = S.profiling ? performance.now() : 0;
      while (S.acc >= SIM_DT && steps < MAX_STEPS) {
        copyPrev();
        step(SIM_DT);
        S.acc -= SIM_DT;
        steps++;
      }
      if (S.acc >= SIM_DT) S.acc = S.acc % SIM_DT;
      if (S.profiling) stepMs = performance.now() - t0;
    }

    /* Pick display frames on a 30fps time grid so 60/120Hz screens
       do not show 2–3 frame gaps. */
    if (now + 0.5 >= S.nextDraw) {
      S.nextDraw += FRAME;
      if (S.nextDraw < now - FRAME) S.nextDraw = now + FRAME;
      applyRender(S.animate ? (S.acc / SIM_DT) : 1);
      t0 = S.profiling ? performance.now() : 0;
      drawFrame();
      var drawMs = S.profiling ? performance.now() - t0 : 0;
      recordFrame(now, drawMs, stepMs);
    }
  }

  function bind(canvas) {
    if (!canvas) return;
    S.canvas = canvas;
    S.ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    sizeCanvas();
  }

  function start(opts) {
    opts = opts || {};
    if (!S.canvas) return;
    S.animate = opts.animate !== false;
    sizeCanvas();
    S.canvas.classList.add("is-on");
    if (!S.animate) {
      pause(true);
      copyPrev();
      applyRender(1);
      drawFrame();
      return;
    }
    if (S.running) return;
    S.running = true;
    S.last = 0;
    S.clock = 0;
    S.acc = 0;
    S.nextDraw = 0;
    copyPrev();
    S.raf = requestAnimationFrame(loop);
  }

  function pause(keepFrame) {
    S.running = false;
    if (S.raf) { cancelAnimationFrame(S.raf); S.raf = 0; }
    S.last = 0;
    S.clock = 0;
    S.acc = 0;
    if (!keepFrame && S.ctx) S.ctx.clearRect(0, 0, S.w, S.h);
  }

  function stop() {
    pause(false);
    if (S.canvas) S.canvas.classList.remove("is-on");
  }

  function resize() {
    if (!S.canvas) return;
    sizeCanvas();
    if (!S.running) { copyPrev(); applyRender(1); drawFrame(); }
  }

  function watchTheme(fn) {
    try {
      var obs = new MutationObserver(fn);
      obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    } catch (e) {}
  }

  function autoMount() {
    if (document.getElementById("agreed-wave") || document.getElementById("mt-orbs")) return;
    if (document.querySelector('script[src="ambiance.js"],script[src$="/ambiance.js"]')) return;
    if (!document.body) return;
    var c = document.createElement("canvas");
    c.id = "mt-orbs";
    c.className = "mt-orbs";
    c.setAttribute("aria-hidden", "true");
    c.style.willChange = "transform";
    c.style.contain = "strict";
    c.style.transform = "translateZ(0)";
    document.body.insertBefore(c, document.body.firstChild);
    bind(c);
    var reduced = false;
    try { reduced = !!(root.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}
    function go() {
      if (document.hidden) pause(true);
      else start({ animate: !reduced });
    }
    go();
    document.addEventListener("visibilitychange", go);
    root.addEventListener("resize", resize, { passive: true });
    // Mid-range Android: don't redraw the canvas during a fling.
    var scrollTimer = 0, scrollPaused = false;
    function onScrollIdle() {
      scrollPaused = false;
      scrollTimer = 0;
      if (!document.hidden) go();
    }
    function onScroll() {
      if (!scrollPaused) { scrollPaused = true; pause(true); }
      if (scrollTimer) clearTimeout(scrollTimer);
      scrollTimer = setTimeout(onScrollIdle, 140);
    }
    root.addEventListener("scroll", onScroll, { passive: true, capture: true });
    root.addEventListener("touchmove", onScroll, { passive: true, capture: true });
    root.addEventListener("wheel", onScroll, { passive: true, capture: true });
    watchTheme(function () { sizeCanvas(); if (!S.running) { copyPrev(); applyRender(1); drawFrame(); } });
    if (root.matchMedia) {
      try {
        var mq = matchMedia("(prefers-reduced-motion: reduce)");
        var onmq = function () { reduced = !!mq.matches; go(); };
        if (mq.addEventListener) mq.addEventListener("change", onmq);
        else if (mq.addListener) mq.addListener(onmq);
      } catch (e) {}
    }
  }

  root.AgreedOrbs = {
    bind: bind,
    start: start,
    pause: function () { pause(true); },
    stop: stop,
    resize: resize,
    drawFrame: drawFrame,
    forceSplit: forceSplit,
    get collisionCount() { return S.collisions; },
    get splitCount() { return S.splits; },
    get mergeCount() { return S.merges; },
    get orbCount() { return S.orbs.length; },
    beginProfile: function () {
      S.profTimes = new Float64Array(PROF_N);
      S.profDraw = new Float64Array(PROF_N);
      S.profStepMs = new Float64Array(PROF_N);
      S.profI = 0; S.profN = 0; S.profiling = true;
    },
    endProfile: function () {
      S.profiling = false;
      var n = S.profN, times = S.profTimes, i, iv;
      if (!n || !times) return { frames: 0 };
      var start = S.profI >= PROF_N ? S.profI - PROF_N : 0;
      var intervals = [], draw = [], stepMs = [], maxIv = 0, sumIv = 0;
      for (i = 1; i < n; i++) {
        iv = times[(start + i) % PROF_N] - times[(start + i - 1) % PROF_N];
        if (iv <= 0 || iv > 250) continue;
        intervals.push(iv);
        draw.push(S.profDraw[(start + i) % PROF_N]);
        stepMs.push(S.profStepMs[(start + i) % PROF_N]);
        if (iv > maxIv) maxIv = iv;
        sumIv += iv;
      }
      intervals.sort(function (a, b) { return a - b; });
      function avg(arr) {
        if (!arr.length) return 0;
        var s = 0, k;
        for (k = 0; k < arr.length; k++) s += arr[k];
        return s / arr.length;
      }
      function pct(arr, p) {
        if (!arr.length) return 0;
        var idx = Math.min(arr.length - 1, Math.floor(p * (arr.length - 1)));
        return arr[idx];
      }
      var meanIv = avg(intervals);
      return {
        frames: intervals.length + 1,
        samples: intervals.length,
        avgFps: meanIv > 0 ? 1000 / meanIv : 0,
        avgInterval: meanIv,
        p95Interval: pct(intervals, 0.95),
        longestFrame: maxIv,
        avgDrawMs: avg(draw),
        avgStepMs: avg(stepMs),
        maxDrawMs: draw.length ? Math.max.apply(null, draw) : 0,
        maxStepMs: stepMs.length ? Math.max.apply(null, stepMs) : 0
      };
    }
  };

  if (!root.AGREED_ORBS_MANUAL) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", autoMount);
    else autoMount();
  }
})(typeof window !== "undefined" ? window : this);
