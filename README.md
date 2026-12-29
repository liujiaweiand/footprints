# footprints · 宝宝成长记录

基于原有域名检测页改造的私密宝宝成长档案。静态前端 + WorkBuddy 云端服务（PostgreSQL 数据库），默认仅登录用户可见，搜索引擎不收录。

## 设备优先级：移动端优先

本项目的主要使用端是手机（家长在手机上浏览、翻看与上传），所有新功能、交互与性能优化默认优先以移动端为主，桌面端作为增强：

- 先按手机竖屏（360–430px 宽、触屏、无 hover）设计与验收；不出现只能 hover 才可用的功能或信息
- 触控目标不小于 44×44px，点击区域留足间距，手势不与页面滚动 / 翻页 / 缩放冲突
- 移动网络与中低端机性能优先：图片压缩与懒加载、按需加载资源、动画与 WebGL 保持现有降级策略
- 兼容 iOS Safari / Android Chrome / 微信内置浏览器：音频自动播放需用户手势触发、iOS 的 `audio.volume` 只读；布局兼顾安全区 `env(safe-area-inset-*)`、动态视口与软键盘
- 验收以手机视口为主，桌面视口回归为辅
- 当前已落实：`viewport-fit=cover` + 安全区留白、表单 16px 防 iOS 聚焦缩放、44px 触控目标、hover 仅可悬停设备生效（防触屏粘滞）、移动端关闭固定导航与观片器底层的 `backdrop-filter` 模糊、纯触屏设备不启动 Lenis 平滑滚动、`text-size-adjust` / `touch-action: manipulation` 收敛手势

## 功能

