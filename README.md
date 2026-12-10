# 航迹 · 船期多源查询与 ERP 导入助手

面向沙发面料工贸企业单证人员的内部工具：多来源船期抓取 → 一致性比对 → 人工复核 → 生成 ERP 导入 Excel。

单文件、零外部依赖、离线可用；数据保存在浏览器 localStorage。

## 文件结构

| 文件 | 说明 |
|---|---|
| `船期助手-应用.html` | **主应用**（可运行版本，双击即用，含全部业务链路） |
| `船期助手-UI设计稿-v2.html` | v2 高保真设计稿（按 ui-ux-pro-max 设计系统） |
| `船期助手-UI设计稿.html` | v1 设计稿（初版，供对照） |
| `design-system/default/MASTER.md` | 设计系统文档（配色、字体、UX 规则、组件） |
| `assets/` | 本地字体与图标源文件（字体已内联进 HTML，此目录仅作素材留存） |
| `webapp/index.html` | 在线发布副本（发布源，迭代时需同步更新） |
| `webapp/manual.html` | **在线使用手册**（右上角「使用手册」入口可打开） |

## 本地使用

直接用浏览器打开 `船期助手-应用.html` 即可。首次打开会注入默认种子数据（船公司、来源、历史记录）。

## 迭代与发布流程

1. 修改 `船期助手-应用.html`
2. 同步覆盖发布副本：`cp 船期助手-应用.html webapp/index.html`，并重新注入缓存控制头
3. `git add . && git commit -m "说明" && git push`
4. 线上应用重新发布后，使用者刷新即可拿到最新版本

> 数据仍存于各使用者浏览器本地，不跨设备同步（内部工具定位）。如需多人共享数据，需另接后端。

## GitHub Pages 在线部署

仓库地址：https://github.com/1402540578/voyage-schedule-helper

首次部署步骤：
1. 打开仓库 → **Settings** → 左侧 **Pages**
2. Build and deployment → Source 选 **Deploy from a branch**
3. Branch 选 `main`，目录选 `/ (root)` → **Save**
4. 等待 1–2 分钟，得到站点地址 `https://1402540578.github.io/voyage-schedule-helper/`

应用入口：`https://1402540578.github.io/voyage-schedule-helper/webapp/index.html`

使用手册：`https://1402540578.github.io/voyage-schedule-helper/webapp/manual.html`（也可从应用顶栏「使用手册」进入）

日常更新：改完代码后 `git push`，Pages 会自动重新部署；使用者刷新链接即可拿到最新版本。若浏览器缓存导致仍是旧版，可在链接后加版本号参数绕过缓存，例如 `?v=20261210`。

> 注意：仓库为私有，但 **Pages 站点本身是公开可访问的**（拿到链接的人都能打开）。本项目无敏感数据、数据只存访问者本地浏览器，通常无碍；若要求站点不公开，则不要开启 Pages，改用受控的发布渠道。

## 技术说明

- 纯前端（HTML/CSS/JS），字体以 base64 内联，零外链
- XLSX 导出为手写 minimal 生成器（ZIP store + CRC32 + inlineStr），不依赖外部库
- 响应式三档：桌面侧栏 / 平板图标栏 / 手机抽屉+底部导航
