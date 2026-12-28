# PolyU 备忘录

给香港理工大学（PolyU）学生用的轻量工具：**截止日倒计时 + 随手记 + 学校邮件摘要**。
纯前端 PWA，数据存在本机，用你自己的私有 Gist 在 iPhone 和电脑之间同步，可以装到主屏幕离线用。

线上地址：<https://zhongyun1213-design.github.io/7e-storehouse/>

> 现在这一版是 v2：截止日、备忘、同步、安装、邮件摘要的展示层都已完成。
> 邮件摘要的抓取脚本在 `tools/polyu-digest.gs`，需要你按下面步骤在自己 Google 账号里跑一次。

## 能做什么

- **倒计时**：下一件事放大显示剩余天数；按月份分组，过期条目单独标红；支持缴费、校历、住宿、签证、学业、活动、实习、生活八类。
- **随手记**：独立备忘页，可置顶，可一键转成截止日。
- **邮件摘要**：每天 12:30 由 Apps Script 读 Gmail「学校」标签，规则筛出选课、缴费、实习、活动等信息，写进 Gist；App 里一键把邮件变成截止日或备忘。
- **推送提醒（Web Push）**：每条截止日可以填截止时间（可不填）和提前量（5 分钟 / 30 分钟 / 1 小时 / 3 小时 / 1 天），到点由 Cloudflare Worker 里每分钟一次的 cron 推到手机和电脑，iPhone 也能收系统通知。
- **多设备同步**：私有 Gist，自动拉取 + 合并，删除也有墓碑记录，不会一同步就复活。
- **离线**：Service Worker 缓存全部静态资源，断网也能开。
- **主题**：跟随系统，或手动浅色 / 深色。品牌色采样自 PolyU 官方 logo（Pantone 201C，`#9D2235`）。

## 本地运行

```powershell
cd D:\Apps\hk-campus-countdown
python -m http.server 4173
```

浏览器打开 <http://127.0.0.1:4173/>。或者直接双击 `启动.bat`。

> 必须用 http 打开，不要双击 `index.html`：PWA 和 Service Worker 在 `file://` 下不工作。

## 装到手机 / 桌面

- **电脑 Chrome / Edge**：地址栏右侧「安装」图标，或菜单 → 安装。
- **iPhone**：Safari 打开页面 → 分享 → 添加到主屏幕。
- iPhone 上要收推送，必须 **iOS 16.4 以上**，而且**从主屏幕图标打开**（Safari 标签页里不算）。

## 推送提醒（Web Push + Cloudflare Worker）

到点提醒不是 App 里轮询，而是一条真正的系统推送，所以关着 App 也能响。

```
Cloudflare Cron（每分钟）
   └─ 读私有 Gist 里的 polyu-memo.json
        └─ 算哪条到了「截止时间 − 提前量」
             └─ 用 VAPID + aes128gcm 推到 FCM / APNs
                  └─ 手机 / 电脑的系统通知
```

**前端**：设置 → 推送提醒 → 开启推送（会申请通知权限，并把订阅登记到 Worker）。

**后台**：`worker/` 是一个独立部署的小 Worker，只做一件事——每分钟检查一次、到点推送。部署步骤：

```powershell
cd D:\Apps\hk-campus-countdown\worker
npx wrangler login                      # 浏览器里授权一次
npx wrangler kv namespace create SUBS   # 把返回的 id 填进 wrangler.toml
npx wrangler kv namespace create SENT
npx wrangler secret put GH_TOKEN        # GitHub token（只读 Gist 就够）
npx wrangler secret put VAPID_PRIVATE_JWK   # tools/.vapid.json 里的 privateJwk
npx wrangler deploy
```

部署完把 Worker 地址填到 `push-config.js` 的 `PUSH_WORKER`，重新发布前端即可。

密钥：`node tools/gen-vapid.mjs` 生成一对 VAPID 密钥；公钥进前端，私钥只进 Worker secret，`tools/.vapid.json` 已在 `.gitignore` 里。

去重：每条「条目 + 提醒时刻」推成功后写一条 KV 记录（3 天过期），同一分钟重跑不会重复推；推送失败不写记录，下一分钟自动重试。漏跑最多补 5 分钟。

## 多设备同步（GitHub 私有 Gist）

1. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token。
2. 只给 **Gists: Read and write** 权限，生成后复制。
3. 打开 App → 设置 → 同步，粘贴 token，Gist ID 留空，点「连接 / 新建」。
4. 成功后会创建一个私有 Gist（`polyu-memo.json` + `polyu-digest.json`），把显示的 Gist ID 抄下来。
5. 在另一台设备上填同一个 token + 同一个 Gist ID，点「连接 / 新建」。
6. **手机不想手打 token？** 在电脑上点「扫码导入到手机」，用手机相机或 Safari 扫这张码，token 和 Gist ID 会自动填好并开始同步。二维码等同密码，只在自己屏幕上看，3 分钟后自动收起。

同步规则：同一条记录取更新时间较新的版本；删除会写墓碑，避免旧设备把条目带回来。冲突窗口是「谁最后改谁赢」，适合单人双设备。

扫码导入的实现：配置被打包进 `#s=…` 的 base64url 载荷，手机打开链接后写进本机 `localStorage`，随即用 `history.replaceState` 把 hash 擦掉，不留痕在地址栏和浏览历史里；版本号不对、载荷坏掉都直接忽略，不会覆盖已有配置。

## 邮件摘要（可选）

整条链路不需要服务器，全部跑在你自己的账号里：

```
PolyU Outlook ──转发规则──▶ 你的 Gmail ──标签「学校」──▶ Apps Script（每 2 小时）
                                                              │
                                                     写入私有 Gist
                                                              │
                                                      App「邮件」页展示
```

### 1. Outlook 转发 + Gmail 标签

- 在 PolyU 的 Outlook 网页版：设置 → 邮件 → 转发，转发到你的 Gmail；或者建一条「发件人来自 polyu」的规则。
- 有的学校租户会禁止自动转发到校外，如果规则存不下来，就手动转发，或改用「邮件收件箱规则 + 定期导出」。
- Gmail：设置 → 过滤器和已屏蔽的地址 → 新建，收件人是你 / 来自 polyu → 应用标签「学校」。

### 2. 跑摘要脚本

1. 打开 <https://script.google.com> → 新建项目。
2. 把 `tools/polyu-digest.gs` 整份粘进去。
3. 改顶部 `CONFIG`：`GIST_ID`、`GITHUB_TOKEN`（同一个 token 即可）、`LABEL`（默认「学校」）。
4. 项目设置 → 时区选 **(GMT+08:00) 香港**。
5. 先运行 `testDigest`，看日志里有没有抓到邮件；再运行 `installTrigger`，之后每 2 小时自动跑一次。
6. 回到 App 的「邮件」页点「刷新」。

> Gmail 过滤器建议按**发件人**建：`from:(polyu.edu.hk OR connect.polyu.hk)`，别再按收件人，否则自己的 Google 通知也会被打上「学校」标签。

常见问题：

- **抓不到**：确认邮件真的进了 Gmail、标签名和 `LABEL` 一致、在 `WINDOW_DAYS`（默认 2 天）内。
- **日期识别不准**：脚本只认常见的「2026年11月6日 / 11月6日 / 6 Nov 2026」写法，识别不到就不填，App 里会默认给三天后，自己改一下。
- **摘要不动**：看 Apps Script 的执行记录，多半是 token 没有 Gist 权限，或者 Gist ID 填错。

## 数据与隐私

- 截止日 / 备忘默认只存在浏览器 `localStorage`，不上传。
- 开启同步后，数据写入**你自己的私有 Gist**；token 也只存在本机浏览器。
- 邮件脚本只读 Gmail「学校」标签，摘要写进同一个 Gist；不经过任何第三方服务器，也不调用模型。
- 导出的 JSON 不含 token。

## 已知限制

- 日期没有内置校历，全部手填——校历每年变，写死反而会误导。
- iPhone 的推送依赖 Web Push：要 iOS 16.4+，并且必须「添加到主屏幕」后从图标打开；在 Safari 标签页里不会订阅成功。
- Gist 方案适合单人；多人共用会互相覆盖。
- 邮件摘要目前是规则 + 原文摘录，没有模型总结；要接模型可以在 `buildDigest` 里加一步。
- 摘要里的「建议日期」只是从正文里抓的第一个未来日期，一定要自己确认。

## 发版与自动更新

装到主屏幕的 PWA 不需要重新添加，更新靠三件事一起保证：

