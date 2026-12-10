/**
 * Optional plugins. None ship with this repository: without them the app
 * uses only the resource sites listed in sources.js.
 *
 * A plugin is a plain script that sets one of the objects below; add its
 * <script> tag to index.html right before this file.
 *
 * TV.rankings: lists from a site of your choice (home rows, channel page
 * filters, search hot words, banner). Members used by the app:
 *   name                      label shown in Settings, e.g. '某某榜单'
 *   isEnabled()               false turns it off without removing it
 *   fetchList({ cat, sort, sub, genre, year, page })
 *                             -> Promise<{ items: MediaItem[], page, pagecount }>
 *                             cat: movie | tv | variety | anime
 *   fetchFeatured()           -> Promise<{ items }> for the home banner
 *   getCachedHotTitles()      -> string[] (synchronous, may be empty)
 *   TYPES[cat] = { subs: [[id, name], ...] }, SORTS = [{ value, label }],
 *   GENRES[cat] = [name, ...], YEARS = [name, ...]   (channel page filters)
 *   fetchDetail(id)           -> Promise<MediaItem with lines> (optional)
 *   isPlayPage(url), resolvePlayPage(url) -> Promise<m3u8 url> (optional)
 * List items it returns are matched by title against the resource sites;
 * give them vodId 'rank:<id>' to let the app fall back to fetchDetail(id).
 *
 * TV.altsrc: backup addresses when an episode's file is missing.
 *   find(title, originalUrls) -> Promise<string[]> of m3u8 addresses
 */
(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  /** True when a rankings plugin is installed and switched on in Settings. */
  TV.rankingsOn = function () {
    if (!TV.rankings) return false;
    var settings = TV.store && TV.store.peekSettings ? TV.store.peekSettings() : null;
    if (settings && settings.rankingsEnabled === false) return false;
    return typeof TV.rankings.isEnabled !== 'function' || Boolean(TV.rankings.isEnabled());
  };
})(window);
