// Reaction soundboard. One entry here is one button.
// Every clip is a real recorded CC0 1.0 MP3 under public/sounds/ (see public/sounds/README.md).
// Zero synthesized sounds and zero popping/plop sounds.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.REACTIONS = api;
})(typeof window !== 'undefined' ? window : null, function () {
  return [
    { id: 'toot', emoji: '🍑', label: 'Juicy fart', file: 'sounds/toot.mp3', duck: [0.55, 1.6] },
    { id: 'hoo', emoji: '🗣️', label: 'Hype shout', file: 'sounds/hoo.mp3', duck: [0.5, 1.5] },
    { id: 'boo', emoji: '👎', label: 'Boo', file: 'sounds/boo.mp3', duck: [0.55, 1.4] },
    { id: 'yay', emoji: '👍', label: 'Cheer', file: 'sounds/yay.mp3', duck: [0.55, 1.2] },
    { id: 'laugh', emoji: '😂', label: 'Laugh', file: 'sounds/laugh.mp3' },
    { id: 'fire', emoji: '🔥', label: 'Fire', file: 'sounds/fire.mp3' },
    { id: 'skull', emoji: '💀', label: 'Bone rattle', file: 'sounds/skull.mp3' },
    { id: 'clap', emoji: '👏', label: 'Clap', file: 'sounds/clap.mp3' },
    { id: 'gasp', emoji: '😱', label: 'Gasp', file: 'sounds/gasp.mp3' },
    { id: 'roar', emoji: '🦖', label: 'Dino stomp', img: 'twemoji-1f996.svg', file: 'sounds/roar.mp3', duck: [0.4, 0.85], gain: 1.15 },
  ];
});
