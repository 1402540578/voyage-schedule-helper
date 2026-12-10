# 航迹 · 船期多源查询与 ERP 导入助手

面向沙发面料工贸企业单证人员的内部工具：船期自动抓取 → 一致性比对 → 人工复核 → 生成 ERP 导入 Excel。

真实数据支持两条通道（可并存，自动选择）：

- **浏览器扩展（推荐）**：查询时自动在使用者的浏览器里打开船公司官网跟踪页并提取数据。**免注册、免 API Key、不限次数**——等同于人工查官网的自动化。
- **数据代理（备用）**：Cloudflare Worker 转发 TrackingMCP 接口，返回船名、ETD、官方 ETA 与 AI 交叉验证 ETA 等。需一次性注册配置，内置缓存与多 Key 轮换。
- **演示数据**：无需任何配置，用内置示例数据走完整流程，便于培训和流程验证。

前端单文件、零外部依赖；业务数据保存在浏览器 localStorage。

## 文件结构

| 文件 | 说明 |
|---|---|
| `船期助手-应用.html` | **主应用**（可运行版本，双击即用，含全部业务链路） |
| `webapp/index.html` | 在线发布副本（发布源；与主应用保持一致） |
| `webapp/extension/` | **官网直连浏览器扩展**（免注册免 Key 查官网，推荐安装） |
| `webapp/worker.js` | 数据代理（可选备用；部署到 Cloudflare Workers） |
| `webapp/manual.html` | **在线使用手册**（应用右上角「使用手册」入口可打开） |
| `船期助手-UI设计稿-v2.html` | v2 高保真设计稿（按 ui-ux-pro-max 设计系统） |
| `船期助手-UI设计稿.html` | v1 设计稿（初版，供对照） |
| `design-system/default/MASTER.md` | 设计系统文档（配色、字体、UX 规则、组件） |
| `assets/` | 本地字体与图标源文件（字体已内联进 HTML，此目录仅作素材留存） |

## 本地使用

直接用浏览器打开 `船期助手-应用.html`。

- 只看流程：模式切到「演示数据」，输入任意提单号即可查询。
- 查真实船期：推荐先装浏览器扩展（见下文方式 A）；或部署数据代理后填入「数据代理地址」（方式 B）。

## 接入真实数据

### 方式 A · 浏览器扩展（推荐：免注册、免 Key、不限次数）

**原理**：查询时扩展在后台打开一个船公司官网标签页（不抢焦点），等页面渲染出跟踪数据后自动提取页面文本，传回应用做字段解析，随后关闭临时标签页。官网看到的就是正常的人工浏览器访问，因此不会被反爬拦截，也没有任何次数与额度限制。依次尝试国际站 maersk.com 与中国站 maersk.com.cn。

**安装（一次性，约 1 分钟）**：

1. 下载仓库 `webapp/extension/` 文件夹（共 3 个文件：`manifest.json`、`background.js`、`bridge-content.js`，保持同目录）
2. Chrome / Edge 打开 `chrome://extensions`（Edge 为 `edge://extensions`），右上角开启**开发者模式**
3. 点 **加载已解压的扩展程序**，选择 `extension` 文件夹
4. 刷新船期助手页面，查询页出现「官网直连扩展已就绪」提示即可。此后点「开始查询」自动直查官网，无需填写任何 Key

> 使用本地文件方式打开应用（file://）时，需在扩展详情页开启「允许访问文件网址」。装好扩展后「数据代理地址」可不填；扩展查询失败时会自动降级尝试数据代理通道（若已配置）。

**说明**：

- 官网页面偶尔渲染较慢（扩展最多等待 30 秒），失败可重试
- 字段从页面文本按英文标签词解析（Vessel / Voyage / ETA / Port of discharge 等），比 CSS 选择器抗改版；若某单号解析出的字段偏少，复核页会自动弹出官网原始文本供人工对照补录，不影响导出
- 官网改版导致解析异常时，更新提取规则即可（改 `background.js` 中标签词或应用内 `parseMaerskText`），使用者刷新页面即生效

### 方式 B · 数据代理（可选备用：需注册 TrackingMCP + Cloudflare）

