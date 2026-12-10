(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var SECTIONS = [
    { id: 'sources', label: '资源站管理', icon: 'db' },
    { id: 'domains', label: '域名替换表', icon: 'refresh' },
    { id: 'network', label: '跨域中转', icon: 'globe' },
    { id: 'playback', label: '播放与首页', icon: 'sliders' },
    { id: 'backup', label: '缓存与备份', icon: 'drive' },
    { id: 'diagnostics', label: '实机诊断', icon: 'activity' },
  ];

  var container = null;
  var activeSection = 'sources';
  var activeZone = 'sections'; // 'sections' | 'panel'
  var sectionIdx = 0;
  var panelIdx = 0;
  var diagRunning = false;
  var diagResults = null;
  var lastKeyText = '等待按键...';
  var unsubRawKey = null;
  var backupText = '';

  function render() {
    if (!container) return;
    var esc = TV.util.escapeHtml;
    var railHtml = '<div class="settings-rail-label">系统设置</div>';
    for (var i = 0; i < SECTIONS.length; i++) {
      var s = SECTIONS[i];
      railHtml +=
        '<button type="button" class="settings-nav-btn' + (activeSection === s.id ? ' is-active' : '') +
        '" data-focusable="true" data-zone="sections" data-index="' + i + '">' +
          TV.ui.icon(s.icon, 24) + esc(s.label) +
        '</button>';
    }
    railHtml +=
      '<div class="settings-rail-footer">' +
        '<div>webOS影视 · v1.0.0</div>' +
        '<div style="margin-top:4px;">适配：LG webOS 5 及以上</div>' +
        '<div>无广告 · 无统计 · 纯前端侧载</div>' +
      '</div>';

    container.innerHTML =
      '<div class="settings-layout">' +
        '<aside class="settings-rail">' + railHtml + '</aside>' +
        '<div class="settings-panel"><div id="settings-panel-scroll" class="settings-panel-scroll"></div></div>' +
      '</div>';

    var secBtns = container.querySelectorAll('[data-zone="sections"]');
    for (var k = 0; k < secBtns.length; k++) {
      (function (idx) {
        secBtns[idx].onmouseenter = function () {
          sectionIdx = idx;
          activeSection = SECTIONS[idx].id;
          render();
          focusZone('sections', idx);
        };
        secBtns[idx].onclick = function () {
          sectionIdx = idx;
          activeSection = SECTIONS[idx].id;
          render();
          focusZone('panel', 0);
        };
      })(k);
    }

    renderPanel();
  }

  function renderPanel() {
    if (!container) return;
    var panel = container.querySelector('#settings-panel-scroll');
    if (!panel) return;
    var settings = TV.store.getSettings();
    var esc = TV.util.escapeHtml;
    var html = '';

    if (activeSection === 'sources') {
      var listHtml = '';
      for (var i = 0; i < settings.sources.length; i++) {
        var src = settings.sources[i];
        var latText = src.status === 'testing'
          ? '测速中...'
          : (src.status === 'timeout' ? '不可达' : (src.latencyMs ? (src.latencyMs + ' ms') : '未测速'));
        listHtml +=
          '<div class="settings-card settings-card-row">' +
            '<div style="min-width:0;padding-right:20px;flex:1;">' +
              '<div style="display:flex;align-items:center;">' +
                '<span style="font-size:25px;font-weight:600;color:#FFFFFF;">' + esc(src.name) + '</span>' +
                '<span style="margin-left:16px;font-size:20px;color:' + (src.status === 'timeout' ? '#F59E0B' : '#00C060') + ';" class="tabular-nums">' + esc(latText) + '</span>' +
              '</div>' +
              '<div style="margin-top:6px;font-size:20px;color:#6B6F78;" class="truncate">' + esc(src.url) + '</div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;flex-shrink:0;">' +
              '<button type="button" class="mini-btn' + (src.enabled ? ' is-on' : '') + '" data-focusable="true" data-zone="panel" data-act="toggle-src" data-id="' + esc(src.id) + '">' + (src.enabled ? '已启用' : '已停用') + '</button>' +
              '<button type="button" class="mini-btn" data-focusable="true" data-zone="panel" data-act="up-src" data-idx="' + i + '">上移</button>' +
              '<button type="button" class="mini-btn" data-focusable="true" data-zone="panel" data-act="down-src" data-idx="' + i + '">下移</button>' +
              (settings.sources.length > 1
                ? '<button type="button" class="mini-btn" data-focusable="true" data-zone="panel" data-act="del-src" data-id="' + esc(src.id) + '">删除</button>'
                : '') +
            '</div>' +
          '</div>';
      }

      html =
        '<div class="settings-card-row" style="margin-bottom:20px;">' +
          '<div>' +
            '<h2 class="settings-h2">苹果CMS 资源站列表</h2>' +
            '<p class="settings-sub">请求失败或超时 8 秒自动切换下一个域名，搜索时并发聚合已启用源</p>' +
          '</div>' +
          '<button type="button" class="primary-btn" data-focusable="true" data-zone="panel" data-act="speed-test">一键真实测速</button>' +
        '</div>' +
        listHtml +
        '<div class="settings-card" style="margin-top:24px;">' +
          '<div style="font-size:24px;font-weight:600;color:#FFFFFF;margin-bottom:16px;">新增苹果CMS资源站</div>' +
          '<div style="display:flex;align-items:center;">' +
            '<input id="inp-src-name" type="text" class="settings-input" style="width:280px;" placeholder="名称（如：备用资源）" data-focusable="true" data-zone="panel">' +
            '<input id="inp-src-url" type="text" class="settings-input" style="flex:1;margin-left:14px;" placeholder="https://.../api.php/provide/vod/" data-focusable="true" data-zone="panel">' +
            '<button type="button" class="primary-btn" style="margin-left:14px;height:54px;" data-focusable="true" data-zone="panel" data-act="add-src">添加</button>' +
          '</div>' +
        '</div>';
    } else if (activeSection === 'domains') {
      var rulesHtml = '';
      for (var r = 0; r < settings.domainRules.length; r++) {
        var rule = settings.domainRules[r];
        rulesHtml +=
          '<div class="settings-card settings-card-row">' +
            '<div>' +
              '<div style="font-size:24px;font-weight:600;color:#FFFFFF;">' +
                '<span>' + esc(rule.from) + '</span>' +
                '<span style="margin:0 16px;color:#00C060;">→</span>' +
                '<span style="color:#00C060;">' + esc(rule.to) + '</span>' +
              '</div>' +
              '<div style="margin-top:6px;font-size:20px;color:#6B6F78;">' + esc(rule.note || '') + '</div>' +
            '</div>' +
            '<button type="button" class="mini-btn" data-focusable="true" data-zone="panel" data-act="del-rule" data-id="' + esc(rule.id) + '">删除</button>' +
          '</div>';
      }
      html =
        '<h2 class="settings-h2">域名替换表</h2>' +
        '<p class="settings-sub" style="margin-bottom:20px;">应对资源站更换图片或播放域名，所有图片地址和 m3u8 地址会自动执行字符串替换</p>' +
        rulesHtml +
        '<div class="settings-card" style="margin-top:24px;">' +
          '<div style="font-size:24px;font-weight:600;color:#FFFFFF;margin-bottom:16px;">新增替换规则</div>' +
          '<div style="display:flex;align-items:center;">' +
            '<input id="inp-rule-from" type="text" class="settings-input" style="flex:1;" placeholder="旧域名（如 old.pic.com）" data-focusable="true" data-zone="panel">' +
            '<span style="margin:0 14px;font-size:24px;color:#6B6F78;">→</span>' +
            '<input id="inp-rule-to" type="text" class="settings-input" style="flex:1;" placeholder="新域名（如 new.pic.com）" data-focusable="true" data-zone="panel">' +
            '<button type="button" class="primary-btn" style="margin-left:14px;height:54px;" data-focusable="true" data-zone="panel" data-act="add-rule">添加规则</button>' +
          '</div>' +
        '</div>';
    } else if (activeSection === 'network') {
      html =
        '<h2 class="settings-h2">跨域中转</h2>' +
        '<p class="settings-sub" style="margin-bottom:20px;">若实机 webOS 拦截跨域请求，填入中转地址后所有请求自动改走 &lt;中转&gt;/?url=&lt;原地址&gt;</p>' +
        '<div class="settings-card">' +
          '<div style="font-size:24px;font-weight:600;color:#FFFFFF;margin-bottom:12px;">跨域中转地址（留空表示直连）</div>' +
          '<div style="display:flex;align-items:center;">' +
            '<input id="inp-proxy" type="text" class="settings-input" style="flex:1;" value="' + esc(settings.proxyUrl || '') + '" placeholder="例如：https://proxy.example.com" data-focusable="true" data-zone="panel">' +
            '<button type="button" class="primary-btn" style="margin-left:14px;height:54px;" data-focusable="true" data-zone="panel" data-act="save-proxy">保存</button>' +
          '</div>' +
          '<div style="margin-top:10px;font-size:20px;color:#6B6F78;">' +
            (settings.proxyUrl ? ('当前格式：' + esc(settings.proxyUrl) + '/?url=...') : '当前模式：直连（不使用中转）') +
          '</div>' +
        '</div>' +
        (TV.rankings ?
          '<div class="settings-card settings-card-row">' +
            '<div>' +
              '<div style="font-size:26px;font-weight:600;color:#FFFFFF;">启用' + esc(TV.rankings.name || '榜单插件') + '</div>' +
              '<div style="margin-top:6px;font-size:21px;color:#A8ABB3;">关闭后首页与频道页只用资源站子分类</div>' +
            '</div>' +
            '<button type="button" class="mini-btn' + (settings.rankingsEnabled !== false ? ' is-on' : '') + '" style="height:54px;padding:0 32px;font-size:24px;" data-focusable="true" data-zone="panel" data-act="toggle-rankings">' +
              (settings.rankingsEnabled !== false ? '已开启' : '已关闭') +
            '</button>' +
          '</div>' : '');
    } else if (activeSection === 'playback') {
      var rowLabels = [
        ['continueWatching', '继续观看'],
        ['hotTv', '热播剧集'],
        ['hotMovies', '热播电影'],
        ['hotVariety', '热播综艺'],
        ['hotAnime', '热播动漫'],
        ['recentUpdates', '最新更新'],
      ];
      var homeRowBtns = '';
      for (var h = 0; h < rowLabels.length; h++) {
        var rk = rowLabels[h][0];
        var rl = rowLabels[h][1];
        var on = Boolean(settings.homeRows[rk]);
        homeRowBtns +=
          '<button type="button" class="mini-btn' + (on ? ' is-on' : '') + '" style="height:56px;justify-content:space-between;padding:0 20px;margin:0;" data-focusable="true" data-zone="panel" data-act="toggle-row" data-row="' + rk + '">' +
            '<span>' + rl + '</span><span>' + (on ? '显示' : '隐藏') + '</span>' +
          '</button>';
      }
      html =
        '<h2 class="settings-h2">播放偏好与首页栏目</h2>' +
        '<div class="settings-card settings-card-row">' +
          '<div><div style="font-size:25px;font-weight:600;color:#FFFFFF;">自动连播下一集</div><div style="margin-top:4px;font-size:20px;color:#A8ABB3;">剩余 10 秒时右下角提示并自动切换下一集</div></div>' +
          '<button type="button" class="mini-btn' + (settings.autoPlayNext ? ' is-on' : '') + '" style="height:50px;padding:0 28px;" data-focusable="true" data-zone="panel" data-act="toggle-autonext">' + (settings.autoPlayNext ? '开启' : '关闭') + '</button>' +
        '</div>' +
        '<div class="settings-card settings-card-row">' +
          '<div><div style="font-size:25px;font-weight:600;color:#FFFFFF;">默认跳过片头 / 片尾秒数</div><div style="margin-top:4px;font-size:20px;color:#A8ABB3;">播放页也可按单部剧集独立记忆</div></div>' +
          '<div style="display:flex;align-items:center;font-size:22px;" class="tabular-nums">' +
            '<span style="color:#A8ABB3;margin-right:10px;">片头</span>' +
            '<button type="button" class="mini-btn" data-focusable="true" data-zone="panel" data-act="skip-intro" data-delta="-15">-</button>' +
            '<span style="width:72px;text-align:center;color:#FFFFFF;font-weight:600;">' + (settings.defaultSkipIntro || 0) + 's</span>' +
            '<button type="button" class="mini-btn" style="margin-left:0;" data-focusable="true" data-zone="panel" data-act="skip-intro" data-delta="15">+</button>' +
            '<span style="color:#A8ABB3;margin-left:24px;margin-right:10px;">片尾</span>' +
            '<button type="button" class="mini-btn" data-focusable="true" data-zone="panel" data-act="skip-outro" data-delta="-15">-</button>' +
            '<span style="width:72px;text-align:center;color:#FFFFFF;font-weight:600;">' + (settings.defaultSkipOutro || 0) + 's</span>' +
            '<button type="button" class="mini-btn" style="margin-left:0;" data-focusable="true" data-zone="panel" data-act="skip-outro" data-delta="15">+</button>' +
          '</div>' +
        '</div>' +
        '<div class="settings-card">' +
          '<div style="font-size:25px;font-weight:600;color:#FFFFFF;">首页海报行显示开关</div>' +
          '<div class="home-rows-grid">' + homeRowBtns + '</div>' +
        '</div>';
    } else if (activeSection === 'backup') {
      var kb = Math.round(TV.store.getCacheBytes() / 1024);
      html =
        '<h2 class="settings-h2">缓存管理与配置导出 / 导入</h2>' +
        '<div class="settings-card settings-card-row">' +
          '<div>' +
            '<div style="font-size:25px;font-weight:600;color:#FFFFFF;">本地缓存占用（上限 2 MB）</div>' +
            '<div style="margin-top:4px;font-size:21px;color:#A8ABB3;" class="tabular-nums">榜单与分类缓存当前占用：' + kb + ' KB</div>' +
          '</div>' +
          '<button type="button" class="secondary-btn" style="background-color:#262932;" data-focusable="true" data-zone="panel" data-act="clear-cache">清除缓存</button>' +
        '</div>' +
        '<div class="settings-card">' +
          '<div class="settings-card-row" style="margin-bottom:14px;">' +
            '<div>' +
              '<div style="font-size:25px;font-weight:600;color:#FFFFFF;">导出 / 导入完整数据</div>' +
              '<div style="margin-top:4px;font-size:20px;color:#A8ABB3;">包含资源站、域名替换表、观看历史与收藏，防止开发者模式过期重装丢失数据</div>' +
            '</div>' +
            '<div style="display:flex;">' +
              '<button type="button" class="primary-btn" style="height:50px;padding:0 22px;" data-focusable="true" data-zone="panel" data-act="export">导出配置</button>' +
              '<button type="button" class="secondary-btn" style="margin-left:12px;height:50px;padding:0 22px;background-color:#262932;" data-focusable="true" data-zone="panel" data-act="import">导入配置</button>' +
            '</div>' +
          '</div>' +
          '<textarea id="inp-backup" rows="9" class="settings-textarea" data-focusable="true" data-zone="panel" placeholder="点击「导出配置」生成 JSON，或粘贴备份 JSON 后点击「导入配置」...">' + esc(backupText) + '</textarea>' +
        '</div>';
    } else if (activeSection === 'diagnostics') {
      var diagHtml = '';
      if (diagResults) {
        for (var d = 0; d < diagResults.length; d++) {
          var row = diagResults[d];
          diagHtml +=
            '<div class="settings-card settings-card-row" style="padding:18px 22px;">' +
              '<span style="font-size:23px;font-weight:600;color:#FFFFFF;">' + esc(row.item) + '</span>' +
              '<span style="font-size:20px;font-family:monospace;color:' + (row.ok ? '#00C060' : '#F59E0B') + ';max-width:780px;text-align:right;word-break:break-all;">' + esc(row.result) + '</span>' +
            '</div>';
        }
      } else {
        diagHtml =
          '<div class="settings-card" style="text-align:center;padding:36px;font-size:23px;color:#A8ABB3;">' +
            '点击右上角「一键运行真实诊断」检测 User-Agent、跨域放行、资源站海报、HLS 解码支持等实机指标' +
          '</div>';
      }

      html =
        '<div class="settings-card-row">' +
          '<div>' +
            '<h2 class="settings-h2">LG webOS 实机诊断工具</h2>' +
            '<p class="settings-sub">装到 LG 电视后一键核验内核版本、跨域放行、海报加载与遥控器键码</p>' +
          '</div>' +
          '<button type="button" class="primary-btn" data-focusable="true" data-zone="panel" data-act="run-diag">' + (diagRunning ? '正在诊断...' : '一键运行真实诊断') + '</button>' +
        '</div>' +
        '<div class="settings-card settings-card-row">' +
          '<div>' +
            '<div style="font-size:24px;font-weight:600;color:#FFFFFF;">性能浮层</div>' +
            '<div style="margin-top:4px;font-size:20px;color:#A8ABB3;">右上角显示帧率、按键响应时间、长任务次数、DOM 数量与内存，用于实机排查卡顿；关闭后零开销</div>' +
          '</div>' +
          '<button type="button" class="mini-btn' + (settings.perfOverlay ? ' is-on' : '') + '" style="height:50px;padding:0 28px;" data-focusable="true" data-zone="panel" data-act="toggle-perf">' + (settings.perfOverlay ? '开启' : '关闭') + '</button>' +
        '</div>' +
        '<div class="settings-card settings-card-row">' +
          '<div>' +
            '<div style="font-size:24px;font-weight:600;color:#FFFFFF;">播放内核</div>' +
            '<div style="margin-top:4px;font-size:20px;color:#A8ABB3;">hls.js：网页内解析片源，兼容资源站插播断点（推荐）；系统：电视自带 HLS 播放器，遇到断点多的片源可能卡死</div>' +
          '</div>' +
          '<button type="button" class="mini-btn' + (settings.playerEngine !== 'native' ? ' is-on' : '') + '" style="height:50px;padding:0 28px;" data-focusable="true" data-zone="panel" data-act="toggle-engine">' + (settings.playerEngine === 'native' ? '系统' : 'hls.js') + '</button>' +
        '</div>' +
        '<div class="settings-card settings-card-row">' +
          '<div>' +
            '<div style="font-size:24px;font-weight:600;color:#FFFFFF;">遥控器按键 keyCode 实时检测</div>' +
            '<div style="margin-top:4px;font-size:20px;color:#A8ABB3;">按下任意方向键、确认、返回（webOS 461 / Esc 27）或彩键即可查看实际键码</div>' +
          '</div>' +
          '<div id="diag-key-box" style="padding:12px 24px;border-radius:8px;background-color:#0F1014;font-size:24px;font-family:monospace;color:#00C060;" class="tabular-nums">' + esc(lastKeyText) + '</div>' +
        '</div>' +
        diagHtml;
    }

    panel.innerHTML = html;
    bindPanelEvents(panel);
  }

  function runRealSpeedTest() {
    var settings = TV.store.getSettings();
    settings.sources = settings.sources.map(function (s) {
      s.status = 'testing';
      return s;
    });
    TV.store.saveSettings(settings);
    renderPanel();

    var promises = settings.sources.map(function (src) {
      return TV.maccms.pingSource(src).then(function (res) {
        src.status = res.ok ? 'ok' : 'timeout';
        src.latencyMs = res.ok ? res.latencyMs : null;
      });
    });

    Promise.all(promises).then(function () {
      TV.store.saveSettings(settings);
      TV.toast.show('资源站真实测速完成');
      renderPanel();
      if (activeZone === 'panel') focusZone('panel', 0);
    });
  }

  function testImageLoad(url) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.referrerPolicy = 'no-referrer';
      var done = false;
      var timer = setTimeout(function () {
        if (!done) { done = true; resolve({ ok: false, msg: '加载超时' }); }
      }, 6000);
      img.onload = function () {
        if (!done) { done = true; clearTimeout(timer); resolve({ ok: true, msg: '加载成功 (' + img.naturalWidth + '×' + img.naturalHeight + ')' }); }
      };
      img.onerror = function () {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve({ ok: false, msg: '加载失败（检查网络，或在域名替换表中更新图片域名）' });
        }
      };
      img.src = url;
    });
  }

  function runRealDiagnostics() {
    if (diagRunning) return;
    diagRunning = true;
    renderPanel();

    var settings = TV.store.getSettings();
    var primarySrc = settings.sources[0];
    var v = document.createElement('video');
    var hlsSupport = v.canPlayType('application/vnd.apple.mpegurl') || v.canPlayType('application/x-mpegURL') || 'unsupported';
    var hasPalm = typeof global.PalmServiceBridge === 'function';

    var maccmsTest = primarySrc
      ? TV.maccms.pingSource(primarySrc)
      : Promise.resolve({ ok: false, error: '未配置资源站' });

    // A poster from the resource site's newest list (bypasses the list cache)
    var posterTest = primarySrc
      ? TV.maccms.fetchRecentUpdates(24, 1).then(function (res) {
          var m = (res.items || [])[0];
          return { pic: m && m.pic ? TV.net.resolveImageUrl(m.pic) : '' };
        }, function () { return { pic: '' }; })
      : Promise.resolve({ pic: '' });

    Promise.all([maccmsTest, posterTest]).then(function (res) {
      var mac = res[0];
      var poster = res[1];
      var picStart = Date.now();
      var imgPromise = poster.pic
        ? testImageLoad(poster.pic).then(function (r) {
            if (r.ok) r.msg += '，' + (Date.now() - picStart) + 'ms';
            return r;
          })
        : Promise.resolve({ ok: false, msg: '资源站不可达，无法测试海报' });

      imgPromise.then(function (imgRes) {
        diagRunning = false;
        diagResults = [
          { item: '浏览器内核 (User-Agent)', result: navigator.userAgent, ok: true },
          { item: '画布分辨率', result: window.innerWidth + '×' + window.innerHeight + ' (设计画布 1920×1080)', ok: true },
          { item: '苹果CMS 主站连通性', result: mac.ok ? ('可达 (' + mac.latencyMs + 'ms)') : ('失败: ' + (mac.error || '超时')), ok: mac.ok },
          { item: '海报图片', result: imgRes.msg, ok: imgRes.ok },
          { item: '原生 <video> HLS m3u8 支持', result: hlsSupport === 'unsupported' ? '浏览器返回不支持（实机 webOS 5 通常为 maybe/probably）' : ('支持 (' + hlsSupport + ')'), ok: hlsSupport !== 'unsupported' },
          { item: 'webOS PalmServiceBridge', result: hasPalm ? '已检测到（可用于防屏保）' : '未检测到（非 webOS 环境正常现象）', ok: hasPalm },
        ];
        TV.toast.show('实机诊断完成');
        renderPanel();
        if (activeZone === 'panel') focusZone('panel', 0);
      });
    });
  }

  function handlePanelAction(el) {
    if (!el) return;
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      el.focus();
      return;
    }

    var act = el.getAttribute('data-act');
    var settings = TV.store.getSettings();

    if (act === 'speed-test') {
      runRealSpeedTest();
      return;
    }
    if (act === 'toggle-src') {
      var sid = el.getAttribute('data-id');
      for (var i = 0; i < settings.sources.length; i++) {
        if (settings.sources[i].id === sid) settings.sources[i].enabled = !settings.sources[i].enabled;
      }
      TV.store.saveSettings(settings);
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'up-src' || act === 'down-src') {
      var idx = Number(el.getAttribute('data-idx'));
      var target = act === 'up-src' ? idx - 1 : idx + 1;
      if (target >= 0 && target < settings.sources.length) {
        var tmp = settings.sources[idx];
        settings.sources[idx] = settings.sources[target];
        settings.sources[target] = tmp;
        TV.store.saveSettings(settings);
        renderPanel();
        focusZone('panel', panelIdx);
      }
      return;
    }
    if (act === 'del-src') {
      var delId = el.getAttribute('data-id');
      settings.sources = settings.sources.filter(function (s) { return s.id !== delId; });
      TV.store.saveSettings(settings);
      renderPanel();
      focusZone('panel', Math.max(0, panelIdx - 1));
      return;
    }
    if (act === 'add-src') {
      var nameEl = container.querySelector('#inp-src-name');
      var urlEl = container.querySelector('#inp-src-url');
      var n = nameEl ? nameEl.value.trim() : '';
      var u = urlEl ? urlEl.value.trim() : '';
      if (!n || !u) {
        TV.toast.show('请填写资源站名称和接口地址');
        return;
      }
      settings.sources.push({ id: 'src-' + Date.now(), name: n, url: u, enabled: true, latencyMs: null, status: 'idle' });
      TV.store.saveSettings(settings);
      TV.toast.show('已新增资源站：' + n);
      renderPanel();
      focusZone('panel', 0);
      return;
    }
    if (act === 'del-rule') {
      var rid = el.getAttribute('data-id');
      settings.domainRules = settings.domainRules.filter(function (r) { return r.id !== rid; });
      TV.store.saveSettings(settings);
      renderPanel();
      focusZone('panel', 0);
      return;
    }
    if (act === 'add-rule') {
      var fromEl = container.querySelector('#inp-rule-from');
      var toEl = container.querySelector('#inp-rule-to');
      var f = fromEl ? fromEl.value.trim() : '';
      var t = toEl ? toEl.value.trim() : '';
      if (!f || !t) {
        TV.toast.show('请填写旧域名和新域名');
        return;
      }
      settings.domainRules.push({ id: 'rule-' + Date.now(), from: f, to: t, note: '自定义规则' });
      TV.store.saveSettings(settings);
      TV.toast.show('已添加域名替换规则');
      renderPanel();
      focusZone('panel', 0);
      return;
    }
    if (act === 'save-proxy') {
      var pEl = container.querySelector('#inp-proxy');
      settings.proxyUrl = pEl ? pEl.value.trim() : '';
      TV.store.saveSettings(settings);
      TV.toast.show(settings.proxyUrl ? '已保存跨域中转地址' : '已清除中转地址（直连模式）');
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'toggle-rankings') {
      settings.rankingsEnabled = settings.rankingsEnabled === false;
      TV.store.saveSettings(settings);
      TV.toast.show(settings.rankingsEnabled ? '已开启榜单插件' : '已关闭榜单插件（仅使用资源站）');
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'toggle-perf') {
      settings.perfOverlay = !settings.perfOverlay;
      TV.store.saveSettings(settings);
      TV.perf.setEnabled(settings.perfOverlay);
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'toggle-engine') {
      settings.playerEngine = settings.playerEngine === 'native' ? 'hlsjs' : 'native';
      TV.store.saveSettings(settings);
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'toggle-autonext') {
      settings.autoPlayNext = !settings.autoPlayNext;
      TV.store.saveSettings(settings);
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'skip-intro' || act === 'skip-outro') {
      var delta = Number(el.getAttribute('data-delta')) || 0;
      if (act === 'skip-intro') settings.defaultSkipIntro = TV.util.clamp((settings.defaultSkipIntro || 0) + delta, 0, 300);
      else settings.defaultSkipOutro = TV.util.clamp((settings.defaultSkipOutro || 0) + delta, 0, 300);
      TV.store.saveSettings(settings);
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'toggle-row') {
      var rKey = el.getAttribute('data-row');
      settings.homeRows[rKey] = !settings.homeRows[rKey];
      TV.store.saveSettings(settings);
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'clear-cache') {
      TV.store.clearAllCache();
      TV.net.clearMemoryCache();
      TV.toast.show('已清除全部本地缓存');
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'export') {
      backupText = JSON.stringify(TV.store.exportAll(), null, 2);
      TV.toast.show('已生成完整配置备份（含历史与收藏）');
      renderPanel();
      focusZone('panel', panelIdx);
      return;
    }
    if (act === 'import') {
      var ta = container.querySelector('#inp-backup');
      var txt = ta ? ta.value.trim() : backupText.trim();
      try {
        TV.store.importAll(JSON.parse(txt));
        TV.toast.show('配置、历史与收藏导入成功');
        renderPanel();
        focusZone('panel', panelIdx);
      } catch (e) {
        TV.toast.show('JSON 格式有误，请检查后重试');
      }
      return;
    }
    if (act === 'run-diag') {
      runRealDiagnostics();
    }
  }

  function bindPanelEvents(panel) {
    var els = panel.querySelectorAll('[data-zone="panel"]');
    for (var i = 0; i < els.length; i++) {
      (function (el, idx) {
        el.setAttribute('data-index', String(idx));
        el.onmouseenter = function () { focusZone('panel', idx); };
        el.onclick = function () {
          focusZone('panel', idx);
          handlePanelAction(el);
        };
      })(els[i], i);
    }
  }

  function updatePanelScroll(el) {
    if (!container || !el) return;
    var scroller = container.querySelector('#settings-panel-scroll');
    if (!scroller) return;
    var top = el.offsetTop;
    var p = el.offsetParent;
    while (p && p !== scroller) {
      top += p.offsetTop;
      p = p.offsetParent;
    }
    var maxScroll = Math.max(0, scroller.scrollHeight - 920);
    var targetY = TV.util.clamp(top - 360, 0, maxScroll);
    scroller.style.transform = 'translateY(' + (-targetY) + 'px)';
  }

  function focusZone(zone, idx) {
    if (!container) return;
    var els = TV.focus.getZoneItems(container, zone);
    if (els.length === 0) return;
    var safe = TV.util.clamp(idx || 0, 0, els.length - 1);
    activeZone = zone;
    if (zone === 'sections') sectionIdx = safe;
    else panelIdx = safe;
    TV.focus.setFocus(els[safe], zone, safe);
    if (zone === 'panel') updatePanelScroll(els[safe]);
  }

  function mount(stageEl) {
    container = stageEl;
    activeSection = SECTIONS[sectionIdx].id;
    render();
    focusZone('sections', sectionIdx);

    if (unsubRawKey) unsubRawKey();
    unsubRawKey = TV.keys.addRawListener(function (info) {
      lastKeyText = 'key="' + info.key + '" · keyCode=' + info.keyCode;
      var box = container && container.querySelector('#diag-key-box');
      if (box) box.textContent = lastKeyText;
    });
  }

  function unmount() {
    if (unsubRawKey) {
      unsubRawKey();
      unsubRawKey = null;
    }
  }

  function handleKey(action, meta) {
    if (action === 'BACK') {
      if (meta && meta.fromInput) {
        focusZone('panel', panelIdx);
        return true;
      }
      if (activeZone === 'panel') {
        focusZone('sections', sectionIdx);
        return true;
      }
      TV.app.focusTopNav();
      return true;
    }

    if (activeZone === 'sections') {
      if (action === 'UP') {
        if (sectionIdx > 0) {
          sectionIdx--;
          activeSection = SECTIONS[sectionIdx].id;
          render();
          focusZone('sections', sectionIdx);
        } else {
          TV.app.focusTopNav();
        }
      } else if (action === 'DOWN') {
        if (sectionIdx < SECTIONS.length - 1) {
          sectionIdx++;
          activeSection = SECTIONS[sectionIdx].id;
          render();
          focusZone('sections', sectionIdx);
        }
      } else if (action === 'RIGHT' || action === 'OK') {
        focusZone('panel', 0);
      }
      return true;
    }

    if (activeZone === 'panel') {
      var els = TV.focus.getZoneItems(container, 'panel');
      if (action === 'LEFT') {
        if (panelIdx > 0) focusZone('panel', panelIdx - 1);
        else focusZone('sections', sectionIdx);
      } else if (action === 'RIGHT') {
        if (panelIdx < els.length - 1) focusZone('panel', panelIdx + 1);
      } else if (action === 'UP') {
        if (panelIdx > 0) focusZone('panel', panelIdx - 1);
        else TV.app.focusTopNav();
      } else if (action === 'DOWN') {
        if (panelIdx < els.length - 1) focusZone('panel', panelIdx + 1);
      } else if (action === 'OK') {
        handlePanelAction(els[panelIdx]);
      }
      return true;
    }

    return false;
  }

  TV.pages = TV.pages || {};
  TV.pages.settings = {
    mount: mount,
    unmount: unmount,
    handleKey: handleKey,
    enterFromNav: function () { focusZone('sections', sectionIdx); },
    getSavedFocus: function () { return { zone: activeZone, index: activeZone === 'sections' ? sectionIdx : panelIdx }; },
  };
})(window);
