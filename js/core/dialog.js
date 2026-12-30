/* =========================================================================
   DIALOGS (ROADMAP item 36)
     App.dialog.ask({ title, text, yes, no })   a question on top of the page.
         Resolves true for yes; false for no, Escape or a tap outside.
         Used before anything that cannot be undone.
     App.dialog.offer({ text, yes, seconds, onYes })   a box at the top of the
         screen that offers one thing and goes away by itself.
   ========================================================================= */
(function(){
  'use strict';
  var D = App.dialog = {};

  function button(words, cls){
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pill-btn ' + (cls || '');
    b.textContent = words;
    return b;
  }

  D.ask = function(o){
    return new Promise(function(resolve){
      var d = document.createElement('dialog');
      if (!d.showModal){ resolve(window.confirm(o.title + '\n\n' + (o.text || ''))); return; }   // a very old browser
      d.className = 'ask';
      var h = document.createElement('h2'), p = document.createElement('p'), row = document.createElement('div');
      h.textContent = o.title;
      p.textContent = o.text || '';
      row.className = 'ask-row';
      var no = button(o.no || 'Cancel'), yes = button(o.yes || 'Yes', 'primary');
      row.appendChild(no); row.appendChild(yes);
      d.appendChild(h); d.appendChild(p); d.appendChild(row);
      var done = false;
      function end(answer){ if (done) return; done = true; d.remove(); resolve(answer); }   // on the click itself: the browser's own "close" comes late
      yes.addEventListener('click', function(){ end(true); });
      no.addEventListener('click', function(){ end(false); });
      d.addEventListener('click', function(e){ if (e.target === d) end(false); });     // the dark part outside the box
      d.addEventListener('keydown', function(e){ e.stopPropagation(); });              // not the app's shortcuts
      d.addEventListener('close', function(){ end(false); });                          // Escape
      // inside the picture's card while it is fullscreen: the rest of the page is not shown then
      (document.fullscreenElement || document.body).appendChild(d);
      d.showModal();
      no.focus();                                                                     // Enter by habit does nothing
    });
  };

  var open = null;
  D.offer = function(o){
    if (open) open();
    var box = document.createElement('div'), words = document.createElement('p');
    box.className = 'offer';
    box.setAttribute('role', 'status');
    words.textContent = o.text;
    var yes = button(o.yes, 'primary'), no = button('✕', 'offer-close');
    no.setAttribute('aria-label', 'Close');
    box.appendChild(words); box.appendChild(yes); box.appendChild(no);
    var bar = document.createElement('i');
    bar.style.animationDuration = o.seconds + 's';
    box.appendChild(bar);
    document.body.appendChild(box);
    var timer = setTimeout(close, o.seconds * 1000);
    function close(){ clearTimeout(timer); box.remove(); if (open === close) open = null; }
    open = close;
    no.addEventListener('click', close);
    yes.addEventListener('click', function(){ close(); o.onYes(); });    // still inside the tap: a permission question is allowed
    return close;
  };
})();