- 注册与登录：登录页可在「登录 / 注册」间切换；注册账号不限字符类型（仅去首尾空白并统一为小写，最多 64 个字符），密码 6–128 位，注册成功即自动登录并从空白绘本开始；每个账号的数据相互独立
- 登录：账号 + 密码，登录状态在本机保留一年（365 天）；连续输错 5 次锁定 15 分钟
- 密码可见切换：登录、注册与修改密码的密码框右侧带眼睛按钮，可随时显示或隐藏输入内容
- 首页：六章「童话长卷」—— 视差封面（Hero 拍立得 + 出生 / 陪伴天数）、时光照片墙（WebGL 景深长廊：拍立得漂浮在随滚动推进的 3D 空间里，天色由晴昼渐变到紫夜，点击照片飞入观片器；WebGL 不可用或减弱动效时回退为方图 / 竖图 / 横图混排 + 大图穿插的 DOM 拼贴墙）、成长的脚印（里程碑小路）、成长徽章（滚动计数）、睡前故事（最新日记摘录 + 「今晚讲故事」入口）、结尾山丘彩虹与上传入口
- 梦境天空：登录页与首页整卷铺一层程序化 WebGL 天空，随首页滚动进度在晨曦 → 晴昼 → 蜜暮 → 星夜 → 深星夜五段调色板间流动，带三层流动云带、闪烁上浮的星屑粒子与指针视差 / 散开；切到相册 / 时间轴 / 日记 / 设置时天空淡出回到纸底，切回首页重新同步；WebGL 不可用、上下文丢失或减弱动效时退回现有静态渐变
- 背景音乐：登录页与登录后的应用共用一首内置 Web Audio 合成的八音盒《勃拉姆斯摇篮曲》（公版旋律自有编曲，3/4 拍、66 BPM、16 小节约 44 秒无缝循环，零音频文件 / 零外部请求）；进页面先尝试自动播放，移动端被浏览器拦截时在首次点击 / 触摸（如点「翻开绘本」登录）自动起播；登录页右上角 / 应用内左下角悬浮音符开关（46px，与上传 FAB 对称）可随时静音 / 恢复并记住选择（`localStorage` 默认开启），切后台自动暂停；无 Web Audio 时隐藏按钮且不报错
- 电影级动效：GSAP 全插件 + Lenis 平滑滚动 —— Hero 宝宝名逐字入场与手绘下划线描画、章节标题逐字浮现、桌面端成长脚印 pin 全屏舞台（不透明纸幕、小路随滚动描画、里程碑卡片依序归位）、相册 / 回退照片墙滚动速度微倾斜、相框内照片随卡片穿过视口推进漂移（缩放 1.12→1.04→1.12、纵向 ±4%，裁切框防露白）、首页 WebGL 照片墙（sticky 全屏舞台 + 页面滚动推进的景深长廊：5 张入口漂浮相框、左右成对错落的走廊、终点发光主图；手指左右轻扫 / 桌面指针带来镜头视差，云层天色 5 段调色、星屑上浮、轻点照片按投影矩形飞入既有观片器并沿原路飞回；上下文丢失 / 素材全失败自动重渲染 DOM 拼贴墙）、拍立得 3D 倾斜与跟随指针的径向光泽、主按钮磁吸偏移与弹性回弹、观片器从缩略图飞入 / 飞回（书本模式飞向当前书页照片，关闭从当前页飞回）、StPageFlip 单页竖屏软页翻书（真实卷页折角 / 内外阴影 / 拖过页缘 / 快速左右滑动，上一张镜像为从左往右卷页）、翻页完成后说明卡与计数同步、当前照片缩略图模糊背景双图层交叉淡入、照片展片回落与缓慢呼吸缩放、相册月份筛选 FLIP 重排、Dock 指示块滑动跟随、视图切换轻微纵深；`prefers-reduced-motion: reduce` 或 GSAP / 插件 / Lenis 缺失时全部静默降级，元素直接呈现静态终态
- 相册：错落手账拼贴墙按标签 + 月份筛选（顶部标签胶囊「全部 / 各标签 + 照片数」与月份胶囊，可叠加组合；无标签时不显示标签行，组合结果为空时保留筛选条并提供「查看全部照片」重置）、分批加载（每批 60 张），点击任意拍立得进入观片器（观片器内翻页范围与当前筛选一致）；桌面 4 列 / 平板 3 列 / 手机 2 列的不等宽轨道与各列不同下沉高度，列内 4 张一循环微调宽度与左右错位，拍立得混排方图 / 竖图 / 横图，每 7 张 1 张横向放大的大图叠奶黄胶带与折角小胶带，纸胶带按位置换粉 / 天蓝 / 薄荷 / 薰衣草，后方衬奶油手账纸 + 粉彩柔光 + 淡点阵，卡片以 sticker 弹落入场（筛选切换仍走 FLIP 重排）
- 观片器：← / → 键、按钮与左右滑动切换，Esc 或右上角关闭按钮关闭（点击空白区域不会误退出）；先出缩略图再载入原图，展示标题、日期 / 月龄、标签与正文（说明卡标题下方展示记录标签胶囊，可点「编辑标签」打开编辑浮层为整条记录补改标签，保存后同步相册筛选与说明卡）；当前照片缩略图放大模糊铺底并随切页交叉淡入；默认由书本模式接管翻书（桌面 / iOS 用 **StPageFlip（MIT，单页竖屏 HTML 软页模式）**，Android / 微信内置浏览器 XWeb 上改用 Canvas 2D 软页引擎（按需合成每页纸页 / 金框 / 星徽 / 相纸 / 照片快照，rAF 在画布上绘制裁剪曲线卷页、镜像上一张与内外渐变阴影，当前页 DOM 仅作静态底与开合飞行目标，避开 XWeb 上逐帧 DOM clip-path 软页整页消失 / 错位问题；空闲 / 关闭停 rAF、关闭取消动画并释放快照））——真实纸页卷曲 / 折角拖动 / 内外阴影 / 页面堆叠，下一张从右往左卷页，上一张经整书水平镜像复用同一卷页引擎镜像为从左往右翻（修正 2.0.7 portrait `flipPrev` 离屏错误，同时禁用其错误 BACK 折页并补慢速右滑手势），相邻页预热原图并再远一页预取缩略图（缩略图先铺底层、原图解码完成在上层淡入覆盖后再换底层，避免换图闪白），当前页提前预建隐藏并 decode 的翻页临时副本（翻页直接复用，避免微信 XWeb 克隆图片闪白），4:5 奶白纸页相册版式、照片居中 contain，键盘 / 两侧按钮调用 `flipNext` / `flipPrev`，触屏左右滑动（左滑下一张 / 右滑上一张镜像卷页）或轻点放大，触摸手势由 pointer 统一接管并屏蔽库内跟手折叠（避免移动端折叠与镜像翻页争抢导致照片闪跳），翻页完成后同步说明卡、计数与模糊背景；打开 / 关闭从触发缩略图与当前书页照片之间飞行（翻过页后从当前页起飞，飞行期间停掉书页容器入场动画）；轻点照片或右上角放大按钮进入放大查看层（滚轮 / 双指缩放 1×–4×、拖动平移、双击切换，Esc 先退出放大再退出观片器）；CDN 缺失、`prefers-reduced-motion: reduce` 或单张照片时回退到简化观片器（←/→ 与左右滑动立即切换、背景交叉淡入、展片与呼吸）；左上角垃圾桶按钮可确认后彻底删除当前照片
- 快捷上传：右下云朵按钮或整页拖拽照片（一次最多 30 张，自动压缩后存入云端数据库）；照片按最多 4 张并发上传（每张原图与缩略图并行、压缩与上传流水线重叠、按原文件顺序保存），上传成功的缩略图直接写入本会话缓存、刷新后即时显示，记录与宝宝资料并行拉取；上传期间在面板内显示带转圈与进度条的忙碌提示（明确说明全部上传完成后自动贴进绘本）并同步更新按钮文案（上传中 x / n → 正在贴进绘本…），完成一张更新一次进度，成功 Toast 与星光；说明留空时自动以「日期 的照片」为标题；可选填「标签（逗号分隔）」随记录保存（支持中英文逗号 / 顿号，自动去重），「记一笔」编辑器同样支持标签
- 照片管线：最长边 1600px JPEG（质量 0.86 起逐次递减），GIF ≤ 2 MB 直传；最长边 640px 缩略图；压缩串行执行以控制移动端内存占用；旧照片或缺缩略图时回退原图并后台补传
- 时间轴：按月份分组的蜿蜒「成长小路」，卡片左右交替，里程碑 / 日记 / 照片三色节点与类型徽章，最多 4 张缩略图可点开观片器
- 日记：绘本手账纸页，展示全文与全部照片缩略图
- 编辑器 AI 润色：内容框下方「AI 润色」把当前草稿流式改写为更流畅温暖的版本，结果先在编辑器内预览，「采用」才替换正文、「放弃」收起，原稿在采用前不受影响；改正文或关闭编辑器自动中止请求。
- 今晚讲故事：首页「睡前故事」章与日记页的「今晚讲故事」入口打开浮层，按宝宝小名、月龄与最近几条日记/里程碑流式生成一则约 300 字睡前故事（默认 WorkBuddy 云 LLM 模型 `deepseek-v4.1-flash`），可「重新生成」避开上一则标题，「存为日记」把标题与正文预填进「记一笔」编辑器确认保存。
- 设置：宝宝小名与出生日期、修改密码、退出登录

