/* Date-a-Stranger v1.1: Cross-Device Push-to-Talk Voice Notes (Mobile + PC Parity).
   - Single shared <audio> element + automatic Web Audio API (decodeAudioData) fallback so EVERY voice note
     (1st, 2nd, 3rd, ... 100th) plays reliably on Android Chrome, iOS Safari, and Desktop.
   - Clean single-chunk MediaRecorder capture (mr.start()) for valid WebM/MP4 headers every time.
   - Enlarged 42px play target with full touch/click isolation from bubble reactions. */
(function () {
  "use strict";

  var MAX_DURATION_MS = 60000; // 60 seconds max per voice note
  var MIN_DURATION_MS = 450;   // ignore accidental micro-taps
  var TARGET_BITRATE = 24000;  // 24 kbps Opus/AAC (~3 KB/sec)
  var BAR_COUNT = 28;

  // Single shared HTMLAudioElement to prevent Android Chrome MediaPlayer pool lockouts
  var sharedAudio = null;
  var playbackCtx = null;
  var activeWebSource = null;
  var activeRaf = 0;
  var activePlayer = null; // { id, resetVisual, setPlaying, updateProgress }
  var blobUrls = [];

  function getSharedAudio() {
    if (!sharedAudio) {
      sharedAudio = document.createElement("audio");
      sharedAudio.preload = "auto";
      sharedAudio.setAttribute("playsinline", "");
    }
    return sharedAudio;
  }

  function getPlaybackCtx() {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!playbackCtx) playbackCtx = new Ctx();
    if (playbackCtx.state === "suspended") {
      try { playbackCtx.resume(); } catch (e) {}
    }
    return playbackCtx;
  }

  function stopAnyPlayback() {
    cancelAnimationFrame(activeRaf);
    activeRaf = 0;
    if (activeWebSource) {
      try { activeWebSource.onended = null; activeWebSource.stop(); } catch (e) {}
      activeWebSource = null;
    }
    if (sharedAudio) {
      try {
        sharedAudio.pause();
        sharedAudio.ontimeupdate = null;
        sharedAudio.onended = null;
        sharedAudio.onerror = null;
      } catch (e) {}
    }
    if (activePlayer) {
      activePlayer.resetVisual();
      activePlayer = null;
    }
  }

  function pickMimeType() {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    var candidates = [
      "audio/webm;codecs=opus",
      "audio/webm",
      "audio/mp4;codecs=mp4a.40.2",
      "audio/mp4",
      "audio/ogg;codecs=opus"
    ];
    for (var i = 0; i < candidates.length; i++) {
      if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
    }
    return "";
  }

  function formatDur(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ":" + (s < 10 ? "0" : "") + s;
  }

  function downsamplePeaks(raw, count) {
    if (!raw || !raw.length) {
      var flat = [];
      for (var k = 0; k < count; k++) flat.push(22 + ((k * 17) % 35));
      return flat;
    }
    var out = [];
    var step = raw.length / count;
    for (var i = 0; i < count; i++) {
      var start = Math.floor(i * step);
      var end = Math.max(start + 1, Math.floor((i + 1) * step));
      var peak = 0;
      for (var j = start; j < end && j < raw.length; j++) {
        if (raw[j] > peak) peak = raw[j];
      }
      out.push(Math.max(12, Math.min(100, Math.round(peak))));
    }
    return out;
  }

  function createRecorder(opts) {
    var onStart = opts.onStart || function () {};
    var onTick = opts.onTick || function () {};
    var onComplete = opts.onComplete || function () {};
    var onCancel = opts.onCancel || function () {};
    var onError = opts.onError || function () {};

    var recording = false;
    var cancelled = false;
    var stream = null;
    var mr = null;
    var chunks = [];
    var rawPeaks = [];
    var startAt = 0;
    var tickT = 0;
    var meterCtx = null;
    var analyser = null;
    var meterBuf = null;
    var mime = "";

    function stopTracks() {
      clearInterval(tickT);
      if (stream) {
        stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
        stream = null;
      }
      if (meterCtx) {
        try { meterCtx.close(); } catch (e) {}
        meterCtx = null;
        analyser = null;
      }
    }

    function start() {
      if (recording) return Promise.resolve(false);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
        onError("Voice notes aren't supported in this browser.");
        return Promise.resolve(false);
      }

      stopAnyPlayback();
      cancelled = false;
      return navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      }).then(function (s) {
        if (cancelled) {
          s.getTracks().forEach(function (t) { t.stop(); });
          return false;
        }
        stream = s;
        chunks = [];
        rawPeaks = [];
        mime = pickMimeType();

        try {
          var Ctx = window.AudioContext || window.webkitAudioContext;
          if (Ctx) {
            meterCtx = new Ctx();
            var src = meterCtx.createMediaStreamSource(stream);
            analyser = meterCtx.createAnalyser();
            analyser.fftSize = 256;
            src.connect(analyser);
            meterBuf = new Uint8Array(analyser.frequencyBinCount);
          }
        } catch (e) {}

        var recOpts = { audioBitsPerSecond: TARGET_BITRATE };
        if (mime) recOpts.mimeType = mime;
        try {
          mr = new MediaRecorder(stream, recOpts);
        } catch (e) {
          mr = new MediaRecorder(stream);
        }
        mime = mr.mimeType || mime || "audio/webm";

        mr.ondataavailable = function (ev) {
          if (ev.data && ev.data.size > 0) chunks.push(ev.data);
        };

        mr.onstop = function () {
          var elapsed = Date.now() - startAt;
          var wasCancelled = cancelled;
          var recordedChunks = chunks;
          var recordedPeaks = rawPeaks;
          var recordedMime = mime;
          recording = false;
          stopTracks();

          if (wasCancelled || elapsed < MIN_DURATION_MS || !recordedChunks.length) {
            onCancel(elapsed < MIN_DURATION_MS && !wasCancelled ? "Hold a little longer to record." : "");
            return;
          }
          // Strip codec suffix for broader <audio> compatibility while preserving container type
          var cleanMime = recordedMime.split(";")[0] || "audio/webm";
          var blob = new Blob(recordedChunks, { type: cleanMime });
          var durSec = Math.max(1, Math.round(elapsed / 1000));
          onComplete({
            blob: blob,
            mime: cleanMime,
            dur: durSec,
            peaks: downsamplePeaks(recordedPeaks, BAR_COUNT)
          });
        };

        recording = true;
        startAt = Date.now();
        // Single clean container output (avoids fragmented WebM cluster bugs on Android Chrome)
        mr.start();
        onStart();

        tickT = setInterval(function () {
          var elapsed = Date.now() - startAt;
          var level = 24;
          if (analyser && meterBuf) {
            analyser.getByteTimeDomainData(meterBuf);
            var sum = 0;
            for (var i = 0; i < meterBuf.length; i++) {
              var v = (meterBuf[i] - 128) / 128;
              sum += v * v;
            }
            var rms = Math.sqrt(sum / meterBuf.length);
            level = Math.min(100, Math.max(10, Math.round(rms * 320)));
          }
          rawPeaks.push(level);
          onTick(elapsed, level);
          if (elapsed >= MAX_DURATION_MS) stop(false);
        }, 120);

        return true;
      }).catch(function (err) {
        recording = false;
        stopTracks();
        if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
          onError("Microphone permission denied.");
        } else if (err && err.name === "NotFoundError") {
          onError("No microphone found.");
        } else {
          onError("Could not start microphone.");
        }
        return false;
      });
    }

    function stop(cancel) {
      if (!recording) {
        cancelled = true;
        return;
      }
      cancelled = !!cancel;
      if (mr && mr.state !== "inactive") {
        try { mr.stop(); } catch (e) { stopTracks(); recording = false; }
      } else {
        stopTracks();
        recording = false;
      }
    }

    return {
      start: start,
      stop: stop,
      isRecording: function () { return recording; }
    };
  }

  /* ---------- Inline Waveform Player Component (Shared Audio + WebAudio Fallback) ---------- */
  var playerSeq = 0;

  function createPlayerEl(blob, durSec, peaks) {
    var pid = ++playerSeq;
    var url = URL.createObjectURL(blob);
    blobUrls.push(url);

    var wrap = document.createElement("div");
    wrap.className = "voice-player";

    // Prevent tapping/touching inside the voice player from triggering the bubble reaction bar
    wrap.addEventListener("click", function (e) { e.stopPropagation(); });

    var playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "vp-play";
    playBtn.setAttribute("aria-label", "Play voice note");
    playBtn.textContent = "▶";

    var wave = document.createElement("div");
    wave.className = "vp-wave";
    wave.setAttribute("role", "slider");
    wave.setAttribute("aria-label", "Voice note progress");
    wave.setAttribute("aria-valuemin", "0");
    wave.setAttribute("aria-valuemax", "100");
    wave.setAttribute("aria-valuenow", "0");

    var bars = [];
    var pList = (peaks && peaks.length) ? peaks : downsamplePeaks([], BAR_COUNT);
    for (var i = 0; i < pList.length; i++) {
      var bar = document.createElement("i");
      bar.style.height = Math.max(16, Math.min(100, Number(pList[i]) || 24)) + "%";
      wave.appendChild(bar);
      bars.push(bar);
    }

    var meta = document.createElement("div");
    meta.className = "vp-meta";

    var timeEl = document.createElement("span");
    timeEl.className = "vp-time";
    timeEl.textContent = formatDur(durSec);

    var speedBtn = document.createElement("button");
    speedBtn.type = "button";
    speedBtn.className = "vp-speed";
    speedBtn.textContent = "1x";
    speedBtn.title = "Playback speed";

    meta.appendChild(timeEl);
    meta.appendChild(speedBtn);

    wrap.appendChild(playBtn);
    wrap.appendChild(wave);
    wrap.appendChild(meta);

    var rates = [1, 1.5, 2];
    var rateIdx = 0;
    var isPlaying = false;
    var seekRatio = 0;

    function paintProgress(ratio) {
      var r = Math.max(0, Math.min(1, ratio || 0));
      var lit = Math.round(r * bars.length);
      for (var k = 0; k < bars.length; k++) {
        bars[k].classList.toggle("is-lit", k < lit);
      }
      wave.setAttribute("aria-valuenow", String(Math.round(r * 100)));
    }

    function resetVisual() {
      isPlaying = false;
      seekRatio = 0;
      playBtn.textContent = "▶";
      wrap.classList.remove("is-playing");
      paintProgress(0);
      timeEl.textContent = formatDur(durSec);
    }

    function playViaWebAudio(startRatio) {
      var ctx = getPlaybackCtx();
      if (!ctx || !blob) {
        resetVisual();
        return;
      }
      blob.arrayBuffer().then(function (arr) {
        return ctx.decodeAudioData(arr.slice(0));
      }).then(function (decoded) {
        if (!activePlayer || activePlayer.id !== pid) return;
        var src = ctx.createBufferSource();
        src.buffer = decoded;
        src.playbackRate.value = rates[rateIdx];
        src.connect(ctx.destination);

        var total = decoded.duration || durSec || 1;
        var offset = Math.max(0, Math.min(total - 0.05, (startRatio || 0) * total));
        var startedAt = ctx.currentTime;
        activeWebSource = src;
        isPlaying = true;
        playBtn.textContent = "⏸";
        wrap.classList.add("is-playing");

        src.onended = function () {
          if (activeWebSource === src) activeWebSource = null;
          if (activePlayer && activePlayer.id === pid) {
            cancelAnimationFrame(activeRaf);
            activePlayer = null;
            resetVisual();
          }
        };

        src.start(0, offset);

        function tick() {
          if (!activePlayer || activePlayer.id !== pid || !isPlaying) return;
          var pos = offset + (ctx.currentTime - startedAt) * rates[rateIdx];
          var ratio = Math.min(1, pos / total);
          paintProgress(ratio);
          timeEl.textContent = formatDur(pos);
          if (ratio < 1) activeRaf = requestAnimationFrame(tick);
        }
        activeRaf = requestAnimationFrame(tick);
      }).catch(function () {
        if (activePlayer && activePlayer.id === pid) activePlayer = null;
        resetVisual();
      });
    }

    function startPlay(startRatio) {
      stopAnyPlayback();
      activePlayer = { id: pid, resetVisual: resetVisual };

      var a = getSharedAudio();
      a.src = url;
      a.playbackRate = rates[rateIdx];
      try { a.load(); } catch (e) {}

      a.ontimeupdate = function () {
        if (!activePlayer || activePlayer.id !== pid) return;
        var total = (a.duration && isFinite(a.duration) && a.duration > 0) ? a.duration : (durSec || 1);
        var ratio = Math.min(1, a.currentTime / total);
        paintProgress(ratio);
        timeEl.textContent = formatDur(a.currentTime);
      };

      a.onended = function () {
        if (activePlayer && activePlayer.id === pid) {
          activePlayer = null;
          resetVisual();
        }
      };

      a.onerror = function () {
        if (activePlayer && activePlayer.id === pid) {
          playViaWebAudio(startRatio);
        }
      };

      var playPromise = a.play();
      if (playPromise && typeof playPromise.then === "function") {
        playPromise.then(function () {
          if (!activePlayer || activePlayer.id !== pid) {
            try { a.pause(); } catch (x) {}
            return;
          }
          isPlaying = true;
          playBtn.textContent = "⏸";
          wrap.classList.add("is-playing");
          if (startRatio && startRatio > 0) {
            var total = (a.duration && isFinite(a.duration) && a.duration > 0) ? a.duration : (durSec || 1);
            try { a.currentTime = startRatio * total; } catch (x) {}
          }
        }).catch(function () {
          // Automatic Web Audio fallback when Android <audio>.play() fails on WebM blobs
          if (activePlayer && activePlayer.id === pid) {
            playViaWebAudio(startRatio);
          }
        });
      }
    }

    playBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      if (activePlayer && activePlayer.id === pid && isPlaying) {
        stopAnyPlayback();
        return;
      }
      startPlay(seekRatio);
    });

    wave.addEventListener("click", function (e) {
      e.stopPropagation();
      var rect = wave.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      seekRatio = ratio;
      paintProgress(ratio);
      if (activePlayer && activePlayer.id === pid && isPlaying) {
        if (activeWebSource) {
          startPlay(ratio);
        } else if (sharedAudio) {
          var total = (sharedAudio.duration && isFinite(sharedAudio.duration) && sharedAudio.duration > 0)
            ? sharedAudio.duration : (durSec || 1);
          try { sharedAudio.currentTime = ratio * total; } catch (x) {}
        }
      }
    });

    speedBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      rateIdx = (rateIdx + 1) % rates.length;
      speedBtn.textContent = rates[rateIdx] + "x";
      if (activePlayer && activePlayer.id === pid && isPlaying) {
        if (activeWebSource) {
          try { activeWebSource.playbackRate.value = rates[rateIdx]; } catch (x) {}
        } else if (sharedAudio) {
          sharedAudio.playbackRate = rates[rateIdx];
        }
      }
    });

    return wrap;
  }

  function revokeAll() {
    stopAnyPlayback();
    while (blobUrls.length) {
      try { URL.revokeObjectURL(blobUrls.pop()); } catch (e) {}
    }
  }

  window.DASVoice = {
    createRecorder: createRecorder,
    createPlayerEl: createPlayerEl,
    formatDur: formatDur,
    revokeAll: revokeAll
  };
})();
