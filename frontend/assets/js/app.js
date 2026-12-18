/* Date-a-Stranger — Phase 4 Main UI Controller (P2P + Voice + Photos + Icebreakers + Potential Lovers + Hard-Floor Safety) */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  /* ---------- Device Identity ---------- */
  function getDeviceId() {
    try {
      var id = localStorage.getItem("das_device");
      if (id && /^[a-f0-9]{32}$/.test(id)) return id;
      var buf = new Uint8Array(16);
      crypto.getRandomValues(buf);
      id = Array.from(buf, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
      localStorage.setItem("das_device", id);
      return id;
    } catch (e) {
      return "dev" + Math.random().toString(16).slice(2) + Date.now().toString(16);
    }
  }
  var deviceId = getDeviceId();
  var devPrint = window.DASSafety ? window.DASSafety.getDevPrint() : '';
  var botWatch = window.DASSafety ? window.DASSafety.createBotWatch() : null;

  /* ---------- Preferences ---------- */
  var prefs = { gender: "o", lookingFor: "any", region: "bd" };
  try {
    var saved = JSON.parse(localStorage.getItem("das_prefs") || "null");
    if (saved && typeof saved === "object") {
      if (saved.gender === "m" || saved.gender === "f" || saved.gender === "o") prefs.gender = saved.gender;
      if (saved.lookingFor === "any" || saved.lookingFor === "m" || saved.lookingFor === "f") prefs.lookingFor = saved.lookingFor;
      if (saved.region === "bd" || saved.region === "world") prefs.region = saved.region;
    }
  } catch (e) {}

  function savePrefs() {
    try { localStorage.setItem("das_prefs", JSON.stringify(prefs)); } catch (e) {}
    paintSidebarPrefs();
  }

  function bindSegmented(groupId, key) {
    var el = $(groupId);
    if (!el) return;
    function sync() {
      el.querySelectorAll(".seg-btn").forEach(function (btn) {
        var on = btn.getAttribute("data-val") === prefs[key];
        btn.classList.toggle("is-selected", on);
        btn.setAttribute("aria-checked", on ? "true" : "false");
      });
    }
    sync();
    el.addEventListener("click", function (e) {
      var btn = e.target.closest(".seg-btn");
      if (!btn) return;
      prefs[key] = btn.getAttribute("data-val");
      sync();
      savePrefs();
    });
  }
  bindSegmented("pref-gender", "gender");
  bindSegmented("pref-looking", "lookingFor");
  bindSegmented("pref-region", "region");

  var GENDER_LABEL = { m: "Male", f: "Female", o: "Other" };
  var LOOK_LABEL = { any: "Anyone", m: "Male", f: "Female" };
  function paintSidebarPrefs() {
    var el = $("side-prefs-text");
    if (!el) return;
    var reg = prefs.region === "bd" ? "Bangladesh" : "Worldwide";
    el.textContent = GENDER_LABEL[prefs.gender] + " → " + LOOK_LABEL[prefs.lookingFor] + " · " + reg;
  }
  paintSidebarPrefs();

  /* ---------- Theme Toggle ---------- */
  function updateThemeMeta() {
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", dark ? "#0d0912" : "#fdf7f8");
    var lbl = $("menu-theme-label");
    if (lbl) lbl.textContent = dark ? "Switch to light mode" : "Switch to dark mode";
  }
  updateThemeMeta();

  document.querySelectorAll(".theme-btn").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-theme");
      var next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("das_theme", next); } catch (e) {}
      updateThemeMeta();
      closeMenu();
    });
  });

  /* ---------- Toast ---------- */
  var toastEl = $("toast"), toastT = 0;
  function toast(msg) {
    if (!msg) return;
    clearTimeout(toastT);
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastT = setTimeout(function () { toastEl.hidden = true; }, 2800);
  }

  /* ---------- Web Audio Synthesized Chimes ---------- */
  var soundOn = false;
  try { soundOn = localStorage.getItem("das_sound") === "on"; } catch (e) {}
  var audioCtx = null;

  function paintSoundBtn() {
    var b = $("menu-sound");
    b.setAttribute("aria-pressed", soundOn ? "true" : "false");
    b.querySelector(".mi-label").textContent = soundOn ? "Sound: on" : "Sound: off";
  }
  paintSoundBtn();

  function playChime(kind) {
    if (!soundOn) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      var now = audioCtx.currentTime;
      osc.type = "sine";
      if (kind === "match") {
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.14);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now); osc.stop(now + 0.25);
      } else if (kind === "in") {
        osc.frequency.setValueAtTime(660, now);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
        osc.start(now); osc.stop(now + 0.15);
      } else {
        osc.frequency.setValueAtTime(440, now);
        gain.gain.setValueAtTime(0.04, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.start(now); osc.stop(now + 0.1);
      }
    } catch (e) {}
  }

  $("menu-sound").addEventListener("click", function () {
    soundOn = !soundOn;
    try { localStorage.setItem("das_sound", soundOn ? "on" : "off"); } catch (e) {}
    paintSoundBtn();
    if (soundOn) playChime("send");
  });

  /* ---------- Privacy-Safe Desktop Notifications (PC only) ---------- */
  var baseTitle = document.title;
  var unreadAway = 0;
  var canNotify = "Notification" in window && window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  var notifyOn = false;
  var notifyBtn = $("menu-notify");
  if (canNotify) {
    notifyBtn.hidden = false;
    try { notifyOn = localStorage.getItem("das_notify") === "on" && Notification.permission === "granted"; } catch (e) {}
    paintNotifyBtn();
    notifyBtn.addEventListener("click", function () {
      if (notifyOn) {
        notifyOn = false;
        try { localStorage.setItem("das_notify", "off"); } catch (e) {}
        paintNotifyBtn();
        return;
      }
      Notification.requestPermission().then(function (p) {
        notifyOn = p === "granted";
        try { localStorage.setItem("das_notify", notifyOn ? "on" : "off"); } catch (e) {}
        paintNotifyBtn();
        if (!notifyOn) toast("Allow notifications in your browser to enable alerts.");
      });
    });
  }
  function paintNotifyBtn() {
    notifyBtn.setAttribute("aria-pressed", notifyOn ? "true" : "false");
    notifyBtn.querySelector(".mi-label").textContent = notifyOn ? "Desktop alerts: on" : "Desktop alerts: off";
  }
  function bumpAwayAlert(kind) {
    if (!document.hidden) return;
    unreadAway++;
    document.title = "(" + unreadAway + ") New message — Date-a-Stranger";
    if (notifyOn && Notification.permission === "granted") {
      try {
        var body = kind === "match" ? "You matched with a date!"
          : kind === "voice" ? "New voice note waiting"
          : kind === "photo" ? "New view-once photo waiting"
          : "New message waiting";
        var n = new Notification("Date-a-Stranger", { body: body, tag: "das-alert", silent: true });
        n.onclick = function () { window.focus(); n.close(); };
      } catch (e) {}
    }
  }

  /* ---------- Screens & Mobile Soft-Keyboard Viewport Lock ---------- */
  var screens = { home: $("screen-home"), gate: $("screen-gate"), chat: $("screen-chat") };
  var currentScreen = "home";
  function showScreen(name) {
    currentScreen = name;
    Object.keys(screens).forEach(function (k) {
      screens[k].hidden = k !== name;
    });
    if (name === "chat") syncViewportHeight();
  }

  function syncViewportHeight() {
    if (currentScreen !== "chat") return;
    if (window.visualViewport) {
      screens.chat.style.height = Math.round(window.visualViewport.height) + "px";
      window.scrollTo(0, 0);
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewportHeight);
  }

  /* ---------- Live Online Counter Animation ---------- */
  var shownOnline = 0, targetOnline = 0, countRaf = 0;
  function setOnlineCount(n) {
    if (typeof n !== "number" || n < 0) return;
    targetOnline = n;
    if (!shownOnline) {
      shownOnline = n;
      renderOnline(n);
      return;
    }
    cancelAnimationFrame(countRaf);
    var start = shownOnline, diff = targetOnline - start, t0 = performance.now();
    function step(now) {
      var p = Math.min(1, (now - t0) / 380);
      shownOnline = Math.round(start + diff * p);
      renderOnline(shownOnline);
      if (p < 1) countRaf = requestAnimationFrame(step);
    }
    countRaf = requestAnimationFrame(step);
  }
  function renderOnline(n) {
    var txt = n.toLocaleString();
    $("online-count").textContent = txt;
    var side = $("side-online-count");
    if (side) side.textContent = txt;
  }

  /* ---------- Chat State ---------- */
  var state = "idle"; // idle | waiting | chatting | ended
  var chatId = null;
  var myLastMsgEl = null;
  var lastTheirId = null;
  var seenSentId = null;
  var msgMap = {}; // id -> { el, text, who, photoBlob?, photoBtn?, photoOpened? }
  var replyTo = null;
  var nextArmed = false, nextArmT = 0;
  var typingT = 0, lastTypOut = 0;
  var photoState = "off"; // off | req_out | req_in | on
  var currentLoverPairId = null;
  var loverReqState = "none"; // none | unlocked | sent | recv | saved
  var scamWarnShown = false;
  var activeInvite = null;
  var editingPairId = null;

  var messagesEl = $("messages");
  var waitingEl = $("waiting-view");
  var typingEl = $("typing");
  var typingText = $("typing-text");
  var endedBar = $("ended-bar");
  var replyBar = $("reply-bar");
  var icePop = $("ice-pop");
  var recBar = $("rec-bar");
  var composerEl = $("composer");
  var inputEl = $("msg-input");
  var sendBtn = $("btn-send");
  var voiceBtn = $("btn-voice");
  var iceBtn = $("btn-ice");
  var photoBtn = $("btn-photo");
  var photoFileInput = $("photo-file");
  var nextBtn = $("btn-next");
  var nextLbl = $("btn-next-label");
  var connBanner = $("conn-banner");
  var transportPill = $("transport-pill");
  var dropOverlay = $("drop-overlay");

  function syncLoverMenuState() {
    var btn = $("menu-lover-req");
    var lbl = $("menu-lover-label");
    if (!btn || !lbl) return;
    if (state !== "chatting") {
      btn.disabled = true;
      lbl.textContent = "💖 Send Date Request";
    } else if (currentLoverPairId || loverReqState === "saved") {
      btn.disabled = true;
      lbl.textContent = "💖 Already Potential Lovers";
    } else if (loverReqState === "sent") {
      btn.disabled = true;
      lbl.textContent = "💖 Date Request Sent";
    } else if (loverReqState === "recv") {
      btn.disabled = false;
      lbl.textContent = "💖 Accept Date Request";
    } else {
      btn.disabled = false;
      lbl.textContent = "💖 Send Date Request";
    }
  }

    function setPhotoState(next) {
    photoState = next;
    photoBtn.classList.toggle("is-unlocked", next === "on");
    photoBtn.title = next === "on"
      ? "Send view-once photo (click, drag-and-drop, or Ctrl+V)"
      : "Request mutual view-once photo sharing";
  }

  function paintTransport(mode) {
    if (state !== "chatting") {
      transportPill.hidden = true;
      return;
    }
    if (mode === "p2p") {
      transportPill.textContent = "Direct P2P";
      transportPill.classList.remove("is-relay");
      transportPill.hidden = false;
      $("peer-status").textContent = "Connected · Direct P2P encrypted";
    } else if (mode === "connecting") {
      transportPill.textContent = "Upgrading P2P…";
      transportPill.classList.add("is-relay");
      transportPill.hidden = false;
      $("peer-status").textContent = "Connected · Live chat";
    } else {
      transportPill.textContent = "Relay";
      transportPill.classList.add("is-relay");
      transportPill.hidden = false;
      $("peer-status").textContent = "Connected · Live relay";
    }
  }

  function setChatUI(nextState) {
    state = nextState;
    disarmNext();
    closeReactBar();
    closeIcePop();
    clearReply();
    setPhotoState("off");
    loverReqState = "none";
    scamWarnShown = false;
    if ($("scam-banner")) $("scam-banner").hidden = true;
    if ($("lover-req-bar")) $("lover-req-bar").hidden = true;
    window.DASPhoto.closeViewer($("dlg-photo-view"), $("pv-canvas"));
    if (voiceRec.isRecording()) voiceRec.stop(true);
    setRecordingUI(false);
    typingEl.hidden = true;
    dropOverlay.hidden = true;

    if (nextState !== "chatting") {
      rtc.stop();
      transportPill.hidden = true;
      if (nextState === "waiting" || nextState === "idle") {
        window.DASVoice.revokeAll();
      }
    }

    var enableTools = nextState === "chatting";
    inputEl.disabled = !enableTools;
    sendBtn.disabled = !enableTools;
    voiceBtn.disabled = !enableTools;
    iceBtn.disabled = !enableTools;
    photoBtn.disabled = !enableTools;

    if (nextState === "waiting") {
      waitingEl.hidden = false;
      messagesEl.hidden = true;
      endedBar.hidden = true;
      $("btn-expand").hidden = true;
      $("peer-title").textContent = "Finding someone...";
      $("peer-avatar").textContent = "?";
      $("peer-tag").hidden = true;
      $("peer-status").textContent = "Searching match queue";
      $("waiting-sub").textContent = GENDER_LABEL[prefs.gender] + " looking for " + LOOK_LABEL[prefs.lookingFor] + " (" + (prefs.region === "bd" ? "Bangladesh" : "Worldwide") + ")";
      nextLbl.textContent = "Cancel";
    } else if (nextState === "chatting") {
      waitingEl.hidden = true;
      messagesEl.hidden = false;
      endedBar.hidden = true;
      messagesEl.textContent = "";
      msgMap = {};
      myLastMsgEl = null;
      lastTheirId = null;
      seenSentId = null;
      nextLbl.textContent = "Next";
      if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        inputEl.focus();
      }
    } else if (nextState === "ended") {
      waitingEl.hidden = true;
      messagesEl.hidden = false;
      endedBar.hidden = false;
      nextLbl.textContent = "New";
      $("peer-status").textContent = "Disconnected";
    }
  }

  function addSystemNote(text) {
    var div = document.createElement("div");
    div.className = "sys-note";
    div.textContent = text;
    messagesEl.appendChild(div);
    scrollBottom();
  }

  function scrollBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  /* ---------- Conversation Starters (4 Tabs x 4 Pickable Messages into Composer) ---------- */
  var activeIceTab = "playful";
  var iceTabsEl = $("ice-tabs");
  var iceListEl = $("ice-list");

  function renderIcePicker(tabId) {
    if (!window.DASIcebreakers || !iceTabsEl || !iceListEl) return;
    var cats = window.DASIcebreakers.CATEGORIES;
    if (tabId) activeIceTab = tabId;
    var current = cats[0];
    iceTabsEl.textContent = "";
    cats.forEach(function (c) {
      if (c.id === activeIceTab) current = c;
      var tBtn = document.createElement("button");
      tBtn.type = "button";
      tBtn.className = "ice-tab" + (c.id === activeIceTab ? " is-active" : "");
      tBtn.textContent = c.label;
      tBtn.setAttribute("role", "tab");
      tBtn.setAttribute("aria-selected", c.id === activeIceTab ? "true" : "false");
      tBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        renderIcePicker(c.id);
      });
      iceTabsEl.appendChild(tBtn);
    });

    iceListEl.textContent = "";
    current.prompts.forEach(function (line) {
      var pBtn = document.createElement("button");
      pBtn.type = "button";
      pBtn.className = "ice-opt";
      pBtn.textContent = line;
      pBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        inputEl.value = line;
        inputEl.style.height = "auto";
        inputEl.style.height = Math.min(120, inputEl.scrollHeight) + "px";
        closeIcePop();
        inputEl.focus();
      });
      iceListEl.appendChild(pBtn);
    });
  }

  function closeIcePop() { icePop.hidden = true; }
  function openIcePop(tabId) {
    if (state !== "chatting") {
      toast("Match with someone first to pick a starter.");
      return;
    }
    renderIcePicker(tabId || activeIceTab);
    icePop.hidden = false;
  }
  function toggleIcePop() {
    if (state !== "chatting") return;
    if (icePop.hidden) openIcePop(activeIceTab);
    else closeIcePop();
  }
  iceBtn.addEventListener("click", function (e) {
    e.stopPropagation();
    toggleIcePop();
  });
  if ($("btn-ice-close")) {
    $("btn-ice-close").addEventListener("click", function (e) {
      e.stopPropagation();
      closeIcePop();
    });
  }
  document.querySelectorAll("[data-ice-tab]").forEach(function (btn) {
    btn.addEventListener("click", function (e) {
      e.stopPropagation();
      openIcePop(btn.getAttribute("data-ice-tab"));
    });
  });

  /* ---------- Mutual Opt-In View-Once P2P Photo Sharing ---------- */
  function photoUnlockedNote() {
    var isDesktop = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    return isDesktop
      ? "One-time photos enabled — tap camera, drag & drop, or Ctrl+V."
      : "One-time photos enabled — tap the camera icon to send.";
  }

  function showPhotoConsentCard() {
    var card = document.createElement("div");
    card.className = "consent-card";
    var p = document.createElement("p");
    p.textContent = "Your date wants to send a one-time photo.";
    var actions = document.createElement("div");
    actions.className = "consent-actions";

    var deny = document.createElement("button");
    deny.type = "button";
    deny.className = "btn btn-ghost";
    deny.textContent = "Decline";
    deny.addEventListener("click", function () {
      card.remove();
      setPhotoState("off");
      rtc.sendChat({ t: "photo_deny" });
      addSystemNote("You declined one-time photos.");
    });

    var allow = document.createElement("button");
    allow.type = "button";
    allow.className = "btn btn-primary";
    allow.textContent = "Allow";
    allow.addEventListener("click", function () {
      card.remove();
      setPhotoState("on");
      rtc.sendChat({ t: "photo_allow" });
      addSystemNote(photoUnlockedNote());
    });

    actions.appendChild(deny);
    actions.appendChild(allow);
    card.appendChild(p);
    card.appendChild(actions);
    messagesEl.appendChild(card);
    scrollBottom();
  }

  photoBtn.addEventListener("click", function () {
    if (state !== "chatting") return;
    if (photoState === "on") {
      photoFileInput.value = "";
      photoFileInput.click();
    } else if (photoState === "req_out") {
      toast("Waiting for your date to allow one-time photos...");
    } else if (photoState === "req_in") {
      setPhotoState("on");
      rtc.sendChat({ t: "photo_allow" });
      addSystemNote(photoUnlockedNote());
    } else {
      setPhotoState("req_out");
      rtc.sendChat({ t: "photo_req" });
      addSystemNote("Asked your date to enable one-time photos.");
    }
  });

  function sendPhotoFile(file) {
    if (state !== "chatting") return;
    if (photoState !== "on") {
      toast("Tap the camera icon to enable one-time photos first.");
      return;
    }
    toast("Preparing one-time photo...");
    window.DASPhoto.compressImage(file).then(function (res) {
      if (state !== "chatting") return;
      var id = newMsgId();
      appendPhotoMessage(id, null, "me");
      playChime("send");
      rtc.sendBinary({ id: id, kind: "photo", mime: res.mime, dur: 0, peaks: [] }, res.blob).then(function (m) { if (m === "p2p") client.send({ t: "bond_tick" }); });
    }).catch(function (err) {
      toast(err && err.message ? err.message : "Could not send photo.");
    });
  }

  photoFileInput.addEventListener("change", function () {
    if (photoFileInput.files && photoFileInput.files[0]) {
      sendPhotoFile(photoFileInput.files[0]);
    }
  });

  // PC Drag-and-Drop onto chat container
  var chatMain = $("chat-main");
  var dragDepth = 0;
  chatMain.addEventListener("dragenter", function (e) {
    if (state !== "chatting" || !e.dataTransfer || !e.dataTransfer.types || Array.from(e.dataTransfer.types).indexOf("Files") < 0) return;
    e.preventDefault();
    dragDepth++;
    dropOverlay.hidden = false;
  });
  chatMain.addEventListener("dragover", function (e) {
    if (state !== "chatting") return;
    e.preventDefault();
  });
  chatMain.addEventListener("dragleave", function () {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.hidden = true;
  });
  chatMain.addEventListener("drop", function (e) {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.hidden = true;
    if (state !== "chatting") return;
    var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f && /^image\//.test(f.type)) sendPhotoFile(f);
  });

  // PC Ctrl+V Clipboard Image Paste inside composer
  inputEl.addEventListener("paste", function (e) {
    if (state !== "chatting" || !e.clipboardData || !e.clipboardData.items) return;
    var items = e.clipboardData.items;
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf("image/") === 0) {
        var f = items[i].getAsFile();
        if (f) {
          e.preventDefault();
          sendPhotoFile(f);
          return;
        }
      }
    }
  });

  var WA_ONE_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a10 10 0 0 1 0 20"/><path d="M12 2a10 10 0 0 0 0 20" stroke-dasharray="3.2 3.2"/><path d="M10.5 9.2L12 8v8"/></svg>';
  var WA_OPENED_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" stroke-dasharray="3.2 3.2"/><path d="M8.5 12.2l2.3 2.3 4.7-4.8"/></svg>';

  function setPhotoBtnVisual(btn, opened, who) {
    btn.classList.toggle("is-opened", !!opened);
    if (opened) {
      btn.innerHTML = WA_OPENED_ICON + "<span>Opened</span>";
    } else if (who === "me") {
      btn.innerHTML = WA_ONE_ICON + "<span>Photo</span>";
    } else {
      btn.innerHTML = WA_ONE_ICON + '<span>Photo</span><span class="wa-photo-sub">· Hold to view</span>';
    }
  }

  function appendPhotoMessage(id, blob, who) {
    if (msgMap[id]) return;

    var row = document.createElement("div");
    row.className = "msg-row " + (who === "me" ? "is-me" : "is-them");
    row.dataset.id = id;

    var bubble = document.createElement("div");
    bubble.className = "bubble is-photo-bubble";
    bubble.tabIndex = 0;

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "wa-photo-btn";
    setPhotoBtnVisual(btn, false, who);
    if (who === "me") btn.disabled = true;

    bubble.appendChild(btn);
    row.appendChild(bubble);
    attachRowInteractions(row, bubble, id);
    messagesEl.appendChild(row);

    var rec = {
      el: row,
      text: "Photo",
      who: who,
      reactMe: null,
      reactThem: null,
      seen: false,
      unsent: false,
      photoBlob: blob,
      photoBtn: btn,
      photoOpened: false
    };
    msgMap[id] = rec;

    if (who === "them" && blob) {
      btn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (rec.unsent || rec.photoOpened || !rec.photoBlob) return;
        var b = rec.photoBlob;
        rec.photoBlob = null;
        rec.photoOpened = true;
        btn.disabled = true;
        setPhotoBtnVisual(btn, true, "them");
        rtc.sendChat({ t: "photo_opened", id: id });
        window.DASPhoto.openViewer({
          dialogEl: $("dlg-photo-view"),
          canvasEl: $("pv-canvas"),
          stageEl: $("pv-stage"),
          veilEl: $("pv-veil"),
          barEl: $("pv-bar"),
          countEl: $("pv-count"),
          blob: b,
          onCaptureAttempt: function () {
            rtc.sendChat({ t: "photo_capture_warn" });
            toast("Photo hidden for privacy.");
          }
        });
      });
    }

    if (who === "me") {
      myLastMsgEl = rec;
      paintReceipt();
    } else {
      lastTheirId = id;
      sendSeenIfVisible();
    }
    scrollBottom();
  }

  /* ---------- Reactions ---------- */
  var EMOJI = { heart: "❤️", laugh: "😂", fire: "🔥", wow: "😮", plead: "🥺", like: "👍" };
  var reactBar = $("react-bar");
  var reactTargetId = null;

  function openReactBar(msgId, anchorEl) {
    if (state !== "chatting") return;
    if (reactTargetId === msgId && !reactBar.hidden) {
      closeReactBar();
      return;
    }
    var targetRec = msgMap[msgId];
    if (!targetRec || targetRec.unsent) return;
    reactTargetId = msgId;
    var showUnsend = targetRec.who === "me";
    if ($("btn-unsend-msg")) $("btn-unsend-msg").hidden = !showUnsend;
    if ($("react-unsend-sep")) $("react-unsend-sep").hidden = !showUnsend;
    reactBar.hidden = false;
    var r = anchorEl.getBoundingClientRect();
    var bw = reactBar.offsetWidth || 240;
    var left = Math.max(10, Math.min(window.innerWidth - bw - 10, r.left + r.width / 2 - bw / 2));
    var top = r.top - 52;
    if (top < 64) top = r.bottom + 8;
    reactBar.style.left = Math.round(left) + "px";
    reactBar.style.top = Math.round(top) + "px";
  }

  function closeReactBar() {
    reactBar.hidden = true;
    reactTargetId = null;
  }

  function applyUnsend(msgId, byMe) {
    var rec = msgMap[msgId];
    if (!rec || rec.unsent) return;
    rec.unsent = true;
    rec.photoBlob = null;
    rec.reactMe = null;
    rec.reactThem = null;
    rec.text = byMe ? "You unsent a message" : "Your date unsent a message";
    var bubble = rec.el.querySelector(".bubble");
    if (bubble) {
      bubble.className = "bubble is-unsent";
      bubble.textContent = rec.text;
    }
    var acts = rec.el.querySelector(".msg-actions");
    if (acts) acts.remove();
    rec.el.classList.remove("has-react");
    if (replyTo && replyTo.id === msgId) clearReply();
  }

  function unsendMessage(msgId) {
    var rec = msgMap[msgId];
    if (!rec || rec.who !== "me" || rec.unsent || state !== "chatting") return;
    applyUnsend(msgId, true);
    rtc.sendChat({ t: "unsend", id: msgId });
    closeReactBar();
  }

  if ($("btn-unsend-msg")) {
    $("btn-unsend-msg").addEventListener("click", function (e) {
      e.stopPropagation();
      if (reactTargetId) unsendMessage(reactTargetId);
    });
  }

  reactBar.addEventListener("click", function (e) {
    var btn = e.target.closest("button[data-r]");
    if (!btn || !reactTargetId) return;
    var key = btn.getAttribute("data-r");
    var rec = msgMap[reactTargetId];
    if (!rec) return;
    var nextR = rec.reactMe === key ? "" : key;
    rec.reactMe = nextR || null;
    paintReacts(rec);
    rtc.sendChat({ t: "react", id: reactTargetId, r: nextR });
    closeReactBar();
  });

  document.addEventListener("click", function (e) {
    if (!reactBar.hidden && !e.target.closest("#react-bar") && !e.target.closest(".bubble") && !e.target.closest(".msg-act-btn")) {
      closeReactBar();
    }
    if (!icePop.hidden && !e.target.closest("#ice-pop") && !e.target.closest("#btn-ice")) {
      closeIcePop();
    }
    if (!$("chat-menu").hidden && !e.target.closest(".menu-wrap")) {
      closeMenu();
    }
  });

  function paintReacts(rec) {
    var row = rec.el;
    var bubble = row.querySelector(".bubble");
    var box = bubble.querySelector(".reacts");
    var list = [];
    if (rec.reactThem && EMOJI[rec.reactThem]) list.push(rec.reactThem);
    if (rec.reactMe && EMOJI[rec.reactMe]) list.push(rec.reactMe);
    if (!list.length) {
      if (box) box.remove();
      row.classList.remove("has-react");
      return;
    }
    if (!box) {
      box = document.createElement("span");
      box.className = "reacts";
      bubble.appendChild(box);
    }
    var txt = list.length === 2 && list[0] === list[1]
      ? EMOJI[list[0]] + "2"
      : list.map(function (k) { return EMOJI[k]; }).join("");
    if (box.textContent !== txt) {
      box.textContent = txt;
      box.classList.remove("is-pop");
      void box.offsetWidth;
      box.classList.add("is-pop");
    }
    row.classList.add("has-react");
  }

  /* ---------- Reply ---------- */
  function startReply(msgId) {
    if (state !== "chatting") return;
    var rec = msgMap[msgId];
    if (!rec) return;
    replyTo = { id: msgId, text: rec.text, who: rec.who };
    $("reply-who").textContent = rec.who === "me" ? "Replying to yourself" : "Replying to Your Date";
    $("reply-text").textContent = rec.text;
    replyBar.hidden = false;
    inputEl.focus();
  }
  function clearReply() {
    replyTo = null;
    replyBar.hidden = true;
  }
  $("reply-cancel").addEventListener("click", clearReply);

  /* ---------- Render Message Bubble (Text or Voice Note) ---------- */
  function attachRowInteractions(row, bubble, id) {
    var actions = document.createElement("div");
    actions.className = "msg-actions";

    var replyBtn = document.createElement("button");
    replyBtn.type = "button";
    replyBtn.className = "msg-act-btn";
    replyBtn.title = "Reply";
    replyBtn.setAttribute("aria-label", "Reply");
    replyBtn.textContent = "↩";
    replyBtn.addEventListener("click", function (e) { e.stopPropagation(); startReply(id); });

    var reactBtn = document.createElement("button");
    reactBtn.type = "button";
    reactBtn.className = "msg-act-btn";
    reactBtn.title = "React";
    reactBtn.setAttribute("aria-label", "React");
    reactBtn.textContent = "☺";
    reactBtn.addEventListener("click", function (e) { e.stopPropagation(); openReactBar(id, bubble); });

    actions.appendChild(replyBtn);
    actions.appendChild(reactBtn);
    if (row.classList.contains("is-me")) {
      var unsendBtn = document.createElement("button");
      unsendBtn.type = "button";
      unsendBtn.className = "msg-act-btn";
      unsendBtn.title = "Unsend";
      unsendBtn.setAttribute("aria-label", "Unsend message");
      unsendBtn.textContent = "✕";
      unsendBtn.addEventListener("click", function (e) { e.stopPropagation(); unsendMessage(id); });
      actions.appendChild(unsendBtn);
    }
    row.appendChild(actions);

    bubble.addEventListener("click", function () {
      if (window.getSelection && String(window.getSelection()).length > 0) return;
      openReactBar(id, bubble);
    });

    // Mobile right-swipe to reply
    var sx = 0, sy = 0, swiping = false;
    row.addEventListener("pointerdown", function (e) {
      if (e.pointerType !== "touch") return;
      sx = e.clientX; sy = e.clientY; swiping = true;
    });
    row.addEventListener("pointermove", function (e) {
      if (!swiping || e.pointerType !== "touch") return;
      var dx = e.clientX - sx, dy = Math.abs(e.clientY - sy);
      if (dy > 24 && dx < 20) { swiping = false; row.style.transform = ""; return; }
      if (dx > 10 && dx < 72) {
        row.style.transform = "translateX(" + Math.round(dx * 0.65) + "px)";
      }
    });
    function endSwipe(e) {
      if (!swiping) return;
      swiping = false;
      var dx = (e && e.clientX ? e.clientX - sx : 0);
      row.style.transform = "";
      if (dx >= 48) {
        if (navigator.vibrate) try { navigator.vibrate(12); } catch (x) {}
        startReply(id);
      }
    }
    row.addEventListener("pointerup", endSwipe);
    row.addEventListener("pointercancel", function () { swiping = false; row.style.transform = ""; });
  }

  function appendMessage(id, text, who, replyId) {
    if (msgMap[id]) return;

    var row = document.createElement("div");
    row.className = "msg-row " + (who === "me" ? "is-me" : "is-them");
    row.dataset.id = id;

    var bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.tabIndex = 0;

    if (replyId && msgMap[replyId]) {
      var q = document.createElement("div");
      q.className = "msg-quote";
      q.textContent = (msgMap[replyId].who === "me" ? "You: " : "Your Date: ") + msgMap[replyId].text;
      bubble.appendChild(q);
    }

    var bodySpan = document.createElement("span");
    bodySpan.textContent = text;
    bubble.appendChild(bodySpan);

    row.appendChild(bubble);
    attachRowInteractions(row, bubble, id);
    messagesEl.appendChild(row);

    var rec = { el: row, text: text, who: who, reactMe: null, reactThem: null, seen: false };
    msgMap[id] = rec;

    if (who === "me") {
      myLastMsgEl = rec;
      paintReceipt();
    } else {
      lastTheirId = id;
      sendSeenIfVisible();
    }
    scrollBottom();
  }

  function appendVoiceMessage(id, blob, durSec, peaks, who) {
    if (msgMap[id]) return;

    var row = document.createElement("div");
    row.className = "msg-row " + (who === "me" ? "is-me" : "is-them");
    row.dataset.id = id;

    var bubble = document.createElement("div");
    bubble.className = "bubble is-voice";
    bubble.tabIndex = 0;

    var player = window.DASVoice.createPlayerEl(blob, durSec, peaks);
    bubble.appendChild(player);

    row.appendChild(bubble);
    attachRowInteractions(row, bubble, id);
    messagesEl.appendChild(row);

    var label = "🎤 Voice note (" + window.DASVoice.formatDur(durSec) + ")";
    var rec = { el: row, text: label, who: who, reactMe: null, reactThem: null, seen: false };
    msgMap[id] = rec;

    if (who === "me") {
      myLastMsgEl = rec;
      paintReceipt();
    } else {
      lastTheirId = id;
      sendSeenIfVisible();
    }
    scrollBottom();
  }

  function paintReceipt() {
    var old = messagesEl.querySelector(".receipt");
    if (old) old.remove();
    if (!myLastMsgEl) return;
    var r = document.createElement("div");
    r.className = "receipt";
    r.textContent = myLastMsgEl.seen ? "Seen" : "Sent";
    messagesEl.appendChild(r);
    scrollBottom();
  }

  function sendSeenIfVisible() {
    if (document.hidden || state !== "chatting" || !lastTheirId || seenSentId === lastTheirId) return;
    rtc.sendChat({ t: "seen", id: lastTheirId });
    seenSentId = lastTheirId;
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) {
      unreadAway = 0;
      document.title = baseTitle;
      sendSeenIfVisible();
    }
  });

  /* ---------- Cross-Device WhatsApp-Style Voice Note Recording ---------- */
  var recMeterBars = Array.from($("rec-meter").querySelectorAll("i"));
  var recLockPill = $("rec-lock-pill");
  var touchRecLocked = false;
  var touchStartX = 0, touchStartY = 0, touchActive = false;

  function setRecordingUI(mode, hint) {
    // mode: false | "off" | true | "hold" | "locked"
    var on = Boolean(mode && mode !== "off");
    var isHold = mode === "hold";
    recBar.hidden = !on;
    recBar.classList.toggle("is-hold", on && isHold);
    recBar.classList.toggle("is-locked", on && !isHold);
    if (recLockPill) recLockPill.hidden = !(on && isHold);
    voiceBtn.classList.toggle("is-recording", on);
    if (on) {
      closeIcePop();
      if (isHold || $("rec-timer").textContent === "") $("rec-timer").textContent = "0:00";
      $("rec-hint").textContent = hint || "◀ Slide left to cancel";
    }
  }

  var voiceRec = window.DASVoice.createRecorder({
    onStart: function () {
      if (state !== "chatting") { voiceRec.stop(true); return; }
      rtc.sendChat({ t: "rec", on: true });
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) {}
    },
    onTick: function (elapsedMs, level) {
      $("rec-timer").textContent = window.DASVoice.formatDur(elapsedMs / 1000);
      for (var i = 0; i < recMeterBars.length; i++) {
        var wave = Math.max(18, Math.min(100, Math.round(level * (0.55 + 0.45 * Math.sin(elapsedMs / 140 + i)))));
        recMeterBars[i].style.height = wave + "%";
      }
    },
    onComplete: function (res) {
      setRecordingUI(false);
      rtc.sendChat({ t: "rec", on: false });
      if (state !== "chatting") return;
      var id = newMsgId();
      appendVoiceMessage(id, res.blob, res.dur, res.peaks, "me");
      playChime("send");
      rtc.sendBinary({ id: id, kind: "voice", mime: res.mime, dur: res.dur, peaks: res.peaks }, res.blob).then(function (m) { if (m === "p2p") client.send({ t: "bond_tick" }); });
    },
    onCancel: function (reason) {
      setRecordingUI(false);
      rtc.sendChat({ t: "rec", on: false });
      if (reason) toast(reason);
    },
    onError: function (msg) {
      setRecordingUI(false);
      rtc.sendChat({ t: "rec", on: false });
      toast(msg);
    }
  });

  voiceBtn.addEventListener("pointerdown", function (e) {
    if (state !== "chatting" || voiceBtn.disabled) return;
    e.preventDefault();
    if (e.pointerType === "touch") {
      touchActive = true;
      touchRecLocked = false;
      touchStartX = e.clientX;
      touchStartY = e.clientY;
      setRecordingUI("hold", "◀ Slide left to cancel");
      voiceRec.start();
    } else {
      touchActive = false;
      touchRecLocked = true;
      setRecordingUI("locked");
      voiceRec.start();
    }
  });

  window.addEventListener("pointermove", function (e) {
    if (!touchActive || touchRecLocked) return;
    var dx = touchStartX - e.clientX;
    var dy = touchStartY - e.clientY;
    if (dx >= 65) {
      touchActive = false;
      setRecordingUI(false);
      voiceRec.stop(true);
      if (navigator.vibrate) try { navigator.vibrate(12); } catch (x) {}
      toast("Voice note cancelled");
    } else if (dy >= 45) {
      touchRecLocked = true;
      touchActive = false;
      setRecordingUI("locked");
      if (navigator.vibrate) try { navigator.vibrate(18); } catch (x) {}
    }
  });

  window.addEventListener("pointerup", function (e) {
    if (!touchActive || e.pointerType !== "touch") return;
    touchActive = false;
    if (!touchRecLocked) voiceRec.stop(false);
  });

  window.addEventListener("pointercancel", function () {
    if (!touchActive || touchRecLocked) return;
    touchActive = false;
    setRecordingUI(false);
    voiceRec.stop(true);
  });

  $("btn-rec-cancel").addEventListener("click", function () {
    touchActive = false; touchRecLocked = false;
    voiceRec.stop(true);
  });
  $("btn-rec-send").addEventListener("click", function () {
    touchActive = false; touchRecLocked = false;
    voiceRec.stop(false);
  });

  /* ---------- Sending Messages & Auto-Grow Textarea ---------- */
  function newMsgId() {
    return String(Date.now()) + Math.floor(Math.random() * 10000);
  }

  inputEl.addEventListener("input", function () {
    inputEl.style.height = "auto";
    inputEl.style.height = Math.min(120, inputEl.scrollHeight) + "px";
    if (state === "chatting" && inputEl.value.trim()) {
      var now = Date.now();
      if (now - lastTypOut > 2000) {
        lastTypOut = now;
        rtc.sendChat({ t: "typ", on: true });
      }
    }
  });

  inputEl.addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $("composer").requestSubmit();
    }
  });

  $("composer").addEventListener("submit", function (e) {
    e.preventDefault();
    if (state !== "chatting") return;
    var text = inputEl.value.trim();
    if (!text) return;
    var id = newMsgId();
    var rep = replyTo ? replyTo.id : undefined;

    appendMessage(id, text, "me", rep);
    clearReply();
    inputEl.value = "";
    inputEl.style.height = "auto";
    lastTypOut = 0;
    playChime("send");

    if (window.DASSafety && window.DASSafety.detectUnderage(text)) {
      client.send({ t: "u18_flag" });
      toast("Date-a-Stranger is strictly 18+ only.");
      return;
    }
    if (botWatch && botWatch.recordSend(text.length)) {
      toast("Whoa, slow down a little!");
      return;
    }
    var via = rtc.sendChat({ t: "msg", id: id, x: text, re: rep });
    if (via === "p2p") client.send({ t: "bond_tick" });
  });

  /* ---------- Double-Tap Next / Double Esc ---------- */
  function disarmNext() {
    nextArmed = false;
    clearTimeout(nextArmT);
    nextBtn.classList.remove("is-armed");
    if (state === "chatting") nextLbl.textContent = "Next";
  }

  function triggerNext() {
    if (state === "waiting") {
      client.send({ t: "cancel" });
      showScreen("home");
      return;
    }
    if (state === "ended") {
      startMatching(false);
      return;
    }
    if (state === "chatting") {
      if (!nextArmed) {
        nextArmed = true;
        nextBtn.classList.add("is-armed");
        nextLbl.textContent = "Sure?";
        clearTimeout(nextArmT);
        nextArmT = setTimeout(disarmNext, 3000);
        return;
      }
      disarmNext();
      startMatching(false);
    }
  }
  nextBtn.addEventListener("click", triggerNext);

  /* ---------- PC Keyboard Shortcuts ---------- */
  document.addEventListener("keydown", function (e) {
    if (currentScreen !== "chat") return;
    if ((e.ctrlKey || e.metaKey) && (e.key === "m" || e.key === "M")) {
      if (state !== "chatting") return;
      e.preventDefault();
      if (voiceRec.isRecording()) {
        voiceRec.stop(false);
      } else {
        touchActive = false; touchRecLocked = true;
        setRecordingUI(true, "Recording (Ctrl+M to send)");
        voiceRec.start();
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      if (state !== "chatting") return;
      e.preventDefault();
      toggleIcePop();
      return;
    }
    if (e.key === "Escape") {
      if (voiceRec.isRecording()) { voiceRec.stop(true); toast("Voice note cancelled"); return; }
      if (!icePop.hidden) { closeIcePop(); return; }
      if (!reactBar.hidden) { closeReactBar(); return; }
      if (!$("chat-menu").hidden) { closeMenu(); return; }
      if (replyTo) { clearReply(); return; }
      if (state === "chatting") triggerNext();
    } else if ((e.key === "r" || e.key === "R") && document.activeElement !== inputEl && !e.ctrlKey && !e.metaKey) {
      if (lastTheirId) {
        e.preventDefault();
        startReply(lastTheirId);
      }
    }
  });

  /* ---------- Menu & Dialogs ---------- */
  function closeMenu() {
    $("chat-menu").hidden = true;
    $("btn-menu").setAttribute("aria-expanded", "false");
  }
  $("btn-menu").addEventListener("click", function (e) {
    e.stopPropagation();
    syncLoverMenuState();
    var open = $("chat-menu").hidden;
    $("chat-menu").hidden = !open;
    $("btn-menu").setAttribute("aria-expanded", open ? "true" : "false");
  });

  if ($("menu-lover-req")) {
    $("menu-lover-req").addEventListener("click", function () {
      closeMenu();
      if (state !== "chatting" || currentLoverPairId || loverReqState === "saved" || loverReqState === "sent") return;
      if (loverReqState === "recv") {
        if ($("lover-req-bar")) $("lover-req-bar").hidden = true;
        client.send({ t: "lover_yes" });
      } else {
        loverReqState = "sent";
        syncLoverMenuState();
        client.send({ t: "lover_req" });
      }
    });
  }

  document.querySelectorAll("[data-close]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var d = btn.closest("dialog");
      if (d && d.open) d.close();
    });
  });

  $("btn-shortcuts-home").addEventListener("click", function () { $("dlg-shortcuts").showModal(); });
  $("menu-shortcuts").addEventListener("click", function () { closeMenu(); $("dlg-shortcuts").showModal(); });
  $("menu-block").addEventListener("click", function () {
    closeMenu();
    if (state !== "chatting") { toast("No active stranger to block."); return; }
    $("dlg-block").showModal();
  });
  $("btn-confirm-block").addEventListener("click", function () {
    $("dlg-block").close();
    client.send({ t: "block" });
    toast("Blocked. Finding someone new...");
    startMatching(false);
  });
  $("menu-leave").addEventListener("click", function () {
    closeMenu();
    if (state === "chatting") $("dlg-leave").showModal();
    else { client.send({ t: "end" }); showScreen("home"); }
  });
  $("btn-confirm-leave").addEventListener("click", function () {
    $("dlg-leave").close();
    client.send({ t: "end" });
    showScreen("home");
  });

  /* ---------- Start / Gate / Waiting Flow ---------- */
  function startMatching(relax) {
    showScreen("chat");
    setChatUI("waiting");
    client.send({
      t: "find",
      g: prefs.gender,
      lf: prefs.lookingFor,
      r: prefs.region,
      relax: !!relax
    }, true);
  }

  $("btn-start").addEventListener("click", function () {
    var passed = false;
    try { passed = sessionStorage.getItem("das_gate") === "1"; } catch (e) {}
    if (passed) startMatching(false);
    else showScreen("gate");
  });

  $("btn-gate-back").addEventListener("click", function () { showScreen("home"); });
  $("gate-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!$("gate-age").checked) return;
    try { sessionStorage.setItem("das_gate", "1"); } catch (x) {}
    startMatching(false);
  });

  $("btn-expand").addEventListener("click", function () {
    $("btn-expand").hidden = true;
    $("waiting-sub").textContent = "Expanded search — matching anyone online...";
    client.send({ t: "find", g: prefs.gender, lf: "any", r: "world", relax: true }, true);
  });

  $("btn-cancel-wait").addEventListener("click", function () {
    client.send({ t: "cancel" });
    showScreen("home");
  });
  $("btn-new-chat").addEventListener("click", function () { startMatching(false); });
  $("btn-go-home").addEventListener("click", function () {
    client.send({ t: "end" });
    showScreen("home");
  });

  /* ---------- Inbound Peer Message Handler (Shared by P2P DataChannel & WS Relay) ---------- */
  function handlePeerEvent(m) {
    switch (m.t) {
      case "msg": {
        typingEl.hidden = true;
        var inText = String(m.x || "");
        appendMessage(String(m.id), inText, "them", m.re ? String(m.re) : null);
        if (!scamWarnShown && window.DASSafety && window.DASSafety.detectScamAdvisory(inText)) {
          scamWarnShown = true;
          var sb = $("scam-banner");
          if (sb) sb.hidden = false;
        }
        playChime("in");
        bumpAwayAlert("msg");
        break;
      }

      case "ice":
        appendIceCard(window.DASIcebreakers.labelOf(m.cat), String(m.x || ""));
        playChime("in");
        bumpAwayAlert("msg");
        break;

      case "photo_req":
        if (photoState === "on") return;
        if (photoState === "req_out") {
          setPhotoState("on");
          rtc.sendChat({ t: "photo_allow" });
          addSystemNote(photoUnlockedNote());
        } else {
          setPhotoState("req_in");
          showPhotoConsentCard();
        }
        break;

      case "photo_allow":
        setPhotoState("on");
        addSystemNote(photoUnlockedNote());
        break;

      case "photo_deny":
        setPhotoState("off");
    loverReqState = "none";
    scamWarnShown = false;
    if ($("scam-banner")) $("scam-banner").hidden = true;
        addSystemNote("Your date declined one-time photos.");
        break;

      case "photo_opened": {
        var prec = msgMap[String(m.id)];
        if (prec && prec.photoBtn && !prec.unsent) {
          prec.photoOpened = true;
          setPhotoBtnVisual(prec.photoBtn, true, "me");
        }
        break;
      }

      case "typ":
        if (state !== "chatting") return;
        clearTimeout(typingT);
        typingText.textContent = "Your date is typing...";
        typingEl.hidden = !m.on;
        if (m.on) typingT = setTimeout(function () { typingEl.hidden = true; }, 5000);
        break;

      case "rec":
        if (state !== "chatting") return;
        clearTimeout(typingT);
        typingText.textContent = "Your date is recording a voice note...";
        typingEl.hidden = !m.on;
        if (m.on) typingT = setTimeout(function () { typingEl.hidden = true; }, 62000);
        break;

      case "seen": {
        var rec = msgMap[String(m.id)];
        if (rec && rec.who === "me") {
          rec.seen = true;
          paintReceipt();
        }
        break;
      }

      case "react": {
        var target = msgMap[String(m.id)];
        if (target && !target.unsent) {
          target.reactThem = m.r || null;
          paintReacts(target);
        }
        break;
      }

      case "unsend":
        applyUnsend(String(m.id), false);
        break;

      case "photo_capture_warn":
        addSystemNote("⚠️ Your date may have tried to capture your one-time photo.");
        break;
    }
  }

  /* ---------- WebSocket + WebRTC Client Wiring ---------- */
  var wakeTimer = setTimeout(function () {
    var lbl = $("online-label");
    if (lbl && !shownOnline) lbl.textContent = "waking up server...";
  }, 2200);

  var client = window.DASClient.create({
    deviceId: deviceId,
    devPrint: devPrint,
    onStatus: function (st) {
      if (st === "reconnecting") {
        connBanner.textContent = "Connection lost — reconnecting...";
        connBanner.hidden = false;
      } else if (st === "reconnected") {
        connBanner.textContent = "Back online";
        connBanner.hidden = false;
        setTimeout(function () { connBanner.hidden = true; }, 1800);
        if (state === "waiting") {
          client.send({ t: "find", g: prefs.gender, lf: prefs.lookingFor, r: prefs.region });
        }
      } else if (st === "banned") {
        connBanner.textContent = "Access temporarily restricted for safety.";
        connBanner.hidden = false;
      } else if (st === "connected") {
        connBanner.hidden = true;
      }
    },
    onEvent: function (m) {
      if (typeof m.n === "number") setOnlineCount(m.n);

      switch (m.t) {
        case "hello":
          clearTimeout(wakeTimer);
          if ($("online-label")) $("online-label").textContent = "online now";
          if (Array.isArray(m.lovers) && window.DASLovers) {
            window.DASLovers.syncFromServer(m.lovers);
            renderLoversLists();
          }
          break;

        case "searching":
          if (m.relax) $("waiting-sub").textContent = "Expanded search — matching anyone online...";
          break;

        case "expand_hint":
          if (state === "waiting") {
            $("btn-expand").hidden = false;
            $("waiting-sub").textContent = "Few exact matches right now — expand to match faster?";
          }
          break;

        case "match": {
          chatId = m.c;
          currentLoverPairId = m.loverPairId ? String(m.loverPairId) : null;
          hideInviteToast();
          try { if ($("dlg-backup") && $("dlg-backup").open) $("dlg-backup").close(); } catch (e) {}
          showScreen("chat");
          setChatUI("chatting");
          if (currentLoverPairId) loverReqState = "saved";
          syncLoverMenuState();
          var savedLover = currentLoverPairId && window.DASLovers ? window.DASLovers.getById(currentLoverPairId) : null;
          var pg = m.pg === "f" ? "Female" : m.pg === "m" ? "Male" : "Stranger";
          $("peer-title").textContent = savedLover ? savedLover.name : "Your Date";
          $("peer-avatar").textContent = savedLover ? savedLover.name.charAt(0).toUpperCase() : pg.charAt(0);
          var tag = $("peer-tag");
          tag.textContent = savedLover ? "💖 Lover" : (m.pc ? m.pc : "Live");
          tag.hidden = false;
          if (savedLover) {
            addSystemNote("💖 Direct chat with " + savedLover.name + (savedLover.note ? " — " + savedLover.note : ""));
          } else {
            addSystemNote("Connected with your date" + (m.pc ? " (" + m.pc + ")" : "") + ". Say hi or send a voice note!");
          }
          rtc.start(Boolean(m.initiator));
          playChime("match");
          bumpAwayAlert("match");
          break;
        }

        case "rtc_offer":
        case "rtc_answer":
        case "rtc_ice":
        case "bin_start":
        case "bin_chunk":
        case "bin_end":
          rtc.handleSignal(m);
          break;

        case "msg":
        case "ice":
        case "photo_req":
        case "photo_allow":
        case "photo_deny":
        case "photo_opened":
        case "typ":
        case "rec":
        case "seen":
        case "react":
        case "unsend":
        case "photo_capture_warn":
          handlePeerEvent(m);
          break;

        case "end":
          if (state === "chatting") {
            $("ended-text").textContent = m.why === "disconnected"
              ? "Your date lost connection."
              : "Your date left the chat.";
            setChatUI("ended");
            addSystemNote($("ended-text").textContent);
          }
          break;

        case "lover_unlock":
          break;

        case "lover_req_sent":
          loverReqState = "sent";
          syncLoverMenuState();
          toast("Date request sent!");
          break;

        case "lover_req":
          if (state === "chatting" && !currentLoverPairId) {
            loverReqState = "recv";
            syncLoverMenuState();
            if ($("lover-req-bar")) $("lover-req-bar").hidden = false;
            playChime("match");
          }
          break;

        case "lover_saved":
          loverReqState = "saved";
          currentLoverPairId = String(m.pairId);
          if ($("lover-req-bar")) $("lover-req-bar").hidden = true;
          syncLoverMenuState();
          addSystemNote("💖 It's mutual! You're now Potential Lovers.");
          openLoverSaveModal(String(m.pairId), "", "", Number(m.createdAt || Date.now()));
          client.send({ t: "lover_sync" });
          break;

        case "lover_no":
          loverReqState = "none";
          if ($("lover-req-bar")) $("lover-req-bar").hidden = true;
          syncLoverMenuState();
          toast("They declined the date request.");
          break;

        case "lover_err":
          if (m.reason === "limit_reached") toast("Potential Lovers list is full (max 100). Remove one to add new.");
          else if (m.reason === "already_paired") toast("You are already Potential Lovers!");
          break;

        case "lover_list":
          if (window.DASLovers) {
            window.DASLovers.syncFromServer(m.items || []);
            renderLoversLists();
          }
          break;

        case "lover_status":
          if (window.DASLovers) {
            window.DASLovers.updateStatus(String(m.pairId), Boolean(m.online), Boolean(m.inChat));
            renderLoversLists();
          }
          break;

        case "lover_removed":
          if (window.DASLovers) {
            window.DASLovers.remove(String(m.pairId));
            renderLoversLists();
          }
          break;

        case "lover_inv":
          showIncomingInviteToast(String(m.invId), String(m.pairId));
          break;

        case "lover_inv_sent":
          toast("Invite sent! Waiting up to 60s for them to join...");
          break;

        case "lover_inv_no":
          toast("They're busy right now — try again later.");
          break;

        case "lover_inv_expired":
          toast("Invite expired (no response).");
          break;

        case "lover_inv_x":
          if (activeInvite && activeInvite.invId === String(m.invId)) {
            hideInviteToast();
          }
          break;

        case "lover_inv_err":
          if (m.reason === "offline") toast("They just went offline.");
          else if (m.reason === "expired") toast("Invite already expired.");
          else toast("Could not send invite.");
          break;

        case "reported":
          toast("Report sent. Finding someone new...");
          startMatching(false);
          break;

        case "banned":
          setChatUI("ended");
          showScreen("home");
          toast(m.reason === "underage" ? "Access restricted: Date-a-Stranger is strictly 18+." : "Your device is temporarily restricted for safety.");
          break;

        case "err":
          if (m.e === "slow_down") toast("Slow down a bit!");
          else if (m.e === "too_large") toast("File is too large to send.");
          else if (m.e === "no_chat" && state === "chatting") setChatUI("ended");
          break;
      }
    }
  });

  var rtc = window.DASRtc.create({
    wsSend: function (obj, queueIfOffline) { return client.send(obj, queueIfOffline); },
    onTransportChange: paintTransport,
    onPeerMessage: handlePeerEvent,
    onBinaryReceived: function (item) {
      if (state !== "chatting") return;
      if (item.kind === "voice") {
        typingEl.hidden = true;
        appendVoiceMessage(item.id, item.blob, item.dur, item.peaks, "them");
        playChime("in");
        bumpAwayAlert("voice");
      } else if (item.kind === "photo") {
        if (photoState !== "on") return; // ignore unsolicited photos
        appendPhotoMessage(item.id, item.blob, "them");
        playChime("in");
        bumpAwayAlert("photo");
      }
    }
  });

  /* ==================== PHASE 4: POTENTIAL LOVERS, BACKUP CODE & REPORT UI ==================== */
  function showLoverUnlockCard() {
    var old = messagesEl.querySelector(".lover-unlock-card");
    if (old) old.remove();
    var card = document.createElement("div");
    card.className = "lover-unlock-card";
    card.innerHTML = "<h4>✨ You've bonded!</h4><p>30+ messages together. Want to save each other as Potential Lovers so you can see when they're online and chat again?</p>";
    var acts = document.createElement("div");
    acts.className = "lover-unlock-actions";
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-primary btn-sm";
    btn.textContent = "💖 Send Potential Lover Request";
    btn.addEventListener("click", function () {
      btn.disabled = true;
      btn.textContent = "Request Sent...";
      client.send({ t: "lover_req" });
    });
    acts.appendChild(btn);
    card.appendChild(acts);
    messagesEl.appendChild(card);
    scrollBottom();
  }

  function showLoverIncomingCard() {
    var old = messagesEl.querySelector(".lover-unlock-card");
    if (old) old.remove();
    var card = document.createElement("div");
    card.className = "lover-unlock-card";
    card.innerHTML = "<h4>💖 Potential Lover Request</h4><p>They want to save you as a Potential Lover (see active status &amp; 1-tap direct chat later).</p>";
    var acts = document.createElement("div");
    acts.className = "lover-unlock-actions";

    var noBtn = document.createElement("button");
    noBtn.type = "button";
    noBtn.className = "btn btn-ghost btn-sm";
    noBtn.textContent = "Not now";
    noBtn.addEventListener("click", function () {
      card.remove();
      loverReqState = "unlocked";
      client.send({ t: "lover_no" });
    });

    var yesBtn = document.createElement("button");
    yesBtn.type = "button";
    yesBtn.className = "btn btn-primary btn-sm";
    yesBtn.textContent = "💖 Accept & Save";
    yesBtn.addEventListener("click", function () {
      card.remove();
      client.send({ t: "lover_yes" });
    });

    acts.appendChild(noBtn);
    acts.appendChild(yesBtn);
    card.appendChild(acts);
    messagesEl.appendChild(card);
    scrollBottom();
  }

  function openLoverSaveModal(pairId, existingName, existingNote, savedAt) {
    editingPairId = pairId;
    $("lover-name-input").value = existingName || "";
    $("lover-note-input").value = existingNote || "";
    $("dlg-lover-save").dataset.savedAt = String(savedAt || Date.now());
    $("dlg-lover-save").showModal();
    setTimeout(function () { $("lover-name-input").focus(); }, 60);
  }

  $("lover-save-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!editingPairId || !window.DASLovers) return;
    var name = $("lover-name-input").value.trim() || "Potential Lover";
    var note = $("lover-note-input").value.trim();
    var savedAt = Number($("dlg-lover-save").dataset.savedAt || Date.now());
    window.DASLovers.upsert(editingPairId, name, note, savedAt);
    if (state === "chatting" && currentLoverPairId === editingPairId) {
      $("peer-title").textContent = name;
      $("peer-avatar").textContent = name.charAt(0).toUpperCase();
      $("peer-tag").textContent = "💖 Lover";
    }
    $("dlg-lover-save").close();
    renderLoversLists();
    toast("Saved " + name + " to Potential Lovers!");
  });

  function renderLoversInto(containerEl, compact) {
    if (!containerEl || !window.DASLovers) return;
    var items = window.DASLovers.getAll();
    containerEl.textContent = "";
    if (!items.length) {
      var empty = document.createElement("p");
      empty.className = "lovers-empty";
      empty.textContent = "Open the ⋮ menu in any chat to send a Date Request (up to 100 dates).";
      containerEl.appendChild(empty);
      return;
    }

    items.forEach(function (item) {
      var row = document.createElement("div");
      row.className = "lover-row";

      var meta = document.createElement("div");
      meta.className = "lover-meta";

      var dot = document.createElement("span");
      dot.className = "lover-dot" + (item.online ? (item.inChat ? " is-busy" : " is-online") : "");
      dot.title = item.online ? (item.inChat ? "Online (in a chat)" : "Active now") : "Offline";

      var txt = document.createElement("div");
      txt.className = "lover-txt";
      var nm = document.createElement("span");
      nm.className = "lover-name";
      nm.textContent = item.name;
      var nt = document.createElement("span");
      nt.className = "lover-note";
      nt.textContent = item.online
        ? (item.inChat ? "Active · In a chat" : "Active now") + (item.note ? " · " + item.note : "")
        : (item.note || "Offline");
      txt.appendChild(nm);
      txt.appendChild(nt);

      meta.appendChild(dot);
      meta.appendChild(txt);

      var acts = document.createElement("div");
      acts.className = "lover-acts";

      var chatBtn = document.createElement("button");
      chatBtn.type = "button";
      chatBtn.className = "lover-chat-btn";
      chatBtn.textContent = compact ? "Chat" : "Chat Now";
      chatBtn.disabled = !item.online;
      chatBtn.addEventListener("click", function () {
        client.send({ t: "lover_inv", pairId: item.pairId });
      });
      acts.appendChild(chatBtn);

      if (!compact) {
        var editBtn = document.createElement("button");
        editBtn.type = "button";
        editBtn.className = "lover-mini-btn";
        editBtn.title = "Edit nickname & note";
        editBtn.textContent = "✎";
        editBtn.addEventListener("click", function () {
          openLoverSaveModal(item.pairId, item.name, item.note, item.savedAt);
        });
        acts.appendChild(editBtn);

        var delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "lover-mini-btn";
        delBtn.title = "Remove Potential Lover";
        delBtn.textContent = "✕";
        delBtn.addEventListener("click", function () {
          client.send({ t: "lover_del", pairId: item.pairId });
          window.DASLovers.remove(item.pairId);
          renderLoversLists();
          toast("Removed from Potential Lovers.");
        });
        acts.appendChild(delBtn);
      }

      row.appendChild(meta);
      row.appendChild(acts);
      containerEl.appendChild(row);
    });
  }

  function renderLoversLists() {
    if (!window.DASLovers) return;
    var countText = window.DASLovers.count() + "/" + window.DASLovers.MAX_SLOTS;
    if ($("home-lovers-count")) $("home-lovers-count").textContent = countText;
    if ($("side-lovers-count")) $("side-lovers-count").textContent = countText;
    renderLoversInto($("home-lovers-list"), false);
    renderLoversInto($("side-lovers-list"), true);
  }
  renderLoversLists();

  /* ---------- Discreet Incoming Invite Toast ---------- */
  function showIncomingInviteToast(invId, pairId) {
    var item = window.DASLovers ? window.DASLovers.getById(pairId) : null;
    var who = item ? item.name : "A Potential Lover";
    activeInvite = { invId: invId, pairId: pairId, who: who };
    $("inv-title").textContent = "💖 " + who + " wants to chat";
    $("inv-sub").textContent = state === "chatting"
      ? "Tap to switch from your current chat"
      : "Tap to jump straight into a private chat";
    $("btn-inv-accept").textContent = state === "chatting" ? "Switch to " + who : "Chat Now";
    $("invite-toast").hidden = false;
    playChime("match");
  }

  function hideInviteToast() {
    activeInvite = null;
    $("invite-toast").hidden = true;
  }

  $("btn-inv-accept").addEventListener("click", function () {
    if (!activeInvite) return;
    var invId = activeInvite.invId;
    hideInviteToast();
    showScreen("chat");
    setChatUI("waiting");
    $("waiting-title").textContent = "Connecting to Potential Lover...";
    client.send({ t: "lover_inv_yes", invId: invId });
  });

  $("btn-inv-decline").addEventListener("click", function () {
    if (!activeInvite) return;
    client.send({ t: "lover_inv_no", invId: activeInvite.invId });
    hideInviteToast();
  });

  /* ---------- 27-Char Backup Code Modal ---------- */
  function openBackupModal() {
    if (!window.DASLovers) return;
    var code = window.DASLovers.encodeBackupCode(deviceId);
    $("backup-code-display").textContent = window.DASLovers.formatBackupCode(code);
    $("backup-restore-input").value = "";
    $("dlg-backup").showModal();
  }

  if ($("btn-backup-home")) $("btn-backup-home").addEventListener("click", openBackupModal);
  if ($("btn-backup-inline")) $("btn-backup-inline").addEventListener("click", openBackupModal);
  if ($("btn-backup-side")) $("btn-backup-side").addEventListener("click", openBackupModal);
  if ($("menu-backup")) $("menu-backup").addEventListener("click", function () { closeMenu(); openBackupModal(); });

  $("btn-copy-backup").addEventListener("click", function () {
    var code = $("backup-code-display").textContent;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(code).then(function () {
        toast("Backup Code copied!");
      }).catch(function () {
        toast("Select and copy the code manually.");
      });
    } else {
      toast("Select and copy the code manually.");
    }
  });

  $("backup-restore-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if (!window.DASLovers) return;
    var raw = $("backup-restore-input").value.trim();
    var decoded = window.DASLovers.decodeBackupCode(raw);
    if (!decoded) {
      toast("Invalid 27-character Backup Code — please check for typos.");
      return;
    }
    deviceId = decoded;
    try { localStorage.setItem("das_device", deviceId); } catch (x) {}
    $("dlg-backup").close();
    client.reconnectWithDevice(deviceId);
    toast("Identity restored! Syncing your Potential Lovers...");
  });

  /* ---------- Report & Next + Scam Banner Dismiss ---------- */
  if ($("menu-report")) {
    $("menu-report").addEventListener("click", function () {
      closeMenu();
      if (state !== "chatting") { toast("No active stranger to report."); return; }
      $("dlg-report").showModal();
    });
  }

  document.querySelectorAll("#report-reasons .report-opt").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var reason = btn.getAttribute("data-reason");
      $("dlg-report").close();
      client.send({ t: "report", reason: reason });
    });
  });

  if ($("btn-scam-dismiss")) {
    $("btn-scam-dismiss").addEventListener("click", function () {
      $("scam-banner").hidden = true;
    });
  }

  if ($("btn-lrb-accept")) {
    $("btn-lrb-accept").addEventListener("click", function () {
      $("lover-req-bar").hidden = true;
      client.send({ t: "lover_yes" });
    });
  }
  if ($("btn-lrb-decline")) {
    $("btn-lrb-decline").addEventListener("click", function () {
      $("lover-req-bar").hidden = true;
      loverReqState = "none";
      syncLoverMenuState();
      client.send({ t: "lover_no" });
    });
  }
  if ($("btn-lrb-close")) {
    $("btn-lrb-close").addEventListener("click", function () {
      $("lover-req-bar").hidden = true;
    });
  }
})();