## 技术栈

- 原生 HTML / CSS / JavaScript，无构建步骤、无框架、无 ES Modules（经典脚本按固定顺序加载，各自挂在 `window.Footprints*` 命名空间）
- GSAP 3.13（jsDelivr，经典脚本，版本固定）：`gsap` + `ScrollTrigger` + `SplitText` + `DrawSVGPlugin` + `Flip` + `CustomEase`；负责滚动揭示、视差、路径描画、数字计数、标题逐字入场、里程碑 pin 舞台、拍立得 3D 倾斜、磁吸按钮、观片器 / 相册 FLIP 与 Dock 指示块；缺库或单个插件缺失时对应动效静默跳过，页面保持静态可用（未引入 MorphSVG）
- Three.js r160（MIT，本地 `js/three.min.js` 经典脚本，约 670KB，无网络依赖）：只用于首页照片墙 WebGL 长廊（WebGLRenderer + CanvasTexture 拍立得贴图 + ShaderMaterial 渐变天空 + Points 星屑）；`prefers-reduced-motion: reduce`、WebGL 不可用、脚本缺失或上下文丢失时静默回退 DOM 拼贴墙，首屏不初始化（IntersectionObserver 接近照片墙章节才创建渲染器与加载贴图），帧率不足自动把像素比降到 1
- Lenis 1.3.32（jsDelivr）：桌面滚轮平滑滚动（`syncTouch: false` 不接管触摸惯性），与 ScrollTrigger 同步；浮层 / 观片器打开时停止以锁定背景滚动，关闭后恢复；缺失或减弱动效时不创建实例，原生滚动不受影响
- StPageFlip / page-flip 2.0.7（MIT，本地打包 `js/page-flip.browser.js`，约 44KB，避免微信等移动网络下 jsDelivr 不可用导致回退）：观片器书本模式，单页竖屏 HTML 软页真实卷页（clip-path 折页 + 内外阴影）、左右滑动 / 按钮 / 键盘翻页；容器按相框比例自适应；当前页提前预建隐藏且已解码的翻页临时副本，翻页时直接复用；Android / 微信 XWeb 改用 Canvas 2D 软页翻页（`.lb-book-canvas` + `.lb-flip-canvas`：离屏页面快照 DPR 上限 2、按需生成并在图片就绪 / 缩略图升级后刷新，rAF 仅动画期间绘制曲线卷页、镜像上一张与内外渐变阴影，当前页 DOM 保持静态底，翻页完成才同步元信息；避免逐帧 DOM clip-path 软页整页消失 / 错位，空闲 / 关闭停 rAF，关闭取消动画与 resize 监听并释放快照）；脚本缺失或减弱动效时静默回退简化观片器；关闭时额外守卫其 rAF 循环使其停止
- 原生 WebGL：`js/dream.js` 手写 WebGL2（回退 WebGL1）+ GLSL 全屏 shader 与 `gl.POINTS` 星屑，画面全程序化生成，无贴图、无网络请求、无存储
- 背景音乐：`js/music.js` 用 Web Audio 实时合成八音盒（公版《勃拉姆斯摇篮曲》自有编曲 + 程序生成混响脉冲 + 预读调度器），GainNode 淡入淡出 / 切后台挂起 / 首次手势解锁；无音频文件、无网络请求
- 字体（jsDelivr）：标题「霞鹜文楷」LXGW WenKai（`lxgw-wenkai-webfont@1.7.0`，分片 woff2，常规 + 粗体）、拉丁文 / 数字「Baloo 2」（`@fontsource/baloo-2@5.0.0`），正文回退系统字体
- `@tencent-ai/workbuddy-cloud-sdk`（CDN 引入，`@dev` 通道）
- WorkBuddy Cloud Service：PostgreSQL 数据库（账号认证、记录、照片统一走数据库 RPC）
- AI 文本：`js/ai.js` 承载默认模型常量 `deepseek-v4.1-flash`、润色与睡前故事 prompt 构造、流式增量提取（只取 `delta.content`，忽略 `reasoning_content`）与故事标题解析；`api.streamChat` 走 WorkBuddy Cloud SDK 的 `client.llm.chat.completions` 仅流式接口；演示模式由 `js/demo.js` 提供本地假流式文本
- 演示模式：URL 带 `?demo=1` 时改由内存假数据与 canvas 生成图驱动，无需账号或网络即可预览全部界面与上传流程（含 WebGL 天空与全部动效）；AI 润色与「今晚讲故事」在 `?demo=1` 使用本地假流式文本，不发云端请求
- 测试：Node 内置 `node --test`（零 npm 依赖，22 个测试文件共 246 项）

