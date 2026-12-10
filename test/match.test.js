'use strict';

const assert = require('assert');
const { normalizeTitle, extractSearchTitle, rankCandidates } = require('../webos-app/js/data/match.js');

// 1. Season & punctuation normalization
assert.strictEqual(normalizeTitle('庆余年 第二季'), normalizeTitle('庆余年第2季'));
assert.strictEqual(normalizeTitle('庆余年·第二季：'), normalizeTitle('庆余年第2季'));
assert.strictEqual(normalizeTitle('黑镜 第六季'), normalizeTitle('黑镜 第6季'));
assert.strictEqual(normalizeTitle('繁花 (2023)'), normalizeTitle('繁花2023'));

// 2. Main title extraction for MacCMS wd query
assert.strictEqual(extractSearchTitle('庆余年 第二季'), '庆余年');
assert.strictEqual(extractSearchTitle('Stranger Things Season 4'), 'Stranger Things');
assert.strictEqual(extractSearchTitle('肖申克的救赎'), '肖申克的救赎');

// 3. Ranking candidates: exact normalized title + year + mediaType wins
const douban = { title: '庆余年 第二季', year: '2024', mediaType: 'tv' };
const candidates = [
  { vodId: '1', title: '庆余年第一季', year: '2019', subCategory: '国产剧', typePid: 2 },
  { vodId: '2', title: '庆余年第二季', year: '2024', subCategory: '国产剧', typePid: 2 },
  { vodId: '3', title: '庆余年第二季电影解说', year: '2024', subCategory: '电影解说', typePid: 35 },
];

const ranked = rankCandidates(douban, candidates);
assert.strictEqual(ranked[0].item.vodId, '2', 'Exact normalized match with matching year should rank first');
assert.ok(ranked[0]._score >= 100);
assert.ok(ranked[0]._score - ranked[1]._score >= 20, 'Clear margin over second candidate');

console.log('PASS: match.test.js');