浏览器受同源策略限制，且 API Key 不能暴露在前端，因此需要一层服务端代理。用 Cloudflare Workers 免费额度即可（10 万次/天，无需信用卡）。

### 第 1 步 · 获取免费 API Key

1. 打开 https://trackingmcp.com/auth/signup 注册（无需信用卡）
2. 进入控制台，复制你的 API Key

免费版可追踪 5 个在途箱/提单；查询按 Navo Tokens 计费，首次查询某单号 250 Token、后续 10 Token。**额度焦虑不必有**——Worker 内置缓存与多 Key 轮换，且扩展通道不消耗任何额度。

### 第 2 步 · 部署 Worker

1. 注册 Cloudflare：https://dash.cloudflare.com/sign-up
2. 左侧菜单 **Workers & Pages** → **Create** → **Create Worker**
3. 起个名字（如 `voyage-api`），点 **Deploy**
4. 点右上角 **Edit code**，把 `webapp/worker.js` 全文粘贴进去，覆盖默认内容，点 **Deploy**
5. 进入该 Worker 的 **Settings** → **Variables and Secrets** → **Add variable**
   - 变量名：`TRACKINGMCP_KEYS`（注意复数）
   - 值：第 1 步拿到的 API Key；**有多个 Key 就用英文逗号分隔**，如 `key1,key2,key3`（额度自动轮换叠加）
   - 类型选 **Secret**（不要选 Text）
   - 兼容旧配置：单个 Key 填在 `TRACKINGMCP_KEY` 同样生效
6. **绑定 KV 缓存**（实现"重复查询零消耗"的关键）：
   - 左侧菜单 **Storage & Databases** → **KV** → **Create namespace**，名字随意（如 `voyage-cache`）
   - 回到 Worker 的 **Settings** → **Bindings** → **Add binding** → 选 **KV namespace**
   - 变量名必须填 **`CACHE`**，选择刚建的命名空间 → Deploy
   - 可选变量 `CACHE_TTL_HOURS`：缓存小时数，默认 6；船期变更频繁可调低
7. 记下 Worker 地址，形如 `https://voyage-api.你的账号.workers.dev`

### 第 3 步 · 在应用中填入地址

打开应用「船期查询」页 → 保持「真实抓取」模式 → 在「数据代理地址」填入上面的地址。地址会保存在本机浏览器，填一次即可。

> Worker 的调用端点为 `POST {worker-url}/track`，请求体 `{"reference":"提单号或箱号","force":false}`。前端已内置，通常无需手工调用。

### 字段说明

两条通道都返回船名、航次（扩展通道从页面文本自动拆分；代理通道若数据源不返回可在查询页补录）、ETD/ETA、起运港/目的港/中转港、状态。注意：

- **航次（voyage）**：代理数据源不返回固定航次字段，可在查询页「航次」框补录；扩展通道会从官网文本自动拆分船名/航次。
- **ETA 冲突**：代理通道的官方 ETA 与 AI 预测 ETA 若有差异，会进入「并排复核」由人工裁决，符合"AI 不直接写入 ERP"的设计；扩展通道为官网单源，无冲突时直接复核确认。
- **查无结果**：代理通道免费版每个账号仅可追踪 5 个在途箱/提单，请确认该单号已在 TrackingMCP 账户中添加追踪；扩展通道查不到多半是官网未收录该单号或单号有误，建议人工核对。

## 查询额度与不限次数

| 通道 | 次数限制 | 说明 |
|---|---|---|
| **浏览器扩展** | **无限制** | 用使用者自己的浏览器查官网，等同人工查询，官网不限次数 |
| 数据代理 · 缓存 | 无限制（重复查询） | 同一单号 6 小时内（可配 `CACHE_TTL_HOURS`）反复查询/比对/导出零消耗 |
| 数据代理 · 多 Key | 总额度 = 单 Key × Key 数 | `TRACKINGMCP_KEYS` 逗号分隔，额度类错误自动切换下一个 |

数据代理的三层机制：

### ① 结果缓存复用（核心）

