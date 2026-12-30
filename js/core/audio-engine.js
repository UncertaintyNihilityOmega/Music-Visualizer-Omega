/* =========================================================================
   AUDIO ENGINE (browser side)
   Owns the Web Audio graph and the two sound sources (a music file or the
   microphone), pulls one frame of spectrum data per animation frame, and
   hands it to the pure analyser in analysis.js. Modes and games read the
   results from App.audio.A and never touch Web Audio themselves.

   Graph:
     <audio> --> direct --------> song --> volume --> speakers
     <audio> --> delay --> late --> song               (see "Late sound")
     piano voices (piano-voice.js) -----> volume     (see "Song off")
     <audio> --> analyser (2048)        } unless the microphone is on,
     <audio> --> pitchAnalyser (16384)  } then the mic feeds both instead
   The analysers are taps only: nothing the microphone hears is ever sent
   to the speakers, so mic mode cannot feed back.

   freqData/timeData/analyser/audioCtx/pitchData/sampleRate are REASSIGNED
   once ensureAudioGraph() runs, so readers must use App.audio.xxx at the
   point of use rather than caching a local alias at load time.
   ========================================================================= */
(function(){
  'use strict';
  var Aud = App.audio;
  var S = App.state;
  var An = App.analysis.createAnalyzer();

  var FFT_BINS = 1024;
  Aud.freqData = new Uint8Array(FFT_BINS);
  Aud.timeData = new Uint8Array(FFT_BINS);
  Aud.sampleRate = 44100;
  Aud.analyser = null;
  Aud.audioCtx = null;
  Aud.pitchAnalyser = null;
  Aud.pitchData = null;
  Aud.source = 'file';          // 'file' | 'mic'
  Aud.micStream = null;
  Aud.wantPitch = 0;            // a mode sets this to 2 each frame it needs the fine spectrum

  Aud.SOURCES = ['sub', 'bass', 'lowmid', 'mid', 'treble', 'air', 'level', 'flux', 'intensity', 'kick', 'snare', 'hat', 'energy'];
  // Plain names for the "follows" lists in Settings (a setting of type 'source', ROADMAP item 7): any mode
  // property can be pointed at any of these with ['key', 'Label', 'source'] and read with Aud.sourceValue.
  Aud.SOURCE_NAMES = {
    sub: 'deepest bass', bass: 'bass', lowmid: 'low middle', mid: 'middle (voices)', treble: 'treble',
    air: 'air (cymbal shimmer)', level: 'loudness', flux: 'change (new sounds)', intensity: 'intensity',
    kick: 'kick drum', snare: 'snare drum', hat: 'hi-hat', energy: 'energy (the big parts)'
  };
  Aud.A = An.A;
  var A = An.A;
  var MIN_DB = -90, MAX_DB = -12;   // engine/songtest.js feeds the analyser the same range
  An.setData(Aud.freqData, Aud.sampleRate, MIN_DB, MAX_DB);

  function cfg(){ return App.cfg.CFG.audio; }
  Aud.binOf = An.binOf;
  Aud.bandAvg = An.bandAvg;
  Aud.shape = function(v, hz){ return An.shape(v, cfg(), hz); };
  Aud.specAt = function(f){ return An.specAt(f, cfg()); };
  Aud.bars = function(out, o){ return An.bars(out, o, cfg()); };
  Aud.sourceValue = function(name){
    switch (name){
      case 'sub': return A.sub;
      case 'bass': return A.bass;
      case 'lowmid': return A.lowMid;
      case 'mid': return A.mid;
      case 'treble': return A.high;
      case 'air': return A.air;
      case 'flux': return A.flux;
      case 'intensity': return A.intensity;
      case 'kick': return A.kick;
      case 'snare': return A.snare;
      case 'hat': return A.hat;
      case 'energy': return A.energy;
      default: return A.level;
    }
  };

  var mediaNode = null, micNode = null, volumeNode = null;
  var delayNode = null, directGain = null, lateGain = null, songGain = null;
  Aud.volume = 0.8;
  Aud.muted = false;
  function applyVolume(){
    var v = Aud.muted ? 0 : Aud.volume;
    if (volumeNode) volumeNode.gain.value = v * v;   // squared: equal slider steps sound like equal steps
    else S.audio.volume = v;                         // before the first play there is no graph yet
    if (touchVolume) touchVolume.gain.value = v * v;
    S.plainAudio.volume = v * v;                     // the plain player has no gain node: set it directly
  }
  Aud.setVolume = function(v){ Aud.volume = Math.max(0, Math.min(1, v)); applyVolume(); };
  Aud.setMuted = function(m){ Aud.muted = !!m; applyVolume(); };

  // iPhone and iPad (Safari's Audio Session API; other browsers do not have
  // it): tell the phone this is music. Without it, sound that passes through
  // the analysis is treated like a game's sound effects and the ring/silent
  // switch mutes it. The microphone needs the two-way kind.
  function sessionType(type){
    try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) {}
  }

  function ensureAudioGraph(){
    if (Aud.audioCtx) return;
    sessionType('playback');
    Aud.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    Aud.analyser = Aud.audioCtx.createAnalyser();
    Aud.analyser.fftSize = FFT_BINS * 2;
    Aud.analyser.smoothingTimeConstant = cfg().smoothing;
    // The browser's default range tops out at -30 dB, and a loud modern song
    // puts its bass well above that, so every bass bin read "maximum" all
    // the time (measured on the test songs: pinned for 56-93% of a loud
    // passage). -12 dB is just above what a full-scale tone reads here.
    Aud.analyser.minDecibels = MIN_DB;
    Aud.analyser.maxDecibels = MAX_DB;
    Aud.pitchAnalyser = Aud.audioCtx.createAnalyser();
    Aud.pitchAnalyser.fftSize = 16384;          // 2.7 Hz per bin instead of 21.5
    Aud.pitchAnalyser.smoothingTimeConstant = 0.35;
    Aud.pitchAnalyser.minDecibels = MIN_DB;
    Aud.pitchAnalyser.maxDecibels = MAX_DB;
    mediaNode = Aud.audioCtx.createMediaElementSource(S.audio);
    // Volume is a gain AFTER the analyser tap, and the <audio> element itself
    // stays at full volume: turning the music down (or muting it) must not
    // shrink the visuals.
    volumeNode = Aud.audioCtx.createGain();
    S.audio.volume = 1;
    S.audio.muted = false;
    applyVolume();
    // two ways to the speakers: straight, or through a delay (see "Late sound" below)
    directGain = Aud.audioCtx.createGain();
    lateGain = Aud.audioCtx.createGain();
    delayNode = Aud.audioCtx.createDelay(4);
    delayNode.delayTime.value = Aud.late || 2.3;
    directGain.gain.value = Aud.late > 0 ? 0 : 1;
    lateGain.gain.value = Aud.late > 0 ? 1 : 0;     // the delay starts empty, so the first notes fall in silence
    songGain = Aud.audioCtx.createGain();
    songGain.gain.value = Aud.songOff ? 0 : 1;
    mediaNode.connect(directGain);
    directGain.connect(songGain);
    mediaNode.connect(delayNode);
    delayNode.connect(lateGain);
    lateGain.connect(songGain);
    songGain.connect(volumeNode);
    volumeNode.connect(Aud.audioCtx.destination);
    mediaNode.connect(Aud.analyser);
    mediaNode.connect(Aud.pitchAnalyser);
    Aud.pitchData = new Uint8Array(Aud.pitchAnalyser.frequencyBinCount);
    Aud.sampleRate = Aud.audioCtx.sampleRate || 44100;
    Aud.freqData = new Uint8Array(Aud.analyser.frequencyBinCount);
    Aud.timeData = new Uint8Array(Aud.analyser.frequencyBinCount);
    An.setData(Aud.freqData, Aud.sampleRate, MIN_DB, MAX_DB);
  }
  Aud.ensureAudioGraph = ensureAudioGraph;

  /* ---------- Late sound ----------
     Piano mode shows a note falling onto the keys before it is heard, like
     a piano tutorial video. A live analysis cannot see the future, so the
     future is made instead: the analysis hears the song at once and the
     speakers get it Aud.late seconds later. A note found now has that long
     to fall. Nothing else uses it; every other mode has Aud.late = 0 and
     the sound goes straight through.

       - a mode asks every frame with Aud.askLate(seconds); when it stops
         asking (another mode is on screen), the sound goes straight again
       - switching it on leaves a gap of silence that long (the first notes
         fall in it); switching it off skips that long ahead
       - pause: the sound engine is stopped, which holds the delayed sound
         exactly where it is (Aud.frozen); play starts it again
       - a jump in the song or a new song by hand: the delayed sound is
         muted until the new place arrives, and Aud.lateEpoch goes up so the
         mode can drop the notes that will now never land
       - the microphone cannot be late: the room is heard as it happens */
  Aud.late = 0;            // seconds the speakers are behind the analysis right now
  Aud.lateEpoch = 0;       // goes up whenever notes already found will never be heard
  Aud.frozen = false;      // true while paused with late sound held in the delay
  var lateWant = 0, lateTTL = 0, naturalEnd = false;
  Aud.askLate = function(sec){ lateWant = sec; lateTTL = 3; };
  // mutes the late path until what is in the delay now has run out
  function flushLate(){
    Aud.lateEpoch++;
    if (!lateGain || !(Aud.late > 0)) return;
    var t = Aud.audioCtx.currentTime, g = lateGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(0, t, 0.01);
    g.setValueAtTime(0, t + Aud.late - 0.02);
    g.linearRampToValueAtTime(1, t + Aud.late + 0.02);
  }
  function unfreeze(){
    if (!Aud.frozen) return;
    Aud.frozen = false;
    if (Aud.audioCtx && Aud.audioCtx.state !== 'running' && Aud.audioCtx.state !== 'closed'){
      var p = Aud.audioCtx.resume();
      if (p && p.catch) p.catch(function(){});
    }
  }
  Aud.unfreeze = unfreeze;
  function applyLate(sec){
    sec = Aud.source === 'mic' ? 0 : Math.max(0, Math.min(3.8, sec || 0));
    if (Math.abs(sec - Aud.late) < 0.01) return;
    Aud.late = sec;
    if (!Aud.audioCtx) return;                      // no graph yet: ensureAudioGraph starts in the right state
    var t = Aud.audioCtx.currentTime;
    if (sec > 0){
      delayNode.delayTime.setValueAtTime(sec, t);
      directGain.gain.cancelScheduledValues(t);
      directGain.gain.setTargetAtTime(0, t, 0.012);
      flushLate();
    } else {
      Aud.lateEpoch++;
      unfreeze();
      lateGain.gain.cancelScheduledValues(t);
      lateGain.gain.setTargetAtTime(0, t, 0.012);
      directGain.gain.cancelScheduledValues(t);
      directGain.gain.setTargetAtTime(1, t, 0.012);
    }
  }
  S.audio.addEventListener('pause', function(){
    if (!(Aud.late > 0) || !Aud.audioCtx || Aud.source === 'mic' || S.audio.ended) return;   // at a song's own end the tail plays out
    Aud.frozen = true;
    if (Aud.audioCtx.state === 'running') Aud.audioCtx.suspend();
  });
  S.audio.addEventListener('play', unfreeze);
  S.audio.addEventListener('seeking', function(){ if (!S.audio.loop || S.audio.currentTime > 0.5) flushLate(); });
  S.audio.addEventListener('ended', function(){ naturalEnd = true; });
  S.audio.addEventListener('loadstart', function(){
    if (naturalEnd){ naturalEnd = false; return; }  // the next song follows on its own: the old one's tail plays out under it
    unfreeze();
    flushLate();
  });
  S.audio.addEventListener('emptied', unfreeze);

  /* ---------- Song off ----------
     Piano mode can play piano notes instead of the song (piano-voice.js):
     the analysis still hears the song, the speakers do not. Like late
     sound, a mode asks every frame with Aud.askSongOff(); when it stops
     asking (another mode is on screen) the song is heard again, and
     Aud.onSongBack runs so piano notes still on their way are stopped.
     While the page is hidden no frames are drawn, so nothing would play:
     the song comes back at once then. The piano voices go to the volume
     node, after the analysers, so they never reach the analysis. */
  Aud.songOff = false;
  Aud.onSongBack = null;
  var songOffTTL = 0;
  Aud.askSongOff = function(){ if (!document.hidden) songOffTTL = 3; };
  function applySongOff(on){
    on = !!on;
    if (on === Aud.songOff) return;
    Aud.songOff = on;
    if (songGain){
      var t = Aud.audioCtx.currentTime;
      songGain.gain.cancelScheduledValues(t);
      songGain.gain.setTargetAtTime(on ? 0 : 1, t, 0.02);
    }
    if (!on && Aud.onSongBack) Aud.onSongBack();
  }
  document.addEventListener('visibilitychange', function(){
    if (document.hidden){ songOffTTL = 0; applySongOff(false); }
  });
  // where the piano voices join the sound: after the analysers, before the volume
  Aud.speakers = function(){ ensureAudioGraph(); return volumeNode; };
  // where touched piano keys go: an engine of its own that a paused song does not stop (piano-voice.js). It
  // follows the volume, and is never analysed.
  var touchCtx = null, touchVolume = null;
  Aud.touchSpeakers = function(){
    if (!touchCtx){
      touchCtx = new (window.AudioContext || window.webkitAudioContext)();
      touchVolume = touchCtx.createGain();
      touchVolume.connect(touchCtx.destination);
      applyVolume();
    }
    if (touchCtx.state !== 'running' && touchCtx.state !== 'closed'){ var p = touchCtx.resume(); if (p && p.catch) p.catch(function(){}); }
    return touchVolume;
  };

  /* ---------- Microphone ---------- */
  Aud.micSupported = function(){
    return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  };
  // A microphone in a room hears music about 30 dB quieter than a file plays it, and the analyser's own level
  // matching (x4 at most) cannot make that up: the drive stayed at 0 and Liquid stood still (the user, 2026-12-30).
  // So the microphone is turned up before the analysis until its loudest recent moments are as loud as a song's.
  // Below MIC_NOISE there is only the room's hiss: the boost eases back instead of blowing it up.
  var MIC_TARGET = 0.2, MIC_NOISE = 0.0012, MIC_MAX = 60, micBoost = null, micMeter = null, micPeak = 0, micBuf = null, micAge = 0;
  function levelMic(dt){
    if (!micBuf) micBuf = new Float32Array(2048);
    micMeter.getFloatTimeDomainData(micBuf);
    var sum = 0;
    for (var i = 0; i < micBuf.length; i++) sum += micBuf[i] * micBuf[i];
    var rms = Math.sqrt(sum / micBuf.length);
    micAge += dt;
    if (rms > MIC_NOISE) micPeak = rms > micPeak ? micPeak + (rms - micPeak) * (1 - Math.exp(-8 * dt)) : micPeak * Math.exp(-dt / (micAge < 3 ? 0.8 : 7));   // quick to find the room's level at first, then slow, so a quiet verse stays quiet
    else micPeak += (MIC_TARGET / 8 - micPeak) * (1 - Math.exp(-dt / 5));
    Aud.micGain = Math.max(0.5, Math.min(MIC_MAX, MIC_TARGET / Math.max(1e-4, micPeak)));
    micBoost.gain.value = Aud.micGain;
  }
  // Resolves once the mic is feeding the analysers. Rejects with an Error
  // whose message is safe to show the user.
  Aud.startMic = function(){
    if (Aud.source === 'mic') return Promise.resolve();
    if (!Aud.micSupported()) return Promise.reject(new Error('This browser cannot use the microphone here (it needs https or localhost).'));
    ensureAudioGraph();
    unfreeze();
    sessionType('play-and-record');
    if (Aud.audioCtx.state !== 'running' && Aud.audioCtx.state !== 'closed') Aud.audioCtx.resume();
    // the three "clean-up" options are for phone calls; for music they pump
    // and gate the level, which makes the visuals lurch
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } })
      .then(function(stream){
        Aud.micStream = stream;
        micNode = Aud.audioCtx.createMediaStreamSource(stream);
        try { mediaNode.disconnect(Aud.analyser); mediaNode.disconnect(Aud.pitchAnalyser); } catch (e) {}
        micBoost = Aud.audioCtx.createGain();
        micMeter = Aud.audioCtx.createAnalyser();
        micMeter.fftSize = 2048;
        micPeak = MIC_TARGET / 8;
        micAge = 0;
        micNode.connect(micMeter);
        micNode.connect(micBoost);
        micBoost.connect(Aud.analyser);
        micBoost.connect(Aud.pitchAnalyser);
        // one or the other: the song stops when the microphone starts, and starting a song ends the microphone
        S.audio.pause();
        S.plainAudio.pause();
        Aud.source = 'mic';
        An.reset();
        stream.getAudioTracks().forEach(function(tr){ tr.addEventListener('ended', function(){ Aud.stopMic(); }); });
        if (Aud.onSourceChange) Aud.onSourceChange('mic');
      }, function(err){
        sessionType('playback');
        var denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
        throw new Error(denied ? 'Microphone permission was not given.' : 'No microphone could be opened.');
      });
  };
  Aud.stopMic = function(){
    if (Aud.source !== 'mic') return;
    try { micNode.disconnect(); micBoost.disconnect(); } catch (e) {}
    if (Aud.micStream) Aud.micStream.getTracks().forEach(function(tr){ tr.stop(); });
    Aud.micStream = null;
    micNode = null;
    try { mediaNode.connect(Aud.analyser); mediaNode.connect(Aud.pitchAnalyser); } catch (e) {}
    Aud.source = 'file';
    sessionType('playback');
    An.reset();
    if (Aud.onSourceChange) Aud.onSourceChange('file');
  };
  [S.audio, S.plainAudio].forEach(function(el){ el.addEventListener('play', function(){ Aud.stopMic(); }); });
  // true while real sound is reaching the analysers
  Aud.isLive = function(){
    if (!Aud.analyser) return false;
    return Aud.source === 'mic' || !S.audio.paused;
  };
  // true when a song is on the player but paused: a mode showing notes on their way holds them still
  Aud.isHeld = function(){ return Aud.source !== 'mic' && Aud.frozen; };

  /* ---------- Idle preview (no track loaded / paused) ----------
     With nothing playing, the engine is fed a small silent "ghost song" made
     of numbers, so every mode shows what it does with real music: a kick
     drum, a bass line, a snare, hi-hats, a held chord and a running
     arpeggio, at 96 beats a minute. It loops every 8 bars (20 s):
       bars 1-2  calm    chord and arpeggio only, a soft kick
       bars 3-4  build   kick on every beat, hi-hats come in
       bars 5-8  full    snare, busy hats, bass line, faster arpeggio
     so the calm-to-loud behaviour of a mode can be seen without a song.
     Nothing here makes sound. */
  // t in seconds; left out = the engine's own clock (A.t), which is what the last frame used
  function midiHz(m){ return 440 * Math.pow(2, (m - 69) / 12); }
  function idleSong(t){ return App.idle.song(App.cfg.CFG.look.idle, t); }      // js/core/idle.js
  Aud.idleSong = function(t){ return idleSong(t === undefined ? A.t : t); };

  var idleLog2 = null, idleRate = 0;
  function bump(l2, centreL2, widthOct){ var d = (l2 - centreL2) / widthOct; return d > 3 || d < -3 ? 0 : Math.exp(-0.5 * d * d); }
  function fillSyntheticData(t){
    if (t === undefined) t = performance.now() / 1000;
    var fd = Aud.freqData, n = fd.length, nyq = Aud.sampleRate / 2, i;
    if (!idleLog2 || idleLog2.length !== n || idleRate !== nyq){
      idleLog2 = new Float32Array(n);
      for (i = 0; i < n; i++) idleLog2[i] = Math.log(Math.max(20, i / n * nyq)) / Math.LN2;
      idleRate = nyq;
    }
    var s = idleSong(t), L2 = Math.log2 || function(x){ return Math.log(x) / Math.LN2; };
    var kickL2 = L2(52 + 34 * s.kick), bassL2 = L2(s.bassHz * 2), arpL2 = L2(s.arpHz);
    var padL2 = [L2(midiHz(s.chord.tones[0])), L2(midiHz(s.chord.tones[1])), L2(midiHz(s.chord.tones[2]))];
    var snareL2 = L2(1700), hatL2 = L2(9000);
    var body = s.body === undefined ? 0.1 + 0.5 * Math.pow(s.full, 1.5) : s.body;
    var padUp = s.pad === undefined ? 1 : s.pad, bumps = s.bumps || [], bl;
    for (bl = 0; bl < bumps.length; bl++) bumps[bl][3] = L2(bumps[bl][0]);
    // val is how strong this bin should LOOK (0..1); it is written back
    // through the inverse of the engine's loudness curve and treble lift so
    // the preview has the same shape whatever those two settings are.
    var c = cfg(), p = c.curve > 0 ? c.curve : 0, range = MAX_DB - MIN_DB;
    for (i = 0; i < n; i++){
      var l2 = idleLog2[i];
      // the body of the mix: real music fills the whole spectrum, not just
      // its notes. Two slow waves travel through it in opposite directions,
      // so the bars roll like water and none ever sits dead.
      var flow = 0.5 + 0.3 * Math.sin((l2 * 0.55 - t * 0.45) * 6.283) + 0.2 * Math.sin((l2 * 1.3 + t * 0.3) * 6.283);
      var val = body * (0.4 + 0.6 * flow) * bump(l2, 9.4, 2.6);
      val += 0.7 * s.kick * bump(l2, kickL2, 0.6);
      val += 0.5 * s.bass * (bump(l2, bassL2, 0.24) + 0.45 * bump(l2, bassL2 + 1, 0.2));
      var pad = (0.6 + 0.4 * Math.sin(t * 0.7)) * bump(l2, padL2[0], 0.1)
              + (0.6 + 0.4 * Math.sin(t * 0.9 + 2)) * bump(l2, padL2[1], 0.1)
              + (0.6 + 0.4 * Math.sin(t * 1.1 + 4)) * bump(l2, padL2[2], 0.1);
      val += 0.22 * pad * padUp * (0.6 + 0.4 * s.full);
      for (bl = 0; bl < bumps.length; bl++) val += bumps[bl][2] * bump(l2, bumps[bl][3], bumps[bl][1]);
      val += s.arp * (0.5 * bump(l2, arpL2, 0.09) + 0.24 * bump(l2, arpL2 + 1, 0.09) + 0.12 * bump(l2, arpL2 + 1.585, 0.09));
      val += 0.5 * s.snare * bump(l2, snareL2, 1.5);
      val += 0.42 * s.hat * bump(l2, hatL2, 0.7);
      if (val > 1) val = 1;
      if (p){
        var hz = Math.max(40, Math.min(12000, i / n * nyq));
        var lift = c.tilt * Math.log(hz / 100) / Math.LN2;
        val = 1 + (20 * Math.log(Math.max(0.002, val)) / Math.LN10 / p - lift) / range;
      }
      fd[i] = Math.max(0, Math.min(255, val * 255));
    }
    // the matching wave shape (what String mode draws): the same notes as
    // slow-drifting sine waves, so the line flows instead of jittering
    var td = Aud.timeData, m = td.length, w = 6.283 / Aud.sampleRate;
    var kHz = 50 + 40 * s.kick, bHz = s.bassHz * 2, aHz = s.arpHz;
    var p0 = midiHz(s.chord.tones[0]), p1 = midiHz(s.chord.tones[2]);
    var padA = 0.07 * padUp * (0.6 + 0.4 * s.full);
    for (var j = 0; j < m; j++){
      var y = 0.5 * s.kick * Math.sin(j * w * kHz + t * 2.1)
            + 0.34 * s.bass * Math.sin(j * w * bHz + t * 1.3)
            + padA * (Math.sin(j * w * p0 + t * 0.9) + Math.sin(j * w * p1 - t * 0.7))
            + 0.2 * s.arp * Math.sin(j * w * aHz + t * 3.1)
            + 0.09 * s.snare * (Math.sin(j * w * 1370 + t * 17) + Math.sin(j * w * 2290 + t * 29) + Math.sin(j * w * 3710 + t * 41))
            + 0.07 * s.hat * (Math.sin(j * w * 6500 + t * 53) + Math.sin(j * w * 9100 + t * 71));
      for (bl = 0; bl < bumps.length; bl++) y += 0.3 * bumps[bl][2] * Math.sin(j * w * bumps[bl][0] + t * (1.1 + bl * 0.7));
      td[j] = Math.max(0, Math.min(255, 128 + y * 118));
    }
  }
  Aud.fillSyntheticData = fillSyntheticData;

  /* ---------- one frame: fetch data, analyse ---------- */
  var lastT = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  Aud.frame = function(nowMs){
    var now = nowMs === undefined ? performance.now() : nowMs;
    var dt = (now - lastT) / 1000;
    lastT = now;
    if (Aud.source === 'mic') levelMic(Math.max(0, Math.min(0.1, dt)));
    if (Aud.isLive()){
      Aud.analyser.getByteFrequencyData(Aud.freqData);
      Aud.analyser.getByteTimeDomainData(Aud.timeData);
      if (Aud.wantPitch > 0) Aud.pitchAnalyser.getByteFrequencyData(Aud.pitchData);
    } else {
      fillSyntheticData(now / 1000);
    }
    if (Aud.wantPitch > 0) Aud.wantPitch--;
    // late sound stays on only while a mode keeps asking for it
    if (lateTTL > 0){ lateTTL--; applyLate(lateWant); } else if (Aud.late > 0) applyLate(0);
    // and the song stays off only while a mode keeps asking for that
    if (songOffTTL > 0){ songOffTTL--; applySongOff(true); } else if (Aud.songOff) applySongOff(false);
    An.analyze(dt, now / 1000, cfg());
  };
  // kept for anything that still calls the old name
  Aud.analyze = Aud.frame;

  // The numbers that shape the response come from analysis.js (one home for
  // them: engine/songtest.js tunes and checks exactly these defaults).
  var D = App.analysis.DEFAULT_CFG;
  App.cfg.registerDefaults('audio', {
    sensitivity: D.sensitivity, autoGain: D.autoGain, agcTime: D.agcTime, curve: D.curve, tilt: D.tilt,
    floor: D.floor, gamma: D.gamma, attack: D.attack, release: D.release, intensityRelease: D.intensityRelease,
    smoothing: 0.5, beatSens: D.beatSens, beatGate: D.beatGate, onsetSens: D.onsetSens
  });
  App.cfg.registerSchema({ id: 'audio', label: 'Audio response', help: {
    sensitivity: 'How strongly everything answers the music. Start here: lower it if the picture is always at its fullest.',
    autoGain: 'Makes a quiet song move as much as a loud one. 0: quiet songs stay small.',
    agcTime: 'How long a song has to stay loud or quiet before the matching follows it.',
    curve: 'Low: soft parts already look big. High: only loud parts do.',
    tilt: 'Lifts the high notes, which are weaker than bass in nearly every song.',
    floor: 'Sound weaker than this counts as silence. Raise it if the picture moves during silence.',
    gamma: 'Higher: small movements shrink and big ones stand out.',
    attack: 'How fast things jump up when a sound starts.',
    release: 'How fast they sink back. Lower is calmer.',
    intensityRelease: 'How long the picture stays excited after a loud part.',
    smoothing: 'Blends each moment with the one before. Raise it if bars flicker.',
    beatSens: 'How far the bass must jump to count as a beat. Lower finds more beats.',
    beatGate: 'Bass quieter than this is never a beat.',
    onsetSens: 'The same for single drum hits. Lower finds more of them.'
  }, fields: [
    ['sensitivity', 'Sensitivity', 'range', 0.3, 3, 0.05],
    ['autoGain', 'Auto level matching', 'range', 0, 1, 0.05],
    ['agcTime', 'Auto level memory (seconds)', 'range', 2, 40, 1],
    ['curve', 'Loud / quiet difference', 'range', 0.2, 1, 0.05],
    ['tilt', 'Treble lift (dB per octave)', 'range', 0, 6, 0.5],
    ['floor', 'Noise floor', 'range', 0, 0.5, 0.01],
    ['gamma', 'Contrast curve', 'range', 0.6, 2.5, 0.05],
    ['attack', 'Rise speed', 'range', 4, 60, 1],
    ['release', 'Fall speed', 'range', 1, 25, 0.5],
    ['intensityRelease', 'Intensity fall speed', 'range', 0.3, 10, 0.1],
    ['smoothing', 'FFT smoothing', 'range', 0, 0.9, 0.05],
    ['beatSens', 'Beat threshold', 'range', 1.05, 2, 0.01],
    ['beatGate', 'Beat minimum level', 'range', 0, 0.4, 0.01],
    ['onsetSens', 'Hit threshold (kick / snare / hat)', 'range', 1.1, 3, 0.05]
  ]}, 0);
  App.cfg.onGroupChange('audio', function(key){
    if ((key === 'smoothing' || key === null) && Aud.analyser) Aud.analyser.smoothingTimeConstant = cfg().smoothing;
  });
})();