1. **HTML 与代码走网络优先**：Service Worker 对导航和 js/css 一律先拿网络（再用缓存兜底），断网时才用旧缓存。
2. **资源地址带版本戳**：`node tools/stamp.mjs` 会把 `index.html` 里的 `app.js` / `styles.css` 改成 `?v=<版本>`。就算设备上还跑着旧的 Service Worker，新地址也会绕过旧缓存直接拿新文件。
3. **换版本后自动刷新**：新的 Service Worker 接管时，页面会弹一句「已更新，正在刷新」并自己刷一次。

发版流程：

```powershell
# 1. 改 version.js 里的 BUILD
node tools/stamp.mjs      # 2. 写入资源版本戳
git add -A; git commit -m "..."; git push
```

设置页底部会显示当前版本号（例如 `PolyU 备忘录 · 2.2.0 · 2026-11-01`），手机上打开一次就能核对；旁边的「检查更新」可以手动催一次。

## Canvas 作业自动导入

Canvas 的 API 令牌可能被学校管住，但**日历订阅**一般还开着，走这条：

1. Canvas → Calendar → 右下角 **Calendar Feed**，复制那个 `.ics` 链接（链接本身是凭证）。
2. 存进 Worker：`npx wrangler secret put CANVAS_ICS_URL`。
3. 之后每天香港时间 **07:00**，Worker 拉一次订阅，把作业写进 Gist，手机电脑同步后就能看到。

规则：

- 只认 `event-assignment-*` 事件，按香港时间换算日期和截止时分；只有日期没有时间的作业不造时间。
- 截止日早于「今天 − 7 天」的旧作业不导，避免把往年作业翻出来。
- 同一个作业用 Canvas 的 id 去重；你手动录入过的同一条会被「认领」，不会生成两条。
- 已勾完成的不会被同步翻回未完成；你删掉的不会被重新加回来。

注意：日历订阅不知道你有没有交作业，它只给截止时间。所以已交的作业请自己勾掉，勾掉之后就会永久跳过。设置页的「从 Canvas 拉作业」可以随时手动触发一次。

## Blackboard 作业日历导入

在原有 Canvas 导入之外增加 Blackboard，两者可以同时启用。

1. 用浏览器登录 `https://learn.polyu.edu.hk/`，进入全局 **Calendar / 日历**。
2. 在日历设置或日历底部找到 **Share calendar / Get External Calendar Link / 获取外部日历链接**，复制 iCal 订阅地址。不同 Blackboard 界面的入口名称不同；不要复制登录页地址。
3. 在本项目 `worker` 目录执行 `npx wrangler secret put BLACKBOARD_ICS_URL`，在提示处粘贴链接。此链接可读取你的日历，应当像密码一样保存，不要提交到仓库。
4. 部署新版 Worker：`npx wrangler deploy`，并发布新版前端。打开备忘录「设置 → 数据 → 从 Blackboard 拉作业」。首次手动拉取后，在同一 Gist 上同步即可看到事项。

每天香港时间 **07:00** 自动拉取；Canvas 和 Blackboard 在同一次定时任务中顺序执行，分别记录成功日期，单个来源失败不阻止另一个来源重试。

- Blackboard 条目使用独立 `bb-` ID 和 `blackboardUid`，不会与 Canvas 同名作业相互覆盖。相同 UID 重复拉取不重复新增。
- 截止日期或时分变更会更新，保留自定义标题、备注、提醒提前量及完成状态；已删除条目不会因再次拉取而复活。
- UTC、明确时差及可识别的 IANA 时区转换为香港时间；无时区的时间按香港时间处理。全天事项只记日期，不虚构提醒时刻。
- 导入订阅内的日历事项（不一定全是作业），不扫描公告、课程正文或附件，也不能识别是否已交。平台未将作业列入日历时，本应用无法从订阅获取它。
- 超过七天的旧事项、已取消事项不新增。重复规则和无法识别的日期不导入，手动拉取时显示未导入数量。源日历消失或取消的条目不会自动删除本地已有记录，请自行核对。
- 不按标题猜测或自动合并手动条目；避免把两门课的同名作业误认成同一条。
- 沿用现有单用户 Gist 架构；不同设备、脚本同时写 Gist 的并发风险仍存在，尚无跨请求的原子写锁。

