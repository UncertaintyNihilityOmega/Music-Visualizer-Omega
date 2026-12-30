/* =========================================================================
   TRANSPORT: play/pause/seek/volume controls and <audio> event wiring
   ========================================================================= */
(function(){
  'use strict';
  var S = App.state, U = App.util, Aud = App.audio, P = App.player;
  var audio = S.audio;

  // A web address that fails to load is tried once more on the plain player
  // (see state.js): a server that does not allow its sound to be read makes
  // the first try fail. It then plays, and the picture shows the idle preview.
  audio.addEventListener('error', function(){
    var track = S.playlist[S.currentIndex];
    if (S.usingPlain || !track || track.isLocal || track.retried) return;
    track.retried = true;
    track.noRead = true;
    P.start(track);
  });
  S.plainAudio.addEventListener('error', function(){
    if (!S.usingPlain) return;
    S.corsNoteEl.textContent = 'That address could not be played. It must be a direct link to an audio file.';
  });

  // both players drive the same buttons; only the one in use is listened to
  [audio, S.plainAudio].forEach(function(el){
    function mine(){ return el === S.player(); }
    el.addEventListener('ended', function(){
      if (!mine()) return;
      // a looping song never gets here (el.loop, see playlist.js); this is the net under it
      if (el.loop || S.repeatMode === 'one'){
        try { el.currentTime = 0; } catch (e) {}
        P.wakeEngine();
        P.safePlay(el);
        return;
      }
      P.goNext(true);
    });
    el.addEventListener('play', function(){ if (mine()){ S.playBtn.classList.add('playing'); S.playBtn.setAttribute('aria-label', 'Pause'); } });
    el.addEventListener('pause', function(){ if (mine()){ S.playBtn.classList.remove('playing'); S.playBtn.setAttribute('aria-label', 'Play'); } });
    el.addEventListener('timeupdate', function(){
      if (!mine()) return;
      if (!S.isSeeking) S.seekBar.value = el.duration ? (el.currentTime / el.duration * 100) : 0;
      S.curTimeEl.textContent = U.formatTime(el.currentTime);
      S.durTimeEl.textContent = U.formatTime(el.duration);
    });
  });

  S.playBtn.addEventListener('click', function(){
    if (S.currentIndex === -1){
      if (S.playlist.length) P.playIndex(0);
      return;
    }
    Aud.ensureAudioGraph();
    P.wakeEngine();
    S.playOwed = false;          // the user's own tap decides now
    var el = S.player();
    if (el.paused) P.safePlay(el); else el.pause();
  });
  document.getElementById('nextBtn').addEventListener('click', function(){ P.goNext(false); });
  document.getElementById('prevBtn').addEventListener('click', P.goPrev);

  S.shuffleBtn.addEventListener('click', function(){
    S.shuffleEnabled = !S.shuffleEnabled;
    S.shuffleBtn.classList.toggle('active', S.shuffleEnabled);
    S.shuffleBtn.setAttribute('aria-pressed', S.shuffleEnabled ? 'true' : 'false');
    P.rebuildOrder();
  });
  var repeatModes = ['none', 'all', 'one'];
  function setRepeat(mode){
    S.repeatMode = mode;
    S.repeatBtn.classList.toggle('active', mode !== 'none');
    S.repeatBtn.classList.toggle('one', mode === 'one');   // the icon gains a small "1"
    P.applyLoop();
    var words = mode === 'none' ? 'Repeat off' : (mode === 'all' ? 'Repeat all' : 'Repeat one');
    S.repeatBtn.title = words;
    S.repeatBtn.setAttribute('aria-label', words);
  }
  S.repeatBtn.addEventListener('click', function(){
    setRepeat(repeatModes[(repeatModes.indexOf(S.repeatMode) + 1) % repeatModes.length]);
    try { localStorage.setItem('viz.repeat', S.repeatMode); } catch (e) {}
  });
  // as it was left last time
  try { if (repeatModes.indexOf(localStorage.getItem('viz.repeat')) > 0) setRepeat(localStorage.getItem('viz.repeat')); } catch (e) {}

  S.seekBar.addEventListener('input', function(){ S.isSeeking = true; });
  S.seekBar.addEventListener('change', function(){
    var el = S.player();
    if (el.duration) el.currentTime = (S.seekBar.value / 100) * el.duration;
    S.isSeeking = false;
  });
  // volume goes through the engine (a gain after the analyser), not audio.volume
  S.volumeEl.addEventListener('input', function(){ Aud.setVolume(S.volumeEl.value / 100); });

  /* ---------- Remember volume between sessions ---------- */
  try {
    var savedVol = localStorage.getItem('viz.volume');
    if (savedVol !== null) S.volumeEl.value = savedVol;
  } catch (e) {}
  Aud.setVolume(S.volumeEl.value / 100);
  S.volumeEl.addEventListener('change', function(){
    try { localStorage.setItem('viz.volume', S.volumeEl.value); } catch (e) {}
  });
})();