## 登录与账号

云服务自带的 `cloud.auth` 只支持手机号验证码、邮箱、微信、WorkBuddy 账号登录，不提供自定义「账号 + 密码」。因此账号体系建在数据库里：

- `app_accounts`：用户名 + bcrypt 密码哈希（`pgcrypto`，cost 11），含失败次数与锁定时间
- `app_sessions`：只存会话令牌的 SHA-256 摘要，令牌明文仅在登录响应中返回给浏览器；登录时为一年（365 天）有效期，每次校验自动续期一年
- 所有登录、注册、会话校验、记录读写、照片上传/读取/删除都通过 `SECURITY DEFINER` RPC 完成（`app_register`、`app_login`、`app_session`、`app_list_records`、`app_create_record`、`app_update_record_tags`、`app_get_profile`、`app_save_profile`、`app_upload_media`、`app_get_media`、`app_delete_media`、`app_change_password`、`app_logout`）；给已上传照片补改标签需先在云端数据库执行 `sql/2026-12-29-update-record-tags.sql`
- 三个私有表均开启 RLS 且未向 `anon` / `authenticated` 授权，只能经 RPC 访问；内部函数 `_app_auth` 不对外开放
- 每个账号的数据按 `owner_id = acct_<账号id>` 隔离：新注册账号只看到自己的记录、资料与照片，看不到其他账号的内容
- 家人共用一个账号访问同一份档案，不做邀请码 / 多账号共享机制
- 初始账号：`admin`（密码不写入仓库，见交付说明）；登录后可在「设置 → 修改密码」更换

## 视觉设计

