// 酒馆日报自动 PK 排行榜 · Cloudflare Worker（免费档够用）
// 无鉴权、无防作弊（自愿分享的时长榜），只有字段校验和简单限流防刷爆。
// 需要绑定一个 KV 命名空间，变量名必须是 PK_KV。部署步骤看同目录「部署说明.md」。
//
// 省额度设计（Cloudflare 免费档瓶颈是 KV 写 1000 次/天、list 1000 次/天）：
// 整个榜单只存一个 KV 键 boards，结构 { today: {date, rows}, total: rows,
// month: {month, rows}, meta: { champion: {id, name, streak, lastDate} } }。
// 上报 = 1 次读 + 1 次写；拉榜 = 1 次读；完全不用 list。
// 代价：两个人同一瞬间上报可能互相覆盖掉对方那一条（读-改-写竞态），
// 小圈子概率极低，且下次上报会自动补回来，可接受。
// 榜单每榜只留前 200 人，行字段精简，单键体积保持在几十 KB。
//
// 身份（v0.2.8）：客户端生成随机匿名 playerId，昵称只是显示名。
// upsert 按 id 认人，改名更新同一行；老客户端没 id 时按昵称（大小写不敏感）兼容。
// 新客户端上报带曾用名 aliases：删除各榜里与当前名/曾用名大小写不敏感匹配的
// 无 id 旧行（改名/大小写留下的重复行），不误删别人恰好同名的有 id 行。
// 冠军蝉联按 id 认人、显示名跟随最新昵称，改名不断蝉联。
// 榜单接口只回传 id 的短哈希指纹 fp，不回传原始 id，防冒充；
// 客户端本地算同一哈希认出「我」那行。

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};
const hits = new Map(); // 简单限流：同 IP 每分钟最多 30 次（单实例内存，够防手滑刷爆）
const MAX_ROWS = 200;
const TIER_MAP = {
  '初来乍到': '潜水小透明', '初访客': '潜水小透明', '推门客': '潜水小透明',
  '酒馆常客': '冒泡选手', '座上客': '冒泡选手', '吧台熟脸': '冒泡选手', '小坐客': '冒泡选手',
  '熟客': '话匣子选手', '知音客': '话匣子选手', '靠窗常客': '话匣子选手', '常来客': '话匣子选手',
  '包间贵客': '键盘冒烟', '雅间上宾': '键盘冒烟', '雅间留座': '键盘冒烟',
  '镇店之宝': '聊天永动机', '镇店之光': '聊天永动机', '掌柜的贵客': '聊天永动机', '贵客': '聊天永动机',
  '老板娘的自己人': '聊到天亮的人', '酒馆家人': '聊到天亮的人', '后院自己人': '聊到天亮的人', '知音': '聊到天亮的人',
  '酒馆传说': '人形打字机', '酒馆传奇': '人形打字机', '酒馆活招牌': '人形打字机',
  '半个掌柜': '酒馆话事人',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS },
  });
}
function clampNum(v, max) {
  const n = Math.round(Number(v) || 0);
  return Math.max(0, Math.min(max, n));
}
function cleanName(v) {
  return String(v || '').trim().slice(0, 24);
}
function cleanId(v) {
  const id = String(v || '').trim();
  return /^[A-Za-z0-9_-]{8,64}$/.test(id) ? id : '';
}
function cleanAliases(v, currentName) {
  const out = [], seen = new Set();
  (Array.isArray(v) ? v : []).forEach(a => {
    const name = cleanName(a);
    const key = name.toLowerCase();
    if (!name || seen.has(key) || name === String(currentName || '').trim()) return;
    seen.add(key); out.push(name);
  });
  return out.slice(-8);
}
// 与客户端 hashStr 同一算法：指纹 = hashStr(playerId)
function fpOf(id) {
  if (!id) return '';
  const s = String(id);
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 ^= c; h1 = (h1 * 0x01000193) >>> 0;
    h2 = ((h2 * 33) ^ c) >>> 0;
  }
  return h1.toString(36) + '.' + h2.toString(36);
}
function cleanRow(r) {
  if (!r || typeof r !== 'object') return null;
  const name = cleanName(r.name);
  if (!name) return null;
  return {
    id: cleanId(r.id),
    name,
    today: clampNum(r.today, 1440),
    week: clampNum(r.week, 10080),
    total: clampNum(r.total, 10000000),
    month: clampNum(r.month, 44640),
    tier: (TIER_MAP[String(r.tier || '')] || String(r.tier || '')).slice(0, 20), // 不存最长陪伴对象，隐私彻底隐藏
    at: clampNum(r.at, 4102444800000),
  };
}
function publicRow(r) {
  return {
    name: r.name, fp: fpOf(r.id),
    today: r.today, week: r.week, total: r.total, month: r.month,
    tier: r.tier, at: r.at,
  };
}
function nameKey(name) { return String(name || '').trim().toLowerCase(); }
function nameMatches(name, names) {
  const key = nameKey(name);
  return names.some(n => nameKey(n) === key);
}
// 同一人判定：都有 id 按 id；否则按昵称大小写不敏感（老数据兼容）
function samePerson(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id) return a.id === b.id;
  return nameKey(a.name) === nameKey(b.name);
}
// 存量去重：同 id 或同名（大小写不敏感）的无 id 旧行只留一条，
// 这样大小写不同的重复行在下一次读写时就合并了。
function dedupeRows(rows, sortKey) {
  const byKey = new Map();
  rows.forEach(r => {
    const key = r.id ? 'id:' + r.id : 'name:' + nameKey(r.name);
    const old = byKey.get(key);
    if (!old || r[sortKey] > old[sortKey] ||
        (r[sortKey] === old[sortKey] && (r.total > old.total || r.at > old.at))) {
      byKey.set(key, r);
    }
  });
  return [...byKey.values()].sort((a, b) => b[sortKey] - a[sortKey] || b.total - a.total);
}
async function loadBoards(env) {
  const raw = await env.PK_KV.get('boards');
  let d = null;
  try { d = raw ? JSON.parse(raw) : null; } catch { d = null; }
  const todayRows = d && d.today && Array.isArray(d.today.rows)
    ? dedupeRows(d.today.rows.map(cleanRow).filter(Boolean), 'today') : [];
  const totalRows = d && Array.isArray(d.total)
    ? dedupeRows(d.total.map(cleanRow).filter(Boolean), 'total') : [];
  const monthRows = d && d.month && Array.isArray(d.month.rows)
    ? dedupeRows(d.month.rows.map(cleanRow).filter(Boolean), 'month') : [];
  const rawChamp = d && d.meta && d.meta.champion ? d.meta.champion : null;
  const champName = rawChamp ? cleanName(rawChamp.name) : '';
  const champDate = rawChamp && /^\d{4}-\d{2}-\d{2}$/.test(String(rawChamp.lastDate || ''))
    ? String(rawChamp.lastDate) : '';
  return {
    today: { date: d && d.today ? String(d.today.date || '') : '', rows: todayRows },
    total: totalRows,
    month: { month: d && d.month ? String(d.month.month || '') : '', rows: monthRows },
    meta: { champion: champName && champDate
      ? { id: cleanId(rawChamp.id), name: champName, streak: Math.max(1, clampNum(rawChamp.streak, 36500)), lastDate: champDate }
      : null },
  };
}
function dateAdd(date, days) {
  const t = Date.parse(date + 'T00:00:00Z');
  return isNaN(t) ? '' : new Date(t + days * 86400000).toISOString().slice(0, 10);
}
function todayLeader(rows) {
  return rows.slice().sort((a, b) => b.today - a.today || b.total - a.total)[0] || null;
}
// 冠军迁移：旧冠军没 id、名字对上上报者的当前名/曾用名，就把 id 补上、名字换新，蝉联不断；
// 已有 id 且就是上报者，显示名跟随最新昵称。
function migrateChampion(boards, row, aliases) {
  const champ = boards.meta && boards.meta.champion;
  if (!champ || !row.id) return;
  if (champ.id && champ.id === row.id) champ.name = row.name;
  else if (!champ.id && nameMatches(champ.name, [row.name, ...aliases])) {
    champ.id = row.id;
    champ.name = row.name;
  }
}
// 每日结算：跨天上报时先结算昨天（上一榜日）第一名。
// 同一人（按 id，旧数据按名）且结算日连续则 streak+1，换人/断档重置 1；同一天多次上报不重复结算。
function settleChampion(boards) {
  const prevDate = boards.today.date;
  const leader = todayLeader(boards.today.rows);
  if (!prevDate || !leader) return;
  const old = boards.meta && boards.meta.champion;
  if (old && old.lastDate === prevDate) return;
  const streak = old && samePerson(old, leader) && old.lastDate === dateAdd(prevDate, -1)
    ? old.streak + 1 : 1;
  boards.meta = { champion: { id: leader.id || '', name: leader.name, streak, lastDate: prevDate } };
}
// 当前今日榜冠军（含今天的暂定连冠天数）：昨天已结算冠军今天仍第一 = streak+1；
// 换人/断档 = 1。meta 只存已结算天数，暂定值不写回，避免同日重复上报叠加。
// 对外只给 name/streak/fp，不给原始 id。
function currentChampion(boards, date) {
  if (!boards.today || boards.today.date !== date) return null;
  const leader = todayLeader(boards.today.rows);
  if (!leader) return null;
  const old = boards.meta && boards.meta.champion;
  let streak = 1;
  if (old && samePerson(old, leader)) {
    if (old.lastDate === date) streak = old.streak;
    else if (old.lastDate === dateAdd(date, -1)) streak = old.streak + 1;
  }
  return { name: leader.name, streak, lastDate: date, fp: fpOf(leader.id) };
}
function upsert(rows, row, sortKey, aliases) {
  let next = row;
  if (!next.id) {
    // 老客户端没 id：榜上已有同名（大小写不敏感）的有 id 行就沿用那个 id 更新同一行，不另起一行
    const existing = rows.find(r => r.id && nameKey(r.name) === nameKey(next.name));
    if (existing) next = { ...next, id: existing.id };
  }
  const rest = rows.filter(r => {
    if (next.id && r.id) return r.id !== next.id; // 别人恰好同名也不误删
    if (next.id && !r.id) return !nameMatches(r.name, [next.name, ...(aliases || [])]); // 清旧名字/大小写的无 id 旧行
    return nameKey(r.name) !== nameKey(next.name); // 老客户端：按名大小写不敏感更新
  });
  rest.push(next);
  rest.sort((a, b) => b[sortKey] - a[sortKey] || b.total - a.total);
  return rest.slice(0, MAX_ROWS);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const minute = Math.floor(Date.now() / 60000);
    const hitKey = ip + ':' + minute;
    const count = (hits.get(hitKey) || 0) + 1;
    hits.set(hitKey, count);
    if (hits.size > 5000) hits.clear();
    if (count > 30) return json({ error: '太频繁了，歇一分钟' }, 429);

    if (!env.PK_KV) return json({ error: '还没绑定 KV（变量名 PK_KV）' }, 500);

    // 上报：POST /report {id,name,aliases,today,week,month,total,tier,date,monthKey}（1 读 + 1 写）
    if (request.method === 'POST' && url.pathname === '/report') {
      let body;
      try { body = await request.json(); } catch { return json({ error: '数据格式不对' }, 400); }
      const name = cleanName(body.name);
      const date = String(body.date || '');
      if (!name) return json({ error: '昵称不能为空' }, 400);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: '日期格式不对' }, 400);
      const monthKey = /^\d{4}-\d{2}$/.test(String(body.monthKey || '')) ? String(body.monthKey) : date.slice(0, 7);
      const aliases = cleanAliases(body.aliases, name);
      const row = cleanRow({
        id: body.id, name, today: body.today, week: body.week, month: body.month, total: body.total,
        tier: body.tier, at: Date.now(),
      });
      const boards = await loadBoards(env);
      migrateChampion(boards, row, aliases);
      if (boards.today.date !== date) {
        settleChampion(boards); // 先结算上一榜日冠军蝉联，再清零今日榜
        boards.today = { date, rows: [] };
      }
      if (boards.month.month !== monthKey) boards.month = { month: monthKey, rows: [] }; // 跨月清零
      boards.today.rows = upsert(boards.today.rows, row, 'today', aliases);
      boards.month.rows = upsert(boards.month.rows, row, 'month', aliases);
      boards.total = upsert(boards.total, row, 'total', aliases);
      await env.PK_KV.put('boards', JSON.stringify(boards));
      return json({ ok: true, champion: currentChampion(boards, date) });
    }

    // 退出 PK 删行：POST /remove {id,name,aliases}（1 读 + 有删才 1 写）
    // 按匿名 id 删日/月/综合三榜自己那行；无 id 旧行按当前名/曾用名清（与上报清旧行同规则，
    // 不误删别人恰好同名的有 id 行）。冠军是自己就清掉冠军记录。
    if (request.method === 'POST' && url.pathname === '/remove') {
      let body;
      try { body = await request.json(); } catch { return json({ error: '数据格式不对' }, 400); }
      const id = cleanId(body.id);
      if (!id) return json({ error: '缺少匿名记号，删不了' }, 400);
      const name = cleanName(body.name);
      const aliases = cleanAliases(body.aliases, name);
      const names = [name, ...aliases].filter(Boolean);
      const boards = await loadBoards(env);
      let removed = 0;
      const strip = rows => rows.filter(r => {
        const mine = r.id ? r.id === id : (names.length && nameMatches(r.name, names));
        if (mine) removed++;
        return !mine;
      });
      boards.today.rows = strip(boards.today.rows);
      boards.month.rows = strip(boards.month.rows);
      boards.total = strip(boards.total);
      const champ = boards.meta && boards.meta.champion;
      if (champ && (champ.id ? champ.id === id : (names.length && nameMatches(champ.name, names)))) {
        boards.meta = { champion: null };
        removed++;
      }
      if (removed) await env.PK_KV.put('boards', JSON.stringify(boards));
      return json({ ok: true, removed });
    }

    // 榜单：GET /board?range=today|month|total&date=YYYY-MM-DD（1 读）
    if (request.method === 'GET' && url.pathname === '/board') {
      const range = ['total', 'month'].includes(url.searchParams.get('range')) ? url.searchParams.get('range') : 'today';
      const date = url.searchParams.get('date') || new Date().toISOString().slice(0, 10);
      const boards = await loadBoards(env);
      const rows = range === 'total' ? boards.total
        : range === 'month' ? (boards.month.month === date.slice(0, 7) ? boards.month.rows : [])
        : (boards.today.date === date ? boards.today.rows : []);
      return json({ range, date, updatedAt: Date.now(), rows: rows.slice(0, 50).map(publicRow), champion: currentChampion(boards, date) });
    }

    // 浏览器打开根路径：简单 HTML 榜单页（面板被 CSP 拦截时也能看）
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/board.html')) {
      const boards = await loadBoards(env);
      const esc = v => String(v == null ? '' : v).replace(/[&<>"]/g, c =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      const fmt = m => m >= 60 ? Math.floor(m / 60) + ' 小时 ' + (m % 60) + ' 分' : m + ' 分钟';
      const champ = currentChampion(boards, boards.today.date);
      const leader = todayLeader(boards.today.rows);
      const isChampRow = r => champ && leader && samePerson(r, leader);
      const table = (title, rows, key, showChamp) => '<h2>' + title + '</h2>' + (rows.length
        ? '<table>' + rows.slice(0, 50).map((r, i) =>
            '<tr><td>' + (i + 1) + '</td><td>' +
            (showChamp && i === 0 && isChampRow(r)
              ? '<span class="crown" title="今日冠军">♛</span> ' : '') + esc(r.name) +
            (showChamp && i === 0 && isChampRow(r)
              ? ' <span class="streak">蝉联 ' + champ.streak + ' 天</span>' : '') +
            (r.tier ? ' <span class="tier">' + esc(r.tier) + '</span>' : '') +
            '</td><td class="dur">' + fmt(r[key] || 0) + '</td></tr>').join('') + '</table>'
        : '<p class="empty">榜上还没人</p>');
      const html = '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">' +
        '<meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<title>酒馆日报 · PK 排行榜</title><style>' +
        'body{font-family:"Noto Sans SC","PingFang SC",sans-serif;background:#f7f1e6;color:#2e241c;margin:0;padding:24px 16px}' +
        'main{max-width:520px;margin:0 auto}h1{font-size:24px}h2{font-size:17px;margin:24px 0 8px}' +
        'table{width:100%;border-collapse:collapse;background:#fff;border-radius:16px;overflow:hidden}' +
        'td{padding:12px;border-bottom:1px solid #eee3d2}td:first-child{width:36px;text-align:center;color:#b99256;font-weight:700}' +
        '.dur{text-align:right;font-weight:700;white-space:nowrap}.tier{background:#f3ede2;border-radius:999px;padding:2px 8px;font-size:12px}' +
        '.empty{color:#5f4f42}' +
        '.crown{color:#b99256;font-size:17px}.streak{background:#f7ead2;color:#8a6420;border-radius:999px;padding:2px 8px;font-size:12px;font-weight:700}' +
        '.rule{color:#5f4f42;font-size:12px;margin-top:14px}</style></head><body><main>' +
        '<h1>酒馆日报 · PK 排行榜</h1>' +
        table('日榜（' + esc(boards.today.date || '今天') + '）', boards.today.rows, 'today', true) +
        table('月榜（' + esc(boards.month.month || '本月') + '）', boards.month.rows, 'month', false) +
        table('综合榜', boards.total, 'total', false) +
        '<p class="rule">蝉联规则：每天结算今日榜第一名，同一个人连续夺冠天数 +1，改名不断蝉联；换人或断档重新从 1 天算。改名不丢排名。</p>' +
        '</main></body></html>';
      return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...CORS } });
    }

    return json({ error: '没这个接口，用 POST /report、POST /remove 或 GET /board' }, 404);
  },
};