Worker 把查询结果写入 Cloudflare KV（默认 6 小时新鲜）。同一提单号/箱号首次查询消耗额度，之后**任何人反复查询、比对、导出都直接读缓存，零消耗、无次数上限**。单证员一天对同一票货查十几次也只算一次额度。

- 缓存命中时，查询进度条会标注「缓存（N 小时前抓取）」，复核页来源的"最近更新"也显示真实抓取时间
- 怀疑 ETA 已变更（如官网公告改期）？勾选「跳过缓存，强制重新抓取」即可绕过缓存拿最新数据
- 未绑定 KV 时自动降级为直查不缓存，功能不受影响

### ② 多 Key 轮换叠加

Worker 的 `TRACKINGMCP_KEYS` 支持逗号分隔多个 Key。某个 Key 额度用尽（429/402/配额类错误）时自动切换下一个，总可用额度 = 单 Key 额度 × Key 数。全部耗尽时应用会明确提示，不会静默出错。

### ③ 通道降级与额度指引

扩展查询失败且已配置代理时，自动降级走代理通道；代理所有 Key 都不可用时，应用弹出专门提示，引导：优先走缓存（去掉强制刷新重查）→ 追加免费 Key → 等待额度重置。

### 额度账目（免费版）

| 场景 | 消耗 |
|---|---|
| 新单号首次查询 | 1 次上游调用（约 250 Token），随后写缓存 |
| 6 小时内重复查询同一单号 | 0（走缓存） |
| 强制刷新 | 1 次上游调用，并刷新缓存 |
| 单号超过 5 个在途 | 需在 TrackingMCP 账户中管理追踪列表或升级套餐 |

粗略估算：即使只用代理通道，单证团队每天查 50 个不同单号、每单号平均查 3 次 = 150 次查询，实际只消耗 50 次上游调用；配 2 个免费 Key 轮换日常完全够用。装了扩展通道则连这点额度都不用占。

## 迭代与发布流程

1. 修改 `船期助手-应用.html`
2. 同步覆盖发布副本：`cp 船期助手-应用.html webapp/index.html`
3. `git add . && git commit -m "说明" && git push`
4. Pages 自动重新部署，使用者刷新链接即可拿到最新版本
5. 若浏览器缓存导致仍是旧版，在链接后加版本号参数：`?v=20261210`
6. 扩展有更新时同样提交到仓库，使用者重新下载 extension 文件夹并在 `chrome://extensions` 点「重新加载」

> 业务数据存于各使用者浏览器本地，不跨设备同步（内部工具定位）。

## GitHub Pages 在线部署

仓库地址：https://github.com/1402540578/voyage-schedule-helper

首次部署步骤：
1. 打开仓库 → **Settings** → 左侧 **Pages**
2. Build and deployment → Source 选 **Deploy from a branch**
3. Branch 选 `main`，目录选 `/ (root)` → **Save**
4. 等待 1–2 分钟，得到站点地址 `https://1402540578.github.io/voyage-schedule-helper/`

应用入口：`https://1402540578.github.io/voyage-schedule-helper/webapp/index.html`

使用手册：`https://1402540578.github.io/voyage-schedule-helper/webapp/manual.html`（也可从应用顶栏「使用手册」进入）

> 仓库为公开仓库，**Pages 站点本身也是公开可访问的**（拿到链接的人都能打开）。本项目无敏感数据、业务数据只存访问者本地浏览器，API Key 保存在 Worker 服务端而不在网页中，通常无碍；若要求站点不公开，则不要开启 Pages，改用受控的发布渠道。

## 技术说明

- 前端纯 HTML/CSS/JS，字体以 base64 内联，零外部依赖
- 官网直连扩展：Manifest V3，后台 tab + `chrome.scripting` 注入提取，消息桥用 `window.postMessage` ↔ `chrome.runtime` 双层转发
- 数据代理：Cloudflare Workers（MCP over HTTP / SSE 解析 → 业务字段归一化 → KV 缓存 → 多 Key 轮换）
- XLSX 导出为手写 minimal 生成器（ZIP store + CRC32 + inlineStr），不依赖外部库
- 响应式三档：桌面侧栏 / 平板图标栏 / 手机抽屉+底部导航
