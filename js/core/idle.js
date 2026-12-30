/* =========================================================================
   IDLE ANIMATIONS (ROADMAP item 42)
   What the picture does while nothing plays. Each one is a small silent
   "song" made of numbers; the engine (audio-engine.js, fillSyntheticData)
   turns it into a spectrum, so every mode shows it in its own way. The
   setting "Idle animation" (Performance & feel) picks one of the twenty.

   song(name, t) gives, for the second t:
     kick, snare, hat, bass, arp   how strong each is now (0 to 1)
     bassHz, arpHz, arpNote, chord  what they play (chord.tones: MIDI notes)
     full     how full the music is (0 to 1): scales body and chord
     body     left out = from full; else how strong the whole spectrum glows
     bumps    [[pitch in Hz, width in octaves, strength], ...]: hills that travel
     pad      left out = 1; how strong the held chord is
   Pure: no clock and no page, so engine/test.js can check it.
   ========================================================================= */
(function(root){
  'use strict';
  var IDLE_BPM = 96;
  // four chords, one per bar: root and the notes the arpeggio walks (MIDI numbers)
  var IDLE_CHORDS = [
    { root: 45, tones: [57, 60, 64, 69] },   // A minor
    { root: 41, tones: [53, 57, 60, 65] },   // F
    { root: 48, tones: [60, 64, 67, 72] },   // C
    { root: 43, tones: [55, 59, 62, 67] }    // G
  ];
  var IDLE_ARP = [0, 1, 2, 3, 2, 1, 2, 3];
  var IDLE_BASS = [1, 0, 0.7, 0, 0.85, 0, 0.7, 0.5];   // bass-note strength on each half beat
  function midiHz(m){ return 440 * Math.pow(2, (m - 69) / 12); }
  // where the ghost song is at time t (seconds)
  function idleSong(t){
    var beat = t * IDLE_BPM / 60, bar = Math.floor(beat / 4), inBar = beat - bar * 4;
    var loopBar = bar % 8, fb = inBar - Math.floor(inBar);
    // how full the arrangement is: 0.35 calm, rising through the build, 1 full
    var full = loopBar < 2 ? 0.35 : (loopBar < 4 ? 0.35 + ((loopBar - 2) * 4 + inBar) / 8 * 0.65 : 1);
    var section = loopBar < 2 ? 'calm' : (loopBar < 4 ? 'build' : 'full');
    var chord = IDLE_CHORDS[bar % 4];
    var half = Math.floor(inBar * 2), fHalf = inBar * 2 - half;
    var q = Math.floor(inBar * 4), fQ = inBar * 4 - q;
    var s = { section: section, full: full, chord: chord, beatInBar: Math.floor(inBar) };
    // kick: beats 1 and 3 while calm, every beat after that
    var kickOn = section !== 'calm' || Math.floor(inBar) % 2 === 0;
    s.kick = kickOn ? Math.exp(-fb * 0.625 * 14) * (section === 'calm' ? 0.6 : 1) : 0;
    // snare on beats 2 and 4 of the full part, and a fill at the end of the build
    var snareOn = (section === 'full' && Math.floor(inBar) % 2 === 1) || (loopBar === 3 && inBar >= 3);
    s.snare = snareOn ? Math.exp(-(loopBar === 3 && inBar >= 3 ? fQ * 0.156 : fb * 0.625) * 17) : 0;
    // hi-hat: off beats in the build, every quarter beat when full
    s.hat = section === 'calm' ? 0
          : (section === 'build' ? (half % 2 === 1 ? Math.exp(-fHalf * 0.3125 * 26) * 0.7 : 0)
                                 : Math.exp(-fQ * 0.156 * 30) * (q % 2 === 1 ? 1 : 0.55));
    // bass line: only once the build starts
    s.bassHz = midiHz(chord.root);
    s.bass = section === 'calm' ? 0 : IDLE_BASS[half] * Math.exp(-fHalf * 0.3125 * 4.5) * full;
    // arpeggio: half-beat steps while calm, quarter-beat steps after
    var step = section === 'calm' ? half : q, fStep = section === 'calm' ? fHalf * 0.3125 : fQ * 0.156;
    s.arpNote = chord.tones[IDLE_ARP[step % 8]] + (section === 'full' && step % 8 >= 4 ? 12 : 0);
    s.arpHz = midiHz(s.arpNote);
    s.arp = Math.exp(-fStep * (section === 'calm' ? 4 : 7)) * (0.55 + 0.45 * full);
    return s;
  }

  /* ---------- helpers for the others ---------- */
  function rnd(n){ var x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function wave(t, period, shift){ return 0.5 - 0.5 * Math.cos(6.283185 * (t / period + (shift || 0))); }   // 0 to 1 and back
  // a hit at every step of a pattern: steps is a list of strengths, each step lasts sec, decay per second
  function hits(t, steps, sec, decay){
    var i = Math.floor(t / sec), v = steps[((i % steps.length) + steps.length) % steps.length];
    return v ? v * Math.exp(-(t - i * sec) * decay) : 0;
  }
  // random hits: in each slot of sec seconds, one falls with this chance
  function scatter(t, sec, chance, decay, seed){
    var i = Math.floor(t / sec);
    if (rnd(i + seed) > chance) return 0;
    var at = rnd(i * 1.7 + seed + 9) * 0.6 * sec, d = t - i * sec - at;
    return d < 0 ? 0 : (0.5 + 0.5 * rnd(i * 2.3 + seed)) * Math.exp(-d * decay);
  }
  var AM = [57, 60, 64, 69], F = [53, 57, 60, 65], C = [60, 64, 67, 72], GM = [55, 59, 62, 67], DM = [50, 57, 62, 65];
  function base(full, tones, note){
    return { section: full > 0.7 ? 'full' : (full > 0.4 ? 'build' : 'calm'), full: full, chord: { root: tones[0] - 12, tones: tones }, beatInBar: 0,
             kick: 0, snare: 0, hat: 0, bass: 0, bassHz: midiHz(tones[0] - 12), arp: 0, arpNote: note || tones[0], arpHz: midiHz(note || tones[0]) };
  }
  // a drum machine: patterns of steps, a chord a bar
  function band(t, o){
    var step = 60 / o.bpm / (o.div || 4), bar = Math.floor(t / (step * o.kick.length)), ch = o.chords[bar % o.chords.length];
    var n = Math.floor(t / step), s = base(o.full, ch, ch[o.arp[n % o.arp.length]] + (o.up || 0));
    s.beatInBar = Math.floor(n / (o.div || 4)) % 4;
    s.kick = hits(t, o.kick, step, 11); s.snare = hits(t, o.snare, step, 15); s.hat = hits(t, o.hat, step, 26) * 0.9;
    s.bass = hits(t, o.bass, step, 5); s.arp = hits(t, o.arpOn || [1], step, 7) * (o.arpLevel === undefined ? 0.8 : o.arpLevel);
    return s;
  }

  var LIST = {
    'Ghost song': idleSong,
    // the whole picture fills and empties like a chest
    'Breathing': function(t){ var b = wave(t, 7), s = base(0.25 + 0.6 * b, AM); s.body = 0.05 + 0.62 * b * b; s.pad = 0.4 + b; return s; },
    // lub-dub, and quiet between
    'Heartbeat': function(t){
      var u = t % 1.05, s = base(0.4, AM);
      s.kick = Math.exp(-u * 13) + (u > 0.28 ? 0.7 * Math.exp(-(u - 0.28) * 13) : 0);
      s.bass = 0.6 * s.kick; s.body = 0.05 + 0.2 * s.kick; s.pad = 0.3; return s;
    },
    // a broad wave rolls from the low notes to the high ones and breaks in foam
    'Ocean swell': function(t){
      var u = (t % 9) / 9, s = base(0.5, F), hz = 45 * Math.pow(2, u * 7.6), foam = u > 0.72 ? Math.sin((u - 0.72) / 0.28 * Math.PI) : 0;
      s.body = 0.08; s.pad = 0.3; s.bumps = [[hz, 1.1, 0.75 * Math.sin(Math.min(1, u * 1.15) * Math.PI)], [hz / 6, 1.2, 0.3 * (1 - u)]];
      s.hat = foam * (0.5 + 0.5 * rnd(Math.floor(t * 14))); return s;
    },
    // drops falling at random, a few heavy ones
    'Rain shower': function(t){
      var i = Math.floor(t / 0.11), s = base(0.35, C, 72 + Math.floor(rnd(i) * 24));
      s.hat = scatter(t, 0.11, 0.6, 30, 3); s.arp = scatter(t, 0.11, 0.7, 16, 5); s.snare = scatter(t, 0.9, 0.35, 14, 8);
      s.body = 0.1 + 0.08 * wave(t, 12); s.pad = 0.2; return s;
    },
    // a few high notes winding down and up again
    'Music box': function(t){
      var tune = [0, 2, 3, 2, 1, 2, 3, 1], slow = 0.32 + 0.14 * wave(t, 16), i = Math.floor(t / slow), ch = [C, GM, AM, F][Math.floor(i / 8) % 4];
      var s = base(0.3, ch, ch[tune[i % 8]] + 24); s.arp = Math.exp(-(t - i * slow) * 5); s.body = 0.03; s.pad = 0.15; return s;
    },
    'March': function(t){ return band(t, { bpm: 112, full: 0.75, chords: [C, C, F, GM], arp: [0, 1, 2, 1], arpOn: [1, 0, 1, 0],
      kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0], snare: [0, 0, 0, 0, 1, 0, 0.5, 0.5, 0, 0, 0, 0, 1, 0.5, 0.5, 0.5], hat: [0], bass: [1, 0, 0, 0, 0.7, 0, 0, 0] }); },
    // three to the bar: one strong, two light
    'Waltz': function(t){ return band(t, { bpm: 88, div: 2, full: 0.5, chords: [AM, DM, GM, C], arp: [0, 1, 2, 3, 2, 1],
      kick: [1, 0, 0, 0, 0, 0], snare: [0, 0, 0.35, 0, 0.35, 0], hat: [0, 0, 0.5, 0, 0.5, 0], bass: [1, 0, 0, 0, 0, 0] }); },
    'Club': function(t){ return band(t, { bpm: 126, full: 0.95, chords: [AM, AM, F, GM], arp: [0, 2, 1, 3, 0, 3, 2, 1], up: 12, arpLevel: 0.6,
      kick: [1, 0, 0, 0], snare: [0, 0, 0, 0, 0.9, 0, 0, 0], hat: [0, 0, 1, 0], bass: [0, 0, 1, 0.6] }); },
    'Drum and bass': function(t){ return band(t, { bpm: 172, full: 0.9, chords: [DM, DM, AM, F], arp: [0, 0, 2, 0, 3, 0, 1, 0], arpOn: [1, 0, 0, 1, 0, 0, 1, 0],
      kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0], snare: [0, 0, 0, 0, 1, 0, 0, 0.3, 0, 0.3, 0, 0, 1, 0, 0, 0], hat: [0.8, 0.4, 0.8, 0.4], bass: [1, 0, 0, 0.8, 0, 0, 0.9, 0] }); },
    // forty seconds from nothing to everything, then dark again
    'Sunrise': function(t){
      var u = Math.min(1, (t % 40) / 34), down = (t % 40) > 34 ? 1 - ((t % 40) - 34) / 6 : 1, v = u * u * down;
      var s = base(0.15 + 0.85 * v, [F, C, GM, AM][Math.floor(t / 5) % 4]);
      s.body = 0.62 * v; s.hat = v > 0.35 ? hits(t, [0, 1], 0.3, 24) * v : 0; s.kick = v > 0.6 ? hits(t, [1], 0.6, 11) * v : 0; s.pad = 0.3 + v; return s;
    },
    // one bright point crosses all the pitches and drags a tail
    'Comet': function(t){
      var u = (t % 4.5) / 4.5, s = base(0.35, AM), b = []; s.body = 0.03; s.pad = 0.1;
      for (var i = 0; i < 6; i++){ var q = u * 1.25 - i * 0.045; if (q > 0 && q < 1) b.push([38 * Math.pow(2, q * 8), 0.16 + i * 0.05, 0.95 * Math.pow(0.72, i)]); }
      s.bumps = b; s.kick = u < 0.12 ? Math.exp(-u * 40) : 0; return s;
    },
    // two waves run towards each other and clap when they meet
    'Crossing waves': function(t){
      var u = (t % 5) / 5, s = base(0.45, DM), meet = Math.abs(u - 0.5) * 5;
      s.body = 0.05; s.pad = 0.2; s.bumps = [[40 * Math.pow(2, u * 7.6), 0.55, 0.7], [40 * Math.pow(2, (1 - u) * 7.6), 0.55, 0.7]];
      if (u >= 0.5){ s.kick = Math.exp(-meet * 9); s.snare = 0.8 * Math.exp(-meet * 12); } return s;
    },
    // tick, tock, and a gong every eight seconds
    'Clockwork': function(t){
      var s = base(0.3, GM, 79 + (Math.floor(t * 2) % 2) * 5), g = Math.exp(-(t % 8) * 0.9);
      s.hat = hits(t, [1, 0], 0.5, 34); s.snare = hits(t, [0, 0.55], 0.5, 30); s.arp = hits(t, [1], 0.5, 18) * 0.5;
      s.kick = Math.exp(-(t % 8) * 9); s.bass = g; s.body = 0.04 + 0.3 * g; s.pad = 0.2 + g; return s;
    },
    // a long dark rumble, and now and then a crash
    'Thunder': function(t){
      var c = scatter(t, 3.4, 0.75, 1.6, 21), q = scatter(t, 3.4, 0.75, 9, 21), s = base(0.2 + 0.8 * c, DM);
      s.kick = q; s.snare = q; s.bass = 0.35 + 0.5 * c; s.body = 0.06 + 0.6 * c; s.hat = c * rnd(Math.floor(t * 20)) * 0.7; s.pad = 0.2; return s;
    },
    // single notes light up anywhere and fade
    'Fireflies': function(t){
      var s = base(0.25, AM), b = [];
      for (var i = 0; i < 7; i++){
        var p = 1.6 + rnd(i) * 2.2, n = Math.floor(t / p + rnd(i + 40)), u = t / p + rnd(i + 40) - n;
        b.push([60 * Math.pow(2, rnd(n * 3.1 + i * 7) * 7), 0.13, 0.75 * Math.sin(u * Math.PI) * Math.sin(u * Math.PI)]);
      }
      s.body = 0.02; s.pad = 0.05; s.bumps = b; return s;
    },
    // one step up at a time, sixteen steps, then from the bottom again
    'Staircase': function(t){
      var i = Math.floor(t / 0.42), k = i % 16, u = (t - i * 0.42), s = base(0.5, C, 48 + k * 3), b = [];
      for (var j = 0; j <= k; j++) b.push([55 * Math.pow(2, j * 0.47), 0.2, j === k ? 0.5 + 0.4 * Math.exp(-u * 8) : 0.32]);
      s.bumps = b; s.kick = k === 0 ? Math.exp(-u * 10) : 0; s.snare = k === 15 ? Math.exp(-u * 12) : 0; s.arp = 0.6 * Math.exp(-u * 6); s.body = 0.03; s.pad = 0; return s;
    },
    // a weight swings from the low end to the high end and back
    'Pendulum': function(t){
      var ph = 6.283185 * t / 3.6, x = Math.sin(ph), s = base(0.45, F), side = (t % 1.8);
      s.bumps = [[420 * Math.pow(2, x * 3.4), 0.6, 0.85], [420 * Math.pow(2, Math.sin(ph - 0.35) * 3.4), 0.7, 0.35]];
      s.kick = 0.8 * Math.exp(-Math.abs(side - 0.9) * 14); s.body = 0.05; s.pad = 0.1; return s;
    },
    // three slow curtains of light, no beat at all
    'Aurora': function(t){
      var s = base(0.55, DM), b = [];
      for (var i = 0; i < 3; i++) b.push([[110, 620, 3300][i] * Math.pow(2, 1.5 * Math.sin(t * (0.21 + i * 0.07) + i * 2)), 0.8, 0.3 + 0.35 * wave(t, 8 + i * 3.3, i / 3)]);
      s.bumps = b; s.body = 0.1; s.pad = 0.5; return s;
    },
    // almost nothing: one low line that is only just alive
    'Still': function(t){ var s = base(0.1, AM); s.body = 0.035 + 0.03 * wave(t, 11); s.pad = 0.25; return s; }
  };

  var api = {
    names: Object.keys(LIST),
    song: function(name, t){ return (LIST[name] || idleSong)(t); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.App.idle = api;
})(typeof window !== 'undefined' ? window : this);
