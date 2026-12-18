/* Date-a-Stranger: Mutual Opt-In View-Once P2P Photo Compression & Ephemeral Viewer (Phase 3).
   - Client-side offscreen <canvas> resize (<= 900px) & WebP/JPEG compression (< 140 KB).
   - Automatically strips all EXIF metadata (GPS, camera model, timestamps).
   - Ephemeral Blob URL management: revoked immediately after 10s view or dialog close. */
(function () {
  "use strict";

  var MAX_DIM = 900;
  var MAX_BYTES = 140 * 1024;
  var VIEW_SECONDS = 10;

  var activeUrl = null;
  var viewTimer = 0;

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

          // Try WebP first (smaller), fall back to JPEG
          var tryEncode = function (mime, quality) {
            return new Promise(function (res) {
              canvas.toBlob(function (b) { res(b); }, mime, quality);
            });
          };

          var run = function () {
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
          };
          run();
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
    var imgEl = opts.imgEl;
    var barEl = opts.barEl;
    var countEl = opts.countEl;
    var blob = opts.blob;
    var onDone = opts.onDone || function () {};

    closeViewer(dlg, imgEl);
    activeUrl = URL.createObjectURL(blob);
    imgEl.src = activeUrl;

    var startAt = Date.now();
    var totalMs = VIEW_SECONDS * 1000;
    barEl.style.width = "100%";
    countEl.textContent = VIEW_SECONDS + "s";

    function finish() {
      closeViewer(dlg, imgEl);
      onDone();
    }

    dlg.onclose = finish;
    dlg.showModal();

    viewTimer = setInterval(function () {
      var left = Math.max(0, totalMs - (Date.now() - startAt));
      barEl.style.width = ((left / totalMs) * 100).toFixed(1) + "%";
      countEl.textContent = Math.ceil(left / 1000) + "s";
      if (left <= 0) {
        if (dlg.open) dlg.close();
        else finish();
      }
    }, 100);
  }

  function closeViewer(dlg, imgEl) {
    clearInterval(viewTimer);
    viewTimer = 0;
    if (imgEl) imgEl.removeAttribute("src");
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
