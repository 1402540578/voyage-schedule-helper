/**
 * 船期助手 · 数据代理 Worker
 * 部署到 Cloudflare Workers，用于转发 TrackingMCP 查询。
 *
 * 为什么需要它：
 *   1. 浏览器同源策略禁止前端直连 mcp.trackingmcp.com（无 CORS 头）
 *   2. API Key 不能暴露在前端，否则会被盗用
 *   3. Cloudflare Workers 免费额度 10 万次/天，个人使用绰绰有余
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

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS });
    }
    if (request.method !== 'POST') {
      return json({ ok: false, error: '仅支持 POST 请求' }, 405);
    }

    const key = (env.TRACKINGMCP_KEY || '').trim() || DEMO_KEY;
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
        return json({ ok: false, error: '追踪服务返回格式异常', raw: text.slice(0, 300) }, 502);
      }
      if (payload.error) {
        return json({ ok: false, error: payload.error.message || '追踪服务错误' }, 502);
      }

      const sc = (payload.result && payload.result.structuredContent) || {};
      const data = sc.data || {};
      const isEmpty = sc.result === 'empty' || !data || Object.keys(data).length === 0;

      if (isEmpty) {
        return json({
          ok: true,
          found: false,
          code: sc.code || 'NOT_FOUND',
          message: sc.message || '未查到该提单号',
          reference,
          demo: key === DEMO_KEY
        });
      }

      return json({
        ok: true,
        found: true,
        reference,
        demo: key === DEMO_KEY || !!data._demo,
        data: normalize(data),
        raw: data
      });
    } catch (e) {
      return json({ ok: false, error: '请求追踪服务失败：' + (e && e.message ? e.message : e) }, 502);
    }
  }
};
