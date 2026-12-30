/* =========================================================================
   PAGE: Music
   Where sound comes from: a folder or files already on this device, the
   microphone, or a direct link. Markup only - the behaviour lives in
   js/player/playlist.js, js/player/library.js and init() below.
   ========================================================================= */
App.pages.define('music', {
  label: 'Music',
  html:
    '<div class="card">' +
      '<div class="source-row">' +
        '<button type="button" class="pill-btn" id="micBtn" aria-pressed="false">🎙 Microphone: off</button>' +
        '<button type="button" class="pill-btn" id="installBtn">⬇ Install the app</button>' +
      '</div>' +
      '<p class="source-note" id="installNote" aria-live="polite"></p>' +
      '<p class="source-note" id="micNote" aria-live="polite"></p>' +
      '<div class="drop-zone" id="dropZone">' +
        '<p>Drag &amp; drop songs or a whole folder here</p>' +
        '<p class="sub">or tap to choose files</p>' +
        '<button type="button" class="folder-link" id="folderLink">choose an entire folder instead</button>' +
        '<input type="file" id="file-input" accept="audio/*,video/mp4,video/webm,.mp3,.m4a,.flac,.ogg,.opus,.wav,.mp4,.webm" multiple>' +
        '<input type="file" id="folder-input" webkitdirectory multiple>' +
      '</div>' +
      '<p class="source-note" id="reconnectRow" hidden>' +
        '<button type="button" class="pill-btn primary" id="reconnectBtn">↻ Reconnect</button>' +
        '<button type="button" class="link-btn" id="forgetFolderBtn">forget them</button>' +
      '</p>' +
      '<p class="source-note desc" id="libraryNote" aria-live="polite">Nothing is uploaded or copied. Songs play straight from where they already are on this device.</p>' +
      '<label class="check-row" id="keepRow"><input type="checkbox" id="keepCopies"> <span>Keep a copy of added songs inside the app</span></label>' +
      '<p class="source-note"><span class="desc" id="keepNote"></span> <button type="button" class="link-btn" id="deleteCopiesBtn" hidden>delete the copies</button></p>' +
      '<div class="url-row">' +
        '<input type="url" id="urlInput" placeholder="Paste a direct audio file URL">' +
        '<button id="loadUrlBtn" type="button">Add</button>' +
      '</div>' +
      '<p class="url-hint desc">A direct link to an audio file works. YouTube and Spotify links do not: those sites do not allow it.</p>' +
      '<p class="source-note" id="devRow" hidden>' +
        '<button type="button" class="pill-btn" id="devSongsBtn">🧪 Load the test-songs folder</button> ' +
        '<span class="muted">shown on the local dev server only</span>' +
      '</p>' +
    '</div>' +
    '<div class="card">' +
      '<div class="folder-bar" id="folderBar" role="group" aria-label="Folders"></div>' +
      '<p class="source-note folder-note" id="folderNote" hidden></p>' +
      '<div class="playlist-title"><span>Playlist</span><span id="trackCount">0 tracks</span></div>' +
      '<div class="playlist" id="playlistEl"></div>' +
      '<p class="playlist-empty" id="playlistEmpty">Your songs will show up here once you add them</p>' +
    '</div>',

  init: function(){
    var Aud = App.audio, S = App.state, Lib = App.library, P = App.player;
    var micBtn = document.getElementById('micBtn');
    var micNote = document.getElementById('micNote');

    /* ----- microphone ----- */
    function paintMic(){
      var on = Aud.source === 'mic';
      micBtn.textContent = on ? '🎙 Microphone: on' : '🎙 Microphone: off';
      micBtn.classList.toggle('active', on);
      micBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
      if (on){
        micNote.textContent = 'Listening. The visuals follow whatever the microphone hears; nothing is recorded or sent anywhere.';
        micNote.classList.add('desc');
        S.nowPlayingEl.textContent = '🎙 Microphone';
      } else {
        if (micNote.textContent.indexOf('Listening') === 0) micNote.textContent = '';
        var tr = S.playlist[S.currentIndex];
        S.nowPlayingEl.textContent = tr ? tr.name : 'Nothing loaded yet — add some music below';
      }
    }
    Aud.onSourceChange = paintMic;
    if (!Aud.micSupported()) micBtn.disabled = true;
    micBtn.addEventListener('click', function(){
      if (Aud.source === 'mic'){ Aud.stopMic(); return; }
      micNote.classList.remove('desc');          // a question or an error is never hidden with the descriptions
      micNote.textContent = 'Asking for the microphone…';
      Aud.startMic().catch(function(err){ micNote.textContent = err.message; });
    });

    /* ----- install (js/core/install.js) ----- */
    var Ins = App.install, installBtn = document.getElementById('installBtn'), installNote = document.getElementById('installNote');
    function paintInstall(){
      installBtn.hidden = Ins.installed();
      installBtn.classList.toggle('primary', Ins.canPrompt);
      if (Ins.installed()) installNote.textContent = '';
    }
    Ins.onChange = paintInstall;
    paintInstall();
    installBtn.addEventListener('click', function(){
      var words = Ins.install();
      installNote.textContent = words || '';
    });

    /* ----- folder that stays on the device ----- */
    var reRow = document.getElementById('reconnectRow');
    var reBtn = document.getElementById('reconnectBtn');
    var note = document.getElementById('libraryNote');
    // words that explain are hidden with the descriptions; an error (always = true) never is
    function say(words, always){ note.textContent = words; note.classList.toggle('desc', !always); }
    P.note = say;
    // "choose an entire folder": kept for next time where the browser can (js/player/library.js), else the plain folder box
    P.chooseFolder = function(){
      if (!Lib.supported()){ document.getElementById('folder-input').click(); return; }
      Lib.pickFolder().then(function(res){
        if (res) say(res.count + ' songs from "' + res.name + '". The folder is remembered: next time, one tap brings it back.');
      }).catch(function(err){ say(err.message, true); });
    };

    /* ----- what was remembered last time (js/player/library.js) ----- */
    function plural(n, one, many){ return n + ' ' + (n === 1 ? one : many); }
    // "2 folders and 3 songs", from the things still waiting for permission
    function waitingWords(list){
      var f = 0, s = 0;
      list.forEach(function(rec){ if (rec.kind === 'folder') f++; else s++; });
      if (f === 1 && !s) return '"' + list[0].name + '"';
      var parts = [];
      if (f) parts.push(plural(f, 'folder', 'folders'));
      if (s) parts.push(plural(s, 'song', 'songs'));
      return parts.join(' and ');
    }
    function paintWaiting(){
      var list = Lib.waiting();
      reRow.hidden = !list.length;
      if (list.length) reBtn.textContent = '↻ Reconnect ' + waitingWords(list);
    }
    // what makes the question stop (FACTS.md "Remembering songs")
    var EVERY_VISIT = ' When the browser asks, choose "Allow on every visit" and it will not ask again. An installed app' +
      ' keeps the permission by itself; songs kept as copies inside the app need no question at all.';
    function reconnect(){
      Lib.reconnect().then(function(res){
        paintWaiting();
        say(plural(res.count, 'song is', 'songs are') + ' back.' +
          (res.left ? ' The browser did not give permission for the rest: tap Reconnect again.' + EVERY_VISIT : ''), !!res.left);
      }).catch(function(err){ say(err.message, true); });
    }
    reBtn.addEventListener('click', reconnect);
    document.getElementById('forgetFolderBtn').addEventListener('click', function(){
      App.dialog.ask({ title: 'Forget these songs?', yes: 'Forget them',
        text: 'The app will no longer remember ' + waitingWords(Lib.waiting()) + '. The files on this device stay where they are; to have them back here you would add them again.'
      }).then(function(ok){ if (ok) Lib.forget(['folder', 'file']).then(paintWaiting); });
    });
    Lib.restore().then(function(res){
      paintWaiting();
      if (res.loaded) say(plural(res.loaded, 'song', 'songs') + ' from last time.' +
        (res.waiting.length ? ' Tap Reconnect for the rest: one question brings them all back.' + EVERY_VISIT : ''));
      else if (res.waiting.length) say('Tap Reconnect to bring back ' + waitingWords(res.waiting) +
        ' from last time: one question brings them all back.' + EVERY_VISIT);
      // the browser gives songs back only after a tap: offer that tap on top of the page at every start
      if (res.waiting.length) App.dialog.offer({ text: 'Bring back ' + waitingWords(res.waiting) + ' from last time?', yes: '↻ Reconnect', seconds: 8, onYes: reconnect });
    });

    /* ----- keep a copy inside the app ----- */
    var keepBox = document.getElementById('keepCopies'), keepNote = document.getElementById('keepNote'), delBtn = document.getElementById('deleteCopiesBtn');
    function megabytes(b){ return b < 1048576 ? '0.' + Math.max(1, Math.round(b / 104858)) + ' MB' : Math.round(b / 1048576) + ' MB'; }
    function paintKeep(){
      keepBox.checked = Lib.keepCopies();
      Lib.summary().then(function(s){
        var words = keepBox.checked
          ? 'On: every song you add from now on is also copied into the app, on this device only. It is there the next time with no question asked, and it takes space.'
          : 'Off: songs play from where they are and nothing is copied. On an iPhone, or for songs added by drag and drop, this switch is the only way to have them back next time.';
        keepNote.textContent = words + (s.copies ? ' Kept now: ' + plural(s.copies, 'song', 'songs') + ', ' + megabytes(s.bytes) + '.' : '');
        delBtn.hidden = !s.copies;
        delBtn.textContent = 'delete the copies (' + plural(s.copies, 'song', 'songs') + ', ' + megabytes(s.bytes) + ')';
      });
    }
    delBtn.addEventListener('click', function(){
      Lib.summary().then(function(s){
        return App.dialog.ask({ title: 'Delete the copies?', yes: 'Delete',
          text: plural(s.copies, 'song', 'songs') + ' kept inside the app (' + megabytes(s.bytes) + ') will be deleted. This cannot be undone. The files you added them from are not touched.' });
      }).then(function(ok){
        if (!ok) return;
        Lib.forget(['copy']).then(function(){
          S.playlist.forEach(function(t){ if (t.blob) delete t.savedId; });
          say('The copies are deleted. Songs already in the playlist play until the app is closed.');
          paintKeep();
        });
      });
    });
    if (!Lib.canKeep()) document.getElementById('keepRow').hidden = true;
    keepBox.addEventListener('change', function(){ Lib.setKeepCopies(keepBox.checked); paintKeep(); });
    P.onKept = paintKeep;
    paintKeep();

    /* ----- dev only: the real songs in test-songs/ ----- */
    if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)){
      fetch('__dev/test-songs').then(function(r){ return r.ok ? r.json() : null; }).then(function(list){
        if (!list || !list.length) return;
        document.getElementById('devRow').hidden = false;
        document.getElementById('devSongsBtn').addEventListener('click', function(){
          P.addTracks(list.map(function(name){
            return { name: App.util.stripExt(name), url: 'test-songs/' + encodeURIComponent(name), isLocal: false, sameOrigin: true };
          }));
        });
      }).catch(function(){});
    }
  }
});
