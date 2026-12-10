/**
 * Optional plugins: plain scripts that set one of the objects below; their
 * <script> tags go in index.html. Without any, the app uses only the
 * resource sites listed in sources.js.
 *
 * Shipped: js/plugins/douban.js (Douban rankings, on by default; switch it
 * off in Settings, or delete its <script> tag to remove it).
 *
 * TV.rankings: lists from a site of your choice (home rows, channel page
 * filters, search hot words, banner). Members used by the app:
 *   name                      label shown in Settings, e.g. '某某榜单'
 *   isEnabled()               false turns it off without removing it
 *   fetchList({ cat, sort, sub, genre, year, page })
 *                             -> Promise<{ items: MediaItem[], page, pagecount }>
 *                             cat: movie | tv | variety | anime
 *   fetchFeatured()           -> Promise<{ items }> for the home banner (optional)
 *   wideHero                  true when banner items carry a wide `cover`;
 *                             otherwise the banner shows their posters
 *   posterFallback(title, url) -> Promise<url or ''>: another picture for a
 *                             poster that failed to load (optional)
 *   getCachedHotTitles()      -> string[] (synchronous, may be empty)
 *   TYPES[cat] = { subs: [[id, name], ...] }, SORTS = [{ value, label }],
 *   GENRES[cat] = [name, ...], YEARS = [name, ...]   (channel page filters;
 *                             a filter with fewer than 2 entries is hidden)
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
