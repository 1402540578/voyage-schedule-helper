# 航迹 · 船期多源查询与 ERP 导入助手

面向沙发面料工贸企业单证人员的内部工具：船期自动抓取 → 一致性比对 → 人工复核 → 生成 ERP 导入 Excel。

支持两种查询模式：

- **真实抓取**（默认）：输入提单号/箱号，通过数据代理自动查询船期数据源，返回船名、ETD、官方 ETA 与 AI 交叉验证 ETA、港口、中转、状态与事件轨迹。
- **演示数据**：无需任何配置，用内置示例数据走完整流程，便于培训和流程验证。

前端单文件、零外部依赖；业务数据保存在浏览器 localStorage。

## 文件结构

| 文件 | 说明 |
|---|---|
| `船期助手-应用.html` | **主应用**（可运行版本，双击即用，含全部业务链路） |
| `webapp/index.html` | 在线发布副本（发布源；与主应用保持一致） |
| `webapp/worker.js` | **数据代理**（部署到 Cloudflare Workers，转发船期接口查询、保管 API Key） |
| `webapp/manual.html` | **在线使用手册**（应用右上角「使用手册」入口可打开） |
| `船期助手-UI设计稿-v2.html` | v2 高保真设计稿（按 ui-ux-pro-max 设计系统） |
| `船期助手-UI设计稿.html` | v1 设计稿（初版，供对照） |
| `design-system/default/MASTER.md` | 设计系统文档（配色、字体、UX 规则、组件） |
| `assets/` | 本地字体与图标源文件（字体已内联进 HTML，此目录仅作素材留存） |

## 本地使用

直接用浏览器打开 `船期助手-应用.html`。

- 只看流程：模式切到「演示数据」，输入任意提单号即可查询。
- 查真实船期：先按下一节部署数据代理，把地址填入「数据代理地址」。

## 部署真实数据代理

浏览器受同源策略限制，且 API Key 不能暴露在前端，因此需要一层服务端代理。用 Cloudflare Workers 免费额度即可（10 万次/天，无需信用卡）。

### 第 1 步 · 获取免费 API Key

1. 打开 https://trackingmcp.com/auth/signup 注册（无需信用卡）
2. 进入控制台，复制你的 API Key

免费版可追踪 5 个在途箱/提单；查询按 Navo Tokens 计费，首次查询某单号 250 Token、后续 10 Token。

### 第 2 步 · 部署 Worker

1. 注册 Cloudflare：https://dash.cloudflare.com/sign-up
2. 左侧菜单 **Workers & Pages** → **Create** → **Create Worker**
3. 起个名字（如 `voyage-api`），点 **Deploy**
4. 点右上角 **Edit code**，把 `webapp/worker.js` 全文粘贴进去，覆盖默认内容，点 **Deploy**
5. 进入该 Worker 的 **Settings** → **Variables and Secrets** → **Add variable**
   - 变量名：`TRACKINGMCP_KEY`
   - 值：第 1 步拿到的 API Key
   - 类型选 **Secret**（不要选 Text）
6. 记下 Worker 地址，形如 `https://voyage-api.你的账号.workers.dev`

### 第 3 步 · 在应用中填入地址

打开应用「船期查询」页 → 保持「真实抓取」模式 → 在「数据代理地址」填入上面的地址。地址会保存在本机浏览器，填一次即可。

之后所有使用者打开在线应用、填入同一地址（或由你统一告知），即可自动查询。应用代码迭代后使用者刷新页面即拿到最新版，无需分发新文件。

> Worker 的调用端点为 `POST {worker-url}/track`，请求体 `{"reference":"提单号或箱号"}`。前端已内置，通常无需手工调用。

### 字段说明

数据源返回船名、ETD、承运商官方 ETA、AI 交叉验证 ETA、起运港/目的港/中转港、状态与事件轨迹。注意：

- **航次（voyage）**：数据源不返回固定航次字段，可在查询页「航次」框补录；若事件文本里带航次会自动提取。
- **ETA 冲突**：官方 ETA 与 AI 预测 ETA 若有差异，会进入「并排复核」由人工裁决，符合"AI 不直接写入 ERP"的设计。
- **查无结果**：免费版每个账号仅可追踪 5 个在途箱/提单；请确认该单号已在 TrackingMCP 账户中添加追踪，或改用箱号查询。

## 迭代与发布流程

1. 修改 `船期助手-应用.html`
2. 同步覆盖发布副本：`cp 船期助手-应用.html webapp/index.html`
3. `git add . && git commit -m "说明" && git push`
4. Pages 自动重新部署，使用者刷新链接即可拿到最新版本
5. 若浏览器缓存导致仍是旧版，在链接后加版本号参数：`?v=20261210`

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
- 数据代理：Cloudflare Workers（MCP over HTTP / SSE 解析 → 业务字段归一化）
- XLSX 导出为手写 minimal 生成器（ZIP store + CRC32 + inlineStr），不依赖外部库
- 响应式三档：桌面侧栏 / 平板图标栏 / 手机抽屉+底部导航
