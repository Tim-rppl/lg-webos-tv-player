/**
 * LG webOS 影视 — 轻量级 Cloudflare Worker 中转脚本（可选）
 *
 * 用途：webOS 本地应用一般不受跨域限制，用不到它。只有在你的电视或网络
 * 拦截了资源站接口 / 海报时，才需要部署一个中转。
 *
 * 部署步骤（免费套餐每天 10 万次请求，家庭自用足够）：
 *   1. 登录 https://dash.cloudflare.com/ -> Workers & Pages -> Create -> Create Worker
 *   2. 把下面 ALLOWED_HOSTS 改成你在 sources.js 里用到的资源站域名（主域名即可，
 *      子域名自动放行），再把本文件全部代码粘贴进去 -> Deploy
 *   3. 电视上「webOS影视」-> 设置 -> 跨域中转 -> 填入 Worker 地址
 *      （如 https://tv-proxy.xxx.workers.dev）
 *
 * 只转发名单里的域名，避免被别人当成开放代理滥用。
 */

const ALLOWED_HOSTS = [
  // 'example-api.com',
  // 'example-pic.com',
  'doubanio.com',
];

function isAllowedHost(hostname) {
  const h = hostname.toLowerCase();
  return ALLOWED_HOSTS.some((suffix) => h === suffix || h.endsWith('.' + suffix));
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Max-Age': '86400',
        },
      });
    }

    const reqUrl = new URL(request.url);
    const target = reqUrl.searchParams.get('url');
    if (!target) {
      return new Response('Usage: /?url=<encoded_target_url>', { status: 400 });
    }

    let parsed;
    try {
      parsed = new URL(target);
    } catch {
      return new Response('Invalid url', { status: 400 });
    }

    if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || !isAllowedHost(parsed.hostname)) {
      return new Response('Host not allowed', { status: 403 });
    }

    const headers = new Headers({
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': '*/*',
    });

    const isDouban = parsed.hostname.endsWith('doubanio.com') || parsed.hostname.endsWith('douban.com');
    if (isDouban) {
      headers.set('Referer', 'https://movie.douban.com/');
    }

    const isImage = /\.(jpe?g|png|webp|gif)$/i.test(parsed.pathname) || parsed.hostname.endsWith('doubanio.com');
    const upstream = await fetch(parsed.toString(), {
      method: 'GET',
      headers,
      cf: {
        cacheEverything: isImage,
        cacheTtl: isImage ? 604800 : 300,
      },
    });

    const respHeaders = new Headers(upstream.headers);
    respHeaders.set('Access-Control-Allow-Origin', '*');
    respHeaders.delete('Set-Cookie');
    if (isImage) {
      respHeaders.set('Cache-Control', 'public, max-age=604800');
    }

    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  },
};
