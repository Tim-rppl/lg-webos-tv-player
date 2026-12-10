'use strict';

const assert = require('assert');
const DICT = require('../webos-app/js/data/pinyin-dict.js');
const { lookupCandidates } = require('../webos-app/js/data/ime.js');

// 1. Dictionary covers GB2312 (should have > 400 syllables and > 6500 unique chars)
const syllables = Object.keys(DICT);
const uniqueChars = new Set();
for (const py of syllables) {
  for (const ch of DICT[py]) uniqueChars.add(ch);
}
assert.ok(syllables.length >= 400, 'Expected >= 400 pinyin syllables, got ' + syllables.length);
assert.ok(uniqueChars.size >= 6700, 'Expected >= 6700 GB2312 Hanzi, got ' + uniqueChars.size);

// 2. Polyphonic character check: "长" appears under both chang and zhang
assert.ok(DICT.chang.indexOf('长') >= 0, '长 should be under chang');
assert.ok(DICT.zhang.indexOf('长') >= 0, '长 should be under zhang');

// 3. Prefix matching: "qi" puts exact "qi" before "qian"/"qing"
const qiCands = lookupCandidates('qi', '', [], DICT);
assert.ok(qiCands.length > 0);
assert.ok(DICT.qi.indexOf(qiCands[0]) >= 0, 'Exact match should rank before prefix matches');

// 4. Phrase-context boosting & acceptance check: typing "庆余年" within <= 25 key presses
const qingCands = lookupCandidates('qing', '', ['庆余年 第二季'], DICT);
assert.ok(qingCands.slice(0, 8).indexOf('庆') >= 0, '庆 should appear on first page for qing');

const yuCands = lookupCandidates('y', '庆', ['庆余年 第二季'], DICT);
assert.strictEqual(yuCands[0], '余', 'Phrase boosting should put 余 first after 庆 + y');

const nianCands = lookupCandidates('n', '庆余', ['庆余年 第二季'], DICT);
assert.strictEqual(nianCands[0], '年', 'Phrase boosting should put 年 first after 庆余 + n');

console.log(`PASS: ime.test.js (${syllables.length} syllables, ${uniqueChars.size} unique GB2312 Hanzi)`);
