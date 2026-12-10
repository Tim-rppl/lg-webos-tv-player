(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var CN_NUM_MAP = {
    '零': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4,
    '五': 5, '六': 6, '七': 7, '八': 8, '九': 9, '十': 10,
  };

  function cnToArabic(cn) {
    if (!cn) return '';
    if (/^\d+$/.test(cn)) return String(parseInt(cn, 10));
    if (cn === '十') return '10';
    if (cn.length === 1 && CN_NUM_MAP[cn] !== undefined) return String(CN_NUM_MAP[cn]);
    if (cn.length === 2 && cn.charAt(0) === '十' && CN_NUM_MAP[cn.charAt(1)] !== undefined) {
      return String(10 + CN_NUM_MAP[cn.charAt(1)]);
    }
    if (cn.length === 2 && cn.charAt(1) === '十' && CN_NUM_MAP[cn.charAt(0)] !== undefined) {
      return String(CN_NUM_MAP[cn.charAt(0)] * 10);
    }
    if (cn.length === 3 && cn.charAt(1) === '十') {
      var tens = CN_NUM_MAP[cn.charAt(0)];
      var ones = CN_NUM_MAP[cn.charAt(2)];
      if (tens !== undefined && ones !== undefined) return String(tens * 10 + ones);
    }
    return cn;
  }

  /**
   * Normalize title: strip spaces/punctuation, unify "第二季" / "第2季" -> "第2季".
   */
  function normalizeTitle(title) {
    if (!title) return '';
    var s = String(title).trim().toLowerCase();
    // Unify Chinese season/part numbers to Arabic digits
    s = s.replace(/第([零一二两三四五六七八九十\d]+)[季部]/g, function (_, num) {
      return '第' + cnToArabic(num) + '季';
    });
    // Strip spaces and Chinese/English punctuation
    s = s.replace(/[\s·•・:：\-—_,，.。!！?？'‘’"“”()（）\[\]【】《》<>\/\\~～]+/g, '');
    return s;
  }

  /**
   * Extract main search keyword by removing trailing season indicator.
   */
  function extractSearchTitle(title) {
    if (!title) return '';
    var s = String(title).trim();
    s = s.replace(/\s*第[零一二两三四五六七八九十\d]+[季部].*$/, '');
    s = s.replace(/\s*[Ss]eason\s*\d+.*$/, '');
    return s.trim() || String(title).trim();
  }

  function isMovieSubcat(subCategory, typePid) {
    if (typePid === 1) return true;
    var s = String(subCategory || '');
    return /片$|电影/.test(s) && !/纪录片/.test(s);
  }

  /**
   * Score a MacCMS candidate against a list item (used for internal ranking only).
   */
  function scoreCandidate(listItem, candidate) {
    var dNorm = normalizeTitle(listItem.title);
    var cNorm = normalizeTitle(candidate.title);
    var score = 0;

    if (cNorm === dNorm) {
      score += 100;
    } else if (cNorm.indexOf(dNorm) === 0 || dNorm.indexOf(cNorm) === 0) {
      score += 65;
    } else if (cNorm.indexOf(dNorm) >= 0 || dNorm.indexOf(cNorm) >= 0) {
      score += 40;
    }

    var dYear = parseInt(listItem.year || '0', 10);
    var cYear = parseInt(candidate.year || '0', 10);
    if (dYear > 1900 && cYear > 1900) {
      var diff = Math.abs(dYear - cYear);
      if (diff === 0) score += 25;
      else if (diff === 1) score += 15;
    }

    if (listItem.mediaType) {
      var candIsMovie = isMovieSubcat(candidate.subCategory, candidate.typePid);
      if (listItem.mediaType === 'movie' && candIsMovie) score += 15;
      if (listItem.mediaType === 'tv' && !candIsMovie) score += 15;
    }

    return score;
  }

  function rankCandidates(listItem, candidates) {
    var scored = candidates.map(function (c) {
      return { item: c, _score: scoreCandidate(listItem, c) };
    });
    scored.sort(function (a, b) { return b._score - a._score; });
    return scored;
  }

  /**
   * List item (ranking plugin) -> MacCMS match flow:
   * 1. Check local cache tv.match (keyed by the list item's extId)
   * 2. Search MacCMS by main title
   * 3. Decide: auto (single clear high-score match) / picker (multiple) / none
   */
  function matchListItem(listItem) {
    if (!listItem || !listItem.title) {
      return Promise.resolve({ status: 'none', candidates: [] });
    }
    var key = listItem.extId || '';

    if (key && TV.store) {
      var cached = TV.store.getMatch(key);
      if (cached && cached.vodId) {
        return Promise.resolve({
          status: 'cached',
          vodId: cached.vodId,
          sourceId: cached.sourceId,
          title: cached.title,
        });
      }
    }

    var searchKw = extractSearchTitle(listItem.title);
    return TV.maccms.searchAllSources(searchKw).then(function (candidates) {
      candidates = candidates || [];
      if (candidates.length === 0) {
        return { status: 'none', keyword: searchKw, candidates: [] };
      }

      var ranked = rankCandidates({
        title: listItem.title,
        year: listItem.year || '',
        mediaType: listItem.mediaType || '',
      }, candidates);
      var top = ranked[0];
      var second = ranked[1];

      // Single clear high-confidence match -> open directly
      if (top._score >= 100 && (!second || top._score - second._score >= 20)) {
        if (key && TV.store) {
          TV.store.setMatch(key, {
            vodId: top.item.vodId,
            sourceId: top.item.sourceId,
            title: top.item.title,
          });
        }
        return {
          status: 'auto',
          item: top.item,
          candidates: ranked.map(function (r) { return r.item; }),
        };
      }

      return {
        status: 'picker',
        keyword: searchKw,
        candidates: ranked.slice(0, 8).map(function (r) { return r.item; }),
      };
    });
  }

  TV.match = {
    normalizeTitle: normalizeTitle,
    extractSearchTitle: extractSearchTitle,
    scoreCandidate: scoreCandidate,
    rankCandidates: rankCandidates,
    matchListItem: matchListItem,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      normalizeTitle: normalizeTitle,
      extractSearchTitle: extractSearchTitle,
      scoreCandidate: scoreCandidate,
      rankCandidates: rankCandidates,
    };
  }
})(typeof window !== 'undefined' ? window : global);
