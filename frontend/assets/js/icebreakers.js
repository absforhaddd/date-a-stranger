/* Date-a-Stranger: Curated Bangla / Banglish / English Flirty Icebreakers (Phase 3). */
(function () {
  "use strict";

  var LABELS = {
    flirt: "Playful Flirt",
    deep: "Late-Night Deep",
    wyr: "Would You Rather",
    hottakes: "Hot Takes"
  };

  var PROMPTS = {
    flirt: [
      "Rate your flirting skills 1–10 — and prove it in your next line.",
      "Cha date in the rain or a midnight rooftop drive?",
      "Amar sathe first date hole kothay niye jaba?",
      "What's a green flag you secretly look for right away?",
      "Send a 5-second voice note saying hi — I'll guess your vibe.",
      "If we matched on a dating app, what would your opening line be?",
      "তোমার সাথে প্রথম ডেটে গেলে কোথায় নিয়ে যাবে?",
      "Confess: are you a hopeless romantic or a certified menace?",
      "What song instantly puts you in a late-night mood?"
    ],
    deep: [
      "What's something you wish someone asked you tonight?",
      "2am-e ghum na asle ki niye beshi bhabo?",
      "What makes you feel instantly safe talking to a stranger?",
      "Do you think two strangers can genuinely click in one night?",
      "তুমি কি মনে করো দুজন অচেনা মানুষ এক রাতেই সত্যিই কানেক্ট করতে পারে?",
      "What's a small moment from this year you still smile about?",
      "If you could pause time for one evening with someone, what would you do?"
    ],
    wyr: [
      "Would you rather get a 2 AM voice note from a crush or surprise iced coffee at 9 AM?",
      "Would you rather always know if someone likes you, or enjoy the suspense?",
      "Long emotional paragraphs or 3-minute chaotic voice notes?",
      "Rainy evening Rickshaw ride with street fuchka, or quiet cozy cafe?",
      "Meet someone who matches your exact energy, or your complete opposite?"
    ],
    hottakes: [
      "Unpopular dating opinion you'll defend forever?",
      "Dry texting = instant turn-off. Agree or disagree?",
      "Love at first text — real or pure delulu?",
      "Who should text first after a great conversation?",
      "Is ghosting ever acceptable, or always weak?"
    ]
  };

  var used = {};

  function pick(cat) {
    var keys = Object.keys(PROMPTS);
    var chosenCat = PROMPTS[cat] ? cat : keys[Math.floor(Math.random() * keys.length)];
    var list = PROMPTS[chosenCat];
    var seen = used[chosenCat] || (used[chosenCat] = []);
    var pool = list.filter(function (q) { return seen.indexOf(q) === -1; });
    if (!pool.length) {
      used[chosenCat] = [];
      pool = list;
    }
    var text = pool[Math.floor(Math.random() * pool.length)];
    used[chosenCat].push(text);
    return { cat: chosenCat, label: LABELS[chosenCat] || "Icebreaker", text: text };
  }

  function reset() { used = {}; }

  window.DASIcebreakers = {
    pick: pick,
    reset: reset,
    labelOf: function (cat) { return LABELS[cat] || "Icebreaker"; }
  };
})();
