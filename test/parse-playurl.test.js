'use strict';

const assert = require('assert');
const { parsePlayUrls } = require('../webos-app/js/data/maccms.js');

// 1. Standard multi-line MacCMS format, m3u8 prioritized over non-m3u8
const lines = parsePlayUrls(
  'ruyi$$$rym3u8',
  '第01集$https://ruyiplayer.com/play/1#第02集$https://ruyiplayer.com/play/2$$$第01集$https://svip.ryplay14.com/a/index.m3u8#第02集$https://svip.ryplay14.com/b/index.m3u8'
);

assert.strictEqual(lines.length, 2, 'Should parse 2 lines');
assert.strictEqual(lines[0].id, 'rym3u8', 'm3u8 line must be sorted first');
assert.strictEqual(lines[0].isM3u8, true);
assert.strictEqual(lines[0].episodes.length, 2);
assert.strictEqual(lines[0].episodes[0].label, '第01集');
assert.strictEqual(lines[0].episodes[1].url, 'https://svip.ryplay14.com/b/index.m3u8');
assert.strictEqual(lines[1].id, 'ruyi');
assert.strictEqual(lines[1].isM3u8, false);

// 2. Malformed entries: empty entries, missing URL, missing label -> fallback "第N集"
const messy = parsePlayUrls(
  'rym3u8',
  '##$https://cdn.example.com/1.m3u8#坏集无地址#https://cdn.example.com/2.m3u8#第03集$invalid-url#'
);
assert.strictEqual(messy.length, 1);
assert.strictEqual(messy[0].episodes.length, 2, 'Invalid/empty entries must be skipped');
assert.strictEqual(messy[0].episodes[0].label, '第1集');
assert.strictEqual(messy[0].episodes[1].label, '第2集');

// 3. Domain replacement rule application
const replaced = parsePlayUrls(
  'rym3u8',
  '正片$https://old.example.com/v/index.m3u8',
  (u) => u.split('old.example.com').join('new.example.com')
);
assert.strictEqual(replaced[0].episodes[0].url, 'https://new.example.com/v/index.m3u8');

console.log('PASS: parse-playurl.test.js');
