/**
 * 航迹船期助手 · 官网直连扩展 - 消息桥（content script）
 *
 * 注入在船期助手网页（GitHub Pages / 本地文件）里，充当两层世界的中转：
 *   - 网页 JS 世界：window.postMessage（同源页面可直接通信）
 *   - 扩展世界：chrome.runtime.sendMessage
 *
 * 协议（消息都带 __src = 'voyage-bridge' 防止与页面其他消息混淆）：
 *   应用 → 桥：  { __src, type:'VOYAGE_PING' }                    探测扩展是否安装
 *   桥 → 应用：  { __src, type:'VOYAGE_PONG', version }           应答探测
 *   应用 → 桥：  { __src, type:'VOYAGE_EXT_QUERY', reference, requestId }
 *   桥 → 应用：  { __src, type:'VOYAGE_EXT_RESULT', requestId, ok, resp|error }
 */
(function () {
  'use strict';
  const SRC = 'voyage-bridge';

  window.addEventListener('message', async (ev) => {
    if (ev.source !== window) return;
    const m = ev.data;
    if (!m || m.__src !== SRC) return;

    if (m.type === 'VOYAGE_PING') {
      try {
        window.postMessage({
          __src: SRC,
          type: 'VOYAGE_PONG',
          version: (chrome.runtime && chrome.runtime.getManifest)
            ? chrome.runtime.getManifest().version : '?'
        }, '*');
      } catch (_) { /* 扩展上下文失效（如刚更新未刷新页面） */ }
      return;
    }

    if (m.type === 'VOYAGE_EXT_QUERY') {
      try {
        const resp = await chrome.runtime.sendMessage({
          type: 'VOYAGE_EXT_QUERY',
          reference: m.reference
        });
        window.postMessage({
          __src: SRC, type: 'VOYAGE_EXT_RESULT',
          requestId: m.requestId, ok: true, resp: resp || { ok: false, error: '扩展无响应' }
        }, '*');
      } catch (e) {
        window.postMessage({
          __src: SRC, type: 'VOYAGE_EXT_RESULT',
          requestId: m.requestId, ok: false,
          error: String(e && e.message || e)
        }, '*');
      }
    }
  }, false);
})();
