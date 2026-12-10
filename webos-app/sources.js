/**
 * 影视片源配置（苹果CMS v10 JSON 接口）
 *
 * 本仓库只提供播放框架，不内置任何片源。打包前请把你要用的片源填进下面的
 * vod 列表：可以从 docs/影视片源.md 直接复制现成的配置，也可以填自己的。
 *
 * 每一项：
 *   name   显示在「设置 → 资源站管理」里的名字
 *   url    接口地址，以 /api.php/provide/vod/ 结尾
 *   group  可选。同一个站的多个镜像域名填同一个 group：搜索时只查一次，
 *          一个域名失败自动换同组的下一个
 *   id     可选。不填时按域名自动生成；观看记录靠它找回片源，填了就别再改
 *
 * domainRules：资源站换了图片或播放域名时，把旧域名替换成新域名（可留空）。
 *
 * 修改后重新打包安装即可生效（电视上在设置里手动改过的列表会被这里覆盖）。
 */
window.TV_SOURCES = {
  vod: [
    // { name: '示例资源（主站）', url: 'https://example.com/api.php/provide/vod/', group: 'example' },
  ],
  domainRules: [
    // { from: 'old.pic.example.com', to: 'new.pic.example.com', note: '图片域名替换' },
  ],
};
