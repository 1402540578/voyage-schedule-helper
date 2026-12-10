/**
 * 船期助手 · 数据代理 Worker（v2：多 Key 轮换 + KV 缓存）
 * 部署到 Cloudflare Workers，用于转发 TrackingMCP 查询。
 *
 * 为什么需要它：
 *   1. 浏览器同源策略禁止前端直连 mcp.trackingmcp.com（无 CORS 头）
 *   2. API Key 不能暴露在前端，否则会被盗用
 *   3. Cloudflare Workers 免费额度 10 万次/天，个人使用绰绰有余
 *
 * v2 让查询"实际不限次数"的三层设计：
 *   ① KV 缓存：同一提单号/箱号的结果缓存 CACHE_TTL_HOURS（默认 6 小时），
 *      期间任何人反复查询、比对、导出都不再消耗数据源额度；
 *   ② 多 Key 轮换：TRACKINGMCP_KEYS 填多个免费 Key（逗号分隔），
 *      一个 Key 额度用尽自动切换下一个，总额度 = 单 Key × Key 数；
 *   ③ 强制刷新：前端传 force:true 可绕过缓存重新抓取（例如怀疑 ETA 已变更）。
 *
 * 环境变量（Cloudflare Worker → 设置 → 变量）：
 *   TRACKINGMCP_KEYS   必填。一个或多个 API Key，逗号分隔（推荐注册多个免费账号）。
 *                      兼容旧的 TRACKINGMCP_KEY（单 Key）。
 *   CACHE_TTL_HOURS    选填。缓存有效期（小时），默认 6。船期变更频繁可调低。
 *
 * KV 绑定（Cloudflare Worker → 设置 → 绑定）：
 *   变量名 CACHE，绑定一个 KV 命名空间（免费版 10 万次读/天，足够）。
 *   未绑定 KV 时自动降级为"直查不缓存"，功能不受影响，只是失去缓存复用。
 *
 * 部署步骤见仓库 README.md「部署真实数据代理」章节。
 */

const MCP_ENDPOINT = 'https://mcp.trackingmcp.com/mcp';
const DEMO_KEY = 'tmcp_demo_public';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: CORS });
}

/** 解析配置里的多个 API Key：TRACKINGMCP_KEYS 优先，兼容单个 TRACKINGMCP_KEY */
function resolveKeys(env) {
  const raw = String(env.TRACKINGMCP_KEYS || env.TRACKINGMCP_KEY || '').trim();
  if (!raw) return [DEMO_KEY];
  const keys = raw.split(/[,\s;]+/).map(s => s.trim()).filter(Boolean);
  return keys.length ? keys : [DEMO_KEY];
}

/** 判断是否为额度/配额类错误（需要切换下一个 Key） */
function isQuotaError(status, message) {
  if (status === 402 || status === 429) return true; // Payment Required / Too Many Requests
  const m = String(message || '').toLowerCase();
  return /quota|rate.?limit|exceed|credit|token.*(limit|exhaust|insufficien)|billing|usage|配额|额度/.test(m);
}

/** 解析 MCP 的 SSE 响应，取第一个有效 JSON 载荷 */
function parseSSE(text) {
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('data:')) {
      const s = line.slice(5).trim();
      if (!s) continue;
      try { return JSON.parse(s); } catch (_) { /* 继续找下一条 */ }
    }
  }
  try { return JSON.parse(text); } catch (_) { return null; }
}

/** 递归查找航次号（TrackingMCP 顶层没有固定 voyage 字段） */
function findVoyage(obj) {
  if (!obj || typeof obj !== 'object') return null;
  for (const k of Object.keys(obj)) {
    const lk = k.toLowerCase();
    if (lk.indexOf('voyage') !== -1 && typeof obj[k] === 'string' && obj[k].trim()) {
      return obj[k].trim();
    }
  }
  for (const k of Object.keys(obj)) {
    if (obj[k] && typeof obj[k] === 'object') {
      const v = findVoyage(obj[k]);
      if (v) return v;
    }
  }
  return null;
}

/** 把 TrackingMCP 的原始返回映射成应用需要的业务字段 */
function normalize(d) {
  const milestones = Array.isArray(d.milestones) ? d.milestones : [];
  const byCode = code => milestones.find(m => m.code === code) || null;
  const departed = byCode('DEPA');
  const route = d.route || {};
  const dest = route.destination || {};
  const origin = route.origin || {};
  const transits = (route.transshipments || [])
    .map(t => t.name || t.unlocode)
    .filter(Boolean);
  const ref = d.reference || {};

  return {
    carrier: (d.carrier && d.carrier.name) || null,
    vessel: (d.vessel && d.vessel.name) || null,
    voyage: findVoyage(d),
    etd: departed ? departed.time : null,
    eta: (d.eta && (d.eta.predicted || d.eta.carrier)) || null,
    etaPredicted: (d.eta && d.eta.predicted) || null,
    etaCarrier: (d.eta && d.eta.carrier) || null,
    etaConfidence: d.eta ? d.eta.confidence_pct : null,
    port: dest.name || null,
    portCode: dest.unlocode || null,
    origin: origin.name || null,
    originCode: origin.unlocode || null,
    transit: transits.length ? transits.join(' / ') : null,
    status: d.status || null,
    bl: ref.bill_of_lading || null,
    container: ref.container_number || null,
    milestonesCount: milestones.length,
    lastUpdated: d.last_updated || null
  };
}

