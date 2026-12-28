# footprints 项目约定

## 首要原则：移动端优先

本项目的主要使用端是手机（家长用手机浏览、翻看与上传）。后续所有新功能、交互、动效与性能优化，默认先按移动端设计与验收，桌面端作为增强：

- 先按手机竖屏（360–430px 宽、触屏、无 hover）设计，不出现只能 hover 才可用的功能或信息
- 触控目标不小于 44×44px，点击区域之间留足间距；手势不得与页面滚动、观片器翻页 / 缩放冲突
- 移动网络与中低端机优先：图片压缩与懒加载、按需加载资源、控制主线程开销；WebGL / GSAP 动效保持现有降级策略
- 兼容 iOS Safari、Android Chrome 与微信内置浏览器：音频自动播放必须由用户手势触发，iOS 的 `audio.volume` 只读；布局兼顾安全区 `env(safe-area-inset-*)`、动态视口与软键盘
- 验收先看手机视口，再做桌面回归

## 技术约定

- 原生 HTML / CSS / JavaScript，无构建步骤、无框架、无 ES Modules；脚本按 `index.html` 中的固定顺序加载，各自挂在 `window.Footprints*` 命名空间
- DOM 文本一律经 `textContent` 写入，不用 `innerHTML`；不使用 emoji（插画用内联 SVG）
- 新增本地 CSS / JS 资源时在 `index.html` 引用处带 `?v=YYYYMMDDx` 版本号，发布前递增
- 测试：在仓库根目录运行 `node --test`（零 npm 依赖）
- 本地预览：`python -m http.server 4173 --directory C:/footprints`，演示模式 `?demo=1`
- 设计文档与实施计划放在 `docs/superpowers/specs/` 与 `docs/superpowers/plans/`
- 详细架构、功能与数据表见 `README.md`
