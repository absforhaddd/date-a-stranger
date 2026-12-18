/* Date-a-Stranger v1.1: Pickable Conversation Prompts (4 categories x 4 ready-to-edit messages).
   Tapping a prompt puts it straight into the text box so the user can edit and send it naturally. */
(function () {
  "use strict";

  var CATEGORIES = [
    {
      id: "playful",
      label: "Playful",
      prompts: [
        "Be honest — are you a late-night overthinker or a smooth talker?",
        "Cha date on a rainy evening or a midnight drive with music?",
        "Quick: what's one thing about you that surprises people at first?",
        "If we were sitting at a quiet cafe right now, what are you ordering?"
      ]
    },
    {
      id: "deep",
      label: "Late-Night",
      prompts: [
        "What's something you haven't told anyone today?",
        "Which song feels like 2 AM to you?",
        "What's a tiny moment from this week that actually made you smile?",
        "Do you open up fast to the right person, or take your time?"
      ]
    },
    {
      id: "wyr",
      label: "Would You Rather",
      prompts: [
        "Would you rather talk for 3 hours straight or send voice notes back and forth?",
        "Would you rather know someone's biggest secret or their favorite memory?",
        "Would you rather have a rooftop dinner in Dhaka or a quiet walk by the sea?",
        "Would you rather fall for someone's voice or their sense of humor?"
      ]
    },
    {
      id: "hottakes",
      label: "Hot Takes",
      prompts: [
        "Voice notes are 10x better than texting — agree or disagree?",
        "Unpopular opinion: talking to a stranger at night hits harder than most dates.",
        "First impression — does vibe matter more than looks?",
        "Kacchi or street fuchka for a first date? Choose carefully."
      ]
    }
  ];

  window.DASIcebreakers = {
    CATEGORIES: CATEGORIES
  };
})();
