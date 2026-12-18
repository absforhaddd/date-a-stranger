/* Date-a-Stranger v1.1: Mutual Opt-In One-Time P2P Photo Compression & Hold-to-View Shield.
   - Offscreen <canvas> resize (<= 900px) & WebP/JPEG compression (< 140 KB), stripping all EXIF metadata.
   - Renders onto a protected <canvas> (no right-click/long-press save).
   - Hold-to-View Shield: stays blurred until viewer presses & holds; releasing finger, switching apps,
     losing focus, or pressing PrintScreen/Ctrl+Shift+S instantly blacks out and alerts sender. */
(function () {
  "use strict";

  var MAX_DIM = 900;
  var MAX_BYTES = 140 * 1024;
  var VIEW_SECONDS = 10;

  var activeUrl = null;
  var viewTimer = 0;
  var cleanupListeners = null;

  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\/(jpeg|png|webp|gif)$/i.test(file.type)) {
        reject(new Error("Please pick a JPG, PNG, or WebP image."));
        return;
      }
      var readerUrl = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          var scale = Math.min(1, MAX_DIM / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * scale));
          var ch = Math.max(1, Math.round(h * scale));

          var canvas = document.createElement("canvas");
          canvas.width = cw;
          canvas.height = ch;
          var ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, cw, ch);
          URL.revokeObjectURL(readerUrl);

          var tryEncode = function (mime, quality) {
            return new Promise(function (res) {
              canvas.toBlob(function (b) { res(b); }, mime, quality);
            });
          };

          var mimes = ["image/webp", "image/jpeg"];
          var qualities = [0.78, 0.62, 0.46];
          var mIdx = 0, qIdx = 0;

          function nextAttempt() {
            var mime = mimes[mIdx];
            var q = qualities[qIdx];
            tryEncode(mime, q).then(function (blob) {
              if (blob && blob.size <= MAX_BYTES) {
                resolve({ blob: blob, mime: blob.type || mime, w: cw, h: ch });
                return;
              }
              qIdx++;
              if (qIdx < qualities.length) {
                nextAttempt();
              } else if (mIdx + 1 < mimes.length) {
                mIdx++;
                qIdx = 0;
                nextAttempt();
              } else if (blob && blob.size <= 240 * 1024) {
                resolve({ blob: blob, mime: blob.type || mime, w: cw, h: ch });
              } else {
                reject(new Error("Image is too large even after compression."));
              }
            });
          }
          nextAttempt();
        } catch (err) {
          URL.revokeObjectURL(readerUrl);
          reject(new Error("Could not process image."));
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(readerUrl);
        reject(new Error("Invalid image file."));
      };
      img.src = readerUrl;
    });
  }

  function openViewer(opts) {
    var dlg = opts.dialogEl;
    var canvasEl = opts.canvasEl;
    var stageEl = opts.stageEl;
    var veilEl = opts.veilEl;
    var barEl = opts.barEl;
    var countEl = opts.countEl;
    var blob = opts.blob;
    var onCaptureAttempt = opts.onCaptureAttempt || function () {};
    var onDone = opts.onDone || function () {};

    closeViewer(dlg, canvasEl);
    activeUrl = URL.createObjectURL(blob);

    var ctx = canvasEl.getContext("2d");
    var img = new Image();
    img.onload = function () {
      canvasEl.width = img.naturalWidth || img.width || 600;
      canvasEl.height = img.naturalHeight || img.height || 600;
      ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
      ctx.drawImage(img, 0, 0, canvasEl.width, canvasEl.height);
      if (activeUrl) {
        try { URL.revokeObjectURL(activeUrl); } catch (e) {}
        activeUrl = null;
      }
    };
    img.src = activeUrl;

    var remainingMs = VIEW_SECONDS * 1000;
    var holding = false;
    var capturedNotified = false;
    var lastTick = Date.now();

    barEl.style.width = "100%";
    countEl.textContent = VIEW_SECONDS + "s";
    stageEl.classList.remove("is-revealed");
    veilEl.hidden = false;

    function setReveal(on) {
      holding = !!on;
      stageEl.classList.toggle("is-revealed", holding);
      veilEl.hidden = holding;
      lastTick = Date.now();
    }

    function finish() {
      closeViewer(dlg, canvasEl);
      onDone();
    }

    function triggerShield(notifyPeer) {
      setReveal(false);
      // Immediately clear canvas pixels so OS app-switcher/screenshot gets solid black
      try {
        ctx.fillStyle = "#09060d";
        ctx.fillRect(0, 0, canvasEl.width, canvasEl.height);
      } catch (e) {}
      if (notifyPeer && !capturedNotified) {
        capturedNotified = true;
        onCaptureAttempt();
      }
      finish();
    }

    function onPointerDown(e) {
      if (e.target.closest("[data-close]")) return;
      e.preventDefault();
      setReveal(true);
    }
    function onPointerUp() { setReveal(false); }
    function onContextMenu(e) { e.preventDefault(); }
    function onVisibility() { if (document.hidden) triggerShield(true); }
    function onBlur() { triggerShield(true); }
    function onKeyDown(e) {
      if (e.key === " ") {
        e.preventDefault();
        setReveal(true);
        return;
      }
      if (
        e.key === "PrintScreen" ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "s" || e.key === "S" || e.key === "3" || e.key === "4"))
      ) {
        e.preventDefault();
        triggerShield(true);
      }
    }
    function onKeyUp(e) {
      if (e.key === " ") setReveal(false);
      if (e.key === "PrintScreen") triggerShield(true);
    }

    stageEl.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    dlg.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    cleanupListeners = function () {
      stageEl.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      dlg.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };

    dlg.onclose = finish;
    dlg.showModal();

    viewTimer = setInterval(function () {
      var now = Date.now();
      var dt = now - lastTick;
      lastTick = now;
      if (holding) {
        remainingMs = Math.max(0, remainingMs - dt);
        barEl.style.width = ((remainingMs / (VIEW_SECONDS * 1000)) * 100).toFixed(1) + "%";
        countEl.textContent = Math.ceil(remainingMs / 1000) + "s";
        if (remainingMs <= 0) {
          finish();
        }
      }
    }, 80);
  }

  function closeViewer(dlg, canvasEl) {
    clearInterval(viewTimer);
    viewTimer = 0;
    if (cleanupListeners) {
      cleanupListeners();
      cleanupListeners = null;
    }
    if (canvasEl) {
      try {
        var ctx = canvasEl.getContext("2d");
        ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
        canvasEl.width = 1;
        canvasEl.height = 1;
      } catch (e) {}
    }
    if (activeUrl) {
      try { URL.revokeObjectURL(activeUrl); } catch (e) {}
      activeUrl = null;
    }
    if (dlg) {
      dlg.onclose = null;
      if (dlg.open) { try { dlg.close(); } catch (e) {} }
    }
  }

  window.DASPhoto = {
    compressImage: compressImage,
    openViewer: openViewer,
    closeViewer: closeViewer
  };
})();