「云上童话绘本」：纸张奶油底色（`--paper #FFFBF5` / `--cream #FFF4E6`）配糖果粉彩（天蓝、腮红粉、珊瑚、奶油黄、薄荷、薰衣草、梅紫），墨紫文字（`--ink #43365C`）。标题用霞鹜文楷、数字与英文用 Baloo 2，正文用系统字体。所有插画（云朵、热气球、纸飞机、彩虹、山丘、徽章、空状态与样片）均为内联 SVG `<symbol>` 素材库，经 `<use>` 复用，未用 emoji 或外链图片；卡片为圆角「黏土贴纸」风（纸卡 + 厚底影 + 纸胶带 + 轻微手贴倾斜）。首页由 GSAP + ScrollTrigger 驱动滚动叙事（首屏「翻开绘本」编排入场与手绘下划线即时描画、天空柔光与偶发流星、视差云层、分列照片墙贴纸式落位、里程碑小路描画、徽章计数回弹）；首页照片墙升级为「WebGL 景深长廊」：`.wall3d` 以 415–720vh（随照片数增长，上限 720vh）的滚动行程撑开章节，内部 `.wall3d-viewport` sticky 贴顶满屏；1–7 张照片时为紧凑漂浮相框簇 + 轻微推镜，8–30 张（首页上限 30）时为 5 张入口簇 + 左右成对的长廊（每对间隔 5.4）+ 1 张终点主图，入口前几张就绪即揭开加载层、其余照片边加载边补进长廊，镜头沿 CatmullRom 路径穿行，照片烘焙成带白框 / 图注 / 纸胶带 / 投影的 CanvasTexture，天色由晴昼粉彩过渡到紫夜并在终点亮起暖光；DOM 版拼贴墙（方图 1:1 / 竖图 4:5 / 横图 5:4、每 7 张 1 张 112% 大图、按预估高度均衡分列）保留为 WebGL 不可用 / 减弱动效 / 章节隐藏降级；相册页为错落手账拼贴墙：桌面 4 / 平板 3 / 手机 2 列不等宽轨道，各列不同下沉高度，列内 4 张一循环微调宽窄与左右偏移，倾斜角 ±1.8°–3.8°（大图减半），纸胶带按位置换色换角度，大图（向两侧各探出 10px、手机 6px，压在列间隙里）叠奶黄胶带与折角小胶带，卡片以 sticker 弹落入场，月份筛选 FLIP 保持；`prefers-reduced-motion: reduce` 或 GSAP 缺失时全部动效跳过、元素直接以终态静态可见。登录前页面不含任何用户数据。

叠加的「梦境 WebGL 天空 + 电影级动效」：登录页与首页整卷透出程序化天空，按首页整页滚动进度在 晨曦（`#FFE9D6` / `#FFE3F0` / `#FFF6E0`）→ 晴昼（`#BFE9FF` / `#FFE3F0` / `#FFF3D6`）→ 蜜暮（`#B8B4F2` / `#FFC9D6` / `#FFE0B8`）→ 星夜（`#3A3470` / `#6A57A8` / `#A98BC8`）→ 深星夜（`#2E2A5E` / `#5B4B9A` / `#8A6FB8`）五段调色板间平滑插值，叠加缓慢流动的 fbm 云带与星屑粒子（桌面约 160、≤720px 约 70，低配减半），指针移动时云层轻量视差、附近星屑被柔和推开；直接压在夜空上的章节标题与结尾文案加奶白纸幕（`rgba(255,251,245,.86)` + 轻微背景模糊）确保正文对比度 ≥ 4.5:1、大标题 ≥ 3:1，结尾透明融入夜空后由山丘景带自然过渡到薄荷色页脚。桌面端成长脚印章节 pin 为整屏不透明纸幕舞台（不挡后续章节，释放后徽章紧接滚入），小路随滚动用 DrawSVG 描画、卡片依次归位；照片墙按滚动速度轻微倾斜，照片在裁切相框内随卡片穿过视口缩放推进（1.12→1.04→1.12、纵向 ±4%，滚动 scrub 0.5）；拍立得在精细指针下由 GSAP 驱动 3D 倾斜（±9°）与跟随指针的径向光泽，主按钮磁吸偏移（≤8px）后弹性回弹；观片器从缩略图飞入相框、关闭飞回触发缩略图；观片器内以当前照片缩略图放大模糊作背景（双图层交叉淡入、暗角托底），照片展片回落并缓慢呼吸缩放；默认切页由 StPageFlip 单页竖屏 HTML 软页接管（4:5 奶白相册纸页、真实卷页折角与内外阴影、相邻页预热缩略图 / 原图、左右滑动翻页（pointer 统一接管、屏蔽库内触摸折叠），上一张经整书镜像实现从左往右卷页，关闭时停止其渲染循环）；CDN 缺失、减弱动效或单张照片时回退简化观片器（←/→ 或滑动立即切换，保留背景交叉淡入、展片与呼吸）；相册月份筛选以 FLIP 平滑重排，Dock 激活底块滑动跟随并在 resize 后重新对齐。降级策略：`prefers-reduced-motion: reduce` 时不初始化 Dream / Lenis、不挂 `body.dream-webgl` / `body.has-tilt` / `body.has-dock-pill`，`css/motion.css` 末尾的 reduced-motion 块再关闭新增过渡、透视并隐藏飞行克隆与指示块；`css/shell.css` 同时关闭背景交叉淡入、照片呼吸与说明卡动画，观片器切页直接替换；WebGL 不可用或上下文丢失时移除 `body.dream-webgl` 回到静态渐变；GSAP 缺失时保留原生 WebGL 天空与全部静态交互，单个插件缺失时仅跳过对应动效。

