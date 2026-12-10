/**
 * 航迹船期助手 · 官网直连扩展 - 后台服务
 *
 * 工作原理：
 *   1. 应用网页通过消息桥请求查询某个提单号/箱号
 *   2. 本脚本在后台打开一个不抢焦点的标签页，访问船公司官网跟踪页
 *   3. 注入提取脚本，轮询等待官网页面渲染出数据，收集页面文本
 *   4. 把文本返回给应用网页做字段解析，随后关闭临时标签页
 *
 * 为什么这样做：
 *   - 用的是使用者自己的浏览器与网络，官网视为正常人工访问，不会被反爬拦截
 *   - 不经过任何第三方数据服务，无需注册、无 API Key、无次数与额度限制
 *   - 依次尝试两个域名：国际站 maersk.com、中国站 maersk.com.cn（国内网络更稳）
 */

const TRACK_BASES = [
  'https://www.maersk.com/tracking/',
  'https://www.maersk.com.cn/tracking/'
];
const RENDER_TIMEOUT_MS = 30000;   // 单个域名等待官网渲染的上限
const POLL_INTERVAL_MS = 1500;     // 轮询间隔

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg && msg.type === 'VOYAGE_EXT_QUERY') {
    handleQuery(msg.reference)
      .then(sendResponse)
      .catch(e => sendResponse({ ok: false, error: String(e && e.message || e) }));
    return true; // 异步响应
  }
  return false;
});

async function handleQuery(reference) {
  const ref = String(reference || '').trim();
  if (!ref) return { ok: false, error: '缺少提单号或箱号' };

  let lastError = '';
  for (const base of TRACK_BASES) {
    let tabId = null;
    try {
      const tab = await chrome.tabs.create({
        url: base + encodeURIComponent(ref),
        active: false // 后台打开，不抢焦点
      });
      tabId = tab.id;
      const result = await waitForData(tabId, ref, RENDER_TIMEOUT_MS);
      return result; // 成功或超时的结果都直接返回（先试国际站，失败会抛错进入下一域名）
    } catch (e) {
      lastError = String(e && e.message || e);
    } finally {
      if (tabId !== null) {
        chrome.tabs.remove(tabId).catch(() => { /* 页面可能已被用户关闭 */ });
      }
    }
  }
  return { ok: false, error: '两个官网域名均未取到数据。最后错误：' + lastError };
}

/** 等待标签页加载完成（load 或超时兜底） */
function tabLoaded(tabId, timeoutMs) {
  return new Promise(resolve => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; resolve(); } };
    chrome.tabs.get(tabId)
      .then(t => {
        if (t.status === 'complete') return finish();
        const listener = (id, info) => {
          if (id === tabId && info.status === 'complete') {
            chrome.tabs.onUpdated.removeListener(listener);
            finish();
          }
        };
        chrome.tabs.onUpdated.addListener(listener);
        setTimeout(finish, timeoutMs);
      })
      .catch(finish);
  });
}

/** 轮询注入提取器，直到页面文本具备跟踪数据特征或超时 */
async function waitForData(tabId, ref, timeoutMs) {
  await tabLoaded(tabId, timeoutMs);
  const t0 = Date.now();
  let lastTextLen = 0;

  while (Date.now() - t0 < timeoutMs) {
    let out = null;
    try {
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractOnce,
        args: [ref]
      });
      out = res && res.result;
    } catch (_) { /* 页面跳转中/受限帧，下一轮再试 */ }

    if (out && out.text) {
      lastTextLen = out.text.length;
      const hasSignal = /vessel|voyage|\bETA\b|track/i.test(out.text) && out.text.length > 300;
      if (hasSignal) {
        return {
          ok: true,
          text: out.text,
          url: out.url,
          fetchedAt: out.at,
          carrier: '马士基官网'
        };
      }
    }
    await sleep(POLL_INTERVAL_MS);
  }
  return {
    ok: false,
    error: '官网页面在 ' + Math.round(timeoutMs / 1000) + ' 秒内未渲染出跟踪数据' +
      (lastTextLen ? '（已收到 ' + lastTextLen + ' 字符但缺少船期特征词）' : '') +
      '。可稍后重试，或人工打开官网核对。'
  };
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/** 注入到官网页面上下文执行：收集主区域的可见文本（自包含函数，不可引用外部变量） */
function extractOnce(ref) {
  try {
    const main = document.querySelector('main') || document.body || document.documentElement;
    const text = String(main.innerText || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .trim();
    return { text, url: location.href, ref: ref, at: new Date().toISOString(), title: document.title };
  } catch (e) {
    return { text: '', error: String(e) };
  }
}
