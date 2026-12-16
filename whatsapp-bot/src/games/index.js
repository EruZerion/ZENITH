'use strict';

/**
 * Registrasi 20 minigame.
 * Struktur tiap game:
 *  {
 *    name, aliases, desc, usage, emoji,
 *    groupOnly?, privateOnly?,
 *    async execute(ctx),      // mulai game
 *    async onMessage(ctx, s)  // lanjutan saat ada sesi aktif (opsional)
 *  }
 */
module.exports = [
  require('./suit'),
  require('./dice'),
  require('./coinflip'),
  require('./slot'),
  require('./guess'),
  require('./mathduel'),
  require('./tictactoe'),
  require('./hangman'),
  require('./anagram'),
  require('./memory'),
  require('./quiz'),
  require('./truthdare'),
  require('./familyfeud'),
  require('./whoami'),
  require('./reaction'),
  require('./draw'),
  require('./rate'),
  require('./kiss'),
  require('./cake'),
  require('./bowling'),
  require('./king'),
];
