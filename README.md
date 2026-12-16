# lg-webos-tv-player

LG webOS 智能电视上的两个应用：**影视点播**和**直播电视**。用最基础的 HTML、CSS、JavaScript 写成，打包成 `.ipk` 后通过开发者模式装到电视上，全程用遥控器操作。

> [!WARNING]
> **只适用于 LG 电视（webOS 系统）。**
> 安卓电视、Google TV、小米 / 海信 / TCL / 索尼等安卓系统电视，三星（Tizen 系统）、电视盒子、投影仪都**不能**用。
> 不确定的话：电视「设置 → 常规 → 关于此电视」里能看到「webOS」字样的才可以。

> [!IMPORTANT]
> **本仓库不内置任何片源。** 装之前需要先按下面的文档填好片源（复制粘贴即可）：
> - [影视片源文档](docs/影视片源.md)：苹果CMS 资源站接口，含实测结果和推荐配置
> - [直播片源文档](docs/直播片源.md)：M3U 直播列表、常用频道和实测结果

## 两个应用

| | webOS影视（`webos-app/`） | webOS直播（`live-app/`） |
|---|---|---|
| 内容 | 电影、电视剧、综艺、动漫、短剧、体育 | 央视、卫视、港澳台等直播频道 |
| 片源 | 苹果CMS v10 资源站接口（可配多个，自动故障切换） | 多个 M3U 列表自动合并 |
| 功能 | 豆瓣热门榜单、分类筛选、拼音搜索、选集、续播、观看历史、跳过片头片尾 | 数字键换台、线路自动测速与切换、广告与假直播识别 |
| 应用 id | `io.github.lgwebos.vod` | `io.github.lgwebos.live` |

两个应用互相独立，可以只装其中一个。

- **不需要服务器**：电视直接访问片源，不用搭后台。
- **首页用豆瓣榜单**：首页大图、热播剧集 / 电影 / 综艺 / 动漫，频道页的「近期热门 / 最新 / 高分」和地区、类型筛选，都来自豆瓣的公开榜单（不用登录）。点开影片时按片名去你配置的资源站里找同一部来播放。
- **适配老电视**：不用任何框架，按 Chromium 68（2020 年 webOS 5 电视的浏览器内核）的能力编写，老电视也跑得动。
- **没有广告和统计**：代码里没有任何广告、统计或上报。

## 免责声明

本项目只是一个开源播放器框架，用于学习 webOS 应用开发。**本仓库不存储、不上传、不提供任何影视或电视内容**，也不对任何第三方片源的合法性负责。两份片源文档只整理了网络上他人公开发布的地址，这些内容是否获得版权授权，本仓库无法核实。请遵守你所在地区的法律法规，自行判断是否使用；使用产生的一切后果由使用者自己承担。本项目与 LG 电子、豆瓣没有任何关系，豆瓣榜单数据和海报的权利归豆瓣所有。如果你是相关权利人并认为某些地址不应出现在本仓库，请提交 Issue，我们会尽快删除。

## 目录

