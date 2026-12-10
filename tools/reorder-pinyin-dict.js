#!/usr/bin/env node
/*
 * Re-orders js/data/pinyin-dict.js so that, under every syllable, characters
 * for which that syllable is their MAIN reading come first.
 *
 * The original dictionary is sorted by overall character frequency only, so
 * rare readings of very common characters crowded the first candidate page
 * (e.g. "yu" -> 或 王 奥, "an" -> 干 广 厂, "ben" -> 体).
 *
 * Main reading = first reading listed in mozillazg/pinyin-data pinyin.txt
 * (MIT License, https://github.com/mozillazg/pinyin-data).
 * A short whitelist keeps genuinely common secondary readings (长 zhang,
 * 行 hang, 重 chong ...) in the first tier.
 *
 * Usage: node tools/reorder-pinyin-dict.js <path/to/pinyin.txt>
 * Order inside each tier keeps the original frequency order, and the set of
 * characters per syllable is unchanged.
 */
'use strict';

var fs = require('fs');
var path = require('path');

var pinyinTxt = process.argv[2];
if (!pinyinTxt) {
  console.error('Usage: node tools/reorder-pinyin-dict.js <pinyin.txt>');
  process.exit(1);
}

var DICT_PATH = path.join(__dirname, '..', 'webos-app', 'js', 'data', 'pinyin-dict.js');

// Common secondary readings that should stay on the first page
var KEEP_SECONDARY = {
  de: '地', zhang: '长涨', hang: '行巷', chong: '重冲种', liao: '了', du: '都', yue: '乐',
  huan: '还', zhao: '着', zhe: '着', dei: '得', di: '的地', dai: '大', shao: '少',
  zhuan: '传转', zang: '藏', chao: '朝', zeng: '曾', pian: '便', xiang: '降',
  diao: '调', cha: '差', chai: '差', kuai: '会', huo: '和', jiao: '觉校角',
  jue: '角觉', xie: '解血', la: '落', lao: '落', bao: '薄', shuai: '率', lv: '率',
  shen: '参', can: '参', ji: '系给几', shan: '单', chan: '单', qiu: '仇', ou: '区',
  sha: '厦', xia: '吓', wei: '为', mo: '没', zhong: '中种', jiang: '将', dang: '当',
  kan: '看', ying: '应', shu: '数', chu: '处', jian: '间见', fen: '分', hao: '好',
  he: '和', ge: '个', yao: '要', jin: '尽', gan: '干', le: '乐', bei: '背',
};

var TONES = {
  'ā': 'a', 'á': 'a', 'ǎ': 'a', 'à': 'a',
  'ē': 'e', 'é': 'e', 'ě': 'e', 'è': 'e', 'ê': 'e', 'ế': 'e', 'ề': 'e',
  'ī': 'i', 'í': 'i', 'ǐ': 'i', 'ì': 'i',
  'ō': 'o', 'ó': 'o', 'ǒ': 'o', 'ò': 'o',
  'ū': 'u', 'ú': 'u', 'ǔ': 'u', 'ù': 'u',
  'ǖ': 'v', 'ǘ': 'v', 'ǚ': 'v', 'ǜ': 'v', 'ü': 'v',
  'ń': 'n', 'ň': 'n', 'ǹ': 'n', 'ḿ': 'm',
};

function toneless(py) {
  var out = '';
  for (var i = 0; i < py.length; i++) out += TONES[py[i]] || py[i];
  return out.toLowerCase();
}

// char -> main toneless reading
var mainReading = {};
fs.readFileSync(pinyinTxt, 'utf8').split('\n').forEach(function (line) {
  var m = /^U\+([0-9A-F]+):\s*([^#]+?)\s*#/.exec(line);
  if (!m) return;
  var ch = String.fromCodePoint(parseInt(m[1], 16));
  var first = m[2].split(',')[0].trim();
  if (first) mainReading[ch] = toneless(first);
});

var src = fs.readFileSync(DICT_PATH, 'utf8');
var m = /var DICT = (\{[\s\S]*?\});/.exec(src);
if (!m) throw new Error('DICT literal not found in ' + DICT_PATH);
var dict = JSON.parse(m[1]);

var moved = 0;
Object.keys(dict).forEach(function (py) {
  var chars = Array.from(dict[py]);
  var keep = KEEP_SECONDARY[py] || '';
  var primary = [];
  var secondary = [];
  chars.forEach(function (ch) {
    var main = mainReading[ch];
    // Unknown characters keep their place in the first tier
    if (!main || main === py || keep.indexOf(ch) >= 0) primary.push(ch);
    else secondary.push(ch);
  });
  var reordered = primary.concat(secondary).join('');
  if (reordered !== dict[py]) moved++;
  dict[py] = reordered;
});

var out = src.replace(m[1], JSON.stringify(dict));
fs.writeFileSync(DICT_PATH, out);
console.log('Reordered ' + moved + ' of ' + Object.keys(dict).length + ' syllables -> ' + DICT_PATH);
