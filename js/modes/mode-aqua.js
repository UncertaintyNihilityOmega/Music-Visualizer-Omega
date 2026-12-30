/* ---------- Aquatic ----------
   An underwater scene that listens the way docs/MODES.md describes:
     water surface   a line drawn from the bass (30-800 Hz), like Basic's bass range
     fish            swim as one school while the music is calm; a kick drum scatters them.
                     Past a side edge a fish comes back on the other side; the seabed is a wall;
                     a fish that swims up out of the water leaps in an arc and splashes back in
     bubbles         a steady stream that follows how loud the passage is, plus a
                     quick burst of small ones on every hi-hat
     light shafts    brighten as the passage gets louder
     rings           spread from a beat, as before
   ========================================================================= */
(function(){
  'use strict';
  var Can = App.canvas, Aud = App.audio, Cfg = App.cfg, U = App.util;
  var canvas = Can.canvas, ctx = Can.ctx;
  var A = Aud.A;

  var aquaBubbles = [], aquaRings = [], aquaFish = [], aquaDrops = [], aquaRipples = [];
  var surf = new Float32Array(56), surfState = new Float32Array(56);
  var FISH_COLORS = ['#F2A65A', '#7BD3F7', '#E8757F', '#8FE3B0', '#F5D06F', '#B79CE8'];

  function seedFish(){
    aquaFish = [];
    var n = Math.max(3, Math.round(Cfg.CFG.aqua.fish));
    for (var i = 0; i < n; i++){
      aquaFish.push({
        x: Math.random() * canvas.width,
        y: canvas.height * (0.18 + Math.random() * 0.62),
        vx: 0, vy: 0, face: Math.random() < 0.5 ? -1 : 1,
        dir: Math.random() < 0.5 ? -1 : 1,
        sp: 12 + Math.random() * 26,
        size: 0.6 + Math.random() * 0.9,
        ph: Math.random() * 6.283,
        // this fish's own place in the school, around its centre
        ox: (Math.random() - 0.5) * 2, oy: (Math.random() - 0.5) * 2,
        color: FISH_COLORS[i % FISH_COLORS.length],
        air: false, up: false, airT: 0, cool: 0
      });
    }
  }
  // where the water surface is at x (the same line drawAqua draws)
  function surfY(x, w, h, k, mo){
    var base = h * 0.085 + Math.sin(x * 0.01 / k + A.t * 1.3 * mo) * 2.5 * k;
    if (!Cfg.CFG.aqua.surface) return base;
    var n = surf.length, u = Math.max(0, Math.min(1, x / w)) * (n - 1), i = Math.floor(u), fr = u - i;
    var v = surf[i] * (1 - fr) + surf[Math.min(n - 1, i + 1)] * fr;
    return base - v * h * 0.075;
  }
  // a small splash where a fish leaves or enters the water: droplets and a flat ripple
  function splash(x, y, k, n, size){
    if (aquaRipples.length < 14) aquaRipples.push({ x: x, y: y, age: 0, life: 0.9, r: 20 * k * (0.7 + size * 0.4) });
    for (var i = 0; i < n && aquaDrops.length < 90; i++){
      aquaDrops.push({
        x: x + (Math.random() - 0.5) * 8 * k, y: y,
        vx: (Math.random() - 0.5) * 110 * k, vy: -(70 + Math.random() * 150) * k,
        r: (0.8 + Math.random() * 1.2) * k, age: 0, life: 0.55 + Math.random() * 0.5
      });
    }
  }
  function drawSplash(dt, k, mo, w, h){
    var de = dt * mo, G = 760 * k, i;
    for (i = aquaRipples.length - 1; i >= 0; i--){
      var rp = aquaRipples[i];
      rp.age += dt;
      if (rp.age > rp.life){ aquaRipples.splice(i, 1); continue; }
      var f = rp.age / rp.life, rx = rp.r * (0.25 + 0.75 * f);
      ctx.strokeStyle = 'rgba(215,248,255,' + ((1 - f) * 0.55).toFixed(3) + ')';
      ctx.lineWidth = 1.3 * k;
      ctx.beginPath();
      ctx.ellipse(rp.x, rp.y, rx, rx * 0.22, 0, 0, 6.283);
      ctx.stroke();
    }
    if (!aquaDrops.length) return;
    ctx.fillStyle = 'rgba(225,250,255,0.75)';
    ctx.beginPath();
    for (i = aquaDrops.length - 1; i >= 0; i--){
      var d = aquaDrops[i];
      d.age += dt;
      d.vy += G * de;
      d.x += d.vx * de; d.y += d.vy * de;
      if (d.age > d.life || (d.vy > 0 && d.y > h * 0.085 + 4 * k)){ aquaDrops.splice(i, 1); continue; }
      ctx.moveTo(d.x + d.r, d.y);
      ctx.arc(d.x, d.y, d.r, 0, 6.283);
    }
    ctx.fill();
  }
  // send a fish up out of the water: it keeps its speed under the surface, then falls under gravity.
  // At most one leap every 1.2 s for the whole school (about 18 in 10 s in a loud passage was too busy).
  var lastLeap = -1e9;
  function leap(f, ys, h, k){
    if (A.t - lastLeap < 1.2) return;
    lastLeap = A.t;
    var apex = Math.max(10 * k, h * 0.085 - (18 + Math.random() * 55) * k * (0.7 + f.size * 0.3));
    if (apex > ys - 14 * k) apex = ys - 14 * k;
    f.vy = -Math.sqrt(2 * 760 * k * Math.max(14 * k, ys - apex));
    if (Math.abs(f.vx) < 40 * k) f.vx = f.face * (40 + Math.random() * 50) * k;
    f.air = true; f.up = false; f.airT = 0; f.cool = 9;
  }
  // A fish after inspiration/fish-example.jpg (ROADMAP item 29): a flat icon with a see-through body
  // and a thick rim in the fish's own colour, a forked tail with two fin lines, a shine on the back, a
  // dark pointed head with a ring eye, and its skeleton (a spine and three pairs of ribs) showing
  // through. Drawn in units of L (half the body's length), head toward +x, the tail wagging.
  var FISH_DARK = 'rgba(9,13,22,0.96)';
  function fishColours(f){
    if (f.rim === f.color) return;
    var c = U.hexRGB(f.color), lt = [0, 1, 2].map(function(i){ return Math.round(c[i] + (255 - c[i]) * 0.5); });
    f.rim = f.color;
    f.glass = U.rgba(lt, '0.5');
    f.glassHi = U.rgba(lt, '0.85');
  }
  function paintFish(f, x, L, H, wag, k, ang){
    fishColours(f);
    var w = wag * 0.45;
    ctx.save();
    ctx.translate(x, f.y);
    ctx.scale(f.face * L, L);
    ctx.rotate(ang);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(0.09, 1.7 * k / L);
    ctx.strokeStyle = f.rim;
    // tail: two lobes and a notch, swinging with the wag
    ctx.beginPath();
    ctx.moveTo(-0.5, -0.12);
    ctx.quadraticCurveTo(-0.85, -0.6 + w, -1.15, -0.64 + w);
    ctx.quadraticCurveTo(-1.06, -0.25 + w * 0.6, -0.93, w * 0.3);
    ctx.quadraticCurveTo(-1.06, 0.25 + w * 0.6, -1.15, 0.64 + w);
    ctx.quadraticCurveTo(-0.85, 0.6 + w, -0.5, 0.12);
    ctx.closePath();
    var tg = ctx.createLinearGradient(-1.15, 0, -0.5, 0);
    tg.addColorStop(0, f.glass);
    tg.addColorStop(1, f.glassHi);
    ctx.fillStyle = tg;
    ctx.fill();
    ctx.stroke();
    // body: a tall rounded back, down to the tail root, round the belly to the nose
    ctx.beginPath();
    ctx.moveTo(1, 0.04);
    ctx.bezierCurveTo(0.86, -0.55, 0.22, -0.98, -0.14, -0.86);
    ctx.bezierCurveTo(-0.36, -0.76, -0.45, -0.36, -0.55, -0.12);
    ctx.lineTo(-0.55, 0.12);
    ctx.bezierCurveTo(-0.45, 0.42, -0.34, 0.82, -0.08, 0.82);
    ctx.bezierCurveTo(0.26, 0.84, 0.86, 0.52, 1, 0.04);
    ctx.closePath();
    var bg = ctx.createLinearGradient(0, -0.9, 0, 0.85);
    bg.addColorStop(0, f.glass);
    bg.addColorStop(1, f.glassHi);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.stroke();
    // fin lines on the tail and the shine on the back
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = Math.max(0.05, 1 * k / L);
    ctx.beginPath();
    ctx.moveTo(-0.74, -0.1 + w * 0.4); ctx.lineTo(-0.94, -0.3 + w * 0.6);
    ctx.moveTo(-0.74, 0.1 + w * 0.4); ctx.lineTo(-0.94, 0.3 + w * 0.6);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.beginPath();
    ctx.ellipse(-0.06, -0.6, 0.13, 0.07, -0.35, 0, 6.283);
    ctx.fill();
    // the skeleton: a spine and three pairs of ribs, longest near the head
    ctx.strokeStyle = FISH_DARK;
    ctx.lineWidth = 0.13;
    ctx.beginPath();
    ctx.moveTo(-0.5, 0); ctx.lineTo(0.35, 0);
    var ribs = [[-0.3, 0.2], [-0.08, 0.28], [0.13, 0.34]];
    for (var r = 0; r < 3; r++){ ctx.moveTo(ribs[r][0], -ribs[r][1]); ctx.lineTo(ribs[r][0], ribs[r][1]); }
    ctx.stroke();
    // the head: dark and pointed, with a thin rim so it shows on dark water
    ctx.beginPath();
    ctx.moveTo(0.27, -0.62);
    ctx.quadraticCurveTo(0.76, -0.46, 1.02, 0.03);
    ctx.quadraticCurveTo(0.76, 0.52, 0.27, 0.64);
    ctx.quadraticCurveTo(0.15, 0, 0.27, -0.62);
    ctx.closePath();
    ctx.fillStyle = FISH_DARK;
    ctx.fill();
    ctx.strokeStyle = f.rim;
    ctx.lineWidth = Math.max(0.05, 0.9 * k / L);
    ctx.stroke();
    // the eye: a ring in the fish's colour round a pale middle
    ctx.fillStyle = f.rim;
    ctx.beginPath();
    ctx.arc(0.56, 0.02, 0.21, 0, 6.283);
    ctx.fill();
    ctx.fillStyle = 'rgba(240,255,250,0.95)';
    ctx.beginPath();
    ctx.arc(0.56, 0.02, 0.12, 0, 6.283);
    ctx.fill();
    ctx.restore();
  }
  function drawFish(dt, k){
    var cfg = Cfg.CFG.aqua;
    if (aquaFish.length !== Math.max(3, Math.round(cfg.fish))) seedFish();
    var w = canvas.width, h = canvas.height, mo = Cfg.CFG.look.motion;
    var G = 760 * k, de = dt * mo;
    // 1 while the music is calm (swim together), 0 when it is loud (each to its own)
    var together = cfg.school ? 1 - U.clamp01((A.drive - 0.22) / 0.33) : 0;
    // the school's centre wanders slowly round the tank
    var scx = w * (0.5 + 0.3 * Math.sin(A.t * 0.13 * mo)), scy = h * (0.46 + 0.17 * Math.sin(A.t * 0.19 * mo + 1));
    var heading = Math.cos(A.t * 0.13 * mo) >= 0 ? 1 : -1;
    var scatter = cfg.school && A.kickHit > 0.32 && A.drive > 0.2 ? (240 + 380 * A.kickHit) * k * (0.4 + 0.6 * A.drive) : 0;
    // the seabed is a wall: no fish goes below it
    var wall = Math.min(h * 0.9, h - 34 * k);
    for (var i = 0; i < aquaFish.length; i++){
      var f = aquaFish[i];
      if (f.cool > 0) f.cool -= dt;
      var ys = surfY(f.x, w, h, k, mo);
      if (f.air){
        // out of the water: gravity pulls it back in; under the surface it keeps its speed
        f.airT += dt;
        if (f.y < ys) f.vy += G * de;
        f.x += f.vx * de;
        f.y += f.vy * de;
        ys = surfY(f.x, w, h, k, mo);
        if (!f.up && f.y < ys){ f.up = true; splash(f.x, ys, k, 4, f.size); }
        else if (f.up && f.vy > 0 && f.y >= ys){
          splash(f.x, ys, k, 7, f.size);
          f.air = false; f.vy *= 0.3; f.vx *= 0.5;
        } else if (f.airT > 7){ f.air = false; f.vy = 0; }
        if (f.y < 3 * k){ f.y = 3 * k; if (f.vy < 0) f.vy = 0; }
        if (f.y > wall){ f.y = wall; f.vy = -Math.abs(f.vy) * 0.3; f.air = false; }
      } else {
        // pulled toward its place in the school when calm...
        var ax = (scx + f.ox * w * 0.15 - f.x) * 1.1 * together;
        var ay = (scy + f.oy * h * 0.13 - f.y) * 1.1 * together;
        // ...and toward its own cruising speed when not
        ax += (f.dir * f.sp * k * (1 + A.level * 0.8) - f.vx) * 1.6 * (1 - together * 0.9);
        ay += (Math.sin(A.t * 0.8 + f.ph) * 9 * k - f.vy) * 1.3;
        if (together > 0.05){ ax -= f.vx * 1.4 * together; ay -= f.vy * 0.6 * together; }
        // a kick startles the school: each fish darts its own way, ahead of itself more often than back. (They all
        // used to flee from one point near the middle, so a loud song blew them to the sides and kept them there.)
        if (scatter){
          if (Math.random() < 0.3) f.dir = -f.dir;
          f.vx += f.dir * scatter * (0.4 + Math.random() * 0.6);
          f.vy += (Math.random() - 0.5) * scatter * 1.1;
        }
        // and keeps a little room round itself, so they spread over the whole tank
        for (var o = 0; o < aquaFish.length; o++){
          if (o === i) continue;
          var nx = f.x - aquaFish[o].x, ny = f.y - aquaFish[o].y, room = 95 * k;
          if (nx > w / 2) nx -= w; else if (nx < -w / 2) nx += w;      // the tank goes round: left meets right
          var nd = Math.sqrt(nx * nx + ny * ny);
          if (nd < room && nd > 0.01){ var pu = (1 - nd / room) * 150 * k * (1 - together); ax += nx / nd * pu; ay += ny / nd * pu; }
        }
        f.vx += ax * dt; f.vy += ay * dt;
        f.x += f.vx * dt * mo;
        f.y += f.vy * dt * mo;
        // a hard kick now and then sends a fish near the top leaping out of the water
        if (f.cool <= 0 && A.kickHit > 0.5 && A.drive > 0.3 && f.y < h * 0.5 && Math.random() < 0.02){
          f.vy = Math.min(f.vy, -140 * k);
        }
        var rising = f.cool <= 0 && f.vy < -110 * k;
        if (rising && f.y < ys + h * 0.1) leap(f, ys, h, k);
        else {
          // keep off the surface (unless rising fast) and the seabed
          if (f.y < h * 0.17 && !rising) f.vy += (h * 0.17 - f.y) * 6 * dt;
          if (f.y > h * 0.86) f.vy -= (f.y - h * 0.86) * 6 * dt;
          if (f.y > wall){ f.y = wall; if (f.vy > 0) f.vy = -f.vy * 0.4; }
          if (f.y < ys + 6 * k){ f.y = ys + 6 * k; if (f.vy < 0) f.vy = 0; }
        }
      }
      // past a side edge a fish comes in on the other side
      if (f.x >= w) f.x -= w;
      else if (f.x < 0) f.x += w;
      if (Math.abs(f.vx) > 5 * k) f.face = f.vx > 0 ? 1 : -1;
      else if (together > 0.6) f.face = heading;

      var L = 13 * k * f.size, H = 6.5 * k * f.size;
      var speed = Math.sqrt(f.vx * f.vx + f.vy * f.vy);
      var wag = Math.sin(A.t * (6 + Math.min(10, speed / (14 * k))) + f.ph) * 0.35;
      var ang = f.air ? Math.max(-1.2, Math.min(1.2, Math.atan2(f.vy, Math.max(Math.abs(f.vx), 40 * k))))
                      : Math.max(-0.5, Math.min(0.5, f.vy / (Math.abs(f.vx) + 30 * k)));
      paintFish(f, f.x, L, H, wag, k, ang);
      // while it crosses an edge it shows on both sides, so it does not pop
      var m = L * 1.25;
      if (f.x < m) paintFish(f, f.x + w, L, H, wag, k, ang);
      else if (f.x > w - m) paintFish(f, f.x - w, L, H, wag, k, ang);
    }
    drawSplash(dt, k, mo, w, h);
  }
  function spawnBubble(x, y, v, small){
    var k = Can.dpr();
    if (aquaBubbles.length > 280) return;
    aquaBubbles.push({
      x: x, y: y,
      r: small ? (1 + Math.random() * 2.2) * k * Cfg.CFG.aqua.bubbleSize
               : (2 + Math.random() * 7) * k * Cfg.CFG.aqua.bubbleSize * (0.6 + (v || 0.4)),
      vy: -(small ? 60 + Math.random() * 70 : 16 + Math.random() * 40) * k,
      ph: Math.random() * 6.283, wob: 0.5 + Math.random(),
      age: 0, life: small ? 1.2 + Math.random() * 1.2 : 3 + Math.random() * 5
    });
  }
  function spawnAquaRing(x, y, power){
    if (aquaRings.length > 26) return;
    aquaRings.push({ x: x, y: y, age: 0, life: Cfg.CFG.aqua.ringLife * (0.7 + Math.random() * 0.6), power: power });
  }
  // the five shafts of light, shared by the cached background and the live brightening
  function shafts(c, w, h, alpha){
    for (var ry = 0; ry < 5; ry++){
      var sx = w * (0.1 + ry * 0.2);
      var sg = c.createLinearGradient(sx, 0, sx + w * 0.1, h);
      sg.addColorStop(0, 'rgba(190,245,255,' + alpha.toFixed(3) + ')');
      sg.addColorStop(1, 'rgba(190,245,255,0)');
      c.fillStyle = sg;
      c.beginPath();
      c.moveTo(sx - w * 0.03, 0);
      c.lineTo(sx + w * 0.05, 0);
      c.lineTo(sx + w * 0.16, h);
      c.lineTo(sx + w * 0.02, h);
      c.closePath();
      c.fill();
    }
  }
  function drawAqua(){
    var w = canvas.width, h = canvas.height, k = Can.dpr(), dt = A.dt, cfg = Cfg.CFG.aqua;
    Can.backdrop(1);
    var mo = Cfg.CFG.look.motion;

    // light shafts brighten with the passage (the cached background holds the dim ones)
    if (A.drive > 0.03) shafts(ctx, w, h, A.drive * 0.13 + A.kick * 0.04 * A.drive);

    if (cfg.caustics){
      ctx.globalAlpha = 0.06 + A.level * 0.1;
      ctx.strokeStyle = '#CFF6FF';
      ctx.lineWidth = 2 * k;
      for (var c = 0; c < 6; c++){
        ctx.beginPath();
        for (var x = 0; x <= w; x += 16 * k){
          var y = h * (0.16 + c * 0.13) + Math.sin(x * 0.008 / k + A.t * (0.6 + c * 0.2) * mo) * 10 * k
                  + Math.sin(x * 0.02 / k - A.t * 0.9) * 5 * k * (0.4 + A.mid);
          if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // the water surface: its shape is the bass spectrum, low notes on the left
    if (cfg.surface){
      Aud.bars(surf, { lo: 30, hi: 800, scale: 'lin', blur: 0.6, state: surfState, attack: 45, release: 7 });
      var sy = h * 0.085, n = surf.length, amp = h * 0.075;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      for (var s = 0; s < n; s++){
        var px = s / (n - 1) * w;
        var py = sy + Math.sin(px * 0.01 / k + A.t * 1.3 * mo) * 2.5 * k - surf[s] * amp;
        ctx.lineTo(px, py);
      }
      ctx.lineTo(w, 0);
      ctx.closePath();
      ctx.fillStyle = 'rgba(200,244,255,' + (0.1 + A.drive * 0.1).toFixed(3) + ')';
      ctx.fill();
      ctx.strokeStyle = 'rgba(215,248,255,' + (0.4 + A.level * 0.4).toFixed(3) + ')';
      ctx.lineWidth = 1.6 * k;
      ctx.stroke();
    }

    drawFish(dt, k);

    // idea A: a few bubbles in a calm passage, a stream of them in a loud one
    var want = (0.3 + A.drive * 3.4) * cfg.bubbles * dt * 16;
    while (want > 0){
      if (Math.random() < Math.min(1, want)) spawnBubble(Math.random() * w, h + 6 * k, A.level);
      want -= 1;
    }
    // hi-hat: a quick burst of small bubbles off the seabed
    if (cfg.hatBubbles && A.hatHit > 0.25 && A.drive > 0.06){
      var hb = 2 + Math.round(A.hatHit * 5 * cfg.bubbles), hx = w * (0.08 + Math.random() * 0.84);
      for (var q = 0; q < hb; q++) spawnBubble(hx + (Math.random() - 0.5) * 26 * k, h - Math.random() * 14 * k, 0.3, true);
    }
    var drift = Math.sin(A.t * 0.3) * cfg.drift * (0.4 + A.trebleTilt + 0.4);
    var bub = U.hexRGB(cfg.color);
    for (var b = aquaBubbles.length - 1; b >= 0; b--){
      var bb = aquaBubbles[b];
      bb.age += dt;
      bb.y += bb.vy * dt * cfg.rise * mo * (1 + A.bass * 0.5);
      bb.x += (Math.sin(A.t * bb.wob + bb.ph) * 12 * k + drift * 26 * k) * dt;
      if (bb.age > bb.life || bb.y < h * 0.085){ aquaBubbles.splice(b, 1); continue; }
      var fade = Math.min(1, (bb.life - bb.age) / 0.6);
      ctx.strokeStyle = U.rgba(bub, (0.32 * fade).toFixed(3));
      ctx.lineWidth = 1.2 * k;
      ctx.beginPath();
      ctx.arc(bb.x, bb.y, bb.r, 0, 6.283);
      ctx.stroke();
      ctx.fillStyle = U.rgba(bub, (0.10 * fade).toFixed(3));
      ctx.fill();
      if (bb.r > 2.5 * k){
        ctx.fillStyle = 'rgba(255,255,255,' + (0.35 * fade).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(bb.x - bb.r * 0.32, bb.y - bb.r * 0.32, bb.r * 0.22, 0, 6.283);
        ctx.fill();
      }
    }

    // expanding rings with their own lifespan
    if (cfg.rings > 0 && A.beat && A.beatStrength > 0.2 && Math.random() < cfg.rings * (0.25 + 0.75 * A.drive)){
      spawnAquaRing(w * (0.1 + Math.random() * 0.8), h * (0.2 + Math.random() * 0.65), A.beatStrength);
    }
    var rc = U.hexRGB(cfg.ringColor);
    for (var r2 = aquaRings.length - 1; r2 >= 0; r2--){
      var rg = aquaRings[r2];
      rg.age += dt;
      if (rg.age > rg.life){ aquaRings.splice(r2, 1); continue; }
      var f = rg.age / rg.life;
      var rad = f * Math.min(w, h) * 0.42 * (0.5 + rg.power);
      ctx.strokeStyle = U.rgba(rc, ((1 - f) * 0.5).toFixed(3));
      ctx.lineWidth = (2.4 * (1 - f) + 0.4) * k;
      ctx.beginPath();
      ctx.arc(rg.x, rg.y, rad, 0, 6.283);
      ctx.stroke();
      if (f < 0.6){
        ctx.strokeStyle = U.rgba(rc, ((0.6 - f) * 0.4).toFixed(3));
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rad * 0.62, 0, 6.283);
        ctx.stroke();
      }
    }
  }

  function paintBG(c, w, h, k){
    shafts(c, w, h, 0.10);                  // light shafts from the surface
    c.fillStyle = 'rgba(0,25,40,0.45)';     // seabed
    c.beginPath();
    c.moveTo(0, h);
    c.quadraticCurveTo(w * 0.3, h - 26 * k, w * 0.6, h - 12 * k);
    c.quadraticCurveTo(w * 0.85, h - 4 * k, w, h - 20 * k);
    c.lineTo(w, h);
    c.closePath();
    c.fill();
    for (var sw = 0; sw < 16; sw++){        // seaweed silhouettes
      var wx = (sw * 173) % w;
      c.strokeStyle = 'rgba(20,90,80,0.35)';
      c.lineWidth = (1.5 + (sw % 3)) * k;
      c.beginPath();
      c.moveTo(wx, h);
      c.quadraticCurveTo(wx + 14 * k, h - 40 * k, wx + ((sw % 2) ? 10 : -10) * k, h - (50 + (sw % 5) * 22) * k);
      c.stroke();
    }
  }

  // Touch: a ring, a puff of bubbles, and the fish dart away from your finger
  function onTap(x, y){
    var k = Can.dpr();
    App.taps.spawnRing(x, y, '#CFF6FF');
    spawnAquaRing(x, y, 0.9);
    for (var b = 0; b < 18; b++) spawnBubble(x + (Math.random() - 0.5) * 40 * k, y + (Math.random() - 0.5) * 20 * k, 0.9);
    for (var i = 0; i < aquaFish.length; i++){
      var f = aquaFish[i], dx = f.x - x, dy = f.y - y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      if (d < 220 * k){ f.vx += dx / d * 330 * k; f.vy += dy / d * 200 * k; f.dir = dx >= 0 ? 1 : -1; }
    }
  }

  function reset(){ aquaBubbles = []; aquaRings = []; aquaDrops = []; aquaRipples = []; }
  Can.addResizeHook(function(){ aquaFish = []; aquaDrops = []; aquaRipples = []; });

  // probe: read by checks in the browser, never by the app
  App.modes.register('aqua', { probe: function(){ return { fish: aquaFish }; }, draw: drawAqua, paintBG: paintBG, onTap: onTap, reset: reset, fx: 0.5 });

  App.cfg.registerDefaults('aqua', {
    bubbles: 1, bubbleSize: 1, hatBubbles: true, rings: 1, ringLife: 2.4, drift: 1, caustics: true,
    surface: true, fish: 11, school: true,
    rise: 1, color: '#8FE8E3', ringColor: '#CFF6FF', bg1: '#0B4056', bg2: '#01131E'
  });
  App.cfg.registerSchema({ id: 'aqua', label: 'Aquatic', fields: [
    ['bubbles', 'Bubble amount', 'range', 0.2, 3, 0.05],
    ['bubbleSize', 'Bubble size', 'range', 0.3, 3, 0.05],
    ['hatBubbles', 'Hi-hat bubble bursts', 'bool'],
    ['rise', 'Rise speed', 'range', 0.3, 3, 0.05],
    ['surface', 'Water surface follows the bass', 'bool'],
    ['fish', 'Fish', 'range', 3, 24, 1],
    ['school', 'Fish school when calm, scatter on a kick', 'bool'],
    ['rings', 'Ring amount', 'range', 0, 3, 0.05],
    ['ringLife', 'Ring lifespan (seconds)', 'range', 0.5, 8, 0.1],
    ['drift', 'Current strength', 'range', 0, 3, 0.05],
    ['caustics', 'Light ripples', 'bool'],
    ['color', 'Bubble colour', 'color'],
    ['ringColor', 'Ring colour', 'color'],
    ['bg1', 'Water top', 'color'],
    ['bg2', 'Deep', 'color']
  ]});
})();