本地验证：`node --test tools/blackboard.test.mjs`。测试使用模拟日历和模拟 Gist，不会写真实账本或学校数据。

## 开发 / 测试

```powershell
node --test tools/sync.test.mjs        # 合并逻辑 + 扫码链接编解码单测（14 条）
node --test tools/push-crypto.test.mjs # VAPID 签名、aes128gcm 加解密、到点判定单测（8 条）
node --test tools/canvas.test.mjs      # Canvas .ics 解析、去重、认领、墓碑单测（10 条）
node tools/e2e.mjs                     # 真实 Chrome 端到端：增删改、备忘、邮件、主题、同步报错、离线缓存、移动/桌面布局
node tools/qr.test.mjs                 # 扫码导入：生成二维码 → jsQR 独立解码 → 模拟手机冷启动导入 → 坏链接不污染配置
node tools/push-e2e.mjs                # 真机推送：本地起同一份 Worker 代码 → Chrome 订阅 FCM → 真发一条 → 读回通知
node tools/offline.mjs                 # 切断网络后刷新，验证 Service Worker 离线可用
node tools/update.test.mjs             # 自动更新：改 version.js 后只刷新一次，断言页面已经是新版本
```

端到端测试需要先启动本地服务和带调试端口的 Chrome：

```powershell
python -m http.server 4173
& "C:\Program Files\Google\Chrome\Application\chrome.exe" --remote-debugging-port=9222 --user-data-dir="$env:TEMP\polyu-chrome-profile" http://127.0.0.1:4173/
```

截图会写到 `shots/`。

## 结构

```
index.html            页面结构（三个标签页 + 四个弹窗）
styles.css            主题变量、布局、深浅色
app.js                状态、渲染、同步、通知
sync-core.js          纯函数合并逻辑（可单测）
sync-link.js          扫码导入链接的编解码（纯函数，可单测）
push-client.js        浏览器侧订阅 / 退订 / 测试推送
push-config.js        Worker 地址与 VAPID 公钥
qrcode.js             二维码生成（Kazuhiko Arase, MIT）
worker/src/webpush.js VAPID 与 aes128gcm 加密（标准 WebCrypto，Worker 和 Node 共用）
worker/src/index.js   Worker 路由 + 每分钟 cron 的到点检查
sw.js                 离线缓存
manifest.webmanifest  PWA 清单
icons/                图标（SVG + 192/512/180 PNG）
tools/polyu-digest.gs 邮件摘要脚本（Apps Script）
tools/make_icons.py   重新生成图标
tools/e2e.mjs         端到端测试
tools/sync.test.mjs   单测
```

## 路线图

- v1.1：iPhone Web Push（装到主屏幕 + VAPID）、邮件摘要接模型、活动/实习收藏夹。
- v2：学期视图、截止日重复规则、PolyU 校历导入。

## 计划 · 2.9.0

- **导入 WhatsApp**：粘贴群通知（每条一行），或从 WhatsApp 导出不带媒体的聊天，选择 TXT / ZIP（上限 12 MB，ZIP 仅读取第一份文本）。可选日/月或月/日、课程号等关键词。导出记录按发送日期解读“明天”，普通粘贴按本机日期。支持常见中英文时间，规则匹配可能漏判、误判，不自动处理改期、取消或身份。核对原文并编辑标题、日期、时间，勾选后确认。标题、日期与时间相同则跳过。
- **隐私**：没有后台监听、读取 WhatsApp 账号或调用外部模型。关闭面板即清空原始输入。默认标题取自消息前 80 字，确认前请自行去掉敏感内容。确认的标题、日期、时间和来源按原有截止日机制保存，开启同步、日历或推送后适用原有分享范围。
- **时间沙盘**：未来七天到期的未完成事项默认各 60 分钟。每个星期几一个可用时段，默认 18:00–23:00，起止相同表示休息，保存在本机。添加有时间的上课、会议等事项后，在试排中勾选“固定”，该时间作为开始时间。其他任务优先排最早截止的，可拆开，不能排完时显示缺口。预览不会改截止日；确认后覆盖这些任务的原排程，排程通过原 Gist 同步。不额外创建重复提醒。
- **七日负荷**：固定时段与已排用时计入负荷，点某一天查看时间段、冲突和不足。上方估算会随当前时间和任务改变，下方“已采用的安排”保留上次确认的结果。变更截止日后请重新试排。