/** 用一个 Key 调上游。返回 {status, payload, quotaError} */
async function callUpstream(key, reference) {
  try {
    const upstream = await fetch(MCP_ENDPOINT, {
      method: 'POST',
      headers: {
        'Authorization': 'Bearer ' + key,
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: {
          name: 'get_container_detail',
          arguments: { container_id: reference }
        }
      })
    });

    const text = await upstream.text();
    const payload = parseSSE(text);
    if (!payload) {
      return { status: 502, payload: null, quotaError: false, raw: text.slice(0, 300) };
    }
    if (payload.error) {
      const msg = (payload.error.message || '追踪服务错误') + '';
      return { status: 502, payload: null, quotaError: isQuotaError(upstream.status, msg) || isQuotaError(null, msg), raw: msg };
    }
    return { status: upstream.status, payload, quotaError: isQuotaError(upstream.status, ''), raw: null };
  } catch (e) {
    return { status: 502, payload: null, quotaError: false, raw: String(e && e.message || e) };
  }
}

/** KV 读写封装：未绑定 KV 或任何异常都静默降级 */
function makeCache(env) {
  const kv = env && env.CACHE;
  const ttlHours = parseFloat(env.CACHE_TTL_HOURS) > 0 ? parseFloat(env.CACHE_TTL_HOURS) : 6;
  return {
    enabled: !!kv,
    ttlSeconds: Math.round(ttlHours * 3600),
    async get(k) {
      if (!kv) return null;
      try { return await kv.get(k, 'json'); } catch (_) { return null; }
    },
    async put(k, value) {
      if (!kv) return;
      try { await kv.put(k, JSON.stringify(value), { expirationTtl: Math.max(60, this.ttlSeconds) }); } catch (_) { /* 忽略 */ }
    }
  };
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== 'POST') {
      return json({ ok: false, error: '仅支持 POST 请求' }, 405);
    }

    let body;
    try {
      body = await request.json();
    } catch (_) {
      return json({ ok: false, error: '请求体不是合法 JSON' }, 400);
    }

    const reference = String(body.reference || body.bl || body.container || '').trim();
    if (!reference) {
      return json({ ok: false, error: '缺少提单号或箱号' }, 400);
    }

    const force = body.force === true || body.force === 1;
    const keys = resolveKeys(env);
    const cache = makeCache(env);
    const cacheKey = 'track:v1:' + reference.toUpperCase();

    /* ① 缓存命中：直接返回，不消耗任何数据源额度 */
    if (!force && cache.enabled) {
      const hit = await cache.get(cacheKey);
      if (hit && hit.data) {
        return json({
          ok: true, found: true, reference,
          data: hit.data, raw: hit.raw || undefined,
          demo: !!hit.demo,
          cached: true,
          cachedAt: hit.savedAt,
          cacheTtlHours: cache.ttlSeconds / 3600,
          keysTotal: keys.length
        });
      }
    }

    /* ② 多 Key 轮换：额度类错误自动切下一个 Key */
    let lastError = null, lastRaw = null, keyUsed = 0;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      keyUsed = i + 1;
      const res = await callUpstream(key, reference);

      if (res.payload) {
        const payload = res.payload;
        if (payload.error) {
          lastError = (payload.error.message || '追踪服务错误') + '';
          if (res.quotaError && i < keys.length - 1) continue; // 切下一个 Key
          return json({ ok: false, error: lastError, code: 'UPSTREAM_ERROR', keysTried: keyUsed }, 502);
        }

        const sc = (payload.result && payload.result.structuredContent) || {};
        const data = sc.data || {};
        const isEmpty = sc.result === 'empty' || !data || Object.keys(data).length === 0;

        if (isEmpty) {
          // 空结果不写缓存：账户稍后添加追踪后，下次查询应能拿到数据
          return json({
            ok: true, found: false,
            code: sc.code || 'NOT_FOUND',
            message: sc.message || '未查到该提单号',
            reference,
            demo: key === DEMO_KEY,
            keysTried: keyUsed
          });
        }

        const norm = normalize(data);
        const savedAt = new Date().toISOString();

        /* ③ 写缓存：TTL 内的后续查询零消耗 */
        await cache.put(cacheKey, { data: norm, raw: data, demo: key === DEMO_KEY, savedAt });

        return json({
          ok: true, found: true, reference,
          data: norm, raw: data,
          demo: key === DEMO_KEY || !!data._demo,
          cached: false,
          cachedAt: savedAt,
          cacheTtlHours: cache.ttlSeconds / 3600,
          cacheEnabled: cache.enabled,
          keyUsed, keysTotal: keys.length
        });
      }

      // 本次调用失败
      lastError = res.raw || ('HTTP ' + res.status);
      lastRaw = res.raw;
      if (res.quotaError && i < keys.length - 1) continue; // 额度耗尽，切下一个 Key
      break; // 非额度错误，直接报
    }

    /* 所有 Key 都试过仍未成功 */
    const allQuota = keys.length > 0 && !keys.includes(DEMO_KEY);
    return json({
      ok: false,
      code: 'QUOTA_EXHAUSTED',
      error: lastError || '所有数据源 Key 均不可用',
      detail: allQuota
        ? ('已轮换 ' + keys.length + ' 个 Key 仍额度不足。请再注册免费 Key 追加到 TRACKINGMCP_KEYS，或等待额度重置。')
        : (lastRaw || '上游服务不可用'),
      keysTried: keyUsed
    }, 502);
  }
};
