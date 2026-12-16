'use strict';

/**
 * One-shot patch: register the `steam` command module into the command router.
 * Keeps CRLF line endings intact.
 */

const fs = require('fs');
const path = require('path');

const target = path.join(__dirname, '..', 'src', 'commands', 'index.js');

let src = fs.readFileSync(target, 'utf8');

if (/\.\.\.steam,/.test(src)) {
  console.log('ALREADY_PRESENT');
  process.exit(0);
}

const marker = '  ...donasiCmds,\r\n  BRIDGE_ALIAS: discordBridge.BRIDGE_ALIAS,';

if (!src.includes(marker)) {
  console.error('MARKER_NOT_FOUND');
  process.exit(1);
}

src = src.replace(
  marker,
  '  ...donasiCmds,\r\n  ...steam,\r\n  BRIDGE_ALIAS: discordBridge.BRIDGE_ALIAS,'
);

fs.writeFileSync(target, src, 'utf8');
console.log('INSERTED');
