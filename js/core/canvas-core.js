/* =========================================================================
   CANVAS CORE
   Resize handling, the cached-background system (one drawImage per frame
   instead of repainting a gradient + decorations every frame), and the
   generic emoji-sprite cache shared by every mode AND both games (towers,
   the trash-can icon, evolution icons all stamp emoji the same way Emoji
   mode does).

   Resize needs to reset per-mode/per-game transient state (rain drop
   positions, ice motes, the TD path, the RPG player's clamp, etc) but has
   no business knowing what those are — each mode/game registers its own
   resize hook instead of this file reaching into their state directly.
   ========================================================================= */
(function(){
  'use strict';
  var Can = App.canvas;
  var canvas = App.state.canvas, ctx = App.state.ctx;
  Can.canvas = canvas;
  Can.ctx = ctx;

  var resizeHooks = [];
  Can.addResizeHook = function(fn){ resizeHooks.push(fn); };

  var bgVersion = 0;
  Can.invalidateBG = function(){ bgVersion++; };

  function dpr(){ return Math.min(App.cfg.CFG.look.dprCap, window.devicePixelRatio || 1); }
  Can.dpr = dpr;

  function resizeCanvas(){
    var ratio = dpr();
    canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    bgVersion++;
    for (var i = 0; i < resizeHooks.length; i++) resizeHooks[i]();
  }
  Can.resizeCanvas = resizeCanvas;

  /* ---------- Drawings kept to be copied, and losing them (ROADMAP item 40) ----------
     Backgrounds, emoji, glyphs, dials, blocks: drawn once, kept in a canvas
     of their own, then copied every frame. The browser keeps such canvases
     in the graphics card's memory. When the card's driver restarts, sleeps
     or runs short of memory the browser empties ALL of them ("contextlost")
     and hands them back blank. Kept "forever", they stayed blank: a black or
     smeared picture, no emoji, no clock colours, until the app was started
     again (the user, 2026-12-28, in the desktop app).
       Can.surface(w, h)   makes every such canvas; it reports its own loss
       Can.onLost(fn)      fn forgets a file's kept drawings, so the next
                           frame draws them afresh
     They are also forgotten when the page is seen again after being hidden
     (a computer waking up), for a browser that does not report the loss. */
  var lostHooks = [], dropAgain = 0;
  Can.onLost = function(fn){ lostHooks.push(fn); };
  function dropKept(){
    bgVersion++;
    for (var i = 0; i < lostHooks.length; i++) lostHooks[i]();
  }
  Can.dropKept = dropKept;
  function lost(){
    dropKept();
    clearTimeout(dropAgain);
    dropAgain = setTimeout(dropKept, 1500);     // what was drawn while the card was still coming back is drawn again
  }
  function watch(cv){
    cv.addEventListener('contextlost', lost);
    cv.addEventListener('contextrestored', lost);
    return cv;
  }
  watch(canvas);
  Can.surface = function(w, h){
    var cv = document.createElement('canvas');
    if (w) cv.width = w;
    if (h) cv.height = h;
    return watch(cv);
  };
  document.addEventListener('visibilitychange', function(){ if (!document.hidden) dropKept(); });

  /* ---------- Cached backgrounds (one drawImage per frame) ---------- */
  var bgCanvas = null, bgKey = '';
  function getBG(){
    var key = App.modes.current + '|' + canvas.width + 'x' + canvas.height + '|' + bgVersion;
    if (bgCanvas && bgKey === key) return bgCanvas;
    bgCanvas = Can.surface();
    bgCanvas.width = canvas.width;
    bgCanvas.height = canvas.height;
    paintBG(bgCanvas.getContext('2d'), canvas.width, canvas.height);
    bgKey = key;
    return bgCanvas;
  }
  function paintBG(c, w, h){
    var CFG = App.cfg.CFG;
    var cfg = CFG[App.modes.current] || CFG.basic;
    var mode = App.modes.registry[App.modes.current];
    // a mode may supply its own background colours (Basic follows the theme)
    var over = mode && mode.bgColors ? mode.bgColors() : null;
    var g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, (over && over.bg1) || cfg.bg1 || '#ffffff');
    g.addColorStop(1, (over && over.bg2) || cfg.bg2 || '#eeeeee');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    // each mode paints its own decorative backdrop on top of the base gradient
    if (mode && mode.paintBG) mode.paintBG(c, w, h, dpr());
  }
  function backdrop(trail){
    var bg = getBG();
    ctx.globalAlpha = trail;
    ctx.drawImage(bg, 0, 0);
    ctx.globalAlpha = 1;
  }
  Can.backdrop = backdrop;

  /* ---------- Emoji sprites ----------
     Glyphs are pre-rendered into sprite canvases and blitted with drawImage.
     fillText inherits whatever fillStyle the previous mode left behind,
     which is what made emoji translucent in the original single-canvas
     version; drawImage cannot inherit anything. Kept by glyph until the
     graphics card loses them (onLost above). */
  var emojiSprites = {};
  var EMOJI_SPRITE_PX = 128;
  function getEmojiSprite(glyph){
    if (emojiSprites[glyph]) return emojiSprites[glyph];
    var pad = Math.round(EMOJI_SPRITE_PX * 0.28);
    var size = EMOJI_SPRITE_PX + pad * 2;
    var cv = Can.surface(size, size);
    var c = cv.getContext('2d');
    c.font = EMOJI_SPRITE_PX + 'px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.globalAlpha = 1;
    c.fillStyle = '#000000';
    c.fillText(glyph, size / 2, size / 2);
    emojiSprites[glyph] = cv;
    return cv;
  }
  function stampEmoji(sprite, x, y, rot, size, alpha){
    var d = size * 1.56;
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.translate(x, y);
    if (rot) ctx.rotate(rot);
    ctx.drawImage(sprite, -d / 2, -d / 2, d, d);
    ctx.restore();
  }
  Can.getEmojiSprite = getEmojiSprite;
  Can.stampEmoji = stampEmoji;

  /* ---------- Glyph sprites ----------
     A text character (1, 0, a heart, a star) pre-drawn once per colour;
     emoji in the same call keep their own colours. Used wherever a theme
     builds things out of characters: Basic's bars, String's beads. */
  var glyphCache = {};
  Can.glyphSprite = function(ch, color){
    var key = ch + '|' + color;
    if (glyphCache[key]) return glyphCache[key];
    var px = 48, cv = Can.surface(px, px);
    var c = cv.getContext('2d');
    c.font = 'bold ' + Math.round(px * 0.86) + 'px "Cascadia Mono","Consolas","Segoe UI Symbol","Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",monospace';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(ch, px / 2, px / 2 + px * 0.04);
    glyphCache[key] = cv;
    return cv;
  };

  Can.onLost(function(){ emojiSprites = {}; glyphCache = {}; });

  App.cfg.registerDefaults('look', { dprCap: 1.5, fps: 60, motion: 1, glow: 0.5, fx: 1, fsTurn: true, keepAwake: true, idle: 'Ghost song', keepName: false, seekMap: false, flash: true, texts: true });
  App.cfg.registerSchema({ id: 'look', label: 'Performance & feel', fields: [
    ['idle', 'Idle animation (while nothing plays)', 'select', App.idle.names],
    ['dprCap', 'Render resolution', 'range', 1, 2, 0.25],
    ['fps', 'Frame rate cap', 'select', [30, 45, 60]],
    ['motion', 'Motion speed', 'range', 0.2, 2, 0.05],
    ['glow', 'Glow amount', 'range', 0, 1, 0.05],
    ['fx', 'Picture punch (zoom, shake and flash on hits; 0 = off)', 'range', 0, 2, 0.05],
    ['fsTurn', 'Fullscreen on a phone turns the picture sideways', 'bool'],
    ['keepAwake', 'Keep the screen on while music plays', 'bool'],
    ['keepName', 'Keep the song\'s name on the picture', 'bool'],
    ['seekMap', 'Show the song\'s loud parts on the position bar', 'bool'],
    ['flash', 'White flashes over the picture', 'bool'],
    ['texts', 'Show descriptions (the small explaining texts)', 'bool']
  ]}, 1);
  App.cfg.onGroupChange('look', function(key){
    if (key === 'dprCap' || key === null) resizeCanvas();
  });
})();
