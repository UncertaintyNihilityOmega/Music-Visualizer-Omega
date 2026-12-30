/* =========================================================================
   BARS: the controls that lie on the picture (ROADMAP items 33 to 35)
   Top left the song's name; top right one row of buttons with the volume
   and song-position bars hanging under it; along the bottom the modes.

     - all of them fade out after 3.5 s without a touch, a mouse move or a
       key, in the window as well as in fullscreen (class "ui-idle")
     - the ">" button slides them off (right side to the right, modes bar
       off the bottom; class "bars-off") and stays, alone, in the corner.
       It is remembered for the next visit
     - in a game (and in Solarium) the picture itself is what is touched, so
       a touch on it never brings the bars up over it: it puts them away, and
       ">" brings them back. Piano's keys do the same (a mode's ownsPoint)
     - "Keep the song's name on the picture" (Performance & feel) leaves
       the name there when the rest fades
     - Android shows its own "how to leave full screen" message over the
       bottom of the picture and a page cannot stop it (FACTS.md
       "Phones"), so the modes bar stands above it until it has gone
   ========================================================================= */
(function(){
  'use strict';
  var B = App.bars = {};
  var card = document.getElementById('vizCard');
  // the card's height, for the strip of picture kept above the settings on a phone (.peek in styles.css)
  App.canvas.addResizeHook(function(){ card.style.setProperty('--cardH', card.offsetHeight + 'px'); });
  var btn = document.getElementById('barsBtn');
  var wrap = document.getElementById('modesWrap');
  var IDLE_MS = 3500, HINT_MS = 6000;
  var idleTimer = 0, hintTimer = 0;

  /* ---------- fading out ---------- */
  function playing(){ return App.modes.isPlay(App.modes.current); }
  function sleep(){
    clearTimeout(idleTimer);
    card.classList.add('ui-idle');
    if (playing()) setOff(true, false);
  }
  function wake(){
    card.classList.remove('ui-idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(sleep, IDLE_MS);
  }
  B.wake = wake;
  ['pointerdown', 'pointermove', 'focusin'].forEach(function(ev){
    card.addEventListener(ev, function(e){
      if (e.target === App.canvas.canvas){
        var mode = App.modes.registry[App.modes.current], own = playing();
        if (!own && mode && mode.ownsPoint){ var pt = App.taps.canvasPoint(e); own = mode.ownsPoint(pt.x, pt.y); }
        if (own){ if (ev === 'pointerdown') sleep(); return; }
      }
      wake();
    }, { passive: true });
  });
  // a game is steered with keys: they must not keep the buttons on top of it
  document.addEventListener('keydown', function(e){
    if (playing() && e.key !== 'Tab') return;
    wake();
  });

  /* ---------- the ">" button ---------- */
  function setOff(off, save){
    card.classList.toggle('bars-off', off);
    var words = off ? 'Show the buttons' : 'Hide the buttons';
    btn.setAttribute('aria-expanded', off ? 'false' : 'true');
    btn.setAttribute('aria-label', words);
    btn.title = words;
    if (save) try { localStorage.setItem('viz.barsOff', off ? '1' : '0'); } catch (e) {}
  }
  btn.addEventListener('click', function(){ setOff(!card.classList.contains('bars-off'), !playing()); wake(); });
  function restore(){ var off = false; try { off = localStorage.getItem('viz.barsOff') === '1'; } catch (e) {} setOff(off, false); }

  /* ---------- the modes bar slides sideways when it is longer than the picture ---------- */
  wrap.addEventListener('wheel', function(e){
    if (wrap.scrollWidth <= wrap.clientWidth + 1 || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    e.preventDefault();
    wrap.scrollLeft += e.deltaY;
    wake();
  }, { passive: false });
  // brings the current mode's button into the visible part (never moves the page)
  B.showCurrent = function(){
    var on = wrap.querySelector('.mode-btn.active');
    if (!on || wrap.scrollWidth <= wrap.clientWidth + 1) return;
    var a = on.getBoundingClientRect(), b = wrap.getBoundingClientRect();
    if (a.left < b.left + 30 || a.right > b.right - 30) wrap.scrollLeft += (a.left + a.right) / 2 - (b.left + b.right) / 2;
  };

  // a new mode (mode-registry.js): out of a game the bars come back as the user left them
  var wasPlaying = false;
  B.onMode = function(){
    if (wasPlaying && !playing()) restore();
    wasPlaying = playing();
    wake();
    B.showCurrent();
  };

  /* ---------- the song's name ---------- */
  var tag = document.getElementById('nowPlaying');
  new MutationObserver(wake).observe(tag, { childList: true, characterData: true, subtree: true });   // a new song shows its name
  function applyLook(){
    card.classList.toggle('keep-name', !!App.cfg.CFG.look.keepName);
    document.documentElement.classList.toggle('no-desc', !App.cfg.CFG.look.texts);   // "Show descriptions" (item 37)
  }
  App.cfg.onGroupChange('look', applyLook);

  /* ---------- entering and leaving fullscreen (main.js calls this) ---------- */
  B.onFull = function(full){
    clearTimeout(hintTimer);
    var android = /Android/.test(navigator.userAgent || '');
    card.classList.toggle('hint-gap', full && android && !card.classList.contains('viz-fill'));
    if (full && android) hintTimer = setTimeout(function(){ card.classList.remove('hint-gap'); }, HINT_MS);
    wake();
    setTimeout(B.showCurrent, 450);
  };
  B.init = function(){ restore(); applyLook(); wake(); B.showCurrent(); };
})();