## 目录

```
AGENTS.md                  项目协作约定（移动端优先、技术约定与测试命令）
index.html                 页面结构：登录 / 注册页、应用外壳、浮层与观片器、内联 SVG 插画 sprite、按序脚本
css/
  base.css                 设计令牌、排版、按钮 / 表单 / 提示条 / 焦点环与通用减少动效规则
  shell.css                登录场景、顶栏、Dock 导航、上传 FAB、浮层（快捷上传 / 编辑器 / 删除确认 / 拖拽遮罩 / 睡前故事）与 AI 润色面板、Toast 与观片器（含缩略图模糊背景 / StPageFlip 书页 / 翻页阴影层 / 暖纸说明卡 / 照片呼吸）
  home.css                 首页六章长卷（Hero / 照片墙 + WebGL 长廊舞台 / 里程碑 / 徽章 / 睡前故事 / 结尾）+ 拍立得与空状态组件
  views.css                相册、时间轴、日记、设置四个视图的版式
  motion.css               梦境天空层与 dream-webgl 覆盖（章节纸幕 / 结尾纸幕）、pin 舞台、拍立得 3D 光泽、观片器飞行克隆、Dock 指示块、Lenis 辅助规则与 reduced-motion 收口
js/
  lib.js                   纯函数（日期 / 月龄 / 天数、缩略图 id、标签解析与照片标签统计 / 筛选、上传批次校验、排序分组、首页数据挑选、照片分列与拼贴节奏 wallCardMeta / masonryColumns、WebGL 长廊布局 wall3dLayout）
  demo.js                  ?demo=1 演示模式内存假数据源（canvas 生成示例图，自动登录，不发云端请求；AI 润色与睡前故事用本地假流式文本）
  api.js                   云端 RPC、会话读写、错误文案映射与演示开关；`streamChat` 封装 `client.llm.chat.completions` 流式接口
  ai.js                    AI 模块：默认模型常量 `deepseek-v4.1-flash`、润色 / 睡前故事 prompt 构造、流式增量提取（只取 `delta.content`，忽略 `reasoning_content`）、故事标题解析与流式编排
  media.js                 照片压缩、缩略图、上传、会话级媒体缓存（含单张清理）、懒加载与缩略图后台补传
  music.js                 内置八音盒背景音乐（公版旋律自有编曲、Web Audio 合成 + 预读调度、自动起播 / 首次手势解锁、开关与偏好记忆；Node 可 require 的纯函数）
  dream.js                 原生 WebGL2/1 + GLSL 梦境天空（五段调色板、滚动进度、云带与星屑、指针视差、质量自适应、上下文丢失与隐藏页 rAF 暂停；Node 可 require 的纯函数）
  motion.js                GSAP 全插件 + Lenis 动效中心（平滑滚动与锁滚动、SplitText 逐字、DrawSVG 描画、里程碑 pin 舞台、照片墙速度倾斜与相框内视差（WebGL 长廊接管时跳过隐藏回退墙）、tilt / 磁吸、观片器飞行（含书页目标）与相册 FLIP、Dock pill、视图纵深、killAll 清理与降级）
  wall3d.js                首页照片墙 WebGL 长廊（Three.js 场景、拍立得贴图烘焙、滚动推进相机、指针视差 / 悬停、点击投影矩形回调观片器、自适应像素比、IntersectionObserver 延迟初始化与离开暂停、上下文丢失 / 素材失败回调降级；Node 下安全 require）
  three.min.js             Three.js r160（MIT）本地打包，仅首页照片墙使用
  page-flip.browser.js     page-flip 2.0.7（MIT）本地打包，仅观片器书本模式使用
  views.js                 各视图 DOM 渲染（首页六章、相册、时间轴、日记）与「今晚讲故事」入口，文本一律经 textContent 写入
  ui.js                    浮层栈（开闭 / Esc / 焦点圈闭与归还 / 关闭回调注册）、观片器（桌面 / iOS StPageFlip 书本模式 + Android Canvas 2D 软页引擎 / 离屏页面快照 / 背景交叉淡入 / 图片预热就绪 / 旧观片器降级 / 轴锁滑动 / 说明卡标签展示与刷新）、Toast 与当前照片 / 记录读取
  app.js                   启动、登录 / 注册、登录态、视图切换、相册标签 + 月份组合筛选、快捷上传与编辑器提交（含标签）、观片器标签编辑、AI 润色与故事浮层状态机、删除照片、拖拽、设置页逻辑
tests/                     node --test 单元 / 契约测试（22 个文件共 246 项：ai / api / assets / basics / controls / data-select / dates / dream / flip-transitions / layout / lightbox-stage / media / mobile-first / music / split-draw / stage-skew / thumbId / tilt-magnetic / ui-overlay-close / wall-collage / wall3d / gallery-collage）
sql/2026-12-23-session-ttl-1y.sql  云端数据库更新脚本：登录 / 注册签发与续期改为一年（365 天）
sql/2026-12-23-password-min-6.sql  云端数据库更新脚本：注册与改密密码最短放宽到 6 位
sql/2026-12-23-delete-media.sql  云端数据库更新脚本：新增 app_delete_media 删除照片 RPC
sql/2026-12-29-update-record-tags.sql  云端数据库更新脚本：新增 app_update_record_tags 更新记录标签 RPC
docs/superpowers/          改版设计文档（specs/）与实施计划（plans/）
cloud-config.js            云端公共配置（endpoint / publishableKey 等，非密钥）
CNAME                      原有域名配置 footprints.imliujw.top
```

