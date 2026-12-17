# footprints · 宝宝成长记录

基于原有域名检测页改造的私密宝宝成长档案。静态前端 + WorkBuddy 云端服务（PostgreSQL 数据库），默认仅登录用户可见，搜索引擎不收录。

## 功能

- 登录：账号 + 密码，登录状态在本机保留 30 天；连续输错 5 次锁定 15 分钟
- 首页：记录数、里程碑数、照片数概览，最近 5 条记录
- 时间轴：按月份分组，里程碑 / 日记 / 照片三类记录，标签与月龄展示
- 相册：照片自动压缩（最长边 1600px，JPEG）后存入云端数据库，按月龄与日期归档
- 日记：日常文字记录
- 设置：宝宝小名与出生日期、记录 JSON 导出、修改密码、退出登录

## 技术栈

- 原生 HTML / CSS / JavaScript，无构建步骤
- `@tencent-ai/workbuddy-cloud-sdk`（CDN 引入，`@dev` 通道）
- GSAP 3.13（CDN）：登录卡入场、模块切换、时间轴与相册的错落动画
- WorkBuddy Cloud Service：PostgreSQL 数据库（账号认证、记录、照片统一走数据库 RPC）

## 登录与账号

云服务自带的 `cloud.auth` 只支持手机号验证码、邮箱、微信、WorkBuddy 账号登录，不提供自定义「账号 + 密码」。因此账号体系建在数据库里：

- `app_accounts`：用户名 + bcrypt 密码哈希（`pgcrypto`，cost 11），含失败次数与锁定时间
- `app_sessions`：只存会话令牌的 SHA-256 摘要，令牌明文仅在登录响应中返回给浏览器；每次校验自动续期 30 天
- 所有登录、会话校验、记录读写、照片上传/读取都通过 `SECURITY DEFINER` RPC 完成（`app_login`、`app_session`、`app_list_records`、`app_create_record`、`app_get_profile`、`app_save_profile`、`app_upload_media`、`app_get_media`、`app_change_password`、`app_logout`）
- 三个私有表均开启 RLS 且未向 `anon` / `authenticated` 授权，只能经 RPC 访问；内部函数 `_app_auth` 不对外开放
- 初始账号：`admin`（密码不写入仓库，见交付说明）；登录后可在「设置 → 修改密码」更换

## 视觉设计

由 ui-ux-pro-max 设计系统驱动：深色极光玻璃拟态，紫（`#8b5cf6`）青（`#22d3ee`）霓虹光晕，Inter 无衬线字体，渐变玻璃卡片与发光导航。图标全部为内联 SVG，未用 emoji。动效在 `prefers-reduced-motion` 下自动降级为静态呈现。

## 目录

```
index.html                 页面结构
styles.css                 深色极光玻璃拟态样式与设计令牌
app.js                     应用逻辑、登录态管理、RPC 调用与照片压缩
cloud-config.js            云端公共配置（endpoint / publishableKey 等，非密钥）
CNAME                      原有域名配置 footprints.imliujw.top
```

## 数据表

- `growth_records`：记录主体，字段含 `kind`（milestone / diary / photo）、`title`、`content`、`happened_on`、`tags[]`、`media_paths[]`（存照片 id）
- `baby_profiles`：宝宝小名与出生日期
- `app_accounts`：本地账号与密码哈希
- `app_sessions`：登录会话（令牌摘要）
- `growth_media`：照片二进制（`bytea`），单张不超过 2.4 MB

`growth_records` / `baby_profiles` 的 `owner_id` 现在写入 `acct_<账号id>`，原有 `owner_id = auth.uid()` 的 RLS 策略保留但不再由前端直接访问。其余三张私有表开启 RLS 且无任何对外授权。

## 本地运行

```bash
python -m http.server 4173 --directory C:/footprints
```

浏览器打开 `http://localhost:4173`。数据库 RPC 不限制来源 Origin，本地即可用初始账号登录并读写云端数据。

## 发布

使用「发布为应用」能力发布 `C:/footprints`，并复用创建云服务时的同一 `applicationId`（`wbapp_rr8Df6wKsYTLgnNRtDDSwK`），以保持云端 Origin 匹配。

> 注意：云端数据面会校验 `publishableKey` 与 Origin。若把站点另挂到 `footprints.imliujw.top` 而未在应用侧登记该域名，请求会被拒绝。因此域名只做跳转入口，站点本体运行在 WorkBuddy 分配域名上。

## 分支与日常更新流程

同一个仓库 `liujiaweiand/footprints` 分成两条分支：

- `main`：只保留 `CNAME` 和跳转页，把 `footprints.imliujw.top` 导向成长站。这个分支基本不用再改。
- `app`：完整应用源码。当前工作区 `C:/footprints` 就在这个分支上。

后续每次更新：

1. 在 `C:/footprints` 修改代码，本地预览确认。
2. 提交到 `app` 分支：`git add . && git commit -m "update" && git push origin app`。
3. 在对话里说「更新发布」，重新发布到同一个 WorkBuddy 链接；分享链接不变，家人不用换地址。

不要回到 `main` 分支改应用文件，也不要在 `main` 上执行 WorkBuddy 发布。

## 安全

- 页面带 `noindex, nofollow`，不进入搜索引擎索引
- 密码只存 bcrypt 哈希；会话令牌只存 SHA-256 摘要；退出登录或改密后旧会话立即失效
- 连续 5 次密码错误锁定账号 15 分钟；对不存在的用户名也执行同等耗时的哈希校验
- 所有数据读写都在 RPC 内校验会话令牌并按账号隔离，私有表不向客户端角色开放
- 照片以压缩后的 JPEG/PNG/WebP/GIF 存入数据库，读取时校验归属账号
- `cloud-config.js` 只含可公开的客户端配置，不含任何服务端密钥

## 后续扩展

- 身高 / 体重 / 头围曲线（当前版本按你的选择暂未实现）
- 家人共享：为家人新增账号（同一套 RPC 可扩展多账号或共享家庭空间）
- 自动备份：定时任务导出记录与照片清单
- 时间轴照片瀑布流与年度回顾
