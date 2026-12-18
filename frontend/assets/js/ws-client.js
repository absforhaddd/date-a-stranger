/* Date-a-Stranger: Resilient WebSocket client (Phase 4: supports devPrint + instant Backup Code reconnect). */
(function () {
  "use strict";

  var PING_MS = 25000;
  var PONG_WAIT_MS = 8000;
  var QUICK_CHECK_MS = 4000;

  function resolveWsUrl(deviceId, devPrint) {
    if (window.DAS_WS_URL) {
      var u = new URL(window.DAS_WS_URL, location.href);
      u.searchParams.set("d", deviceId);
      if (devPrint) u.searchParams.set("p", devPrint);
      return u.toString();
    }
    var proto = location.protocol === "https:" ? "wss:" : "ws:";
    var q = "d=" + encodeURIComponent(deviceId);
    if (devPrint) q += "&p=" + encodeURIComponent(devPrint);
    return proto + "//" + location.host + "/ws?" + q;
  }

  function create(opts) {
    var deviceId = opts.deviceId;
    var devPrint = opts.devPrint || "";
    var onEvent = opts.onEvent || function () {};
    var onStatus = opts.onStatus || function () {};

    var ws = null;
    var stopped = false;
    var everOpen = false;
    var tries = 0;
    var pingT = 0, pongT = 0, retryT = 0, quickT = 0;
    var lastCheck = 0;
    var outbox = [];

    function drop(sock) {
      if (!sock) return;
      var fn = sock.onclose;
      sock.onclose = null;
      sock.onmessage = null;
      try { sock.close(); } catch (e) {}
      if (fn) fn();
    }

    function sendRaw(obj) {
      if (ws && ws.readyState === 1) {
        ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
        return true;
      }
      return false;
    }

    function schedulePing() {
      clearTimeout(pingT);
      pingT = setTimeout(function () {
        if (!sendRaw("ping")) return;
        var current = ws;
        clearTimeout(pongT);
        pongT = setTimeout(function () { drop(current); }, PONG_WAIT_MS);
        schedulePing();
      }, PING_MS);
    }

    function flushOutbox() {
      var pending = outbox;
      outbox = [];
      for (var i = 0; i < pending.length; i++) {
        if (!sendRaw(pending[i])) {
          outbox.push(pending[i]);
        }
      }
    }

    function connect() {
      if (stopped) return;
      clearTimeout(retryT);
      var sock;
      try {
        sock = new WebSocket(resolveWsUrl(deviceId, devPrint));
      } catch (e) {
        onStatus("offline");
        return;
      }
      ws = sock;

      sock.onopen = function () {
        if (ws !== sock) return;
        tries = 0;
        var reconnected = everOpen;
        everOpen = true;
        onStatus(reconnected ? "reconnected" : "connected");
        schedulePing();
        flushOutbox();
      };

      sock.onmessage = function (ev) {
        if (ws !== sock) return;
        if (ev.data === "pong") {
          clearTimeout(pongT);
          clearTimeout(quickT);
          return;
        }
        var data;
        try { data = JSON.parse(ev.data); } catch (e) { return; }
        onEvent(data);
      };

      sock.onclose = function (ev) {
        if (ws !== sock) return;
        ws = null;
        clearTimeout(pingT);
        clearTimeout(pongT);
        clearTimeout(quickT);
        if (stopped) return;
        // If server explicitly closed for ban (4003), do not auto-reconnect loop
        if (ev && ev.code === 4003) {
          stopped = true;
          onStatus("banned");
          return;
        }
        onStatus("reconnecting");
        tries++;
        var wait = Math.min(1000 * Math.pow(2, tries - 1), 8000);
        retryT = setTimeout(connect, Math.round(wait * (0.6 + Math.random() * 0.4)));
      };
    }

    function quickCheck() {
      if (stopped || Date.now() - lastCheck < 2000) return;
      lastCheck = Date.now();
      if (!ws || ws.readyState > 1) {
        if (ws) drop(ws);
        else connect();
        return;
      }
      if (ws.readyState === 1 && sendRaw("ping")) {
        var current = ws;
        clearTimeout(quickT);
        quickT = setTimeout(function () { drop(current); }, QUICK_CHECK_MS);
      }
    }

    document.addEventListener("visibilitychange", function () { if (!document.hidden) quickCheck(); });
    window.addEventListener("online", quickCheck);
    window.addEventListener("pageshow", quickCheck);
    window.addEventListener("focus", quickCheck);

    connect();

    return {
      send: function (obj, queueIfOffline) {
        if (sendRaw(obj)) return true;
        if (queueIfOffline) outbox.push(obj);
        return false;
      },
      isOpen: function () { return !!ws && ws.readyState === 1; },
      reconnectWithDevice: function (newDeviceId) {
        deviceId = newDeviceId;
        stopped = false;
        tries = 0;
        clearTimeout(pingT); clearTimeout(pongT); clearTimeout(retryT); clearTimeout(quickT);
        if (ws) {
          var old = ws;
          ws = null;
          old.onclose = null;
          old.onmessage = null;
          try { old.close(); } catch (e) {}
        }
        connect();
      },
      stop: function () {
        stopped = true;
        clearTimeout(pingT); clearTimeout(pongT); clearTimeout(retryT); clearTimeout(quickT);
        if (ws) { try { ws.close(); } catch (e) {} ws = null; }
      }
    };
  }

  window.DASClient = { create: create };
})();
