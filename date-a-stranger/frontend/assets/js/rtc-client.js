/* Date-a-Stranger: P2P WebRTC DataChannel Manager + Automatic Strict-NAT WS Fallback (Phase 2).
   - Negotiates direct P2P RTCPeerConnection using free Google & Cloudflare STUN servers.
   - Upgrades text, typing, recording, seen, reactions, and binary voice/photo chunks to zero-bandwidth P2P.
   - Transparently falls back to WebSocket relay if P2P cannot open within 3.5s (e.g. symmetric carrier NAT). */
(function () {
  "use strict";

  var ICE_SERVERS = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" }
  ];
  var CHUNK_SIZE = 16384; // 16 KB binary chunks for smooth DataChannel flow control
  var P2P_TIMEOUT_MS = 3500;

  function toBase64(uint8) {
    var bin = "";
    for (var i = 0; i < uint8.length; i++) bin += String.fromCharCode(uint8[i]);
    return btoa(bin);
  }

  function fromBase64(b64) {
    var bin = atob(b64);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function create(opts) {
    var wsSend = opts.wsSend;
    var onPeerMessage = opts.onPeerMessage || function () {};
    var onBinaryReceived = opts.onBinaryReceived || function () {};
    var onTransportChange = opts.onTransportChange || function () {};

    var pc = null;
    var dc = null;
    var mode = "relay"; // "connecting" | "p2p" | "relay"
    var active = false;
    var p2pTimer = 0;
    var pendingIce = [];
    var incomingBins = {}; // id -> { meta, chunks, received }

    function setMode(next) {
      if (mode === next) return;
      mode = next;
      onTransportChange(mode);
    }

    function cleanup() {
      active = false;
      clearTimeout(p2pTimer);
      pendingIce = [];
      incomingBins = {};
      if (dc) {
        try { dc.onopen = dc.onclose = dc.onmessage = dc.onerror = null; dc.close(); } catch (e) {}
        dc = null;
      }
      if (pc) {
        try { pc.onicecandidate = pc.ondatachannel = pc.onconnectionstatechange = null; pc.close(); } catch (e) {}
        pc = null;
      }
      setMode("relay");
    }

    function wireDataChannel(channel) {
      dc = channel;
      dc.binaryType = "arraybuffer";
      try { dc.bufferedAmountLowThreshold = 65536; } catch (e) {}

      dc.onopen = function () {
        if (!active || dc !== channel) return;
        clearTimeout(p2pTimer);
        setMode("p2p");
      };

      dc.onclose = function () {
        if (dc === channel) {
          dc = null;
          if (active) setMode("relay");
        }
      };

      dc.onerror = function () {
        if (active) setMode("relay");
      };

      dc.onmessage = function (ev) {
        if (!active) return;
        if (typeof ev.data === "string") {
          var m;
          try { m = JSON.parse(ev.data); } catch (e) { return; }
          handleInboundControl(m);
        } else if (ev.data instanceof ArrayBuffer) {
          handleInboundBinaryFrame(ev.data);
        }
      };
    }

    function handleInboundControl(m) {
      if (m.t === "bin_start") {
        incomingBins[m.id] = {
          meta: m,
          chunks: new Array(m.total || 0),
          received: 0
        };
        return;
      }
      if (m.t === "bin_chunk") {
        var b = incomingBins[m.id];
        if (!b) return;
        var idx = Number(m.i || 0);
        if (!b.chunks[idx]) b.received++;
        b.chunks[idx] = fromBase64(m.d);
        return;
      }
      if (m.t === "bin_end") {
        finalizeBinary(m.id);
        return;
      }
      onPeerMessage(m);
    }

    // Binary P2P frame format: [4-byte chunkIndex uint32][1-byte idLen][id bytes][payload bytes]
    function handleInboundBinaryFrame(buf) {
      var view = new DataView(buf);
      if (buf.byteLength < 6) return;
      var idx = view.getUint32(0, false);
      var idLen = view.getUint8(4);
      if (buf.byteLength < 5 + idLen) return;
      var idBytes = new Uint8Array(buf, 5, idLen);
      var id = new TextDecoder().decode(idBytes);
      var payload = new Uint8Array(buf, 5 + idLen);
      var b = incomingBins[id];
      if (!b) return;
      if (!b.chunks[idx]) b.received++;
      b.chunks[idx] = payload;
    }

    function finalizeBinary(id) {
      var b = incomingBins[id];
      if (!b) return;
      delete incomingBins[id];
      var totalLen = 0;
      for (var i = 0; i < b.chunks.length; i++) {
        if (!b.chunks[i]) return; // incomplete transfer
        totalLen += b.chunks[i].byteLength;
      }
      var merged = new Uint8Array(totalLen);
      var offset = 0;
      for (var j = 0; j < b.chunks.length; j++) {
        merged.set(b.chunks[j], offset);
        offset += b.chunks[j].byteLength;
      }
      var blob = new Blob([merged], { type: b.meta.mime || "audio/webm" });
      onBinaryReceived({
        id: id,
        kind: b.meta.kind || "voice",
        mime: b.meta.mime || "audio/webm",
        dur: Number(b.meta.dur || 0),
        peaks: Array.isArray(b.meta.peaks) ? b.meta.peaks : [],
        blob: blob
      });
    }

    function start(isInitiator) {
      cleanup();
      active = true;
      if (typeof RTCPeerConnection === "undefined") {
        setMode("relay");
        return;
      }
      setMode("connecting");

      try {
        pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      } catch (e) {
        setMode("relay");
        return;
      }

      p2pTimer = setTimeout(function () {
        if (active && mode !== "p2p") setMode("relay");
      }, P2P_TIMEOUT_MS);

      pc.onicecandidate = function (ev) {
        if (active && ev.candidate) {
          wsSend({ t: "rtc_ice", payload: ev.candidate.toJSON ? ev.candidate.toJSON() : ev.candidate });
        }
      };

      pc.onconnectionstatechange = function () {
        if (!pc || !active) return;
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected" || pc.connectionState === "closed") {
          if (mode === "p2p") setMode("relay");
        }
      };

      if (isInitiator) {
        var channel = pc.createDataChannel("das-chat", { ordered: true });
        wireDataChannel(channel);
        pc.createOffer().then(function (offer) {
          if (!pc || !active) return;
          return pc.setLocalDescription(offer).then(function () {
            wsSend({ t: "rtc_offer", payload: { type: offer.type, sdp: offer.sdp } });
          });
        }).catch(function () {
          setMode("relay");
        });
      } else {
        pc.ondatachannel = function (ev) {
          if (active && ev.channel) wireDataChannel(ev.channel);
        };
      }
    }

    function flushIce() {
      if (!pc || !pc.remoteDescription) return;
      var list = pendingIce;
      pendingIce = [];
      list.forEach(function (c) {
        pc.addIceCandidate(new RTCIceCandidate(c)).catch(function () {});
      });
    }

    function handleSignal(m) {
      if (!active) return;
      if (m.t === "bin_start" || m.t === "bin_chunk" || m.t === "bin_end") {
        handleInboundControl(m);
        return;
      }
      if (!pc) return;

      if (m.t === "rtc_offer" && m.payload) {
        pc.setRemoteDescription(new RTCSessionDescription(m.payload)).then(function () {
          flushIce();
          return pc.createAnswer();
        }).then(function (ans) {
          if (!pc || !active) return;
          return pc.setLocalDescription(ans).then(function () {
            wsSend({ t: "rtc_answer", payload: { type: ans.type, sdp: ans.sdp } });
          });
        }).catch(function () {
          setMode("relay");
        });
      } else if (m.t === "rtc_answer" && m.payload) {
        pc.setRemoteDescription(new RTCSessionDescription(m.payload)).then(flushIce).catch(function () {
          setMode("relay");
        });
      } else if (m.t === "rtc_ice" && m.payload) {
        if (pc.remoteDescription) {
          pc.addIceCandidate(new RTCIceCandidate(m.payload)).catch(function () {});
        } else {
          pendingIce.push(m.payload);
        }
      }
    }

    function isP2POpen() {
      return mode === "p2p" && !!dc && dc.readyState === "open";
    }

    // Send a chat control/text message over P2P if open, otherwise via WS relay
    function sendChat(obj) {
      if (isP2POpen()) {
        try {
          dc.send(JSON.stringify(obj));
          return "p2p";
        } catch (e) {
          setMode("relay");
        }
      }
      wsSend(obj, true);
      return "relay";
    }

    // Send a binary blob (voice note or view-once photo) in 16 KB chunks over P2P (or WS fallback)
    function sendBinary(meta, blob) {
      return blob.arrayBuffer().then(function (buf) {
        var bytes = new Uint8Array(buf);
        var total = Math.ceil(bytes.byteLength / CHUNK_SIZE);
        var id = String(meta.id);
        var startMsg = {
          t: "bin_start",
          id: id,
          kind: meta.kind || "voice",
          mime: meta.mime || blob.type || "audio/webm",
          dur: Number(meta.dur || 0),
          peaks: meta.peaks || [],
          size: bytes.byteLength,
          total: total
        };

        if (isP2POpen()) {
          dc.send(JSON.stringify(startMsg));
          var idBytes = new TextEncoder().encode(id);
          var idx = 0;

          return new Promise(function (resolve, reject) {
            function pump() {
              if (!isP2POpen()) {
                reject(new Error("p2p_closed"));
                return;
              }
              while (idx < total) {
                if (dc.bufferedAmount > 131072) {
                  dc.onbufferedamountlow = function () {
                    dc.onbufferedamountlow = null;
                    pump();
                  };
                  return;
                }
                var slice = bytes.subarray(idx * CHUNK_SIZE, Math.min(bytes.byteLength, (idx + 1) * CHUNK_SIZE));
                var frame = new Uint8Array(5 + idBytes.length + slice.length);
                new DataView(frame.buffer).setUint32(0, idx, false);
                frame[4] = idBytes.length;
                frame.set(idBytes, 5);
                frame.set(slice, 5 + idBytes.length);
                dc.send(frame.buffer);
                idx++;
              }
              dc.send(JSON.stringify({ t: "bin_end", id: id }));
              resolve("p2p");
            }
            pump();
          }).catch(function () {
            // If P2P dropped mid-transfer, fall back cleanly to WS relay
            return sendBinaryViaRelay(startMsg, bytes, total);
          });
        }

        return sendBinaryViaRelay(startMsg, bytes, total);
      });
    }

    function sendBinaryViaRelay(startMsg, bytes, total) {
      wsSend(startMsg);
      for (var i = 0; i < total; i++) {
        var slice = bytes.subarray(i * CHUNK_SIZE, Math.min(bytes.byteLength, (i + 1) * CHUNK_SIZE));
        wsSend({ t: "bin_chunk", id: startMsg.id, i: i, d: toBase64(slice) });
      }
      wsSend({ t: "bin_end", id: startMsg.id });
      return Promise.resolve("relay");
    }

    return {
      start: start,
      stop: cleanup,
      handleSignal: handleSignal,
      sendChat: sendChat,
      sendBinary: sendBinary,
      getMode: function () { return mode; }
    };
  }

  window.DASRtc = { create: create };
})();
