/* Date-a-Stranger: Potential Lovers Local Store + 27-Char Crockford Base32 Backup Code (Phase 4).
   - Stores up to 100 Potential Lovers locally in localStorage (nickname + 1-line memory note).
   - Encodes/decodes the 128-bit deviceId into a 27-char Crockford Base32 Backup Code with a 7-bit checksum
     for zero-cost cross-device (Phone <-> PC) sync. */
(function () {
  "use strict";

  var STORAGE_KEY = "das_lovers";
  var MAX_SLOTS = 100;
  var ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

  var DECODE_MAP = {};
  for (var i = 0; i < ALPHABET.length; i++) {
    DECODE_MAP[ALPHABET[i]] = i;
  }
  DECODE_MAP["O"] = 0;
  DECODE_MAP["I"] = 1;
  DECODE_MAP["L"] = 1;

  function checksum7(bytes) {
    var acc = 0x5a;
    for (var i = 0; i < bytes.length; i++) {
      acc = ((acc * 31) + bytes[i] + i) & 0x7f;
    }
    return acc;
  }

  /**
   * Encodes a 32-hex-char (128-bit) deviceId into a 27-char Crockford Base32 string (135 bits = 128 + 7 checksum).
   */
  function encodeBackupCode(hex32) {
    var clean = String(hex32 || "").toLowerCase().replace(/[^a-f0-9]/g, "");
    if (clean.length !== 32) return "";
    var bytes = new Uint8Array(16);
    for (var i = 0; i < 16; i++) {
      bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    var chk = checksum7(bytes);

    // Build 135-bit stream: 128 bits of bytes + 7 bits of checksum
    var bits = [];
    for (var b = 0; b < 16; b++) {
      for (var bit = 7; bit >= 0; bit--) {
        bits.push((bytes[b] >> bit) & 1);
      }
    }
    for (var c = 6; c >= 0; c--) {
      bits.push((chk >> c) & 1);
    }

    var out = "";
    for (var j = 0; j < 27; j++) {
      var val = 0;
      for (var k = 0; k < 5; k++) {
        val = (val << 1) | bits[j * 5 + k];
      }
      out += ALPHABET[val];
    }
    return out;
  }

  /**
   * Formats 27 chars cleanly for easy reading/typing: XXXXX-XXXXX-XXXXX-XXXXX-XXXXXXX
   */
  function formatBackupCode(code27) {
    var s = String(code27 || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (s.length !== 27) return s;
    return s.slice(0, 5) + "-" + s.slice(5, 10) + "-" + s.slice(10, 15) + "-" + s.slice(15, 20) + "-" + s.slice(20, 27);
  }

  /**
   * Decodes a 27-char Crockford Base32 Backup Code back to 32-hex-char deviceId (null if invalid/checksum fails).
   */
  function decodeBackupCode(input) {
    var s = String(input || "").toUpperCase().replace(/[\s\-_]/g, "");
    if (s.length !== 27) return null;

    var bits = [];
    for (var i = 0; i < 27; i++) {
      var v = DECODE_MAP[s[i]];
      if (typeof v !== "number") return null;
      for (var k = 4; k >= 0; k--) {
        bits.push((v >> k) & 1);
      }
    }

    var bytes = new Uint8Array(16);
    for (var b = 0; b < 16; b++) {
      var byteVal = 0;
      for (var bit = 0; bit < 8; bit++) {
        byteVal = (byteVal << 1) | bits[b * 8 + bit];
      }
      bytes[b] = byteVal;
    }

    var chk = 0;
    for (var c = 0; c < 7; c++) {
      chk = (chk << 1) | bits[128 + c];
    }
    if (chk !== checksum7(bytes)) return null;

    var hex = "";
    for (var h = 0; h < 16; h++) {
      hex += bytes[h].toString(16).padStart(2, "0");
    }
    return hex;
  }

  /* ---------- Local Storage Manager ---------- */
  function requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        navigator.storage.persist().catch(function () {});
      }
    } catch (e) {}
  }

  function loadAll() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.slice(0, MAX_SLOTS).map(function (item) {
        return {
          pairId: String(item.pairId || ""),
          name: String(item.name || "Potential Lover").slice(0, 28),
          note: String(item.note || "").slice(0, 90),
          savedAt: Number(item.savedAt || Date.now()),
          online: false,
          inChat: false
        };
      }).filter(function (x) { return Boolean(x.pairId); });
    } catch (e) {
      return [];
    }
  }

  var list = loadAll();

  function persist() {
    try {
      var clean = list.slice(0, MAX_SLOTS).map(function (x) {
        return { pairId: x.pairId, name: x.name, note: x.note, savedAt: x.savedAt };
      });
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch (e) {}
  }

  function getById(pairId) {
    for (var i = 0; i < list.length; i++) {
      if (list[i].pairId === pairId) return list[i];
    }
    return null;
  }

  function upsert(pairId, name, note, savedAt) {
    requestPersistentStorage();
    var existing = getById(pairId);
    var safeName = String(name || "").trim().slice(0, 28) || "Potential Lover";
    var safeNote = String(note || "").trim().slice(0, 90);
    if (existing) {
      existing.name = safeName;
      existing.note = safeNote;
      persist();
      return existing;
    }
    var item = {
      pairId: String(pairId),
      name: safeName,
      note: safeNote,
      savedAt: Number(savedAt || Date.now()),
      online: true,
      inChat: true
    };
    list.unshift(item);
    if (list.length > MAX_SLOTS) list = list.slice(0, MAX_SLOTS);
    persist();
    return item;
  }

  function remove(pairId) {
    list = list.filter(function (x) { return x.pairId !== pairId; });
    persist();
  }

  /**
   * Merges authoritative server pair list + presence into local nickname/note metadata.
   * Preserves local custom names/notes, adds any pairs restored via Backup Code, drops removed pairs.
   */
  function syncFromServer(serverItems) {
    if (!Array.isArray(serverItems)) return list;
    var byId = {};
    for (var i = 0; i < list.length; i++) byId[list[i].pairId] = list[i];

    var next = [];
    for (var j = 0; j < serverItems.length; j++) {
      var s = serverItems[j];
      var prev = byId[s.pairId];
      next.push({
        pairId: String(s.pairId),
        name: prev ? prev.name : "Potential Lover #" + (j + 1),
        note: prev ? prev.note : "",
        savedAt: prev ? prev.savedAt : Number(s.createdAt || Date.now()),
        online: Boolean(s.online),
        inChat: Boolean(s.inChat)
      });
    }
    list = next.slice(0, MAX_SLOTS);
    persist();
    return list;
  }

  function updateStatus(pairId, online, inChat) {
    var item = getById(pairId);
    if (!item) return null;
    item.online = Boolean(online);
    item.inChat = Boolean(inChat);
    return item;
  }

  function getAll() {
    // Sort online first, then most recently saved
    return list.slice().sort(function (a, b) {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return b.savedAt - a.savedAt;
    });
  }

  window.DASLovers = {
    MAX_SLOTS: MAX_SLOTS,
    encodeBackupCode: encodeBackupCode,
    formatBackupCode: formatBackupCode,
    decodeBackupCode: decodeBackupCode,
    getAll: getAll,
    getById: getById,
    upsert: upsert,
    remove: remove,
    syncFromServer: syncFromServer,
    updateStatus: updateStatus,
    count: function () { return list.length; }
  };
})();
