# footprints · 宝宝成长记录

基于原有域名检测页改造的私密宝宝成长档案。静态前端 + WorkBuddy 云端服务（数据库 / 对象存储 / 登录），默认仅登录用户可见，搜索引擎不收录。

## 功能

- 首页：记录数、里程碑数、照片数概览，最近 5 条记录
- 时间轴：按月份分组，里程碑 / 日记 / 照片三类记录，标签与月龄展示
- 相册：云端照片，按月龄与日期归档，签名链接访问
- 日记：日常文字记录
- 设置：宝宝小名与出生日期、记录 JSON 导出、退出登录

## 技术栈

- 原生 HTML / CSS / JavaScript，无构建步骤
- `@tencent-ai/workbuddy-cloud-sdk`（CDN 引入，`@dev` 通道）
- GSAP 3.13（CDN）：登录卡入场、模块切换、时间轴与相册的错落动画
- WorkBuddy Cloud Service：PostgreSQL 数据库 + 对象存储 + 手机号验证码 / 微信登录（需在云服务管理页开启开关）

## 视觉设计

由 ui-ux-pro-max 设计系统驱动：深色极光玻璃拟态，紫（`#8b5cf6`）青（`#22d3ee`）霓虹光晕，Inter 无衬线字体，渐变玻璃卡片与发光导航。图标全部为内联 SVG，未用 emoji。动效在 `prefers-reduced-motion` 下自动降级为静态呈现。

## 目录

```
index.html                 页面结构
styles.css                 深色极光玻璃拟态样式与设计令牌
app.js                     应用逻辑、鉴权门禁、数据库与存储调用
cloud-config.js            云端公共配置（endpoint / publishableKey 等，非密钥）
CNAME                      原有域名配置 footprints.imliujw.top
```

## 数据表

- `growth_records`：记录主体，字段含 `kind`（milestone / diary / photo）、`title`、`content`、`happened_on`、`tags[]`、`media_paths[]`
- `baby_profiles`：宝宝小名与出生日期

两表均开启 RLS，策略为 `owner_id = auth.uid()`，客户端不传 `owner_id`，由数据库默认值填充。

## 本地运行

```bash
python -m http.server 4173 --directory C:/footprints
```

浏览器打开 `http://localhost:4173`。说明：微信登录的回调必须走已发布的 HTTPS 域名，本地环境无法完成 OAuth 回调；手机号登录是否可用取决于云服务管理页的开关状态。

## 发布

使用「发布为应用」能力发布 `C:/footprints`，并复用创建云服务时的同一 `applicationId`（`wbapp_rr8Df6wKsYTLgnNRtDDSwK`），以保持云端登录的 Origin 匹配。

> 注意：云端登录校验请求的 Origin。若把站点另挂到 `footprints.imliujw.top` 而未在应用侧登记该域名，登录会失败。因此域名只做跳转入口，站点本体运行在 WorkBuddy 分配域名上。

## 分支与日常更新流程

同一个仓库 `liujiaweiand/footprints` 分成两条分支：

- `main`：只保留 `CNAME` 和跳转页，把 `footprints.imliujw.top` 导向成长站。这个分支基本不用再改。
- `app`：完整应用源码。当前工作区 `C:/footprints` 就在这个分支上。

后续每次更新：

1. 在 `C:/footprints` 修改代码，本地预览确认。
2. 提交到 `app` 分支：`git add . && git commit -m "update" && git push origin app`。
3. 在对话里说「更新发布」，重新发布到同一个 WorkBuddy 链接；分享链接不变，家人不用换地址。

不要回到 `main` 分支改应用文件，也不要在 `main` 上执行 WorkBuddy 发布。

## 上线前需要在云服务管理页确认

1. 开启「手机号登录」（用于验证码登录 / 注册）
2. 如需微信登录，开启「微信登录」开关
3. 确认不需要「WorkBuddy 账号登录」——当前版本已移除该入口，仅保留手机号 / 微信登录
4. 检查应用域名已登记为发布域名

## 安全

- 页面带 `noindex, nofollow`，不进入搜索引擎索引
- 所有用户数据查询与写入都在登录门禁之后，权限由数据库 RLS 兜底
- 照片存储在用户私有路径 `users/<uid>/growth/...`，通过 10 分钟有效期的签名链接展示
- 上传限制为图片、单张不超过 10 MB
- `cloud-config.js` 只含可公开的客户端配置，不含任何服务端密钥

## 后续扩展

- 身高 / 体重 / 头围曲线（当前版本按你的选择暂未实现）
- 家人共享：把照片改为 `sharedPath`，或增加家庭成员授权表
- 自动备份：定时任务导出记录与照片清单
- 时间轴照片瀑布流与年度回顾
