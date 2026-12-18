/* Date-a-Stranger: Minimal Hard-Floor Safety & 128-bit devPrint (Phase 4).
   - Zero nagging word filters on adult, flirty, or casual speech.
   - Strictly guards against: Under-18 self-disclosure (EN/Banglish/Bangla + Bengali digits),
     bKash/Nagad/OTP financial scam advisory (non-blocking), and spam-bot bursts. */
(function () {
  "use strict";

  var BN_DIGITS = {
    "\u09e6": "0", "\u09e7": "1", "\u09e8": "2", "\u09e9": "3", "\u09ea": "4",
    "\u09eb": "5", "\u09ec": "6", "\u09ed": "7", "\u09ee": "8", "\u09ef": "9"
  };

  function normalizeDigits(str) {
    return String(str || "").replace(/[\u09e6-\u09ef]/g, function (ch) {
      return BN_DIGITS[ch] || ch;
    });
  }

  // Strictly explicit under-18 self-disclosure patterns (English, Banglish, Bangla)
  var U18_PATTERNS = [
    /\b(?:i\s*am|i'm|im|my\s+age\s+is|age\s*[:=]?)\s*(1[0-7]|[6-9])\b(?:\s*(?:yo|y\/o|yrs?|years?|bochor|bochhor))?/i,
    /\b(?:ami|amar\s+boyosh|amar\s+boyos|boyosh|boyos)\s*(1[0-7]|[6-9])\b/i,
    /\b(?:class|grade)\s*(?:[1-9]|10|nine|eight|seven|six|five)\b(?:\s*(?:e|a|te|student|pori|pory))?/i,
    /(?:আমার\s+বয়স|আমার\s+বয়স|বয়স|বয়স)\s*(1[0-7]|[6-9])\b/,
    /(?:ক্লাস|শ্রেণি|শ্রেণীতে)\s*(?:[1-9]|10)\b/,
    /\b(?:i\s*am|i'm|im)\s+(?:underage|a\s+minor|in\s+middle\s+school)\b/i
  ];

  // Non-blocking scam / money-solicitation advisory (never blocks chat, just warns recipient)
  var SCAM_PATTERN = /\b(?:bkash|b-?kash|nagad|rocket|upay|flexiload|otp|pin\s+code|password|taka\s+pathao|taka\s+dao|recharge\s+dao|send\s+money|send\s+taka)\b|বিকাশ|নগদ|টাকা\s*পাঠাও|রিচার্জ/i;

  function detectUnderage(text) {
    var norm = normalizeDigits(text);
    for (var i = 0; i < U18_PATTERNS.length; i++) {
      if (U18_PATTERNS[i].test(norm)) return true;
    }
    return false;
  }

  function detectScamAdvisory(text) {
    return SCAM_PATTERN.test(String(text || ""));
  }

  // Lightweight 128-bit browser fingerprint (zero cookies, used strictly for private-tab ban resistance)
  function fnv1a32(str, seed) {
    var h = (seed >>> 0) || 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }

  function getDevPrint() {
    try {
      var cached = sessionStorage.getItem("das_dp");
      if (cached && /^[a-f0-9]{32}$/.test(cached)) return cached;
    } catch (e) {}

    var parts = [
      navigator.userAgent || "",
      navigator.language || "",
      String(screen.width || 0) + "x" + String(screen.height || 0) + "x" + String(screen.colorDepth || 0),
      String(new Date().getTimezoneOffset()),
      String(navigator.hardwareConcurrency || 0),
      String(navigator.maxTouchPoints || 0)
    ];

    try {
      var c = document.createElement("canvas");
      c.width = 120; c.height = 24;
      var ctx = c.getContext("2d");
      if (ctx) {
        ctx.font = "14px sans-serif";
        ctx.fillStyle = "#f43f5e";
        ctx.fillText("DaS-18+", 4, 17);
        parts.push(c.toDataURL().slice(-64));
      }
    } catch (e) {}

    var raw = parts.join("|");
    var fp = fnv1a32(raw, 0x811c9dc5) +
      fnv1a32(raw + ":1", 0x9e3779b1) +
      fnv1a32(raw + ":2", 0x85ebca77) +
      fnv1a32(raw + ":3", 0xc2b2ae3d);

    try { sessionStorage.setItem("das_dp", fp); } catch (e) {}
    return fp;
  }

  // Soft bot-burst tracker (only flags inhuman copy-paste floods, never normal fast typists)
  function createBotWatch() {
    var stamps = [];
    return {
      recordSend: function (len) {
        var now = Date.now();
        stamps = stamps.filter(function (t) { return now - t.at < 4000; });
        stamps.push({ at: now, len: len });
        var longBurst = stamps.filter(function (t) { return t.len >= 120; }).length;
        return longBurst >= 5;
      }
    };
  }

  window.DASSafety = {
    detectUnderage: detectUnderage,
    detectScamAdvisory: detectScamAdvisory,
    getDevPrint: getDevPrint,
    createBotWatch: createBotWatch
  };
})();