## 本地开发与演示模式

任一静态服务器均可（本机没有 Python 时可用 Node）：

```bash
python -m http.server 4173 --directory C:/footprints
# 或
npx serve -l 4173 .
```

- 正常入口 `http://localhost:4173/`：显示登录 / 注册页，使用 `cloud-config.js` 中的云端配置走真实 RPC（数据库 RPC 不限制来源 Origin，本地即可登录并读写云端数据）。
- 演示模式 `http://localhost:4173/?demo=1`：自动进入应用，用内存假数据（宝宝「团团」、14 条记录、16 张 canvas 生成的照片）驱动全部视图与上传 / 编辑 / 设置流程；AI 润色与「今晚讲故事」在 `?demo=1` 使用本地假流式文本（润色在草稿后追加温暖结语，故事在三则示例间轮换并可替换宝宝小名），不发任何云端请求，也不读写这台设备上真实保存的会话，刷新即重置。WebGL 天空、GSAP 动效与 Lenis 平滑滚动均与线上一致，可在此预览梦境天空五段时段、里程碑 pin 舞台、观片器 FLIP 与相册 FLIP。
- 空数据 `http://localhost:4173/?demo=1&empty=1`：无宝宝资料、零记录，用于检查每个视图的空状态与 0 数据表现（天空照常流动，不创建 pin、不触发 FLIP）；空数据下「今晚讲故事」仍可生成故事（宝宝名默认「宝宝」）并保存为日记。
- 单元测试：`node --test`（Node ≥ 22，在仓库根目录运行；零 npm 依赖，22 个测试文件共 246 项，覆盖 `lib.js` / `api.js` / `demo.js` / `media.js` / `js/dream.js` / `js/music.js` / `js/ai.js` / `js/wall3d.js` 纯逻辑、上传并发 / 缩略图并行与缓存契约、WebGL 长廊布局与安全边界契约、`ui.js` 浮层关闭回调与观片器标签展示、标签解析 / 计数 / 组合筛选（标签 + 月份 AND）、相册标签胶囊与筛选空态、`index.html` / `js/app.js` / `js/views.js` / `css/*.css` 的静态契约（含相册手账墙布局 / 彩纸胶带 / 特征卡契约）、移动端优先契约（`viewport-fit` / 安全区 / 16px 表单 / 44px 触控目标 / hover 守卫 / 移动端模糊收敛）、背景音乐状态机（自动起播被拦、首次手势解锁、静音偏好记忆、切后台挂起与恢复、循环调度）、`js/motion.js` 各动效的生命周期与降级行为、观片器背景交叉淡入 / StPageFlip 书本模式挂载、镜像上一张、开合飞行、Android Canvas 2D 软页（方向 / 边界 / 动画中防重复 / 占位与快照刷新 / DPR 与 resize / 销毁清理 / 降级）、简化回退与降级）。
- 降级验收提示：系统「减弱动态效果」或 DevTools 模拟 `prefers-reduced-motion: reduce` 时，页面应无 WebGL 画布、无 GSAP 分片 / pin / FLIP、无 Lenis，所有内容直接以终态可见；屏蔽 `cdn.jsdelivr.net` 的 GSAP / Lenis 后，原生 WebGL 天空与全部静态交互仍可用。

