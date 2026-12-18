/* Date-a-Stranger: Cross-Device Push-to-Talk Voice Notes (Mobile + PC Parity, Phase 2).
   - Codec negotiation: Opus (WebM/Ogg) on Chrome/Firefox/Edge/Android + automatic MP4/AAC fallback on Safari/iOS.
   - Real-time waveform peak sampling via Web Audio AnalyserNode (28 normalized bars).
   - Mobile: press-and-hold mic, slide left to cancel, slide up to lock hands-free.
   - PC: single-click to record/send (no mouse holding) + Ctrl+M hotkey. */
(function () {
  "use strict";

  var MAX_DURATION_MS = 60000; // 60 seconds max per voice note
  var MIN_DURATION_MS = 450;   // ignore accidental micro-taps
  var TARGET_BITRATE = 24000;  // 24 kbps Opus/AAC (~3 KB/sec)
  var BAR_COUNT = 28;

  var activeAudio = null;
  var activePlayerReset = null;
  var blobUrls = [];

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
    var audioCtx = null;
    var analyser = null;
    var meterBuf = null;
    var mime = "";

    function stopTracks() {
      clearInterval(tickT);
      if (stream) {
        stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
        stream = null;
      }
      if (audioCtx) {
        try { audioCtx.close(); } catch (e) {}
        audioCtx = null;
        analyser = null;
      }
    }

    function start() {
      if (recording) return Promise.resolve(false);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || typeof MediaRecorder === "undefined") {
        onError("Voice notes aren't supported in this browser.");
        return Promise.resolve(false);
      }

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

        // Live amplitude metering for waveform
        try {
          var Ctx = window.AudioContext || window.webkitAudioContext;
          if (Ctx) {
            audioCtx = new Ctx();
            var src = audioCtx.createMediaStreamSource(stream);
            analyser = audioCtx.createAnalyser();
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
            onCancel(elapsed < MIN_DURATION_MS && !wasCancelled ? "Hold or record a bit longer." : "");
            return;
          }
          var blob = new Blob(recordedChunks, { type: recordedMime });
          var durSec = Math.max(1, Math.round(elapsed / 1000));
          onComplete({
            blob: blob,
            mime: recordedMime,
            dur: durSec,
            peaks: downsamplePeaks(recordedPeaks, BAR_COUNT)
          });
        };

        recording = true;
        startAt = Date.now();
        mr.start(250);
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
          onError("Microphone access denied. Allow mic permission to send voice notes.");
        } else if (err && err.name === "NotFoundError") {
          onError("No microphone found on this device.");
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

  /* ---------- Inline Waveform Player Component ---------- */
  function createPlayerEl(blob, durSec, peaks) {
    var url = URL.createObjectURL(blob);
    blobUrls.push(url);

    var wrap = document.createElement("div");
    wrap.className = "voice-player";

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

    var audio = null;
    var rates = [1, 1.5, 2];
    var rateIdx = 0;

    function paintProgress(ratio) {
      var lit = Math.round(ratio * bars.length);
      for (var k = 0; k < bars.length; k++) {
        bars[k].classList.toggle("is-lit", k < lit);
      }
      wave.setAttribute("aria-valuenow", String(Math.round(ratio * 100)));
    }

    function resetVisual() {
      playBtn.textContent = "▶";
      wrap.classList.remove("is-playing");
      paintProgress(0);
      timeEl.textContent = formatDur(durSec);
    }

    function ensureAudio() {
      if (audio) return audio;
      audio = new Audio(url);
      audio.preload = "metadata";
      audio.playbackRate = rates[rateIdx];
      audio.addEventListener("timeupdate", function () {
        var total = (audio.duration && isFinite(audio.duration)) ? audio.duration : (durSec || 1);
        var ratio = Math.min(1, audio.currentTime / total);
        paintProgress(ratio);
        timeEl.textContent = formatDur(audio.currentTime);
      });
      audio.addEventListener("ended", function () {
        resetVisual();
        if (activeAudio === audio) { activeAudio = null; activePlayerReset = null; }
      });
      return audio;
    }

    playBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      var a = ensureAudio();
      if (!a.paused) {
        a.pause();
        playBtn.textContent = "▶";
        wrap.classList.remove("is-playing");
        return;
      }
      if (activeAudio && activeAudio !== a) {
        try { activeAudio.pause(); activeAudio.currentTime = 0; } catch (x) {}
        if (activePlayerReset) activePlayerReset();
      }
      activeAudio = a;
      activePlayerReset = resetVisual;
      a.play().then(function () {
        playBtn.textContent = "⏸";
        wrap.classList.add("is-playing");
      }).catch(function () {});
    });

    wave.addEventListener("click", function (e) {
      e.stopPropagation();
      var a = ensureAudio();
      var rect = wave.getBoundingClientRect();
      var ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      var total = (a.duration && isFinite(a.duration)) ? a.duration : (durSec || 1);
      a.currentTime = ratio * total;
      paintProgress(ratio);
    });

    speedBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      rateIdx = (rateIdx + 1) % rates.length;
      speedBtn.textContent = rates[rateIdx] + "x";
      if (audio) audio.playbackRate = rates[rateIdx];
    });

    return wrap;
  }

  function revokeAll() {
    if (activeAudio) {
      try { activeAudio.pause(); } catch (e) {}
      activeAudio = null;
      activePlayerReset = null;
    }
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