- [不会写代码？让 AI 帮你装](#不会写代码让-ai-帮你装)
- [安装教程](#安装教程)
  - [1. 注册 LG 开发者账号](#1-注册-lg-开发者账号)
  - [2. 电视上打开开发者模式](#2-电视上打开开发者模式)
  - [3. 电脑上安装 webOS CLI](#3-电脑上安装-webos-cli)
  - [4. 电脑关联电视](#4-电脑关联电视)
  - [5. 填写片源](#5-填写片源)
  - [6. 打包并安装到电视](#6-打包并安装到电视)
  - [7. 开发者模式续期](#7-开发者模式续期)
- [遥控器操作](#遥控器操作)
- [调试](#调试)
- [项目结构](#项目结构)
- [自己改代码](#自己改代码)
- [常见问题](#常见问题)
- [致谢与许可](#致谢与许可)

## 不会写代码？让 AI 帮你装

整个过程大约 30 分钟。电视上需要你自己按遥控器的步骤（第 1、2 步）跟着教程做即可；电脑上的操作可以交给能操作电脑的 AI 助手，例如 [Claude Code](https://claude.com/claude-code)、Cursor 等。打开它，把下面这段话发过去：

```text
请帮我把 https://github.com/Tim-rppl/lg-webos-tv-player 安装到我的 LG 电视上。
先完整阅读仓库的 README.md、docs/影视片源.md 和 docs/直播片源.md，然后按 README「安装教程」一步一步来：
1. 检查我的电脑有没有装 Node.js 20 以上版本和 webOS CLI（ares 命令），没有就帮我装好。
2. 我已经在电视上打开了开发者模式。需要电视 IP 和 Passphrase 时问我，我从电视屏幕上读给你。
3. 关联电视后，把两份片源文档里的「推荐配置」分别填进 webos-app/sources.js 和 live-app/sources.js。
4. 打包两个应用，安装到电视上，并告诉我在电视的哪里打开。
每一步做完告诉我结果；出错时先解释原因再处理。不要修改 sources.js 以外的代码。
```

只想装其中一个应用的话，在第 3、4 步里说明「只装影视」或「只装直播」。

## 安装教程

需要准备：

- 一台 LG webOS 电视，和电脑连在**同一个局域网**（同一个 Wi-Fi 或路由器）
- 一台电脑（macOS、Windows、Linux 都可以）
- 一个 LG 开发者账号（免费）

### 1. 注册 LG 开发者账号

1. 用电脑浏览器打开 [LG webOS TV 开发者网站](https://webostv.developer.lge.com/)。
2. 点右上角 **Sign In**，没有账号就选 **Create Account** 注册一个 LG 账号，按提示验证邮箱。
3. 记住账号和密码，下一步要在电视上登录。

### 2. 电视上打开开发者模式

LG 官方说明：[Developer Mode App](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app)

1. 在电视的应用商店（LG Content Store）搜索 **Developer Mode**，安装并打开。
2. 用第 1 步注册的 LG 开发者账号登录。
3. 把 **Dev Mode Status** 打开（ON）。电视会提示重启，确认后等它重启完。
4. 重新打开 **Developer Mode** 应用，把 **Key Server** 也打开（ON）。
5. **把屏幕上显示的这两项记下来**，第 4 步要用：
   - **IP 地址**（例如 `192.168.1.23`）
   - **Passphrase**（一串 6 位左右的字母数字，例如 `A1B2C3`）

建议再到电视「设置 → 常规 → 附加设置」里关掉 **快速开机+（Quick Start+）**，这样关机重启才会真正生效。

### 3. 电脑上安装 webOS CLI

webOS CLI 是 LG 官方的命令行工具（命令都以 `ares-` 开头），负责打包、安装、启动和调试。LG 官方说明：[CLI Installation](https://webostv.developer.lge.com/develop/tools/cli-installation)

1. 安装 [Node.js](https://nodejs.org/)，选 **20 或更高版本**（LTS 版即可）。
2. 打开终端（Windows 用「PowerShell」或「命令提示符」），安装 CLI：

```bash
npm install -g @webos-tools/cli
```

3. 检查是否装好，能看到版本号就行：

```bash
ares -V
```

> 不想用命令行也可以用社区的图形界面工具 [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop/releases) 来关联电视和安装 `.ipk`。不过打包（第 6 步）仍然需要命令行。

### 4. 电脑关联电视

把下面命令里的 `电视IP` 换成第 2 步记下的 IP 地址：

```bash
ares-setup-device --add tv -i "host=电视IP" -i "port=9922" -i "username=prisoner"
```

然后获取密钥，提示输入时填第 2 步记下的 **Passphrase**：

```bash
ares-novacom --device tv --getkey
```

检查是否连上，能显示电视型号和系统版本就说明成功了：

```bash
ares-device -i -d tv
```

这一步只需要做一次。以后电视 IP 变了，用 `ares-setup-device --modify tv -i "host=新IP"` 改一下即可。

### 5. 填写片源

先把本仓库下载到电脑：

```bash
git clone https://github.com/Tim-rppl/lg-webos-tv-player.git
```

```bash
cd lg-webos-tv-player
```

没有装 git 的话，在仓库页面点 **Code → Download ZIP** 下载后解压也一样。

然后用任意文本编辑器打开这两个文件，按文档把配置粘贴进去：

| 文件 | 照着哪个文档填 |
|---|---|
| `webos-app/sources.js` | [影视片源文档](docs/影视片源.md) 的「推荐配置」 |
| `live-app/sources.js` | [直播片源文档](docs/直播片源.md) 的「推荐配置」 |

### 6. 打包并安装到电视

在仓库目录下运行打包脚本（macOS / Linux 直接运行；Windows 请在 [Git Bash](https://git-scm.com/downloads) 或 WSL 里运行，需要装有 Python 3）：

```bash
./tools/build-ipk.sh
```

```bash
./tools/build-ipk.sh live-app
```

会在仓库目录下生成两个安装包：`io.github.lgwebos.vod_1.0.0_all.ipk`（影视）和 `io.github.lgwebos.live_1.0.0_all.ipk`（直播）。

安装到电视：

```bash
ares-install --device tv io.github.lgwebos.vod_1.0.0_all.ipk
```

```bash
ares-install --device tv io.github.lgwebos.live_1.0.0_all.ipk
```

装好后，在电视的应用列表里就能看到「webOS影视」和「webOS直播」。也可以从电脑直接启动：

```bash
ares-launch --device tv io.github.lgwebos.vod
```

<details>
<summary>不方便运行打包脚本？用官方 ares-package 打包</summary>

影视应用可以直接用官方命令打包：

```bash
ares-package webos-app
```

直播应用要先把 `live-app/shared.txt` 里列出的 3 个文件从 `webos-app/` 复制到 `live-app/` 的相同位置（`vendor/hls.light.min.js`、`vendor/hls.js-LICENSE.txt`、`js/core/keys.js`），再运行：

```bash
ares-package live-app
```

</details>

以后改了 `sources.js` 或代码，重新运行打包和安装两步即可，观看历史和收藏不会丢。

### 7. 开发者模式续期

开发者模式打开后有一个倒计时，现在的 Developer Mode 应用里显示约 **999 小时**（约 41 天；早期版本只有 50 小时，网上不少老教程还这么写）。倒计时到 0，自己装的应用会被电视自动删除。注意：

- 倒计时从打开开发者模式起一直在走，**电视关机也照样计时**。
- 偶尔会提前失效，例如电视在没联网时反复重启，或者同一个 LG 账号在另一台电视上打开了开发者模式。

续期会把倒计时重新拉满，方法任选一个：

- **手动**：打开电视上的 Developer Mode 应用，点 **Extend** 延长。
- **自动**（推荐，省得忘）：用仓库里的脚本定时续期，每周一次就足够。先保存续期令牌（只做一次，令牌不要提交到任何仓库）：

```bash
mkdir -p ~/.config/webos-devmode && ares-novacom --device tv --run "cat /var/luna/preferences/devmode_enabled" > ~/.config/webos-devmode/token && chmod 600 ~/.config/webos-devmode/token
```

  - macOS / Linux：`crontab -e`，加一行 `0 9 * * 1 /你的路径/lg-webos-tv-player/tools/renew-devmode.sh`（每周一 9 点续期）。
  - Windows：把令牌存到 `%USERPROFILE%\.config\webos-devmode\token`，在「任务计划程序」里新建每周运行一次的任务：程序填 `powershell.exe`，参数填 `-ExecutionPolicy Bypass -File "C:\你的路径\tools\renew-devmode.ps1"`。

万一过期被删，重新打开开发者模式、再装一次 `.ipk` 即可。影视应用的观看历史可以提前在「设置 → 缓存与备份 → 导出配置」里备份。

## 遥控器操作

**webOS直播**

| 按键 | 作用 |
|---|---|
| 上 / 下、CH+ / CH- | 换台 |
| 数字键 | 直接输入台号换台 |
| 左 / 右 | 换线路 |
| 确认 | 打开频道列表（最下面是「设置」：常用 / 全部频道、播放器、刷新列表） |
| 返回 | 关闭列表；连按两次退出 |

打开时自动播放上次看的频道。

**webOS影视**

| 按键 | 作用 |
|---|---|
| 方向键 / 确认 | 浏览和选择 |
| 返回 | 返回上一页；首页按返回会询问是否退出 |
| 数字键 | 搜索页输入数字 |

搜索页内置拼音输入法，用方向键选字母即可。

## 调试

电视里运行的是 Chrome 内核，可以像调试网页一样调试：

```bash
ares-inspect --device tv --app io.github.lgwebos.vod
```

命令会输出一个本地地址，用电脑上的 Chrome 打开，就能看到电视上这个应用的页面、Console 报错和网络请求。调试直播应用把 id 换成 `io.github.lgwebos.live`。

其他常用命令：

| 命令 | 作用 |
|---|---|
| `ares-launch --device tv --running` | 查看电视当前打开的应用 |
| `ares-launch --device tv --close <应用id>` | 关闭应用 |
| `ares-install --device tv --list` | 列出电视上自己装的应用 |
| `ares-install --device tv --remove <应用id>` | 卸载应用 |

影视应用里还有「设置 → 实机诊断」：一键检查资源站连通性、海报加载、视频格式支持，并能实时显示遥控器按键码和性能浮层。

在电脑浏览器里也能预览影视界面（资源站接口可能被浏览器跨域限制拦住，装到电视上不受影响）：

```bash
python3 -m http.server 8080 -d webos-app
```

然后打开 `http://127.0.0.1:8080/?preview`，用方向键、回车、Esc 操作。

## 项目结构

```text
webos-app/                 webOS影视
  sources.js               片源配置（你要填的文件）
  appinfo.json             应用清单：id、名称、图标
  index.html / css/
  js/core/                 存储、网络、遥控器按键、焦点、路由
  js/data/                 苹果CMS 接口、片名匹配、拼音输入法、插件接口（plugins.js）
  js/plugins/douban.js     豆瓣榜单插件（首页、频道筛选、搜索热词）
  js/ui/ js/pages/         界面组件和各个页面
  vendor/                  hls.js（播放 m3u8）
live-app/                  webOS直播
  sources.js               直播源配置（你要填的文件）
  shared.txt               打包时从 webos-app 复制进来的共用文件
  js/channels.js           合并 M3U 列表、频道名统一、线路测速、广告识别
  js/live.js / main.js     直播画面、换台、频道列表、设置
docs/                      两份片源文档
tools/
  build-ipk.sh             打包脚本
  check-syntax.js          检查代码有没有老电视不支持的写法
  renew-devmode.sh / .ps1  开发者模式自动续期
  cf-worker-proxy.js       可选的跨域中转（一般用不到）
test/                      单元测试
```

## 自己改代码

改完先在电脑上检查，再打包安装：

```bash
node tools/check-syntax.js
```

```bash
for t in test/*.js; do node "$t" || break; done
```

`check-syntax.js` 会检查有没有用到 Chromium 68 不支持的写法（`?.`、`??`、flex 的 `gap` 等）。webOS 5 电视的内核停在 2018 年，新语法在电视上会直接白屏。

- **改应用名或图标**：改各自的 `appinfo.json` 和 png 图片。
- **关掉豆瓣榜单**：电视上「设置 → 跨域中转 → 启用豆瓣榜单」可以随时开关；想彻底去掉，删除 `webos-app/index.html` 里引用 `js/plugins/douban.js` 的那一行再打包。关掉后首页和频道页只用资源站自己的分类列表。
- **换成别的榜单**：豆瓣榜单本身就是一个插件，接口写法见 `webos-app/js/data/plugins.js` 的注释（首页榜单、频道筛选、搜索热词、海报兜底、缺集备用地址），可以照着 `douban.js` 写一个自己的。
- **跨域中转**：webOS 本地应用一般不受跨域限制。如果你的网络环境拦截了接口，可以部署 `tools/cf-worker-proxy.js`（注释里有步骤），再在影视应用「设置 → 跨域中转」里填地址。

## 常见问题

**电视上找不到 Developer Mode 应用？**
确认电视是 LG webOS 系统，并且已登录 LG 账号。部分地区的应用商店可能需要把电视「设置 → 常规 → 位置 / 服务区域」改成其他国家才能搜到。

**`ares-novacom --getkey` 失败？**
检查电视上 Key Server 是否打开、电脑和电视是否在同一个局域网、IP 是否填对。电视重启后 IP 可能会变。

**装好了但打开提示没有配置片源？**
`sources.js` 没填或格式不对（比如少了逗号或引号）。改好后重新打包安装。

**影视能打开但搜不到片 / 播放失败？**
在「设置 → 资源站管理」里测速，换一个能用的站；也可以看片源文档里各站的实测情况。资源站经常换域名或限制地区。

**直播有些台很慢或打不开？**
公开直播线路本来就不稳定。第一次看某个台会慢一些，之后应用会记住能播的线路。长期打不开的台可以在直播片源文档里找替代列表。

**首页有几张海报只显示片名、没有图片？**
豆瓣的图片服务器会拒绝不是从豆瓣网页发出的请求。应用会改用一个限制较少的豆瓣图片域名，实测约 93% 的海报能直接显示；剩下的会自动按片名去资源站找同一部片的海报来顶替。两边都找不到的（资源站没有这部片，或片名不一致）只显示片名卡片，不影响点开播放。

**点开豆瓣榜单里的片提示「资源站暂无此片」？**
豆瓣榜单里的片，你配置的资源站不一定都有，尤其是刚上映的电影和小众外剧。可以按提示去搜索页换个关键词，或在片源文档里加更多资源站。

**按遥控器 Home 键离开后，再点图标打不开？**
2026 年 12 月 17 日之前的版本有这个问题：App 被设成「重新打开时自己切回前台」，但代码里没有执行这一步，所以一直停在后台。更新到最新代码，重新打包安装即可。旧版本可以先按返回键退出 App，或者在后台把它关掉再打开。

**应用突然不见了？**
开发者模式过期了，见[第 7 步](#7-开发者模式续期)。

## 致谢与许可

- 代码以 [MIT License](LICENSE) 开源。
- 播放 m3u8 使用 [hls.js](https://github.com/video-dev/hls.js)（Apache-2.0，许可见 `webos-app/vendor/hls.js-LICENSE.txt`）。
- 拼音输入法字库由 [mozillazg/pinyin-data](https://github.com/mozillazg/pinyin-data)（MIT）生成。
- 直播列表来自多个公开项目，见[直播片源文档](docs/直播片源.md#列表来源)。
