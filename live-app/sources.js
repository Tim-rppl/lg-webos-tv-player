/**
 * 直播源配置
 *
 * 本仓库只提供播放框架，不内置任何直播源。打包前请填好下面三项：可以从
 * docs/直播片源.md 直接复制现成的配置，也可以填自己的。
 *
 * playlists     M3U 直播列表地址（可以填多个，会自动合并：同一个台的多条
 *               线路合成一个频道，换台时并行测速、自动选最快能播的那条）
 * favorites     「常用频道」：按这里的顺序编号 1、2、3…，遥控器按数字换台。
 *               留空 = 显示列表里的全部频道。频道写法见 docs/直播片源.md
 * blockedHosts  永远播不出来的线路所在域名（假直播、广告），解析时直接丢掉
 *
 * 修改后重新打包安装即可生效。
 */
window.TV_LIVE_SOURCES = {
  playlists: [
    // 'https://example.com/live.m3u',
  ],
  favorites: [
    // 'cctv-1', 'ws-湖南卫视', 'hk-凤凰中文',
  ],
  blockedHosts: [
    // 'fake-live.example.com',
  ],
};