## 数据表

- `growth_records`：记录主体，字段含 `kind`（milestone / diary / photo）、`title`、`content`、`happened_on`、`tags[]`（记录级标签，同一记录里的照片共享；相册按标签筛选与观片器「编辑标签」都读写此字段）、`media_paths[]`（存照片 id）
- `baby_profiles`：宝宝小名与出生日期
- `app_accounts`：本地账号与密码哈希
- `app_sessions`：登录会话（令牌摘要）
- `growth_media`：照片二进制（`bytea`），单张不超过 2.4 MB

`growth_records` / `baby_profiles` 的 `owner_id` 现在写入 `acct_<账号id>`，原有 `owner_id = auth.uid()` 的 RLS 策略保留但不再由前端直接访问。其余三张私有表开启 RLS 且无任何对外授权。

## 发布

使用「发布为应用」能力发布 `C:/footprints`，并复用创建云服务时的同一 `applicationId`（`wbapp_rr8Df6wKsYTLgnNRtDDSwK`），以保持云端 Origin 匹配。

### 已认领的正式地址（2026-12-29 确认，不要随意变更）

| 项目 | 值 |
| --- | --- |
| 保留域名 | `baby-footprints-90536.app.workbuddy.host` |
| 家人使用分享链接 | `https://baby-footprints-90536.app.workbuddy.host/?sharecode=RESZXUGNK7` |
| 应用 ID | `wbapp_rr8Df6wKsYTLgnNRtDDSwK` |
| 跳转入口 | `footprints.imliujw.top`（`CNAME`，仅跳转到上面的分享链接） |

- **地址稳定性约定**：以后每次更新都覆盖同一应用，沿用上面的保留域名与分享链接；不重建应用、不换域名、不在 `main` 分支发布，避免家人保存的链接失效或云端 Origin 校验失败。
- 若某次发布返回 `reserved-domain-not-claimed`（提示换用 `ap-shanghai.agentos-run.net` 临时地址）或 `applicationSyncWarning`，先用原参数重新发布一次，通常即可重新认领保留域名并恢复发布态，**不要**据此改用新地址或重建应用；仅当重试仍失败时再另行评估。
- 2026-12-29 首次发布曾短暂返回临时地址 `https://3000-walhnola23tecqdoanmq3ikgmpcsrtdnsnh77wlp.ap-shanghai.agentos-run.net/`；同日重试后已恢复并认领保留域名，该临时地址不作为对外地址。

> 注意：云端数据面会校验 `publishableKey` 与 Origin。若把站点另挂到 `footprints.imliujw.top` 而未在应用侧登记该域名，请求会被拒绝。因此域名只做跳转入口，站点本体运行在 WorkBuddy 分配域名上。

> 手机浏览器可能缓存旧版 CSS / JS（导致按钮样式或图标错位）。每次发布前请递增 `index.html` 中本地 `css/*.css`、`js/*.js` 与 `cloud-config.js` 的 `?v=...` 版本号，强制客户端拉取新资源。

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
- 注册时在服务端规范化并校验账号非空与密码长度，重名统一返回「已被注册」；连续 5 次密码错误锁定账号 15 分钟；对不存在的用户名也执行同等耗时的哈希校验
- 所有数据读写都在 RPC 内校验会话令牌并按账号隔离，私有表不向客户端角色开放
- 照片以压缩后的 JPEG/PNG/WebP/GIF 存入数据库，读取与删除时均校验归属账号；删除照片会同时清理原图、缩略图与记录中的引用
- `cloud-config.js` 只含可公开的客户端配置，不含任何服务端密钥
- 所有 DOM 文本（含 AI 润色结果与睡前故事）均经 `textContent` / `textarea.value` 写入，不用 `innerHTML`；照片 / 记录 / AI 返回内容不会当作 HTML 解析

## 后续扩展

- 身高 / 体重 / 头围曲线（当前版本按你的选择暂未实现）
- 年度回顾：按年生成可分享的绘本长图

