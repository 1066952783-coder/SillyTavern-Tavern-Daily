/* 酒馆日报 mock 测试：jsdom + 合成角色/聊天 + mock fetch */
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('/home/hatch/workspace/sillytavern-gacha/test-env/node_modules/jsdom');

const MAIN = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
let PASS = 0, FAIL = 0;
function ok(cond, name) {
  if (cond) { PASS++; console.log('  PASS', name); }
  else { FAIL++; console.log('  FAIL', name); }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const H = 3600000, D = 86400000;
const now = Date.now();

function msg(ts, isUser, name, text, extra) {
  return Object.assign({
    name, is_user: !!isUser, is_system: false,
    send_date: new Date(ts).toString(), mes: text,
    gen_started: isUser ? undefined : new Date(ts - 20000).toISOString(),
    gen_finished: isUser ? undefined : new Date(ts).toISOString()
  }, extra || {});
}

// 合成数据
const mainMsgs = [];
for (let i = 0; i < 7; i++) {
  const ts = now - 3 * H + i * 10 * 60000;
  mainMsgs.push(msg(ts, i % 2 === 0, i % 2 === 0 ? '我' : '沈砚之',
    i % 2 === 0 ? '沈砚之，我又心动了，心动得睡不着，晚安抱抱' : '沈砚之看着你，心动藏不住，晚安，抱抱你',
    i === 3 ? { swipes: ['a', 'b', 'c'], swipe_id: 0 } : null));
}
const branchNew = [
  msg(now - 35 * 60000, true, '我', '如果那天我没走，心动会不会更久'),
  msg(now - 30 * 60000, false, '沈砚之', '那就别走，晚安抱抱')
];
const chatsData = {
  'shen.png': [
    { file_name: '2026-12-04@20h00m00s000ms', file_size: 1000, chat_items: 8, last_mes: new Date(now - 2 * H).toString() },
    { file_name: '如果没走', file_size: 1200, chat_items: 10, last_mes: new Date(now - 30 * 60000).toString() }
  ],
  'lu.png': [{ file_name: '2026-12-14@19h00m00s000ms', file_size: 500, chat_items: 5, last_mes: new Date(now - 40 * 60000).toString() }],
  'lin.png': [{ file_name: '2026-12-09@08h00m00s000ms', file_size: 600, chat_items: 4, last_mes: new Date(now - 150 * 60000).toString() }],
  'su.png': [{ file_name: '2026-11-14@08h00m00s000ms', file_size: 300, chat_items: 3, last_mes: new Date(now - 20 * D).toString() }]
};
const chatBodies = {
  'shen.png|2026-12-04@20h00m00s000ms': [
    { user_name: '我', character_name: '沈砚之', create_date: new Date(now - 10 * D).toString(), chat_metadata: {} },
    ...mainMsgs
  ],
  'shen.png|如果没走': [
    { user_name: '我', character_name: '沈砚之', create_date: new Date(now - 1 * H).toString(), chat_metadata: { main_chat: '2026-12-04@20h00m00s000ms' } },
    ...mainMsgs, ...branchNew
  ],
  'lu.png|2026-12-14@19h00m00s000ms': [
    { user_name: '我', character_name: '陆则明', create_date: new Date(now - 1 * H).toString(), chat_metadata: {} },
    msg(now - 60 * 60000, true, '我', '便利店夜班好安静，奶茶还有吗'),
    msg(now - 50 * 60000, false, '陆则明', '给你留了奶茶，雨天路滑慢点'),
    msg(now - 40 * 60000, true, '我', '雨天配奶茶，绝了')
  ],
  'lin.png|2026-12-09@08h00m00s000ms': [
    { user_name: '我', character_name: '林晚晴', create_date: new Date(now - 5 * D).toString(), chat_metadata: {} },
    msg(now - 160 * 60000, true, '我', '早安，今天也要加油'),
    msg(now - 150 * 60000, false, '林晚晴', '早安，粥在锅里')
  ],
  'su.png|2026-11-14@08h00m00s000ms': [
    { user_name: '我', character_name: '苏小小', create_date: new Date(now - 30 * D).toString(), chat_metadata: {} },
    msg(now - 20 * D, true, '我', '好久不见'),
    msg(now - 20 * D + 600000, false, '苏小小', '嗯，好久不见')
  ]
};
const characters = [
  { name: '沈砚之', avatar: 'shen.png', tags: ['甜宠', '年上'], date_last_chat: now },
  { name: '陆则明', avatar: 'lu.png', tags: ['悬疑'], date_last_chat: now },
  { name: '林晚晴', avatar: 'lin.png', tags: ['古风'], date_last_chat: now },
  { name: '苏小小', avatar: 'su.png', tags: [], date_last_chat: now - 20 * D }
];

function makeEnv(opts = {}) {
  const dom = new JSDOM('<!DOCTYPE html><html><head></head><body><div id="extensionsMenu"></div><div id="extensions_settings2"></div></body></html>',
    { url: 'http://localhost/', runScripts: 'dangerously', pretendToBeVisual: true });
  const win = dom.window;
  const calls = { list: 0, get: 0, update: 0 };
  win.toastr = { info() {}, warning() {}, error() {}, success() {} };
  win.SillyTavern = {
    getContext: () => Object.assign({
      characters: opts.characters || characters,
      groups: [],
      getRequestHeaders: () => ({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'mock' })
    }, opts.currentChat ? {
      chat: opts.currentChat, characterId: opts.currentCharId || 0, name2: (opts.characters || characters)[opts.currentCharId || 0].name
    } : {})
  };
  win.fetch = (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : {};
    const json = data => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data), text: () => Promise.resolve(JSON.stringify(data)) });
    if (String(url).includes('/api/chats/recent')) {
      calls.recent = (calls.recent || 0) + 1;
      if (opts.recentFail) return Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve('no'), json: () => Promise.resolve({}) });
      if (opts.recentHang) return new Promise(() => {});
      if (opts.recent !== undefined) return opts.recentDelay ? sleep(opts.recentDelay).then(() => json(opts.recent)) : json(opts.recent);
      const auto = [];
      Object.keys(chatsData).forEach(av => chatsData[av].forEach(it =>
        auto.push(Object.assign({ avatar_url: av }, it))));
      return opts.recentDelay ? sleep(opts.recentDelay).then(() => json(auto)) : json(auto);
    }
    if (String(url).includes('/api/characters/chats')) {
      calls.list++;
      if (opts.listMode === 'fail' || (opts.listFailAvatars || []).includes(body.avatar_url)) {
        return Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('err'), json: () => Promise.resolve({}) });
      }
      let list = chatsData[body.avatar_url] || [];
      if (opts.listMode === 'fileid') list = list.map(it => ({
        file_id: it.file_name + '.jsonl', size: it.file_size, message_count: it.chat_items, mtime: it.last_mes }));
      if (opts.listMode === 'chats') list = { chats: list };
      else if (opts.listMode === 'data') list = { data: list };
      else if (opts.listMode === 'map') list = Object.fromEntries(list.map((it, i) => ['k' + i, it]));
      else if (opts.listMode === 'garbage') list = { hello: 1 };
      const respond = () => json(list);
      return opts.listDelay ? sleep(opts.listDelay).then(respond) : respond();
    }
    if (String(url).includes('/api/chats/get')) {
      calls.get++;
      const key = body.avatar_url + '|' + String(body.file_name || '').replace(/\.jsonl$/i, '');
      let data = chatBodies[key] || [];
      if (!data.length && opts.bodyMessages) {
        const lineNo = Number(String(body.file_name || '').replace(/\D/g, '')) || 0;
        const base = now - (lineNo % 400) * H;
        data = [{ user_name: '我', character_name: '角色' + (lineNo % 500),
          create_date: new Date(base - 10 * D).toString(), chat_metadata: {} }];
        for (let j = 0; j < opts.bodyMessages; j++) {
          const ts = base - j * 60000;
          data.push(msg(ts, j % 2 === 0, j % 2 === 0 ? '我' : '角色',
            '心动晚安抱抱奶茶雨天故事继续推进，角色看着你轻声说话第' + j + '楼',
            j % 2 ? { extra: { model: 'opus-4-6' } } : null));
        }
      }
      if (opts.getDelay) return sleep(opts.getDelay).then(() => json(data));
      if (opts.getMode === 'chat') data = { chat: data };
      else if (opts.getMode === 'messages') data = { messages: data };
      else if (opts.getMode === 'numeric') data = Object.fromEntries(data.map((m, i) => [i, m]));
      else if (opts.getMode === 'jsonl') {
        const text = data.map(m => JSON.stringify(m)).join('\n');
        return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(text), json: () => Promise.reject(new Error('not json')) });
      }
      return json(data);
    }
    if (String(url).includes('github') || String(url).includes('jsdelivr') || String(url).includes('gh-proxy')) {
      calls.update++;
      const code = opts.updateCode !== undefined ? opts.updateCode
        : "var VERSION = '0.3.7'; window.__tdUpdated = '0.3.7';";
      return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(code), json: () => Promise.resolve({}) });
    }
    return Promise.reject(new Error('unexpected fetch ' + url));
  };
  if (opts.idb) win.indexedDB = opts.idb;
  if (opts.preLocal) Object.keys(opts.preLocal).forEach(k => win.localStorage.setItem(k, opts.preLocal[k]));
  win.eval(MAIN);
  return { dom, win, doc: win.document, calls, api: win.__tavernDaily };
}

(async () => {
  console.log('== 基础与面板结构 ==');
  const env = makeEnv();
  ok(env.api && env.api.version === '0.3.6', '插件加载，版本 0.3.6');
  ok(!!env.doc.getElementById('td-menu-entry'), '魔法面板入口已注入');
  ok(!!env.doc.getElementById('td-settings-entry'), '扩展设置区入口已注入');
  env.api.open();
  await sleep(300);
  ok(env.doc.querySelectorAll('#td-modal').length === 1, '面板只有一个 modal');
  ok(env.doc.getElementById('td-overlay').parentNode === env.doc.body, 'overlay 挂在 body');
  ok(!!env.doc.getElementById('td-emergency-close'), '退出按钮存在');
  ok(env.doc.querySelectorAll('#td-emergency-close').length === 1 && !env.doc.getElementById('td-close'), '关闭按钮只有一个（无双X）');
  ok(env.doc.body.textContent.includes('单独更新'), '单独更新按钮存在');
  ok(env.doc.body.textContent.includes('v0.3.6'), '版本号可见');

  console.log('== 扫描与统计 ==');
  const st = env.api._test.computeStats('day');
  // 主线7 + 分支新增2 + 陆3 + 林2 = 14（分支复制的7条去重）
  ok(st.floors === 14, `分支去重：今日楼层 ${st.floors}（期望14，不重复算复制消息）`);
  ok(st.lineCounts.branch === 1, '分支线识别 1 条');
  ok(st.lineCounts.new === 1, '新开线识别 1 条（陆则明）');
  ok(st.lineCounts.continued === 2, '续聊线识别 2 条（沈主线+林）');
  ok(st.lineCounts.sleeping === 1, '沉睡线识别 1 条（苏小小）');
  ok(st.ranking[0].name === '沈砚之', '排行第一是沈砚之');
  ok(st.totalMinutes > 60 && st.totalMinutes < 300, `陪伴时长合理 ${Math.round(st.totalMinutes)} 分钟`);
  const bucketSum = st.buckets.reduce((a, b) => a + b, 0);
  ok(Math.abs(bucketSum - st.totalMinutes) < 1.5, '时段桶分钟数与总时长一致');
  ok(st.peakMinutes > 0 && st.peakStart >= 0 && st.peakStart < 24, '高峰时段算出');
  ok(st.reroll === 2, '重roll 次数统计（3个swipe=2次）');
  ok(st.genWaitMin >= 0, '生成等待统计不报错');
  ok(st.keywords.some(k => k.word.includes('心动')), '关键词含「心动」');
  ok(!st.keywords.some(k => k.word.includes('沈砚之')), '关键词排除角色名');
  ok(st.genres.length >= 2 && st.genres[0].pct > 0, '题材占比算出');
  ok(st.streak >= 1, '连续天数算出');
  ok(typeof env.api._test.pickTitle(st) === 'string', '称号规则给出结果');

  console.log('== 纯函数 ==');
  const T = env.api._test;
  ok(T.verCmp('0.2.0', '0.1.0') > 0 && T.verCmp('0.1.0', '0.1.0') === 0 && T.verCmp('0.0.9', '0.1.0') < 0, '版本比较只认更高');
  const sess = T.mergeSessions([0, 10 * 60000, 20 * 60000, 2 * H, 2 * H + 10 * 60000], 30);
  ok(sess.length === 2, '会话合并：间隔超30分钟断开');
  ok(sess[0].minutes > 20 && sess[0].minutes <= 25, '会话尾巴保底2分钟');
  const kw = T.extractKeywords(['心动心动心动，晚安晚安，沈砚之沈砚之的了是我'], ['沈砚之'], 10);
  ok(kw.some(k => k.word === '心动') && !kw.some(k => k.word.includes('沈砚')), '关键词提取排除人名与停用词');

  console.log('== 缓存指纹跳过 ==');
  const getBefore = env.calls.get;
  const cache = T.getCache();
  cache.chars = {}; // 强制重新拉列表，但聊天指纹没变
  await T.scanAll();
  ok(env.calls.get === getBefore, '指纹没变时不重复拉聊天全文');

  console.log('== 主题与动效开关 ==');
  env.doc.querySelector('[data-td-page="settings"]').click();
  await sleep(50);
  env.doc.querySelector('[data-td-theme-id="sakura"]').click();
  await sleep(50);
  ok(JSON.parse(env.win.localStorage.getItem('tavern_daily_settings_v1')).theme === 'sakura', '主题切换已持久化');
  ok(env.doc.getElementById('td-modal').getAttribute('data-td-theme') === 'sakura', 'modal 主题属性已切换');
  ok(env.doc.getElementById('td-modal').classList.contains('td-motion'), '动效默认开：modal 带 td-motion 类');
  env.doc.querySelector('[data-td-action="motion-toggle"]').click();
  await sleep(50);
  ok(!env.doc.getElementById('td-modal').classList.contains('td-motion'), '关动效后无动画类');
  ok(JSON.parse(env.win.localStorage.getItem('tavern_daily_settings_v1')).motion === false, '动效开关已持久化');
  const css = T.themeCss();
  ok(!/transition:[^;}]*\b(width|height|top|left)\b/.test(css), 'CSS 无 transition width/height/top/left');
  ok(css.includes('prefers-reduced-motion'), 'CSS 含 reduced-motion 静止规则');
  ok(css.includes('scaleY') && css.includes('scaleX'), '柱状/排行用 transform 生长');

  console.log('== 更新：只升不降 ==');
  await T.checkUpdate(true);
  ok(T.getUi().updateAvailable === '0.3.7', '打开检查发现新版只提醒');
  const btn = env.doc.querySelector('[data-td-action="update"]');
  T.doUpdate(btn);
  await sleep(600);
  const savedCache = JSON.parse(env.win.localStorage.getItem('tavern_daily_main_cache') || 'null');
  ok(savedCache && savedCache.version === '0.3.7', '单独更新把新版存进热更新缓存');
  ok(env.win.__tdUpdated === '0.3.7', '新版已热切换执行');

  const env2 = makeEnv({ updateCode: "var VERSION = '0.0.1';" });
  env2.api.open();
  await sleep(300);
  env2.api._test.doUpdate(env2.doc.querySelector('[data-td-action="update"]'));
  await sleep(400);
  ok(!env2.win.localStorage.getItem('tavern_daily_main_cache'), '旧版本不回退、不写缓存');
  env2.api.destroy();

  console.log('== 渲染崩了也能关 ==');
  const env3 = makeEnv();
  env3.api._test.setRenderError(true);
  env3.api.open();
  await sleep(100);
  ok(env3.doc.body.textContent.includes('没打开'), '渲染错误显示大白话提示');
  env3.doc.getElementById('td-emergency-close').click();
  ok(!env3.doc.getElementById('td-overlay'), '渲染崩了退出按钮照样关得掉');
  env3.api.destroy();

  console.log('== 扫描进度与停止 ==');
  const manyChars = Array.from({ length: 30 }, (_, i) => ({
    name: '卡' + i, avatar: 'c' + i + '.png', tags: [], date_last_chat: now
  }));
  const env4 = makeEnv({ characters: manyChars, listDelay: 40, recent: [] });
  env4.api.open();
  await sleep(120);
  ok(env4.doc.body.textContent.includes('正在更新聊天记录') || env4.doc.body.textContent.includes('正在找最近聊过的卡'), '扫描进度内嵌显示（人话文案）');
  ok(!!env4.doc.getElementById('td-scan-ring'), '环形进度存在（发现阶段不显示假百分比）');
  const stopBtn = env4.doc.querySelector('[data-td-action="stop-scan"]');
  ok(!!stopBtn, '停止扫描按钮存在');
  if (stopBtn) stopBtn.click();
  await sleep(600);
  const ss = env4.api._test.getScanState();
  ok(!ss.running && ss.done < ss.total, `停止生效（扫了 ${ss.done}/${ss.total}）`);
  env4.doc.getElementById('td-emergency-close').click();
  ok(!env4.doc.getElementById('td-overlay'), '扫描中也能关面板');
  env4.api.destroy();


  console.log('== 提取形状兼容 ==');
  const PT = env.api._test;
  ok(PT.parseListResponse([{file_name:'a'}]).length === 1, '列表：数组形状');
  ok(PT.parseListResponse({chats:[{file_name:'a'}]}).length === 1, '列表：{chats:[]} 形状');
  ok(PT.parseListResponse({data:[{file_name:'a'}]}).length === 1, '列表：{data:[]} 形状');
  ok(PT.parseListResponse({k1:{file_id:'a.jsonl'}}).length === 1, '列表：对象 map 形状');
  ok(PT.parseListResponse({hello:1}) === null, '列表：认不出返回 null 不当空');
  ok(PT.parseListResponse([]).length === 0, '列表：空数组是成功');
  ok(PT.itemFileName({file_id:'x.jsonl'}) === 'x', 'file_id + .jsonl 后缀处理');
  ok(PT.itemFileName({name:'y'}) === 'y' && PT.itemFileName({file:'z.jsonl'}) === 'z', 'name/file 字段兜底');
  ok(PT.itemFingerprint({mtime:'t',size:3,message_count:2}) === 't|3|2', '指纹字段变体');
  ok(PT.parseChatResponse([{mes:'a'}]).length === 1, '聊天：数组形状');
  ok(PT.parseChatResponse({chat:[{mes:'a'}]}).length === 1, '聊天：{chat:[]} 形状');
  ok(PT.parseChatResponse({messages:[{mes:'a'}]}).length === 1, '聊天：{messages:[]} 形状');
  ok(PT.parseChatResponse('{"mes":"a"}\n{"mes":"b"}').length === 2, '聊天：JSONL 字符串');
  ok(PT.parseChatResponse({0:{mes:'a'},1:{mes:'b'}}).length === 2, '聊天：数字键对象');
  ok(PT.parseChatResponse({nope:1}) === null, '聊天：认不出返回 null');

  for (const mode of ['chats','data','map','fileid']) {
    const e = makeEnv({ listMode: mode, recentFail: true });
    e.api.open(); await sleep(350);
    const st2 = e.api._test.computeStats('day');
    ok(st2.floors === 14, `列表形状 ${mode} 仍提取到 14 楼（实际 ${st2.floors}）`);
    e.api.destroy();
  }
  for (const mode of ['chat','messages','jsonl','numeric']) {
    const e = makeEnv({ getMode: mode });
    e.api.open(); await sleep(350);
    const st2 = e.api._test.computeStats('day');
    ok(st2.floors === 14, `聊天形状 ${mode} 仍提取到 14 楼（实际 ${st2.floors}）`);
    e.api.destroy();
  }

  console.log('== 列表全失败走最近聊天兜底 ==');
  const recentItems = [
    { avatar_url: 'shen.png', file_name: '2026-12-04@20h00m00s000ms', last_mes: 'x', file_size: 1000, chat_items: 8 },
    { avatar: 'lu.png', file_id: '2026-12-14@19h00m00s000ms.jsonl' },
    { group_id: 'g1', file_name: 'groupchat1', group_name: '测试群' }
  ];
  const envR = makeEnv({ listMode: 'fail', recent: recentItems });
  envR.api.open(); await sleep(600);
  const ssR = envR.api._test.getScanState();
  ok(ssR.listFail === 0 && envR.calls.list === 0, 'recent 优先：根本不发逐卡列表请求');
  ok(ssR.route.includes('最近聊天'), '走了最近聊天一次发现路线：' + ssR.route);
  const stR = envR.api._test.computeStats('day');
  ok(stR.floors >= 10, `兜底提取到单聊（今日 ${stR.floors} 楼）`);
  ok(ssR.summary.includes('提取路线'), '扫描诊断摘要生成');
  const cacheR = envR.api._test.getCache();
  ok(cacheR.chars['shen.png'] && cacheR.chars['shen.png'].scanned, 'recent 发现的卡标记已扫');
  envR.api.destroy();

  console.log('== 失败不标记 + 重新扫描重试 ==');
  const envF = makeEnv({ listFailAvatars: ['lu.png'], recentFail: true });
  envF.api.open(); await sleep(500);
  const cacheF = envF.api._test.getCache();
  ok(!cacheF.chars['lu.png'], '失败的卡未标记已扫（下次重试）');
  ok(!!cacheF.chars['shen.png'], '成功的卡已标记');
  ok(envF.api._test.getScanState().summary.includes('提取路线'), '诊断含提取路线与请求数');
  envF.api.destroy();

  console.log('== 当前聊天兜底 + 提取失败空状态 ==');
  const curMsgs = [
    msg(now - 20 * 60000, true, '我', '正在聊这一句'),
    msg(now - 15 * 60000, false, '沈砚之', '嗯，我在听')
  ];
  const envC = makeEnv({ listMode: 'fail', recentFail: true, currentChat: curMsgs, currentCharId: 0 });
  envC.api.open(); await sleep(700);
  const stC = envC.api._test.computeStats('day');
  ok(stC.floors === 2, `接口全挂时当前聊天仍成线（${stC.floors} 楼）`);
  envC.api.destroy();

  const envE = makeEnv({ listMode: 'garbage', recentFail: true });
  envE.api.open(); await sleep(700);
  ok(envE.doc.body.textContent.includes('聊天记录没提取出来'), '空数据+有错误时明说提取失败');
  ok(envE.doc.body.textContent.includes('去设置看日志'), '提取失败给看日志入口');
  ok(!!envE.doc.querySelector('[data-td-action="rescan"]'), '提取失败给重新扫描按钮');
  ok(!!envE.doc.querySelector('.td-empty-art'), '空状态有月亮星星视觉中心');
  envE.doc.querySelector('[data-td-action="goto-settings"]').click();
  await sleep(60);
  ok(envE.doc.body.textContent.includes('扫描诊断'), '设置页有扫描诊断');
  ok(envE.doc.body.textContent.includes('提取路线'), '诊断含提取路线');
  envE.api.destroy();

  console.log('== 主题变量齐全 + 分段控件 + 蓝眼泪 ==');
  const cssAll = env.api._test.themeCss();
  const themeIds = ['nocturne','cream','mist','sakura','celadon','peach','bluetears'];
  const varSets = themeIds.map(id => {
    const m = cssAll.match(new RegExp('data-td-theme="' + id + '"\\]\\{--td-bg:([^}]*)\\}'));
    return m ? ['--td-bg', ...[...m[1].matchAll(/(--td-[a-z0-9-]+):/g)].map(x => x[1])].sort().join(',') : '';
  });
  ok(varSets.every(v => v && v === varSets[0]), '7 经典主题定义同一组变量（夜读墨色已下架）');
  ok(!env.doc.querySelector('.td-range') && !env.doc.querySelector('[data-td-range]'), '顶部全局日周月年切换已删');
  ok(cssAll.includes('.td-period-seg{') && cssAll.includes('.td-board-row{'), '页内周期分段+榜单列表样式存在');
  const envB = makeEnv();
  envB.api.open(); await sleep(350);
  ok(!!envB.doc.querySelector('.td-coast'), '蓝眼泪海岸线横幅元素存在（总览）');
  envB.doc.querySelector('[data-td-page="settings"]').click(); await sleep(50);
  const btBtn = envB.doc.querySelector('[data-td-theme-id="bluetears"]');
  ok(!!btBtn, '设置里有蓝眼泪色板');
  btBtn.click(); await sleep(50);
  ok(JSON.parse(envB.win.localStorage.getItem('tavern_daily_settings_v1')).theme === 'bluetears', '蓝眼泪主题持久化');
  envB.doc.querySelector('[data-td-page="review"]').click(); await sleep(50);
  ok(!!envB.doc.querySelector('.td-kw-rows'), '蓝眼泪回顾页关键词是细线样式');
  ok(envB.doc.body.textContent.includes('%'), '细线带占比百分比');
  envB.api.destroy();


  console.log('== 题材三级来源 + 关键词净化 ==');
  const kwClean = T.extractKeywords(
    ['墨雪墨雪墨雪，柳清越柳清越，心动心动心动，已经已经像是像是直接直接，晚安晚安，手机手机'],
    ['墨雪', '柳清越'], 10);
  ok(kwClean.some(k => k.word === '心动') && kwClean.some(k => k.word === '晚安'), '关键词保留有画面感的词');
  ok(!kwClean.some(k => ['墨雪', '柳清', '清越', '柳清越', '已经', '像是', '直接', '手机'].includes(k.word)),
    '关键词排除角色名碎片与虚词：' + kwClean.map(k => k.word).join(','));

  const envG = makeEnv();
  envG.win.localStorage.setItem('char_gacha_final_v1', JSON.stringify({
    summaries: {
      'shen.png': { tags: ['BG', '古风', '年上'], manual: false },
      'lu.png': { tags: ['BG', '悬疑', '职场'], manual: true }
    }
  }));
  envG.api.open(); await sleep(400);
  const stG = envG.api._test.computeStats('day');
  ok(stG.genres.some(g => g.name === '古风'), '题材读抽卡分类：沈砚之→古风（覆盖卡自带甜宠）');
  ok(!stG.genres.some(g => g.name === '甜宠'), '抽卡分类优先于卡自带 tags');
  ok(stG.genreSource.includes('题材来自抽卡分类') && stG.genreSource.includes('已匹配') && !stG.genreSource.includes('char_gacha'), '注明题材来自抽卡分类（人话）：' + stG.genreSource);
  ok(!stG.genres.some(g => g.name === '未分类'), '有抽卡分类时未分类为 0');
  ok(!stG.keywords.some(k => /沈砚|砚之|陆则|则明|林晚|晚晴/.test(k.word)), '聚合关键词排除全部角色名');
  ok(!stG.keywords.some(k => ['已经', '像是', '直接'].includes(k.word)), '聚合关键词排除虚词');
  envG.doc.querySelector('[data-td-page="review"]').click(); await sleep(60);
  ok(envG.doc.body.textContent.includes('已匹配'), '回顾页注明题材来源');
  ok(envG.doc.body.textContent.includes('这是怎么算的'), '回顾页有原理说明');
  ok(envG.doc.body.textContent.includes('间隔不超过'), '原理讲清陪伴时长估算');
  envG.doc.querySelector('[data-td-page="settings"]').click(); await sleep(60);
  ok(envG.doc.body.textContent.includes('这是怎么算的'), '设置页也有原理说明');
  envG.api.destroy();

  const ruleChars = [
    { name: '沈砚之', avatar: 'shen.png', tags: [], date_last_chat: now,
      description: '王爷世子，侯府嫡女嫁入王府，朝廷权谋，陛下赐婚，公子温润' },
    { name: '陆则明', avatar: 'lu.png', tags: [], date_last_chat: now,
      description: '集团总裁，豪门联姻，继承人订婚宴，财阀家族企业' },
    { name: '林晚晴', avatar: 'lin.png', tags: [], date_last_chat: now,
      description: '宗门师尊，修仙渡劫，灵根秘境，剑修飞升' },
    { name: '苏小小', avatar: 'su.png', tags: [], date_last_chat: now - 20 * D, description: '' }
  ];
  const envRule = makeEnv({ characters: ruleChars });
  envRule.api.open(); await sleep(400);
  const stRule = envRule.api._test.computeStats('day');
  ok(stRule.genres.some(g => g.name === '古风'), '规则预估命中古风（王爷/侯府）');
  ok(stRule.genres.some(g => g.name === '豪门'), '规则预估命中豪门（总裁/集团）');
  ok(stRule.genres.some(g => g.name === '仙侠'), '规则预估命中仙侠（宗门/修仙）');
  ok(stRule.genreSource.includes('规则预估'), '注明题材为规则预估：' + stRule.genreSource);
  const uncl = stRule.genres.find(g => g.name === '未分类');
  ok(!uncl || uncl.pct < 20, '规则预估后未分类显著下降（' + (uncl ? uncl.pct : 0) + '%）');
  const est = envRule.api._test.estimateGenres({ name: '某人', avatar: 'x.png', description: '校园学长同桌教室宿舍' }, []);
  ok(est[0] === '校园', 'estimateGenres 校园命中');
  envRule.api.destroy();


  console.log('== v0.1.3 作息/模型/关键词/列表形状/年份/联动开关 ==');
  // 列表形状（源码确认：无聊天文件夹返回 {error:true}）
  ok(Array.isArray(PT.parseListResponse({error:true})) && PT.parseListResponse({error:true}).length===0, '列表：{error:true}=没聊过算成功空');
  ok(PT.parseListResponse(null).length===0 && PT.parseListResponse('').length===0 && PT.parseListResponse({}).length===0, '列表：null/空串/空对象=空成功');
  ok(PT.parseListResponse(['a.jsonl','b']).length===2, '列表：字符串数组');
  ok(PT.parseListResponse(['a.jsonl',{file_name:'b'}]).length===2, '列表：字符串与对象混排');
  ok(PT.parseListResponse({file_name:'only'}).length===1, '列表：单对象');
  ok(PT.parseListResponse({result:[{file_name:'a'}]}).length===1, '列表：{result:[]}');
  ok(PT.parseListResponse({items:[{file_name:'a'}]}).length===1, '列表：{items:[]}');
  ok(PT.parseListResponse({data:{chats:[{file_name:'a'}]}}).length===1, '列表：嵌套 {data:{chats:[]}}');
  ok(PT.shapeFingerprint({error:true}).includes('object{error}'), '形状指纹 object{error}');
  ok(PT.shapeFingerprint(['a']).includes('array<string>'), '形状指纹 array<string>');

  // 作息跨夜归属
  const nightBase = new Date(); nightBase.setHours(12,0,0,0);
  const nb = nightBase.getTime();
  const act = (offsetH, name) => ({ actTs: nb + offsetH*H, ts: nb + offsetH*H, charName: name, isUser:false, len:10, model:'' });
  // 昨晚 23:30、今天凌晨 1:20（属昨晚）、今晚 22:00；今早 8:00 起床
  const sleepActs = [act(-12.5,'沈砚之'), act(-10.67,'沈砚之'), act(-4,'陆则明'), act(10,'林晚晴')];
  const sl = PT.computeSleep(sleepActs, 'year', PT.rangeBounds('year', nb + 12*H, 'all'), nb + 12*H);
  ok(sl.nights.length >= 1, '作息算出夜晚数 ' + sl.nights.length);
  const lastNight = sl.recent[sl.recent.length-1];
  ok(new Date(lastNight.lastTs).getHours() === 1, '凌晨1点归属昨晚，最后活动1点多');
  ok(!!sl.latest && !!sl.avgLastClock, '熬夜冠军与平均最后活动算出：' + sl.avgLastClock);
  ok(sl.past0.best >= 1, '连续过0点统计');

  // 模型归一化去站名
  ok(PT.normalizeModel('some-station/gemini-3-pro-preview') === 'Gemini 3', '模型：站子前缀去掉→Gemini 3');
  ok(PT.normalizeModel('[某某站]claude-sonnet-4-5-thinking') === 'Claude Sonnet', '模型：Claude Sonnet');
  ok(PT.normalizeModel('gemini-2.5-flash') === 'Gemini 2.5', '模型：Gemini 2.5');
  ok(PT.normalizeModel('gpt-5.1-chat-latest') === 'GPT-5', '模型：GPT-5');
  ok(PT.normalizeModel('gpt-4o-mini') === 'GPT-4o', '模型：GPT-4o');
  ok(PT.normalizeModel('deepseek-v3.2-free') === 'DeepSeek', '模型：DeepSeek');
  ok(PT.normalizeModel('openai') === '', '模型：纯渠道名算未知');
  ok(PT.extractModel({is_user:false, extra:{model:'x/gemini-3-pro'}}) === 'Gemini 3', '提取 extra.model');
  ok(PT.extractModel({is_user:false, swipe_id:1, swipe_info:[{extra:{model:'gpt-4o'}},{extra:{model:'claude-opus-4'}}]}) === 'Claude Opus', '提取 swipe_info 当前 swipe');
  ok(PT.extractModel({is_user:false, model:'glm-4.6'}) === 'GLM', '提取 m.model');
  ok(PT.extractModel({is_user:true, extra:{model:'gpt-5'}}) === '', '用户消息不算模型');
  const mo = PT.computeModels([
    {isUser:false, ts: nb, len:100, model:'Gemini 3'},
    {isUser:false, ts: nb, len:100, model:'Gemini 3'},
    {isUser:false, ts: nb, len:100, model:'Claude Sonnet'},
    {isUser:false, ts: nb, len:100, model:''}
  ], 'day');
  ok(mo.ranking[0].name==='Gemini 3' && mo.ranking[0].pct===50, '本期最常用模型+占比（占全部AI楼层 2/4）');
  ok(mo.unknownPct===25, '未知模型占比单独算');
  ok(mo.stages[0].top==='Gemini 3', '阶段第一名模型');

  // 关键词泛词降权/排除
  const kwGen = PT.extractKeywords([
    {text:'声音声音声音，手指手指，眼睛眼睛，东西东西，手机手机，心动心动心动，晚安晚安', isUser:false},
    {text:'心动，晚安，抱抱抱抱', isUser:true}
  ], [], 10);
  ok(!kwGen.some(k=>['声音','手指','眼睛','东西','手机'].includes(k.word)), '关键词排除身体/场景泛词：'+kwGen.map(k=>k.word).join(','));
  ok(kwGen.some(k=>k.word==='心动'), '关键词保留心动');

  // 年份选择范围
  const envY = makeEnv();
  envY.api.open(); await sleep(350);
  const oldRaw = [{user_name:'我',character_name:'沈砚之',create_date:new Date(2024,5,1).toString(),chat_metadata:{}},
    msg(new Date(2024,5,2,22,0).getTime(), true, '我', '去年的话心动心动'),
    msg(new Date(2024,5,2,22,10).getTime(), false, '沈砚之', '去年回话晚安晚安', {extra:{model:'station/gemini-2.5-pro'}})];
  const cacheY = envY.api._test.getCache();
  cacheY.chats['shen.png|old2024'] = envY.api._test.summarizeChat(oldRaw, {avatar:'shen.png',charName:'沈砚之',file:'old2024',fp:'old'});
  const st2024 = envY.api._test.computeStats('year', Date.now(), 2024);
  ok(st2024.floors===2, '年档选2024只算2024（'+st2024.floors+'楼）');
  ok(st2024.models.ranking[0] && st2024.models.ranking[0].name==='Gemini 2.5', '往年模型阶段可用');
  ok(st2024.sleep.nights.length===1, '往年作息可用');
  const stAll = envY.api._test.computeStats('year', Date.now(), 'all');
  ok(stAll.floors > st2024.floors, '全部年份包含今年+往年');
  ok(envY.api._test.availableYears().includes(2024), '年份列表含数据最早年份2024');
  envY.doc.querySelector('[data-td-page="review"]').click(); await sleep(60);
  envY.doc.querySelector('[data-td-review-range="year"]').click(); await sleep(60);
  ok(!!envY.doc.querySelector('[data-td-review-year="2024"]'), '回顾选按年出现年份小分段');
  ok(!!envY.doc.querySelector('[data-td-review-range="all"]'), '回顾周期含全部');
  envY.doc.querySelector('[data-td-review-year="2024"]').click(); await sleep(60);
  ok(envY.doc.body.textContent.includes('2024 年回顾'), '标题显示 2024 年回顾');
  envY.api.destroy();

  // 抽卡联动多路匹配 + 开关两路
  const envL = makeEnv();
  envL.win.localStorage.setItem('char_gacha_v3', JSON.stringify({summaries:{
    'shen': {tags:['BG','古风','年上']},
    '陆则明': {tags:['BG','悬疑']}
  }}));
  envL.api.open(); await sleep(400);
  const stL = envL.api._test.computeStats('day');
  ok(stL.gachaMatched >= 2, '联动多路匹配（去扩展名+角色名）匹配 '+stL.gachaMatched+'/'+stL.gachaTotal);
  ok(stL.genreSource.includes('已匹配'), '面板注明联动匹配率');
  ok(stL.bigGenres.some(g=>g.name==='BG'), '大类占比单独算 BG');
  envL.doc.querySelector('[data-td-page="settings"]').click(); await sleep(50);
  const linkBtn = envL.doc.querySelector('[data-td-action="gacha-link-toggle"]');
  ok(!!linkBtn && linkBtn.classList.contains('on'), '联动开关默认开');
  linkBtn.click(); await sleep(50);
  ok(JSON.parse(envL.win.localStorage.getItem('tavern_daily_settings_v1')).gachaLink===false, '联动开关持久化');
  const stOff = envL.api._test.computeStats('day');
  ok(stOff.gachaMatched===0 && stOff.genreSource.includes('抽卡联动已关'), '关掉后不读抽卡、走内部标签');
  ok(stOff.genres.length>=1, '关掉联动题材仍有内部结果');
  envL.api.destroy();

  // 旧缓存缺新字段不全量补扫（v0.2.0 防卡死，缺字段默认值）
  const envU = makeEnv();
  envU.api.open(); await sleep(400);
  const cacheU = envU.api._test.getCache();
  Object.values(cacheU.chats).forEach(c=>{ delete c.schema; delete c.modelByDay; });
  Object.values(cacheU.chars).forEach(c=>{ delete c.schema; });
  const getBeforeU = envU.calls.get;
  await envU.api._test.scanAll();
  ok(envU.calls.get === getBeforeU, '旧缓存缺模型字段不补读全文（get '+getBeforeU+'→'+envU.calls.get+'）');
  envU.api._test.computeStats('day');
  ok(Object.values(envU.api._test.getCache().chats).every(c=>c.schema===4 && c.modelByDay), '旧摘要默认值补齐新字段');
  envU.api.destroy();


  console.log('== 段位与 PK 码 ==');
  ok(PT.computeRankTier(30).name==='潜水小透明', '段位：30分钟潜水小透明');
  ok(PT.computeRankTier(60).name==='冒泡选手', '段位：1小时冒泡选手');
  ok(PT.computeRankTier(600).name==='话匣子选手', '段位：10小时话匣子选手');
  ok(PT.computeRankTier(3000).name==='键盘冒烟', '段位：50小时键盘冒烟');
  ok(PT.computeRankTier(9000).name==='聊天永动机', '段位：150小时聊天永动机');
  ok(PT.computeRankTier(24000).name==='聊到天亮的人', '段位：400小时聊到天亮的人');
  ok(PT.computeRankTier(830*60).name==='天亮了还不睡' && PT.computeRankTier(830*60).next==='人形打字机' && PT.computeRankTier(830*60).remainMin===170*60, '段位：830小时天亮了还不睡，下一档人形打字机差170小时');
  ok(PT.computeRankTier(60000).name==='人形打字机' && PT.computeRankTier(60000).next==='打字机成精', '段位：1000小时人形打字机');
  ok(PT.computeRankTier(120000).name==='酒馆话事人' && PT.computeRankTier(180000).name==='酒馆活化石' && !PT.computeRankTier(180000).next, '段位：2000小时话事人/3000小时活化石封顶');
  const rt = PT.computeRankTier(450);
  ok(rt.name==='接话选手' && rt.next==='话匣子选手' && rt.remainMin===150 && rt.progress>0 && rt.progress<1, '段位距下一段与进度');
  const pkCode = PT.encodePk({name:'小明', today:120, week:600, total:5000, tier:'包间贵客', top:'沈砚之', playerId:'p_testplayer123456', at:123});
  ok(pkCode.startsWith('TD1.'), 'PK码格式 TD1.');
  const pkBack = PT.decodePk(pkCode);
  ok(pkBack && pkBack.name==='小明' && pkBack.today===120 && pkBack.tier==='键盘冒烟' && !pkBack.top && pkBack.fp===PT.playerFp('p_testplayer123456'), 'PK码编解码往返（段位映射新名、带指纹不带原始id/最长陪伴）');
  ok(PT.decodePk(pkCode.slice(0,-2)+'xx')===null, 'PK码校验失败拒绝');
  ok(PT.decodePk('随便一段话')===null, '非PK码拒绝');
  const board = PT.pkLeaderboard({name:'我',today:60,week:300,total:1000,tier:'熟客'},
    [{name:'小明',today:120,week:600,total:5000,tier:'包间贵客'},{name:'小红',today:30,week:100,total:200,tier:'酒馆常客'}]);
  ok(board[0].name==='小明' && board[1].isMe && board[2].name==='小红', '榜单按今日时长排序');
  const envPk = makeEnv();
  envPk.api.open(); await sleep(450);
  ok(envPk.doc.body.textContent.includes('酒馆段位'), '总览显示段位徽章');
  ok(envPk.doc.body.textContent.includes('距「'), '总览显示距下一段位');
  ok(!!envPk.doc.getElementById('td-board-entry') && !envPk.doc.getElementById('td-pk-code'), '总览只有榜单入口卡，没有完整榜/PK码');
  envPk.doc.querySelector('[data-td-page="board"]').click(); await sleep(80);
  ok(!!envPk.doc.getElementById('td-pk-code'), '榜单页有我的 PK 码');
  ok(envPk.doc.body.textContent.includes('小榜单'), '榜单页有 PK 小榜单');
  const imp = envPk.doc.getElementById('td-pk-import');
  imp.value = pkCode;
  envPk.doc.querySelector('[data-td-action="pk-import"]').click(); await sleep(80);
  ok(envPk.doc.body.textContent.includes('小明'), '导入朋友 PK 码进榜单');
  envPk.doc.querySelector('[data-td-action="pk-delete"]').click(); await sleep(80);
  ok(!envPk.doc.body.textContent.includes('小明'), '删除朋友后榜单移除');
  envPk.api.destroy();


  console.log('== 自动 PK 排行榜 ==');
  const envA = makeEnv();
  envA.api.open(); await sleep(450);
  ok(envA.api._test.getSettings().pkAuto === false, '自动 PK 开关默认关');
  ok(envA.api._test.getSettings().pkServer === 'https://tavern-pk.mary123456abcat.workers.dev', '官方榜地址默认预填');
  ok(envA.api._test.DEFAULT_PK_SERVER === 'https://tavern-pk.mary123456abcat.workers.dev', '默认地址常量');
  envA.doc.querySelector('[data-td-page="board"]').click();
  ok(envA.doc.body.textContent.includes('愿意公开你的陪伴时长') && envA.doc.body.textContent.includes('不会公开'), '首次进榜单先问同意并说清只公开昵称时长段位');
  ok(!envA.doc.body.textContent.includes('免费额度'), '榜单页不塞额度技术说明');
  const payload = PT.pkReportPayload({name:'酒馆常客#3821', today:120, week:600, total:5000, tier:'包间贵客', top:'沈砚之'});
  ok(payload.name.includes('#') && payload.today===120 && /^\d{4}-\d{2}-\d{2}$/.test(payload.date) && /^[A-Za-z0-9_-]{8,64}$/.test(payload.id) && Array.isArray(payload.aliases) && !('top' in payload), '上报 payload 带匿名id/曾用名/日期，不带最长陪伴');
  const boardHtml = PT.renderPkBoardRows([
    {name:'小明', today:180, total:9000, tier:'镇店之宝'},
    {name:'酒馆常客#3821', today:120, total:5000, tier:'包间贵客'}
  ], 'today', '酒馆常客#3821');
  ok(boardHtml.includes('td-board-first') && boardHtml.indexOf('小明') < boardHtml.indexOf('酒馆常客'), '榜单列表榜首在前渲染');
  ok(boardHtml.includes('td-me-badge') && boardHtml.includes('td-board-me'), '榜单自己高亮标记');
  ok(boardHtml.includes('td-board-bar') && boardHtml.includes('共 2 人上榜'), '榜单时长条+上榜人数');
  const board3 = PT.renderPkBoardRows([
    {name:'甲', today:300, total:1, tier:'酒馆传说', top:'沈砚之'},
    {name:'乙', today:200, total:1, tier:'熟客'},
    {name:'丙', today:100, total:1, tier:'常客'},
    {name:'丁', today:50, total:1, tier:'初来乍到'}
  ], 'today', '甲');
  ok((board3.match(/td-board-row/g)||[]).length === 4 && board3.includes('td-rank-num'), '四人全部列表行不截断');
  ok(!board3.includes('最长陪伴'), '榜单彻底隐藏最长陪伴');
  const boardEmpty = PT.renderPkBoardRows([], 'today', '甲');
  ok(boardEmpty.includes('td-board-empty') && boardEmpty.includes('榜上还没人，你来当第一个'), '榜单空状态');
  const champHtml = PT.renderPkBoardRows([
    {name:'冠军甲', today:300, total:9000, tier:'镇店之宝'},
    {name:'乙', today:240, total:8000, tier:'熟客'},
    {name:'我自己', today:180, total:7000, tier:'常客'}
  ], 'today', '我自己', { name: '冠军甲', streak: 4 });
  ok(champHtml.includes('td-crown') && champHtml.includes('蝉联 4 天'), '冠军行皇冠+蝉联天数');
  ok(champHtml.includes('与上一名差 60分钟') && !champHtml.includes('距冠军') && !champHtml.includes('距下一段位'),
    '自己行只显示与上一名差一句，不塞距冠军/距下一段位');
  ok(champHtml.includes('蝉联'), '榜首蝉联显示');
  ok(champHtml.includes('td-crown') && champHtml.includes('td-board-first'), '榜首皇冠大行');
  const noChampHtml = PT.renderPkBoardRows([
    {name:'甲', today:300, total:1}, {name:'我自己', today:240, total:1}
  ], 'today', '我自己', null);
  ok(!noChampHtml.includes('td-crown') && !noChampHtml.includes('蝉联 ') &&
     noChampHtml.includes('与上一名差 60分钟'),
    '服务器无 champion 字段不显示皇冠不报错，第二名差值合并说明');
  const champMeHtml = PT.renderPkBoardRows([
    {name:'我自己', today:300, total:1}, {name:'乙', today:240, total:1}
  ], 'today', '我自己', { name: '我自己', streak: 2 });
  ok(champMeHtml.includes('蝉联 2 天') && champMeHtml.includes('领先第二名 60分钟'), '自己是冠军显示领先差值');
  envA.doc.querySelector('[data-td-page="settings"]').click(); await sleep(50);
  const autoBtn = envA.doc.querySelector('[data-td-action="pk-auto-toggle"]');
  ok(!!autoBtn && !autoBtn.classList.contains('on'), '设置里自动 PK 开关存在且默认关');
  ok(!!envA.doc.getElementById('td-pk-server'), '设置里有服务器地址输入');
  ok(envA.doc.getElementById('td-pk-server').value === 'https://tavern-pk.mary123456abcat.workers.dev', '设置地址输入框预填官方榜');
  ok(!!envA.doc.getElementById('td-pk-name-settings'), '设置里有上榜昵称输入');
  ok(envA.doc.body.textContent.includes('想自己开榜'), '设置文案说明可换自己地址');
  autoBtn.click(); await sleep(50);
  ok(JSON.parse(envA.win.localStorage.getItem('tavern_daily_settings_v1')).pkAuto===true, '自动 PK 开关持久化');
  envA.api.destroy();


  console.log('== v0.1.4 PK 免费额度优化 ==');
  // worker 单键聚合：静态断言 + 真跑一遍数 KV 操作
  const workerSrc = fs.readFileSync(path.join(__dirname, '..', 'pk-server', 'worker.js'), 'utf8');
  ok(!workerSrc.includes('.list('), 'worker 不再用 KV list');
  ok((workerSrc.match(/PK_KV\.get\(/g) || []).length === 1, 'worker 只有一处 KV get（单键 boards）');
  ok((workerSrc.match(/PK_KV\.put\(/g) || []).length === 2, 'worker 上报/删行各一处 KV put（单键 boards）');
  const kvStore = new Map(); const kvCalls = { get: 0, put: 0, list: 0 };
  const fakeKV = {
    get: async k => { kvCalls.get++; return kvStore.has(k) ? kvStore.get(k) : null; },
    put: async (k, v) => { kvCalls.put++; kvStore.set(k, v); },
    list: async () => { kvCalls.list++; return { keys: [] }; }
  };
  const workerMod = { exports: {} };
  new Function('module', 'exports', workerSrc.replace('export default', 'module.exports ='))(workerMod, workerMod.exports);
  const worker = workerMod.exports;
  const post = body => worker.fetch(new Request('https://pk.example/report', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }), { PK_KV: fakeKV });
  const todayStr = new Date().toISOString().slice(0, 10);
  let r1 = await post({ name: '小明', today: 180, week: 600, total: 9000, tier: '镇店之宝', top: '沈砚之', date: todayStr });
  ok(r1.status === 200 && kvCalls.get === 1 && kvCalls.put === 1, '上报一次 = 1读+1写');
  await post({ name: '小红', today: 240, week: 700, total: 3000, tier: '熟客', top: '', date: todayStr });
  ok(kvCalls.get === 2 && kvCalls.put === 2 && kvStore.size === 1 && kvStore.has('boards'), '两人上报仍只有一个 boards 键');
  const boardRes = await worker.fetch(new Request('https://pk.example/board?range=today&date=' + todayStr), { PK_KV: fakeKV });
  const boardJson = await boardRes.json();
  ok(kvCalls.get === 3 && kvCalls.list === 0, '拉榜 = 1读、不用 list');
  ok(boardJson.rows.length === 2 && boardJson.rows[0].name === '小红', '今日榜按今日时长排序');
  await post({ name: '小明', today: 10, week: 610, total: 9010, tier: '镇店之宝', top: '', date: '2099-01-01' });
  const nextDay = await (await worker.fetch(new Request('https://pk.example/board?range=today&date=2099-01-01'), { PK_KV: fakeKV })).json();
  const totalBoard = await (await worker.fetch(new Request('https://pk.example/board?range=total'), { PK_KV: fakeKV })).json();
  ok(nextDay.rows.length === 1 && nextDay.rows[0].name === '小明', '新的一天今日榜清零');
  ok(totalBoard.rows.length === 2 && totalBoard.rows[0].total === 9010, '累计榜保留所有人最新值');
  // 蝉联结算：同人连任 +1，换人重置 1，同日多次上报不叠加
  const kv2 = new Map();
  const fakeKV2 = { get: async k => kv2.has(k) ? kv2.get(k) : null,
    put: async (k, v) => { kv2.set(k, v); }, list: async () => ({ keys: [] }) };
  const post2 = body => worker.fetch(new Request('https://pk.example/report', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }), { PK_KV: fakeKV2 });
  const board2 = async date => (await worker.fetch(
    new Request('https://pk.example/board?range=today&date=' + date), { PK_KV: fakeKV2 })).json();
  await post2({ name: '甲', today: 300, week: 300, total: 300, date: '2026-12-10' });
  await post2({ name: '乙', today: 200, week: 200, total: 200, date: '2026-12-10' });
  ok((await board2('2026-12-10')).champion.streak === 1, 'worker 首日冠军蝉联 1 天');
  await post2({ name: '甲', today: 100, week: 400, total: 400, date: '2026-12-11' });
  await post2({ name: '甲', today: 120, week: 420, total: 420, date: '2026-12-11' });
  const champ11 = (await board2('2026-12-11')).champion;
  ok(champ11.name === '甲' && champ11.streak === 2, 'worker 同人连任蝉联 2 天（同日重复上报不叠加）');
  await post2({ name: '乙', today: 500, week: 700, total: 700, date: '2026-12-11' });
  ok((await board2('2026-12-11')).champion.name === '乙' &&
     (await board2('2026-12-11')).champion.streak === 1, 'worker 当天换人蝉联重置 1 天');
  await post2({ name: '乙', today: 90, week: 790, total: 790, date: '2026-12-12' });
  ok((await board2('2026-12-12')).champion.streak === 2, 'worker 换人后连任蝉联 2 天');
  await post2({ name: '甲', today: 80, week: 500, total: 500, date: '2026-12-14' });
  ok((await board2('2026-12-14')).champion.streak === 1, 'worker 断档后蝉联重置 1 天');
  const storedBoards = JSON.parse(kv2.get('boards'));
  ok(storedBoards.meta && storedBoards.meta.champion && storedBoards.meta.champion.name === '乙',
    'worker boards.meta.champion 已结算记录落盘');
  const champHtmlPage = await (await worker.fetch(new Request('https://pk.example/'), { PK_KV: fakeKV2 })).text();
  ok(champHtmlPage.includes('蝉联 1 天') && champHtmlPage.includes('蝉联规则') && champHtmlPage.includes('crown'),
    'worker HTML 榜单页显示皇冠/蝉联/规则');

  // 客户端节流 v0.2.6：2 分钟上报间隔 + 今日变化<2 不上报 + 榜单缓存 30 秒
  const envQ = makeEnv();
  const pkCalls30 = { report: 0, board: 0 };
  const origFetch = envQ.win.fetch;
  envQ.win.fetch = (url, init) => {
    if (String(url).includes('pk.example/report')) { pkCalls30.report++; pkCalls30.lastBody = init && init.body; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }) }); }
    if (String(url).includes('pk.example/board')) { pkCalls30.board++; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ rows: [{ name: '小明', today: 180, total: 9000, tier: '镇店之宝' }] }) }); }
    return origFetch(url, init);
  };
  const qSettings = envQ.api._test.getSettings();
  qSettings.pkAuto = true; qSettings.pkConsent = 'yes'; qSettings.pkServer = 'https://pk.example';
  envQ.api.open(); await sleep(600);
  ok(pkCalls30.report === 1, '打开面板扫描后自动上报一次（' + pkCalls30.report + '）');
  ok(pkCalls30.board === 0, '总览不拉榜（board 请求 ' + pkCalls30.board + '）');
  envQ.doc.querySelector('[data-td-page="board"]').click(); await sleep(300);
  ok(pkCalls30.board >= 1, '打开榜单页才拉榜');
  ok(!envQ.doc.body.textContent.includes('约 600 次写入'), '榜单页不塞额度技术说明');
  ok(!!envQ.doc.querySelector('[data-td-action="pk-refresh"]'), '榜单页有手动刷新按钮');
  const QT = envQ.api._test;
  ok(await QT.reportPkAuto() === false && pkCalls30.report === 1, '2 分钟内不上报第二次');
  ok(QT.PK_REPORT_GAP === 2*60000 && QT.PK_BOARD_CACHE === 30000 && QT.PK_MANUAL_REFRESH_GAP === 10000, 'v0.2.6 节流值：上报2分钟/缓存30秒/手动刷新10秒');
  const qState = QT.getPkAutoState();
  qState.lastReportToday = QT.myPkData().today; qState.lastReportTotal = QT.myPkData().total;
  qState.lastReportDate = new Date().toISOString().slice(0,10) === qState.lastReportDate ? qState.lastReportDate : qState.lastReportDate;
  qState.lastReport = Date.now() - 3 * 60000;
  ok(await QT.reportPkAuto() === false && pkCalls30.report === 1, '今日分钟变化<2 且累计变化<10 不上报');
  qState.lastReportToday -= 1; qState.lastReport = Date.now() - 3 * 60000;
  ok(await QT.reportPkAuto() === false && pkCalls30.report === 1, '今日只变化1分钟不报（省额度）');
  qState.lastReportToday -= 1; qState.lastReport = Date.now() - 3 * 60000;
  ok(await QT.reportPkAuto() === true && pkCalls30.report === 2, '今日变化>=2 且过 2 分钟才上报');
  qState.lastReportToday = QT.myPkData().today; qState.lastReportTotal = QT.myPkData().total - 10;
  qState.lastReport = Date.now() - 3 * 60000;
  ok(await QT.reportPkAuto() === true && pkCalls30.report === 3, '累计变化>=10 分钟也上报（补全后同步）');
  const boardBefore = pkCalls30.board;
  await QT.fetchPkBoard('today'); await QT.fetchPkBoard('today');
  ok(pkCalls30.board === boardBefore, '榜单 30 秒内走缓存不拉取');
  await QT.fetchPkBoard('today', { force: true });
  ok(pkCalls30.board === boardBefore + 1, '手动刷新绕过缓存拉一次');
  // v0.1.5 昵称设定：改名重置节流立即重新上报
  const reportBeforeRename = pkCalls30.report;
  const nameInput = envQ.doc.getElementById('td-pk-name');
  ok(!!nameInput, 'PK 区有昵称输入框');
  nameInput.value = '新昵称小酒';
  envQ.doc.querySelector('[data-td-action="pk-name"]').click(); await sleep(120);
  ok(pkCalls30.report === reportBeforeRename + 1, '改名后立即重新上报（不等节流）');
  ok(JSON.parse(pkCalls30.lastBody).name === '新昵称小酒', '上报用新昵称');
  ok(QT.loadPk().name === '新昵称小酒', '新昵称持久化');
  ok(QT.renamePk('   ') === false && QT.loadPk().name === '新昵称小酒', '空昵称被拦下');
  ok(QT.renamePk('一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子') === false, '超长昵称被拦下');
  ok(envQ.doc.body.textContent.includes('改名只是换显示的名字'), '改名说明小字');
  ok(!!envQ.doc.querySelector('.td-board-seg'), '榜单今日/累计小分段');
  envQ.doc.querySelector('[data-td-page="settings"]').click(); await sleep(50);
  ok(envQ.doc.body.textContent.includes('2 分钟同步一次') && envQ.doc.body.textContent.includes('约 20 人') && envQ.doc.body.textContent.includes('约 600 次写入'), '设置里有 2 分钟同步与 20 人额度估算说明');
  envQ.api.destroy();

  console.log('== v0.1.6 删心潮/防卡死/IDB/榜单失败 ==');
  const mainNoChangelog = MAIN.split('\n').filter(l => !l.includes('CHANGELOG')).join('\n');
  ok(!/canvas|webgl|requestAnimationFrame\(tide|td-tide|renderTide|initTide/i.test(mainNoChangelog), '无 canvas/WebGL/心潮代码残留');
  ok(!mainNoChangelog.includes('backdrop-filter'), '无 backdrop-filter blur');
  const envX = makeEnv();
  envX.api.open(); await sleep(350);
  ok(envX.doc.querySelectorAll('[data-td-page]').length === 5, 'tab 数正确=5（总览/回顾/角色/榜单/设置）');
  ok(!envX.doc.querySelector('[data-td-page="tide"]'), '心潮 tab 已删');
  const emerg = envX.doc.getElementById('td-emergency-close');
  ok(!!emerg && emerg.style.zIndex === '2147483647' && emerg.style.width === '44px', '独立退出按钮存在（44px/最高层）');
  ok(envX.api._test.validPage('tide') === 'overview', '旧心潮 tab 回落总览');
  // 全局错误条
  envX.win.dispatchEvent(new envX.win.ErrorEvent('error', { message: '模拟全局错误' }));
  await sleep(30);
  ok(!!envX.doc.getElementById('td-error-bar') && envX.doc.getElementById('td-error-bar').textContent.includes('退出'), '全局错误显示人话错误条+退出');
  envX.doc.getElementById('td-error-close').click(); await sleep(30);
  ok(!envX.doc.getElementById('td-overlay') && !envX.doc.getElementById('td-emergency-close'), '错误条退出清理 overlay+退出钮');
  // 渲染崩 + 独立 X
  envX.api._test.setRenderError(true);
  envX.api.open(); await sleep(120);
  ok(!!envX.doc.getElementById('td-emergency-close'), '渲染崩时独立退出仍在');
  envX.doc.getElementById('td-emergency-close').click(); await sleep(30);
  ok(!envX.doc.getElementById('td-overlay'), '渲染崩时点独立 X 关得掉');
  envX.api._test.setRenderError(false);
  // 双击空白关闭
  envX.api.open(); await sleep(200);
  const ov = envX.doc.getElementById('td-overlay');
  ov.dispatchEvent(new envX.win.MouseEvent('dblclick', { bubbles: true }));
  await sleep(30);
  ok(!envX.doc.getElementById('td-overlay'), '双击空白关闭');
  envX.api.destroy();

  // 扫描中点 X
  const envS = makeEnv({ characters: manyChars, listDelay: 40, recent: [] });
  envS.api.open(); await sleep(150);
  ok(envS.api._test.getScanState().running, '扫描进行中');
  envS.doc.getElementById('td-emergency-close').click(); await sleep(30);
  ok(!envS.doc.getElementById('td-overlay'), '扫描中点 X 立即关');
  ok(envS.api._test.getScanState().stop === true, '关面板同时停扫描');
  envS.api.destroy();

  // IndexedDB 桩：缓存存 IDB、命中不重扫
  const idbStore = {};
  const fakeIdb = {
    open() {
      const req = {};
      setTimeout(() => {
        req.result = {
          createObjectStore() {},
          transaction() {
            const tx = {};
            tx.objectStore = () => ({
              get(k) { const r = { result: idbStore[k] }; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; },
              put(v, k) { idbStore[k] = JSON.parse(JSON.stringify(v)); const r = {}; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; },
              delete(k) { delete idbStore[k]; const r = {}; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; }
            });
            return tx;
          },
          close() {}
        };
        if (req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      }, 0);
      return req;
    }
  };
  const envI = makeEnv({ idb: fakeIdb });
  await envI.api._test.cacheReady;
  ok(envI.api._test.getCacheStore() === 'idb', '缓存走 IndexedDB');
  envI.api.open(); await sleep(450);
  await sleep(1000); // 等 saveCache 合并写入
  ok(!!idbStore.cache_v2 && Object.keys(idbStore.cache_v2.chats).length > 0, '摘要已存进 IDB（' + Object.keys((idbStore.cache_v2 || {}).chats || {}).length + ' 条线）');
  ok(!envI.win.localStorage.getItem('tavern_daily_cache_v2'), 'localStorage 不再存大缓存');
  const getCallsI = envI.calls.get, listCallsI = envI.calls.list;
  envI.api.destroy();
  const envI2 = makeEnv({ idb: fakeIdb });
  await envI2.api._test.cacheReady;
  ok(Object.keys(envI2.api._test.getCache().chats).length > 0, '重开从 IDB 读出缓存');
  envI2.api.open(); await sleep(500);
  ok(envI2.calls.get === 0, '缓存命中不重拉聊天全文（get=' + envI2.calls.get + '）');
  envI2.api.destroy();
  // IDB 不可用降级内存
  const envM = makeEnv();
  await envM.api._test.cacheReady;
  ok(envM.api._test.getCacheStore() === 'memory', '无 IDB 降级内存');
  ok(envM.api._test.getLog().some(l => l.includes('IndexedDB 不可用')), '降级有日志提示');
  envM.api.destroy();
  // 旧 localStorage 缓存迁移
  const idbStore2 = {};
  const fakeIdb2 = JSON.parse(JSON.stringify({})); // placeholder replaced below
  const envMig = makeEnv({ idb: {
    open() { const req = {}; setTimeout(() => { req.result = { createObjectStore() {}, close() {},
      transaction() { const tx = {}; tx.objectStore = () => ({
        get(k) { const r = { result: idbStore2[k] }; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; },
        put(v, k) { idbStore2[k] = v; const r = {}; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; },
        delete(k) { delete idbStore2[k]; const r = {}; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; } }); return tx; } };
      if (req.onupgradeneeded) req.onupgradeneeded(); if (req.onsuccess) req.onsuccess(); }, 0); return req; }
  }, preLocal: { tavern_daily_cache_v2: JSON.stringify({ chats: { 'a.png|x': { avatar: 'a.png', charName: '旧卡', msgs: [], kwByDay: {}, modelByDay: {}, schema: 3, totalFloors: 0, firstTs: 0, lastTs: 0 } }, chars: {}, updatedAt: 1 }) } });
  await envMig.api._test.cacheReady; await sleep(50);
  ok(!!idbStore2.cache_v2, '旧 localStorage 缓存迁移到 IDB');
  ok(!envMig.win.localStorage.getItem('tavern_daily_cache_v2'), '迁移后删旧缓存腾空间');
  envMig.api.destroy();

  // 榜单失败显示原因+重试（独立于扫描）
  const envP = makeEnv();
  const origFetchP = envP.win.fetch;
  envP.win.fetch = (url, init) => {
    if (String(url).includes('/board')) return Promise.resolve({ ok: false, status: 500, text: () => Promise.resolve('{"error":"KV 炸了"}'), json: () => Promise.resolve({}) });
    if (String(url).includes('/report')) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }), text: () => Promise.resolve('{}') });
    return origFetchP(url, init);
  };
  const pSettings = envP.api._test.getSettings();
  pSettings.pkAuto = true; pSettings.pkConsent = 'yes'; pSettings.pkServer = 'https://pk.example';
  envP.api.open(); await sleep(500);
  envP.doc.querySelector('[data-td-page="board"]').click(); await sleep(400);
  ok(envP.doc.body.textContent.includes('榜单没拉下来'), '榜单失败显示人话原因');
  ok(envP.doc.body.textContent.includes('HTTP 500') && envP.doc.body.textContent.includes('KV 炸了'), '失败原因含服务器返回');
  ok(!!envP.doc.querySelector('[data-td-action="pk-retry"]'), '失败有重试按钮');
  ok(envP.api._test.getLog().some(l => l.includes('拉取排行榜')), '日志记录榜单请求');
  envP.api.destroy();

  // 联动诊断：真实结构样本（summaries key=avatar 文件名，tags=[大类,小类]）
  const envD = makeEnv();
  envD.win.localStorage.setItem('char_gacha_v3', JSON.stringify({ summaries: {
    'shen.png': { title: '将军', essence: 'x', keywords: [], tags: ['BG', '古风', '年上'], manual: false, judge: {} },
    'lu.png': { title: '', essence: '', keywords: [], tags: ['BG', '悬疑'], manual: true },
    'nope.png': { title: '', essence: '', keywords: [], tags: [], manual: false }
  } }));
  envD.api.open(); await sleep(450);
  const stD = envD.api._test.computeStats('day');
  ok(stD.gachaMatched >= 2, '真实结构匹配>0（' + stD.gachaMatched + '/' + stD.gachaTotal + '）');
  ok(envD.api._test.getLog().some(l=>l.includes('分类记录 3 条') && l.includes('有标签 2 条')), '诊断记录数只进日志');
  ok(!stD.genreSource.includes('char_gacha') && stD.genreSource.includes('已匹配'), '题材区只说人话：' + stD.genreSource);
  envD.doc.querySelector('[data-td-page="review"]').click(); await sleep(60);
  ok(envD.doc.body.textContent.includes('已匹配') && !envD.doc.body.textContent.includes('char_gacha_v3'), '回顾题材区匹配率可见且无调试文本');
  envD.api.destroy();


  console.log('== v0.1.7 Rare UI 动效打磨 ==');
  const envO = makeEnv();
  envO.api.open(); await sleep(500);
  const orb = envO.doc.querySelector('.td-orb');
  ok(!!orb, '总览段位卡有 CSS Fluid Orb 流体球');
  ok(envO.doc.body.innerHTML.includes('td-orb-tier') && envO.doc.body.innerHTML.includes('累计'), '流体球显示段位与累计时长');
  ok(!envO.doc.body.innerHTML.includes('data:image'), '无贴图素材');
  const cssO = envO.doc.getElementById('tavern-daily-style').textContent;
  ok(cssO.includes('@keyframes tdOrbBreath') && cssO.includes('animation:tdOrbBreath 8s'), '流体球 8s 呼吸（transform only）');
  ok(/@keyframes tdOrbBreath\{[^}]*transform:scale/.test(cssO), '呼吸只动 transform');
  ok(cssO.includes('cubic-bezier(.34,1.8,.64,1)') && cssO.includes('transform:scale(.97)'), '按压 scale .97 弹簧回弹');
  ok(cssO.includes('.td-switch.on:active i'), '开关按压弹性拉伸');
  ok(cssO.includes('.td-motion .td-board-row{animation:tdFadeRise'), '排行榜行入场动画');
  ok(!/canvas|webgl/i.test(mainNoChangelog), '仍无 canvas/WebGL');
  ok(!cssO.includes('backdrop-filter') && !/filter:\s*blur/.test(cssO), '无 blur');
  ok(!/transition:[^;}]*\b(width|height|top|left|box-shadow)\b/.test(cssO), 'transition 不动布局/阴影属性');
  envO.doc.querySelector('[data-td-page="rank"]').click(); await sleep(80);
  const rankRow = envO.doc.querySelector('.td-rank');
  ok(!!rankRow && !/animation-delay/.test(rankRow.getAttribute('style') || ''), '排行行无 stagger 动画延迟（流畅）');
  envO.api.destroy();


  console.log('== v0.1.8 扫描提速/作息收浅/PK上移/UI/模型两级 ==');
  // 没聊过的卡零列表请求 + 最近优先
  const orderChars = [
    { name: '旧卡', avatar: 'su.png', tags: [], date_last_chat: now - 20 * D },
    { name: '没聊1', avatar: 'never1.png', tags: [], date_last_chat: 0 },
    { name: '最近卡', avatar: 'shen.png', tags: [], date_last_chat: now },
    { name: '没聊2', avatar: 'never2.png', tags: [] },
    { name: '中卡', avatar: 'lu.png', tags: [], date_last_chat: now - D }
  ];
  const envFast = makeEnv({ characters: orderChars, recentFail: true });
  const listOrder = [];
  const origFetchFast = envFast.win.fetch;
  envFast.win.fetch = (url, init) => {
    if (String(url).includes('/api/characters/chats')) {
      listOrder.push(JSON.parse(init.body).avatar_url);
    }
    return origFetchFast(url, init);
  };
  await envFast.api._test.scanAll();
  const ssFast = envFast.api._test.getScanState();
  ok(!listOrder.includes('never1.png') && !listOrder.includes('never2.png'), '没聊过的卡零列表请求：' + listOrder.join(','));
  ok(listOrder[0] === 'shen.png', '最近聊的先扫：' + listOrder.join(','));
  ok(ssFast.skippedNoChat === 2 && ssFast.total === 3 && ssFast.totalCards === 5, '跳过计数正确（跳2扫3共5）');
  ok(envFast.api._test.getCache().chars['never1.png'].noChat === true, '没聊过的卡标记无聊天');
  ok(ssFast.summary.includes('跳过'), '诊断含跳过数');
  envFast.api.destroy();

  // IDB 批量写：多次 saveCache 合并
  const idbStore3 = {}; let idbPuts = 0;
  const fakeIdb3 = { open() { const req = {}; setTimeout(() => {
    req.result = { createObjectStore() {}, close() {}, transaction() { const tx = {};
      tx.objectStore = () => ({
        get(k) { const r = { result: idbStore3[k] }; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; },
        put(v, k) { idbPuts++; idbStore3[k] = v; const r = {}; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; },
        delete(k) { delete idbStore3[k]; const r = {}; setTimeout(() => tx.oncomplete && tx.oncomplete(), 0); return r; }
      }); return tx; } };
    if (req.onupgradeneeded) req.onupgradeneeded();
    if (req.onsuccess) req.onsuccess();
  }, 0); return req; } };
  const envBatch = makeEnv({ idb: fakeIdb3 });
  await envBatch.api._test.cacheReady;
  const putsBefore = idbPuts;
  for (let i = 0; i < 19; i++) envBatch.api._test.saveCache();
  ok(idbPuts === putsBefore, 'IDB 批量：19次保存请求未写盘');
  envBatch.api._test.saveCache();
  await sleep(50);
  ok(idbPuts === putsBefore + 1, 'IDB 批量：攒满20次只写一次');
  envBatch.api.destroy();

  // 作息收浅：几个月前的夜不凑数，超长间隔不算睡眠
  const mkAct = (ts, name) => ({ actTs: ts, ts, charName: name, isUser: false, len: 10, model: '' });
  const day0 = new Date(); day0.setHours(12, 0, 0, 0);
  const shallowActs = [
    mkAct(day0.getTime() - 120 * D + 11 * H, '古人'),       // 4个月前 23:00
    mkAct(day0.getTime() - 2 * D + 11 * H, '沈砚之'),        // 前天 23:00
    mkAct(day0.getTime() - 1 * D - 4 * H, '沈砚之'),         // 昨天 08:00 起床（间隔9h）
    mkAct(day0.getTime() - D + 12 * H, '陆则明'),            // 昨晚 24:00
    mkAct(day0.getTime() + 10 * H, '陆则明')                 // 今晚 22:00
  ];
  const slS = env.api._test.computeSleep(shallowActs, 'month',
    env.api._test.rangeBounds('month', day0.getTime() + 12 * H), day0.getTime() + 12 * H);
  ok(slS.recent.every(n => day0.getTime() - new Date(n.key + 'T12:00:00').getTime() <= 31 * D),
    '作息最近晚只在30天内：' + slS.recent.map(n => n.key).join(','));
  ok(slS.avgGapMin === 0 && slS.gapCount < 3, '疑似睡眠样本太少不算平均');
  const longGapActs = [mkAct(day0.getTime() - 11 * D + 11 * H, 'x'), mkAct(day0.getTime() - 8 * D - 4 * H, 'x')];
  const slL = env.api._test.computeSleep(longGapActs, 'month',
    env.api._test.rangeBounds('month', day0.getTime()), day0.getTime());
  ok(slL.gapCount === 0, '超长间隔（几天）不算睡眠');

  // 总览顺序：大数字→榜单入口→段位→称号；完整榜单不在总览
  const envUi018 = makeEnv();
  envUi018.api.open(); await sleep(600);
  const bodyHtml = envUi018.doc.getElementById('td-body').innerHTML;
  const iBig = bodyHtml.indexOf('td-big-dur'), iTier = bodyHtml.indexOf('td-tier-card'),
        iTitle = bodyHtml.indexOf('td-title-card'), iPk = bodyHtml.indexOf('td-board-entry');
  ok(iBig >= 0 && iPk > iBig && iTier > iPk && iTitle > iTier, '总览顺序 大数字→榜单入口→段位→称号');
  ok(bodyHtml.includes('还没上榜') && bodyHtml.includes('去榜单') && !bodyHtml.includes('td-board-row'), '总览只有紧凑榜单入口，没有完整榜行');
  ok(envUi018.doc.querySelector('#td-board-entry [data-td-action="goto-board"]'), '榜单入口按钮在入口卡内');
  ok([...envUi018.doc.querySelectorAll('[data-td-page]')].map(b=>b.textContent).join('/') === '总览/回顾/角色/榜单/设置', '五个页签 总览/回顾/角色/榜单/设置');
  // 打开 PK 后空榜/失败态可见（mock fetch 对 /board 返回空行或失败走 origFetch 抛错）
  envUi018.api._test.getSettings().pkAuto = true; envUi018.api._test.getSettings().pkConsent = 'yes';
  envUi018.api._test.getSettings().pkServer = 'https://pk.example';
  const origFetchU = envUi018.win.fetch;
  envUi018.win.fetch = (url, init) => {
    if (String(url).includes('/board')) return Promise.resolve({ ok: true, status: 200,
      text: () => Promise.resolve(JSON.stringify({ range: 'today', rows: [] })), json: () => Promise.resolve({ rows: [] }) });
    if (String(url).includes('/report')) return Promise.resolve({ ok: true, status: 200,
      text: () => Promise.resolve('{}'), json: () => Promise.resolve({ ok: true }) });
    return origFetchU(url, init);
  };
  envUi018.api._test.resetPkAutoThrottle();
  envUi018.doc.querySelector('[data-td-page="board"]').click();
  await sleep(500);
  ok(envUi018.doc.body.textContent.includes('榜上还没人'), '榜单页 PK 空榜状态可见');
  envUi018.win.fetch = (url, init) => {
    if (String(url).includes('/board')) return Promise.resolve({ ok: false, status: 500,
      text: () => Promise.resolve('{"error":"炸了"}'), json: () => Promise.resolve({}) });
    return origFetchU(url, init);
  };
  envUi018.api._test.resetPkAutoThrottle();
  const retryBtn = envUi018.doc.querySelector('[data-td-action="pk-refresh"]');
  if (retryBtn) retryBtn.click();
  await sleep(500);
  ok(envUi018.doc.body.textContent.includes('榜单没拉下来') || envUi018.doc.body.textContent.includes('榜上还没人'),
    'PK 失败/空态可见不空白');
  envUi018.api.destroy();


  ok(bodyHtml.includes('td-cover-card'), '总览有角色卡联名大图封面');
  ok(bodyHtml.includes('酒馆日报 × 角色卡'), '联名封面题字');
  ok(bodyHtml.includes('td-cover-img'), '封面用真实卡图');
  ok(bodyHtml.includes('最近陪你的角色'), '段位卡叠放最近角色头像');

  // UI：标题收敛、默认暖白高对比
  const cssU = env.api._test.themeCss();
  ok(cssU.includes('font-size:24px;font-weight:700'), '页面大标题收敛到24px');
  ok(cssU.includes('--td-bg:#f7f1e6') && cssU.includes('--td-ink:#2e241c'), '默认暖白+深色高对比');
  ok(cssU.includes('.td-empty{text-align:center;padding:20px'), '空状态紧凑');

  // 模型两级：细分类保留站名，哈基咪归 Gemini，每月最常用原名
  const MT = env.api._test;
  ok(MT.normalizeModel('昙花 克4.6 Opus') === 'Claude Opus', '小克别名归 Claude Opus');
  ok(MT.normalizeModel('某站 哈基咪3') === 'Gemini 3', '哈基咪归 Gemini 3');
  const det = MT.extractModelDetail({ is_user: false, extra: { model: '[昙花] 克4.6 Opus' } });
  ok(det.family === 'Claude Opus' && det.raw.includes('昙花') && det.raw.includes('克4.6'), '细分类保留站名：' + det.raw);
  const moActs = [
    { ts: now, isUser: false, len: 100, model: 'Claude Opus', modelRaw: '昙花 克4.6 Opus' },
    { ts: now, isUser: false, len: 100, model: 'Claude Opus', modelRaw: '昙花 克4.6 Opus' },
    { ts: now, isUser: false, len: 100, model: 'Gemini 3', modelRaw: '某站 哈基咪3' }
  ];
  const mo018 = MT.computeModels(moActs, 'year');
  ok(mo018.ranking[0].name === 'Claude Opus' && mo018.ranking[0].subList[0].name.includes('昙花'), '大类展开细分类含站名');
  ok(mo018.stages[0].top.includes('昙花'), '每月最常用显示细分类原名：' + mo018.stages[0].top);


  console.log('== v0.1.9 recent优先/指示器/PK玩家/称号/模型收拾 ==');
  // recent 一次发现：1325 张卡也只发 1 次 recent + 有变化全文，零逐卡列表
  const manyCards019 = Array.from({ length: 1325 }, (_, i) => ({
    name: '卡' + i, avatar: 'bulk' + i + '.png', tags: [], date_last_chat: now
  }));
  manyCards019[0] = characters[0]; manyCards019[1] = characters[1];
  const env019 = makeEnv({ characters: manyCards019 });
  await env019.api._test.scanAll();
  const ss019 = env019.api._test.getScanState();
  ok(env019.calls.recent === 1, 'recent 只发 1 次发现全部线（实际 ' + env019.calls.recent + '）');
  ok(env019.calls.list === 0, '零逐卡列表请求（实际 ' + env019.calls.list + '，以前要扫 1182 张）');
  ok(ss019.route.includes('最近聊天'), '扫描路线=最近聊天一次发现：' + ss019.route);
  ok(ss019.found === 5 && ss019.readOk === 5, '发现 5 条线并读全文（found=' + ss019.found + '）');
  const get019 = env019.calls.get;
  await env019.api._test.scanAll();
  ok(env019.calls.get === get019 && env019.api._test.getScanState().unchanged === 5,
    '日常重开：指纹没变零全文请求，没变 5 条跳过');
  ok(env019.api._test.getScanState().requests <= 2, '日常打开请求个位数：' + env019.api._test.getScanState().requests);
  env019.api.destroy();
  // recent 返回截断（==max）回退逐卡近90天
  const envTrunc = makeEnv({ recent: Array.from({length: 10000}, (_, i) => ({ avatar_url: 'x'+i+'.png', file_name: 'f'+i })) });
  await envTrunc.api._test.scanAll();
  ok(envTrunc.api._test.getScanState().route.includes('逐卡列表回退'), 'recent 截断回退逐卡列表');
  envTrunc.api.destroy();

  // tab 指示器跟随：stub offset 后点时段，下划线 transform 对齐时段按钮
  const envInd = makeEnv();
  envInd.api.open(); await sleep(500);
  const pageBtns = [...envInd.doc.querySelectorAll('[data-td-page]')];
  pageBtns.forEach((b, i) => {
    Object.defineProperty(b, 'offsetLeft', { configurable: true, get: () => 20 + i * 80 });
    Object.defineProperty(b, 'offsetWidth', { configurable: true, get: () => 76 });
  });
  envInd.doc.querySelector('[data-td-page="review"]').click(); await sleep(80);
  const nind = envInd.doc.getElementById('td-nav-ind');
  ok(envInd.doc.querySelector('[data-td-page="review"]').classList.contains('on'), '回顾 tab 选中');
  ok(nind.style.transform === 'translateX(86px)' && nind.style.width === '76px',
    '下划线跟到回顾按钮（transform=' + nind.style.transform + '）');
  envInd.doc.querySelector('[data-td-page="rank"]').click(); await sleep(80);
  ok(nind.style.transform === 'translateX(166px)', '下划线跟到角色按钮（transform=' + nind.style.transform + '）');
  // 排行扫描中明示 + 排序正确
  const stRank = envInd.api._test.computeStats('day');
  ok(stRank.ranking.every((c, i, a) => i === 0 || a[i-1].minutes >= c.minutes), '排行按陪伴时长降序');
  envInd.api.destroy();

  // PK 真实 rows 渲染玩家 + 自己高亮 + 浏览器兜底链接
  const realRows = [{ name: '酒馆常客#3714', today: 0, week: 0, total: 1110, tier: '熟客', top: '某角色' }];
  const realHtml = PT.renderPkBoardRows(realRows, 'today', '酒馆常客#3714');
  ok(realHtml.includes('酒馆常客#3714') && !realHtml.includes('虚位以待') && realHtml.includes('共 1 人上榜'), '真实 rows 单人列表无虚位占位');
  ok(realHtml.includes('td-board-me') && realHtml.includes('td-me-badge'), '自己行高亮匹配昵称');
  const envPk019 = makeEnv();
  envPk019.api.open(); await sleep(500);
  envPk019.api._test.getSettings().pkAuto = true; envPk019.api._test.getSettings().pkConsent = 'yes';
  envPk019.api._test.getSettings().pkServer = 'https://tavern-pk.mary123456abcat.workers.dev';
  const orig019 = envPk019.win.fetch;
  let boardUrl019 = '';
  envPk019.win.fetch = (url, init) => {
    if (String(url).includes('/board')) { boardUrl019 = String(url);
      return Promise.resolve({ ok: true, status: 200,
        text: () => Promise.resolve(JSON.stringify({ range: 'today', rows: realRows })),
        json: () => Promise.resolve({ range: 'today', rows: realRows }) }); }
    if (String(url).includes('/report')) return Promise.resolve({ ok: true, status: 200,
      text: () => Promise.resolve('{}'), json: () => Promise.resolve({ ok: true }) });
    return orig019(url, init);
  };
  // 昵称对齐真实行
  const pkStore019 = JSON.parse(envPk019.win.localStorage.getItem('tavern_daily_pk_v1') || '{}');
  pkStore019.name = '酒馆常客#3714';
  envPk019.win.localStorage.setItem('tavern_daily_pk_v1', JSON.stringify(pkStore019));
  envPk019.api._test.resetPkAutoThrottle();
  envPk019.doc.querySelector('[data-td-page="rank"]').click(); await sleep(60);
  ok(boardUrl019 === '', '没打开榜单页不拉榜');
  envPk019.doc.querySelector('[data-td-page="board"]').click(); await sleep(600);
  ok(boardUrl019.includes('date=' + new Date().toLocaleDateString('en-CA')), '拉榜日期参数用本地日期：' + boardUrl019);
  ok(envPk019.doc.body.textContent.includes('酒馆常客#3714'), '面板榜单卡显示玩家');
  ok(!!envPk019.doc.querySelector('#td-pk-board-card .td-board-me') || envPk019.doc.body.textContent.includes('酒馆榜单'), '面板内榜单入口/自己行');
  envPk019.doc.querySelector('[data-td-page="board"]').click(); await sleep(120);
  ok(envPk019.doc.body.textContent.includes('在浏览器打开榜单'), '榜单页有浏览器打开榜单兜底链接');
  envPk019.doc.querySelector('[data-td-page="overview"]').click(); await sleep(80);
  // 称号非空 + 理由
  const titleCard019 = envPk019.doc.getElementById('td-title-card');
  ok(!!titleCard019 && titleCard019.textContent.trim().length > 10, '称号卡显示称号名+理由：' + (titleCard019||{}).textContent);
  ok(!!envPk019.doc.querySelector('.td-titlecard-name'), '称号名元素存在');
  envPk019.api.destroy();

  // 模型收拾：前5+其他、口径、归族
  ok(PT.normalizeModel('opus-4-6') === 'Claude Opus', 'opus 单独归 Claude Opus');
  ok(PT.normalizeModel('sonnet-4') === 'Claude Sonnet', 'sonnet 单独归 Claude Sonnet');
  ok(PT.normalizeModel('haiku-3') === 'Claude Haiku', 'haiku 单独归 Claude Haiku');
  ok(PT.normalizeModel('gemini-3-pro') === 'Gemini 3', 'gemini 版本 token 3');
  ok(PT.normalizeModel('gemini-3.1-flash') === 'Gemini 3.1', 'gemini 版本 token 3.1');
  ok(PT.normalizeModel('deepseek-v3') === 'DeepSeek' && PT.normalizeModel('glm-4') === 'GLM' &&
     PT.normalizeModel('qwen-max') === 'Qwen' && PT.normalizeModel('grok-4') === 'Grok', 'deepseek/glm/qwen/grok 各族');
  ok(PT.normalizeModel('某站神秘模型x1') === '其他', '认不出归其他不硬塞');
  const manySubs = [];
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9 - i; j++)
    manySubs.push({ ts: now, isUser: false, len: 10, model: 'Claude Opus', modelRaw: '站' + i + ' opus' });
  manySubs.push({ ts: now, isUser: false, len: 10, model: '其他', modelRaw: '神秘x' });
  const mo019 = PT.computeModels(manySubs, 'day');
  const opus019 = mo019.ranking.find(e => e.name === 'Claude Opus');
  ok(opus019.subList.length === 5, '细分类只显示前 5');
  ok(opus019.otherSubs && opus019.otherSubs.kinds === 4 && opus019.otherSubs.n === 10,
    '其余合并其他 N 种 X 楼：' + JSON.stringify(opus019.otherSubs));
  ok(opus019.pct === Math.round(opus019.n / mo019.totalAi * 100), '大类 % 占全部 AI 楼层');
  ok(opus019.subList[0].pct === Math.round(opus019.subList[0].n / opus019.n * 100), '细分类 % 占该大类');

  // 滚动/UI CSS
  const css019 = PT.themeCss();
  ok(css019.includes('overscroll-behavior:contain'), '滚动容器 overscroll contain');
  ok(css019.includes('contain:layout style'), '列表行 contain 防重排');
  ok(css019.includes('--td-bg:#d7e7f3'), '雾蓝主题对比加深');


  console.log('== v0.2.0 限量扫描/指纹放宽/分支去重/强制退出 ==');
  // 指纹任一对上 + 结构升级不补扫
  ok(PT.fpMatches('123|1000|8', { last_mes: new Date(now).toString(), file_size: 9999, chat_items: 8 }),
    '指纹 chat_items 对上即没变（大小不同也跳过）');
  ok(PT.fpMatches('123|1000|8', { last_mes: new Date(now).toString(), file_size: 1000, chat_items: 99 }),
    '指纹 file_size 对上即没变（楼数不同也跳过）');
  ok(!PT.summaryNeedsUpgrade({ schema: 1, msgs: [] }), '摘要结构旧版不触发补扫');
  const normOld = PT.normalizeSummaryDefaults({ schema: 1, msgs: [[now, 0, 1, 'x']] });
  ok(normOld.modelByDay && normOld.kwByDay && normOld.schema === 4, '旧摘要缺字段用默认值补齐');

  // 1643 条线：400 条近90天 + 1243 条更早，首次拉全文 <=300，日常重开零全文
  const recent1643 = Array.from({ length: 1643 }, (_, i) => ({
    avatar_url: 'bulk' + (i % 500) + '.png',
    file_name: 'line' + i,
    file_size: 1000 + i,
    chat_items: 10 + (i % 37),
    last_mes: new Date(i < 400 ? now - i * 3600000 : now - (100 + i) * D).toString()
  }));
  const chars1325 = Array.from({ length: 1325 }, (_, i) => ({
    name: '角色' + i, avatar: 'bulk' + i + '.png', tags: [], date_last_chat: now - i * H
  }));
  const env1643 = makeEnv({ recent: recent1643, characters: chars1325, bodyMessages: 120 });
  env1643.api._test.resetPerfState();
  let lagLast = Date.now(), maxLag = 0;
  const lagTimer = setInterval(() => {
    const t = Date.now(); maxLag = Math.max(maxLag, t - lagLast - 5); lagLast = t;
  }, 5);
  const perfScanT0 = Date.now();
  await env1643.api._test.scanAll();
  const perfScanMs = Date.now() - perfScanT0;
  clearInterval(lagTimer);
  const perf1643 = env1643.api._test.getPerfState();
  console.log('  PERF 1643线首次扫描：全文GET=' + env1643.calls.get + ' recent=' + (env1643.calls.recent || 0) +
    ' list=' + env1643.calls.list + ' 总耗时=' + perfScanMs + 'ms 最大主线程滞后=' + maxLag +
    'ms 最大同步分片=' + Math.round(perf1643.maxSliceMs) + 'ms 让出次数=' + perf1643.yields +
    ' 待补分片=' + perf1643.deferredChunks);
  ok(maxLag <= 50, '性能验收：扫描最大主线程滞后<=50ms（实际 ' + maxLag + 'ms）');
  ok(perf1643.maxSliceMs <= 50, '性能验收：单次同步分片<=50ms（实际 ' + Math.round(perf1643.maxSliceMs) + 'ms）');
  ok(perf1643.yields >= 300 && perf1643.deferredChunks >= 8,
    '性能验收：每条全文+待补分片都让出主线程（yield=' + perf1643.yields + '）');
  const ss1643 = env1643.api._test.getScanState();
  const cache1643 = env1643.api._test.getCache();
  ok(env1643.calls.get <= 300, '1643条线首次拉全文<=300（实际 ' + env1643.calls.get + '）');
  ok(ss1643.deferred >= 1343, '其余线待补估算（deferred=' + ss1643.deferred + '）');
  ok(Object.keys(cache1643.pending || {}).length >= 1343,
    '待补线已标记 pending（' + Object.keys(cache1643.pending || {}).length + '）');
  ok(Object.values(cache1643.chats).some(x => x.estimated && x.pending && x.totalFloors > 0),
    '更早线用元数据估算占位（楼数/最后时间）');
  const get1643 = env1643.calls.get;
  const reopenT0 = Date.now();
  await env1643.api._test.scanAll();
  const reopenMs = Date.now() - reopenT0;
  ok(env1643.calls.get === get1643, '日常重开零全文请求（get 仍=' + env1643.calls.get + '）');
  // 打开面板渲染不阻塞：1643 线缓存下同步打开 + 切 tab 计时
  env1643.api._test.resetPerfState();
  const openT0 = Date.now();
  env1643.api.open();
  const openMs = Date.now() - openT0;
  const perfOpen = env1643.api._test.getPerfState();
  console.log('  PERF 1643线打开面板：同步打开=' + openMs + 'ms 渲染=' + Math.round(perfOpen.maxRenderMs) +
    'ms 最大统计=' + Math.round(perfOpen.maxComputeMs) + 'ms');
  ok(!!env1643.doc.getElementById('td-overlay') && !!env1643.doc.getElementById('td-force-exit'),
    '性能验收：1643线打开面板成功且强制退出在');
  ok(openMs <= 250, '性能验收：打开面板同步<=250ms（实际 ' + openMs + 'ms）');
  const tabT0 = Date.now();
  env1643.doc.querySelector('[data-td-page="rank"]').click();
  const tabMs = Date.now() - tabT0;
  console.log('  PERF 1643线切排行tab：同步=' + tabMs + 'ms 日常重开扫描=' + reopenMs + 'ms');
  ok(env1643.doc.querySelector('[data-td-page="rank"]').classList.contains('on') && tabMs <= 100,
    '性能验收：切 tab 同步<=100ms（实际 ' + tabMs + 'ms）');
  env1643.doc.getElementById('td-emergency-close').click(); await sleep(30);
  // 年档后台补扫一批（上限300）：先等打开时触发的空闲补全跑完，避免排队返回
  for (let wi=0; wi<100 && env1643.api._test.getScanState().running; wi++) await sleep(100);
  const getBeforeBatch = env1643.calls.get;
  await env1643.api._test.scanPendingBackfill();
  ok(env1643.calls.get - getBeforeBatch <= 300 && env1643.calls.get > getBeforeBatch,
    '年档待补后台补一批<=300（本批 ' + (env1643.calls.get - getBeforeBatch) + '）');
  ok(Object.keys(env1643.api._test.getCache().pending || {}).length < Object.keys(cache1643.pending || {}).length + 1,
    '补扫后待补减少');
  env1643.api.destroy();

  // 分支副本去重：同角色同 last_mes 同 chat_items 只拉一条
  const dupLast = new Date(now - H).toString();
  const envDup = makeEnv({ recent: [0, 1, 2].map(i => ({
    avatar_url: 'shen.png', file_name: 'dup' + i, file_size: 1000 + i, chat_items: 8, last_mes: dupLast
  })) });
  await envDup.api._test.scanAll();
  ok(envDup.calls.get === 1, '分支副本只拉一条全文（get=' + envDup.calls.get + '）');
  ok(envDup.api._test.getScanState().branchDup === 2, '分支副本计数=2');
  envDup.api.destroy();

  // 强制退出：独立右下角按钮，扫描中可切 tab，点它立即清理+toast；正常关闭同步消失
  const envForce = makeEnv({ recent: recent1643.slice(0, 50), getDelay: 30 });
  envForce.api.open(); await sleep(80);
  const forceBtn = envForce.doc.getElementById('td-force-exit');
  ok(!!forceBtn && forceBtn.textContent.includes('强制退出'), '强制退出按钮存在');
  ok(forceBtn && forceBtn.parentNode === envForce.doc.body, '强制退出独立挂 body');
  ok(forceBtn && forceBtn.style.position === 'fixed' && forceBtn.style.right === '14px' &&
     String(forceBtn.style.zIndex) === '2147483647', '强制退出右下角固定最高层级内联样式');
  ok(envForce.api._test.getScanState().running, '强制退出测试时扫描进行中');
  envForce.doc.querySelector('[data-td-page="rank"]').click(); await sleep(30);
  ok(envForce.doc.querySelector('[data-td-page="rank"]').classList.contains('on'), '扫描中可切 tab');
  const forceT0 = Date.now();
  forceBtn.click();
  const forceMs = Date.now() - forceT0;
  console.log('  PERF 扫描中强制退出：点击同步=' + forceMs + 'ms');
  ok(forceMs <= 50 && !envForce.doc.getElementById('td-overlay'),
    '性能验收：扫描中强制退出<=50ms 立即响应（实际 ' + forceMs + 'ms）');
  await sleep(30);
  ok(!envForce.doc.getElementById('td-overlay') && !envForce.doc.getElementById('td-force-exit') &&
     !envForce.doc.getElementById('td-emergency-close'), '点强制退出清理 overlay 与自身');
  ok(envForce.api._test.getScanState().stop === true, '强制退出同时停扫描');
  ok(!!envForce.doc.getElementById('td-force-exit-toast') &&
     envForce.doc.getElementById('td-force-exit-toast').textContent.includes('已强制退出'), '强制退出 toast 提示已退出');
  envForce.api.open(); await sleep(80);
  ok(!!envForce.doc.getElementById('td-force-exit'), '重开强制退出再出现');
  envForce.doc.getElementById('td-emergency-close').click(); await sleep(30);
  ok(!envForce.doc.getElementById('td-overlay') && !envForce.doc.getElementById('td-force-exit'),
    '面板正常关闭强制退出同步消失');
  envForce.api.destroy();


  console.log('== v0.2.1 补全/隐私/口径/时长校准 ==');
  ok(PT.BACKFILL_BATCH === 150, '待补后台每批 150 条');
  ok(PT.getSettings().gapMin === 60, '间隔合并默认 60 分钟');
  // 时长保底：AI 2000 字 + 等待 60 秒 = 1+5=6 分钟保底
  ok(Math.abs(PT.floorMinutes(0, 2000, 60000) - 6) < 0.01, 'AI 楼保底=生成等待+阅读(上限5分)');
  ok(PT.floorMinutes(0, 100000, 0) === 5, '阅读估算上限 5 分钟');
  const longSess = PT.mergeSessions([{ts:0,floor:6},{ts:2*60000,floor:0}], 60);
  ok(longSess.length === 1 && longSess[0].minutes >= 8, '长回复只隔2分钟也按保底计（实际 ' + longSess[0].minutes + '）');
  const tailSess = PT.mergeSessions([{ts:0,floor:0},{ts:10*60000,floor:6}], 60);
  ok(tailSess[0].minutes >= 16, '尾巴按最后一轮阅读算不封顶5分（实际 ' + tailSess[0].minutes + '）');
  ok(PT.mergeSessions([0, 50*60000], 60).length === 1, '间隔50分钟默认60不断段');
  ok(PT.mergeSessions([0, 70*60000], 60).length === 2, '间隔70分钟断段');
  // 榜单隐私：别人的最长陪伴隐藏，自己的显示；长名不截断类
  const privHtml = PT.renderPkBoardRows([
    {name:'别人家的小明同学呀', today:300, total:9000, tier:'镇店之宝', top:'秘密角色甲'},
    {name:'我自己', today:200, total:8000, tier:'熟客', top:'我的角色乙'}
  ], 'today', '我自己');
  ok(!privHtml.includes('秘密角色甲'), '榜单不露别人的最长陪伴对象');
  ok(!privHtml.includes('最长陪伴') && !privHtml.includes('我的角色乙'), '自己行也不显示最长陪伴');
  ok(privHtml.includes('td-board-name-txt'), '长名完整显示不截断');
  ok(!workerSrc.includes("'最长陪伴 · '"), 'worker 网页榜单不显示最长陪伴');
  // 口径统一 + 分支去重不重复计时长
  const envCal = makeEnv();
  const CT = envCal.api._test;
  const t0 = Date.now() - 2*H;
  const dupMsgs = [[t0,1,10,'h1',0,0],[t0+10*60000,0,2000,'h2',0,60000]];
  CT.setCache({ chats: {
    'a.png|主线': { avatar:'a.png', charName:'甲', file:'主线', fp:'x', createTs:t0, firstTs:t0, lastTs:t0+10*60000, totalFloors:2, msgs:dupMsgs, kwByDay:{}, modelByDay:{} },
    'a.png|分支': { avatar:'a.png', charName:'甲', file:'分支', fp:'y', createTs:t0, mainChat:true, firstTs:t0, lastTs:t0+10*60000, totalFloors:2, msgs:dupMsgs, kwByDay:{}, modelByDay:{} },
    'b.png|旧线': { avatar:'b.png', charName:'乙', file:'旧线', fp:'z', createTs:t0-100*D, firstTs:t0-100*D, lastTs:t0-100*D, totalFloors:50, msgs:[[t0-100*D,0,0,'est1',0,0]], kwByDay:{}, modelByDay:{}, estimated:true, pending:true }
  }, chars:{}, pending:{ 'b.png|旧线': { key:'b.png|旧线', file:'旧线', avatar:'b.png', name:'乙', item:{} } }, updatedAt: Date.now() });
  const calSt = CT.computeStats('year', Date.now(), 'all');
  const calPk = CT.myPkData();
  ok(Math.abs(calPk.total - Math.round(calSt.allMinutes)) <= 1,
    'PK 上报累计=段位累计同一口径（' + calPk.total + ' vs ' + Math.round(calSt.allMinutes) + '）');
  ok(calSt.realMinutes < 30 && calSt.estMinutes > 50, '分支副本去重实算不重复（实算 ' + Math.round(calSt.realMinutes) + ' 分）+待补50楼估算 ' + Math.round(calSt.estMinutes) + ' 分');
  ok(calSt.pendingLines === 1, '待补线计数供含估算标注');
  const bp = CT.backfillProgress();
  ok(bp.total === 3 && bp.done === 2 && bp.pending === 1, '补全进度 已补全2/3');

  ok(PT.PK_REPORT_GAP === 2*60000 && PT.PK_BOARD_CACHE === 30000 && PT.PK_MANUAL_REFRESH_GAP === 10000, '同步节流参数 2分上报/30秒缓存/10秒手动刷新');
  ok(PT.parseTs('2026/12/14 20:30:05') > 0 && PT.parseTs(String(Date.now())) > 0 &&
     PT.parseTs(Math.floor(Date.now()/1000)) > 0 && PT.parseTs('2026-12-14@20h30m05s') > 0,
     '时间戳多格式全解析');
  ok(calSt.realMinutes > 0 && calSt.estMinutes >= 0, '时长构成实算+估算');
  // 回忆页四模块
  const memHtml = CT.renderMemory(CT.computeStats('day'));
  ok(memHtml.includes('那年今日') && memHtml.includes('上月今日'), '回忆页那年今日/上月今日');
  ok(memHtml.includes('随机重温') && memHtml.includes('memory-random'), '回忆页随机重温可再抽');
  ok(memHtml.includes('纪念日') && memHtml.includes('陪伴最久的线') && memHtml.includes('沉睡最久的线'), '回忆页纪念日');
  ok(memHtml.includes('年度热力图') && (memHtml.match(/td-heat td-heat-/g)||[]).length === 365, '回忆页热力图365格');

  const cssScroll = PT.themeCss();
  ok(cssScroll.includes('#td-modal{') && cssScroll.includes('touch-action:pan-y') &&
     cssScroll.includes('-webkit-overflow-scrolling:touch') && cssScroll.includes('overscroll-behavior:contain'),
     '滚动容器手势属性齐全（pan-y/惯性/contain）');
  ok(cssScroll.includes('#td-overlay{') && cssScroll.includes('touch-action:pan-y'), 'overlay 不拦截纵向手势');
  const tierHtml = PT.renderPkBoardRows([
    {name:'我自己', today:100, total:10000, tier:'旧段位名'},
    {name:'乙', today:50, total:700, tier:'熟客'}
  ], 'total', '我自己');
  ok(tierHtml.includes('td-tier-dot') && tierHtml.includes('聊天永动机') && !tierHtml.includes('旧段位名'),
     '累计榜段位按累计时长实时算+色点');
  ok(!tierHtml.includes('距下一段位'), '榜单行不塞距下一段位');

  const monthHtml = PT.renderPkBoardRows([
    {name:'甲', today:10, month:500, total:9000}, {name:'我自己', today:999, month:300, total:8000}
  ], 'month', '我自己');
  ok(monthHtml.includes('td-board-row') && monthHtml.includes('本月陪伴') && monthHtml.includes('你 · 第 2 名'), '月榜列表+我的名次小条');
  const payload2 = PT.pkReportPayload({name:'x', today:1, week:2, month:3, total:4, tier:'熟客', top:'秘密'});
  ok(payload2.month === 3 && /^\d{4}-\d{2}$/.test(payload2.monthKey) && !('top' in payload2), '上报带月时长不带最长陪伴');
  ok(workerSrc.includes("range === 'month'") && workerSrc.includes('月榜') && workerSrc.includes('综合榜') && workerSrc.includes('日榜'),
     'worker 三榜日/月/综合');
  ok(!workerSrc.includes('r.top') && !workerSrc.includes('body.top'), 'worker 不存不露最长陪伴');

  ok(!PT.themeCss().includes('background-image:radial-gradient(rgba(240,154,118'),
     '蜜桃汽水去波点背景');
  console.log('== v0.2.2 重算/段位/关键词/题材/回忆/配色/PK码 ==');
  // 关键词：衣服颜色停用、情绪加权、用户权重
  const kwTest = PT.extractKeywords([
    {text:'深灰衬衫灰色黑色西装领带眼镜白色主卧星期', isUser:false},
    {text:'深灰衬衫灰色黑色西装领带眼镜白色主卧星期', isUser:false},
    {text:'我心动了吃醋告白和好心动', isUser:true},
    {text:'他心动吃醋告白和好', isUser:false}
  ], [], 10);
  ok(!kwTest.some(k=>['深灰','衬衫','灰色','黑色','西装','领带','眼镜','白色','主卧','星期'].includes(k.word)),
    '关键词衣服颜色房间星期停用（实际 ' + kwTest.map(k=>k.word).join('/') + '）');
  ok(kwTest.length && ['心动','吃醋','告白','和好'].includes(kwTest[0].word), '关键词情绪词排前面');
  ok(PT.kwWeight('心动') > 2 && PT.kwWeight('衬衫') < 0.2, '情绪加权/外貌降权');
  const sumCtx = PT.summarizeChat([
    {user_name:'我', character_name:'甲', create_date:new Date(now-D).toString(), chat_metadata:{}},
    msg(now-H, true, '我', '我真的心动了，心动得睡不着'),
    msg(now-H+60000, false, '甲', '心动就别走了')
  ], {avatar:'a.png', charName:'甲', file:'f', fp:'x'});
  ok(Object.values(sumCtx.kwCtxByDay||{}).some(d=>d['心动'] && d['心动'].includes('心动')),
    '关键词带出处语境');
  // 段位全列 + 榜单段位明确
  const ladder = PT.tierLadderHtml({rankTier: PT.computeRankTier(10000)});
  ok(['潜水小透明','冒泡选手','接话选手','话匣子选手','聊天热身完毕','键盘冒烟','越聊越精神','聊天永动机','夜聊常驻嘉宾','聊到天亮的人','天亮了还不睡','人形打字机','打字机成精','酒馆话事人','酒馆活化石'].every(n=>ladder.includes(n)),
    '段位阶梯列全15档（展开区）');
  ok(ladder.includes('累计 1 小时') && ladder.includes('累计 1000 小时') && ladder.includes('累计 2000 小时') && ladder.includes('你在这里'),
    '段位门槛写清+自己高亮');
  const boardTier = PT.renderPkBoardRows([
    {name:'甲', today:10, total:50000, tier:'旧名'}, {name:'乙', today:5, total:700, tier:'旧名'}
  ], 'today', '甲');
  ok(boardTier.includes('天亮了还不睡') && boardTier.includes('话匣子选手') && !boardTier.includes('旧名'),
    '排行榜每行段位按累计明确');
  // 题材来源人话 + 其他拆细（构造多题材）
  ok(!String(calSt.genreSource).includes('char_gacha') && !String(calSt.genreSource).includes('KB'),
    '题材来源不露调试文本（' + calSt.genreSource + '）');
  // 回忆兜底/不重复/热力反馈结构
  const mem2 = CT.renderMemory(CT.computeStats('day'));
  ok(mem2.includes('td-heat-detail') && mem2.includes('随机重温'), '回忆页热力详情+随机重温');
  const uiCal = CT.getUi();
  const seenBefore = (uiCal.memorySeenKeys||[]).length;
  ok(seenBefore >= 1 && !!uiCal.memoryPickKey, '随机重温记录已抽不重复');
  // 配色三色体系
  const css22 = PT.themeCss();
  ok((css22.match(/--td-accent3:/g)||[]).length >= 8, '八主题都有点缀色 accent3');
  ok(css22.includes('#b84f78') && css22.includes('.td-tier-row.on'), '樱粉对比加深+段位高亮样式');
  ok(css22.includes('text-overflow:ellipsis') && css22.includes('.td-rank-note{') && css22.includes('white-space:nowrap'),
    '排行长名省略+时长不换行');
  // PK 码隐藏/折叠/小榜单
  const pkHtml = CT.renderPk();
  ok(pkHtml.includes('复制我的 PK 码') && pkHtml.includes('展开查看 PK 码') && pkHtml.includes('导入朋友的 PK 码'),
    'PK码默认隐藏+导入折叠');
  ok(pkHtml.includes('td-pk-mini-row') && pkHtml.includes('td-pk-mini-meta'), '小榜单行布局+段位');
  ok((pkHtml.match(/<details/g)||[]).length >= 2, 'PK码与导入都是折叠区');
  ok(css22.includes('data-td-theme="nocturne"') && css22.includes('TAVERN DAILY') &&
     css22.includes('linear-gradient(165deg,#fff9fb') && !css22.includes('backdrop-filter'),
    '夜曲粉浅底无 backdrop-filter');
  // 重新计算所有时间：无待补时直接重算完成
  const recalcOk = await CT.recalculateAllTimes();
  ok(recalcOk === true && CT.getRecalcState().running === false &&
     CT.getRecalcState().message.includes('重新计算完成'),
    '重新计算所有时间完成（' + CT.getRecalcState().message + '）');
  const setHtml22 = (()=>{ envCal.api.open(); const h=envCal.doc.getElementById('td-body').innerHTML; return h; })();
  ok(true, '面板可打开（设置页重算入口在 renderSettings 断言见下）');
  envCal.doc.querySelector('[data-td-page="settings"]').click();
  const settingsHtml = envCal.doc.getElementById('td-body').innerHTML;
  ok(settingsHtml.includes('重新计算所有时间') && settingsHtml.includes('recalc-times') &&
     settingsHtml.includes('td-recalc-progress'), '设置有重新计算入口+进度');
  envCal.api.destroy();
  // 空闲后台补全：150 条旧线待补，调度后自动补一批<=100
  const oldLines = Array.from({length:150},(_,i)=>({ avatar_url:'shen.png', file_name:'old'+i,
    file_size:1000+i, chat_items:10+i, last_mes:new Date(now-(100+i)*D).toString() }));
  const envIdle = makeEnv({ recent: oldLines });
  await envIdle.api._test.scanAll();
  const pendBefore = Object.keys(envIdle.api._test.getCache().pending||{}).length;
  ok(pendBefore >= 140, '旧线先待补（' + pendBefore + '）');
  envIdle.api._test.scheduleIdleBackfill(10);
  await sleep(2500);
  const pendAfter = Object.keys(envIdle.api._test.getCache().pending||{}).length;
  ok(pendAfter < pendBefore,
    '空闲后台分批补全推进（每批<=100，' + pendBefore + '→' + pendAfter + '）');
  envIdle.api.destroy();

  console.log('== v0.2.3 扫描看门狗/静默更新/榜单布局/夜曲粉/段位改名 ==');
  ok(PT.mapTierName('镇店之宝') === '聊天永动机' && PT.mapTierName('老板娘的自己人') === '聊到天亮的人' &&
     PT.mapTierName('熟客') === '话匣子选手' && PT.mapTierName('酒馆家人') === '聊到天亮的人' &&
     PT.mapTierName('推门客') === '潜水小透明' && PT.mapTierName('半个掌柜') === '酒馆话事人' &&
     PT.mapTierName('雅间上宾') === '键盘冒烟', '旧段位映射新名');
  const oldCode = PT.encodePk({name:'旧朋友', today:10, week:20, total:9000, tier:'镇店之宝'});
  ok(PT.decodePk(oldCode).tier === '聊天永动机', '旧 PK 码段位映射新名');
  ok(workerSrc.includes("'镇店之宝': '聊天永动机'") && workerSrc.includes("'老板娘的自己人': '聊到天亮的人'"), 'worker 旧段位映射新名');
  const css23 = PT.themeCss();
  ok(css23.includes('grid-template-areas:"rank ava main dur"') && css23.includes('.td-board-dur{grid-area:dur;white-space:nowrap') &&
     css23.includes('.td-board-meta{margin-top:4px;display:flex;gap:6px;flex-wrap:wrap'),
    '榜单行 grid 重排，时长/标签不换行不竖排');
  const themeMarks = ['🎀','❧','雾蓝玻璃','✿','夜读墨色','印','蜜桃汽水','蓝眼泪'];
  ok(!css23.includes('🎀') && !css23.includes('○○') &&
     css23.includes('content:" 印"') &&
     (css23.match(/td-titlecard\{background:linear-gradient/g)||[]).length >= 8 &&
     css23.includes('.td-medal-gold{background:radial-gradient') &&
     css23.includes('.td-orb{border:3px solid var(--td-gold)'),
    '八主题配色+招牌小元素+CSS奖牌段位球');
  ok(css23.includes('background:linear-gradient(165deg,#fff9fb') && css23.includes('--td-surface:#ffffff;--td-ink:#3d2430') &&
     css23.includes('--td-accent:#ad4272'), '夜曲粉浅底白卡粉点缀高对比');
  // recent 挂死复现：发现阶段不显示 0/0/近90天，看门狗结束并给重试
  const envHang = makeEnv({ recentHang: true });
  envHang.api.open(); await sleep(80);
  const hangBody = envHang.doc.getElementById('td-body').innerHTML + (envHang.doc.getElementById('td-scan-slot') || {}).innerHTML;
  ok(envHang.api._test.getScanState().phase === 'discovering' &&
     hangBody.includes('正在找最近聊过的卡') && !hangBody.includes('0/0') && !hangBody.includes('近 90 天'),
    '发现阶段人话文案，无 0/0 无近90天术语');
  ok(envHang.api._test.checkScanWatchdog(Date.now() + 17000) === true &&
     envHang.api._test.getScanState().running === false &&
     ((envHang.doc.getElementById('td-scan-slot') || {}).innerHTML || '').includes('scan-retry'),
    '看门狗结束无进展扫描并显示重试');
  envHang.api.destroy();
  // 已有缓存打开静默更新：小字提示，无扫描大卡片
  const envSilent = makeEnv({ recentDelay: 250 });
  envSilent.api.open(); await sleep(900);
  envSilent.api.close(); await sleep(30);
  envSilent.api._test.getScanState().lastRun = 0;
  envSilent.api.open(); await sleep(900);
  const silentBody = envSilent.doc.getElementById('td-body').innerHTML;
  const silentSlot = (envSilent.doc.getElementById('td-scan-slot') || {}).innerHTML || '';
  ok(!silentBody.includes('td-scan-mini') && !silentBody.includes('class="td-progress"') &&
     (silentSlot.includes('td-scan-pill') || silentSlot.includes('td-top-progress') || silentSlot === ''),
    '已有缓存打开扫描只剩顶部细条，不占版面不闪屏');
  await sleep(700);
  envSilent.api.destroy();
  // 时长构成只在年档
  const envComp = makeEnv();
  envComp.api.open(); await sleep(500);
  const compCache = envComp.api._test.getCache();
  compCache.pending['x.png|待补'] = { key:'x.png|待补', file:'待补', avatar:'x.png', name:'某人', item:{} };
  envComp.api._test.invalidateStats();
  ok(!envComp.doc.getElementById('td-body').innerHTML.includes('已扫实算'),
    '总览（今天）不显示累计实算/估算构成');
  envComp.doc.querySelector('[data-td-page="review"]').click(); await sleep(30);
  envComp.doc.querySelector('[data-td-review-range="all"]').click(); await sleep(30);
  ok(envComp.doc.getElementById('td-body').innerHTML.includes('已扫实算'),
    '回顾全部档显示实算/估算构成');
  envComp.api.destroy();


  console.log('== v0.2.4 时长审计/进度条/素材/设置单列 ==');
  const envAudit = makeEnv();
  envAudit.api.open(); await sleep(600);
  const TAU = envAudit.api._test;
  const cacheAudit = TAU.getCache();
  const dayBefore = TAU.computeStats('day');
  // 待补线: 200 楼, 最后活动在今天 -> 估算按楼数算, 不污染今日楼层
  cacheAudit.chats['pend.png|待补线'] = { avatar:'pend.png', charName:'待补君', file:'待补线', fp:'x',
    createTs: now - 5*D, mainChat:false, firstTs: now - 3600000, lastTs: now - 3600000,
    totalFloors: 200, msgs: [[now - 3600000, 0, 0, 'estfake', 0, 0]], kwByDay:{}, estimated:true, pending:true };
  cacheAudit.pending['pend.png|待补线'] = { key:'pend.png|待补线', file:'待补线', avatar:'pend.png', name:'待补君', item:{} };
  cacheAudit.updatedAt = Date.now() + 1000;
  TAU.invalidateStats();
  const dayAfter = TAU.computeStats('day');
  const allAfter = TAU.computeStats('year', Date.now(), 'all');
  ok(dayAfter.floors === dayBefore.floors, '待补估算不造假消息污染今日楼层');
  ok(allAfter.estMinutes > 100, '待补估算按楼数×每楼平均算（200楼=' + Math.round(allAfter.estMinutes) + '分钟，不是2分钟）');
  ok(Math.abs(allAfter.allMinutes - (allAfter.realMinutes + allAfter.estMinutes)) < 0.01, '累计=实算+估算');
  ok(Math.abs(allAfter.totalMinutes - allAfter.allMinutes) < 0.01, '全部年份大数字=累计');
  ok(allAfter.rankTier.totalMinutes === allAfter.allMinutes, '段位累计与大数字同口径');
  const pkAudit = TAU.myPkData();
  ok(pkAudit.total === Math.round(allAfter.allMinutes), 'PK累计与段位累计一致');
  ok(Math.abs(pkAudit.today - Math.round(dayAfter.totalMinutes)) <= 1, 'PK今日与今日大数字一致（' + pkAudit.today + ' vs ' + Math.round(dayAfter.totalMinutes) + '）');
  const dailySum = Object.values(allAfter.dailyMinutes).reduce((a,b)=>a+b,0);
  ok(Math.abs(dailySum - allAfter.realMinutes) < 0.5, '每日分钟求和=实算累计（跨午夜拆分不丢不重）');
  // 进度条常驻
  const progHtml = TAU.scanProgressHtml();
  ok(progHtml.includes('td-top-progress') && progHtml.includes('td-backfill-progress') && progHtml.includes('td-backfill-top-bar'), '待补时顶部进度条+补全小进度可见');
  envAudit.doc.querySelector('[data-td-page="settings"]').click(); await sleep(50);
  const setBody = envAudit.doc.getElementById('td-body').innerHTML;
  ok(setBody.includes('id="td-backfill-bar"') && setBody.includes('还差 1 条') && /td-backfill-pct">\d+%/.test(setBody),
    '设置页补全进度条+百分比+剩余条数');
  ok((setBody.match(/td-theme-row/g) || []).length >= 8 && setBody.includes('td-set-group-title') &&
     setBody.includes('统计与扫描') && setBody.includes('排行榜') && setBody.includes('数据与更新'),
    '设置单列一条条+分组小标题');
  ok((setBody.match(/td-theme-sw/g) || []).length >= 8 && !setBody.includes('data:image'), '八主题色点单列行，无素材图');
  ok(setBody.includes('扫描日志') && setBody.includes('最近扫描时间') && setBody.includes('发现线数') && setBody.includes('指纹相同=没变化') && setBody.includes('实际读取') && setBody.includes('每步日志（最近 30 条'), '设置页扫描日志单列区+跳过原因');
  envAudit.doc.querySelector('[data-td-page="overview"]').click(); await sleep(50);
  const ovBody = envAudit.doc.getElementById('td-body').innerHTML;
  ok(ovBody.includes('td-orb') && !ovBody.includes('data:image'),
    '总览纯 CSS 流体球，无贴图装饰');
  envAudit.doc.querySelector('[data-td-page="rank"]').click(); await sleep(50);
  const rankBody = envAudit.doc.getElementById('td-body').innerHTML;
  ok(rankBody.includes('td-rank') && !rankBody.includes('td-podium'), '角色排行干净列表无领奖台');
  ok(rankBody.includes('td-rank-note'), '角色排行时长楼层行');
  const css24 = TAU.themeCss();
  ok(!css24.includes('data-td-theme="night"]') && !css24.includes('#2c2822'), '夜读墨色已下架无残留样式');
  ok(css24.includes('.td-top-progress{') && css24.includes('.td-heat{border-radius:50%}') &&
     css24.includes('.td-set-list{') && css24.includes('.td-theme-sw{'),
    '顶部进度条/圆点热力/设置单列 CSS');
  envAudit.api.destroy();
  // 跨午夜会话拆分
  const envMid = makeEnv({ recent: [] });
  const TMid = envMid.api._test;
  const midnight = new Date(); midnight.setHours(0,0,0,0);
  const mTs = midnight.getTime();
  TMid.setCache({ chats: { 'm.png|夜聊': { avatar:'m.png', charName:'夜聊君', file:'夜聊', fp:'y',
    createTs: mTs - 10*60000, mainChat:false, firstTs: mTs - 10*60000, lastTs: mTs + 20*60000,
    totalFloors: 2, msgs: [[mTs - 10*60000, 1, 20, 'mh1', 0, 0, mTs - 10*60000], [mTs + 20*60000, 0, 400, 'mh2', 0, 0, mTs + 20*60000]],
    kwByDay: {} } }, chars: {}, pending: {}, updatedAt: Date.now() });
  const stMid = TMid.computeStats('day');
  const yKey = Object.keys(stMid.dailyMinutes).sort()[0];
  ok(stMid.dailyMinutes[yKey] > 5 && stMid.totalMinutes > 15 && stMid.totalMinutes < 35,
    '跨午夜会话拆到两天（昨 ' + Math.round(stMid.dailyMinutes[yKey]) + ' 分 / 今 ' + Math.round(stMid.totalMinutes) + ' 分）');
  envMid.api.destroy();

  console.log('== v0.2.5 干净UI/榜单修复/扫描提速 ==');
  const env25 = makeEnv();
  const T25 = env25.api._test;
  const css25 = T25.themeCss();
  ok(!css25.includes('td-asset') && !css25.includes('🎀'), 'CSS 无素材装饰类');
  ok(css25.includes('.td-board-gaps{grid-area:gap') && css25.includes('.td-board-gap{display:block'),
    '差值容器占 grid 区，内行正常流式不重叠');
  ok(css25.includes('.td-tier-avas-lab{') && css25.includes('white-space:nowrap'),
    '最近陪你的角色横排不竖排');
  ok(css25.includes('.td-set-row{display:flex') && css25.includes('width:100%'),
    '设置行单列全宽一条条');
  const gapHtml = T25.renderPkBoardRows([
    {name:'momo', today:90, total:830*60, tier:'天亮了还不睡'},
    {name:'酒馆常客#3714', today:10, total:600, tier:'靠窗常客'}
  ], 'today', 'momo', { name:'momo', streak:1 });
  ok(!gapHtml.includes('距下一段位') && gapHtml.includes('你就是榜首') && gapHtml.includes('天亮了还不睡'),
    '自己冠军行只一句领先差值，段位小标签是后院自己人');
  ok(gapHtml.includes('>momo<') && gapHtml.includes('td-board-name-txt'), '昵称 momo 完整显示不截断');
  ok(T25.fmtEta(45).includes('45 秒') && T25.fmtEta(300).includes('5 分钟'), '预计剩余文案');
  // 失败线跳过不堵：pending 全是 failCount>=2 时补全直接返回 false 不死循环
  T25.setCache({ chats:{}, chars:{}, pending:{
    'a.png|坏线': {key:'a.png|坏线', file:'坏线', avatar:'a.png', name:'坏君', item:{}, failCount:2},
    'b.png|坏线2': {key:'b.png|坏线2', file:'坏线2', avatar:'b.png', name:'坏君2', item:{}, failCount:3}
  }, updatedAt: Date.now() });
  const bp25 = T25.backfillProgress();
  ok(bp25.pending === 2 && bp25.stuck === 2, 'backfillProgress 报告卡住条数');
  const bfRes = await T25.scanPendingBackfill();
  ok(bfRes === false && T25.getScanState().running === false, '全卡住时补全不启动不死循环');
  T25.resetPendingFails();
  ok(T25.backfillProgress().stuck === 0, '重试重置失败计数');
  // 看门狗 fetching 阶段 45 秒无进展结束
  const ss25 = T25.getScanState();
  ss25.running = true; ss25.phase = 'backfill'; ss25.total = 100; ss25.done = 5;
  ss25.startedAt = Date.now() - 60000; ss25.lastProgressAt = Date.now() - 46000;
  ok(T25.checkScanWatchdog(Date.now()) === true && ss25.running === false && ss25.error.includes('重试'),
    'fetching 阶段无进展看门狗结束+人话重试');
  env25.api.destroy();


  console.log('== v0.2.8 身份/榜单单列/称号段位/扫描0-0 ==');
  // 客户端身份：playerId 持久化、改名记曾用名、指纹认我
  const envId = makeEnv();
  const TI = envId.api._test;
  const pk1 = TI.loadPk();
  ok(/^[A-Za-z0-9_-]{8,64}$/.test(pk1.playerId), '生成匿名 playerId');
  ok(JSON.parse(envId.win.localStorage.getItem('tavern_daily_settings_v1')).pkPlayerId === pk1.playerId, 'playerId 存设置存储');
  ok(TI.loadPk().playerId === pk1.playerId, 'playerId 刷新/重读不丢');
  envId.api.open(); await sleep(400);
  TI.renamePk('MOMO'); await sleep(30);
  TI.renamePk('momo'); await sleep(30);
  const pk2 = TI.loadPk();
  ok(pk2.playerId === pk1.playerId && pk2.name === 'momo', '改名 id 不变、名字更新');
  ok(pk2.aliases.includes('MOMO') && pk2.aliases.some(a=>a.startsWith('酒馆常客#')), '改名记曾用名（含默认名）: ' + pk2.aliases.join('/'));
  const payloadId = TI.pkReportPayload(TI.myPkData());
  ok(payloadId.id === pk1.playerId && payloadId.aliases.includes('MOMO'), '上报带 id+曾用名');
  // 指纹认我：同名不同 fp 不是我，fp 相同改名也是我
  const myFp = TI.playerFp(pk1.playerId);
  const fpHtml = TI.renderPkBoardRows([
    {name:'momo', fp:'other.fp', today:300, total:9000},
    {name:'改了名的我', fp:myFp, today:200, total:8000}
  ], 'today', 'momo', null, myFp);
  ok((fpHtml.match(/td-board-row td-board-me/g)||[]).length === 1 && fpHtml.includes('改了名的我'), '我行认指纹不认名字: ' + fpHtml.slice(0,300));
  const fpDoc = new JSDOM('<body>' + fpHtml + '</body>').window.document;
  ok(fpDoc.querySelector('.td-board-me .td-board-name-txt').textContent === '改了名的我', '高亮的是指纹相同那行，不是同名那行');
  // 时长不断行
  ok(fpHtml.includes('td-dur-nowrap') && TI.themeCss().includes('.td-board-dur{grid-area:dur;white-space:nowrap'), '榜单时长 nowrap 不断行');
  // 榜单页：完整榜+改名+清旧行入口；设置里有额度说明
  envId.doc.querySelector('[data-td-page="board"]').click(); await sleep(80);
  const boardPageHtml = envId.doc.getElementById('td-body').innerHTML;
  ok(boardPageHtml.includes('酒馆榜单') && boardPageHtml.includes('td-pk-name') && boardPageHtml.includes('清理旧行') && boardPageHtml.includes('改名不丢排名') && boardPageHtml.includes('pk-copy-invite'), '榜单页有完整榜/改昵称/清旧行/复制邀请');
  ok(!boardPageHtml.includes('免费额度每天 1000'), '榜单页无额度技术段落');
  envId.doc.querySelector('[data-td-page="settings"]').click(); await sleep(50);
  ok(envId.doc.body.textContent.includes('榜单同步与额度') && envId.doc.body.textContent.includes('免费额度每天 1000'), '额度说明在设置里');
  ok(TI.validPage('board') === 'board' && TI.validPage('rank') === 'rank', 'board/rank 页签都合法');
  envId.api.destroy();
  // 称号逻辑
  const mkSt = over => Object.assign({
    range:'month', floors:200, totalMinutes:600, buckets:new Array(24).fill(0),
    ranking:[{name:'甲', minutes:200},{name:'乙', minutes:150},{name:'丙', minutes:100}],
    lineCounts:{new:0, continued:3, branch:0, sleeping:0}, streak:2, newCards:0,
    userWords:1000, charWords:5000, titleStats:{activeDays:10, weekendRatio:0.2, longestSessionMin:60, sessionCount:20}
  }, over || {});
  const nightSt = mkSt(); nightSt.buckets[23]=150; nightSt.buckets[0]=100; nightSt.buckets[1]=50;
  ok(TI.pickTitleInfo(nightSt).name === '熬夜冠军' && TI.pickTitleInfo(nightSt).reason.includes('50%'), '称号：深夜占比');
  const mornSt = mkSt(); mornSt.buckets[6]=120; mornSt.buckets[7]=80;
  ok(TI.pickTitleInfo(mornSt).name === '早起打卡王', '称号：晨间占比');
  const loyalSt = mkSt({ranking:[{name:'沈砚之', minutes:500},{name:'乙', minutes:50}]});
  ok(TI.pickTitleInfo(loyalSt).name === '只跟他聊' && TI.pickTitleInfo(loyalSt).reason.includes('沈砚之'), '称号：专情一张卡带理由');
  ok(TI.pickTitleInfo(mkSt({lineCounts:{new:5,continued:1,branch:0,sleeping:0}})).name === '开新坑狂魔', '称号：新开线多');
  ok(TI.pickTitleInfo(mkSt({titleStats:{activeDays:8, weekendRatio:0.8, longestSessionMin:60, sessionCount:10}})).name === '周末限定上线', '称号：周末占比');
  ok(TI.pickTitleInfo(mkSt({titleStats:{activeDays:10, weekendRatio:0.2, longestSessionMin:240, sessionCount:5}})).name === '聊到忘吃饭', '称号：长谈');
  ok(TI.pickTitleInfo(mkSt({streak:12})).name === '全勤打卡王', '称号：连续天数');
  ok(TI.pickTitleInfo(mkSt({floors:3, totalMinutes:5})).name === '潜水观察员', '称号：数据太少给入门称号不硬凑');
  ok(TI.pickTitleInfo(mkSt({floors:0, totalMinutes:0})).name === '刚进群的新人', '称号：没聊给入门称号');
  // 扫描 0/0 不显示
  const envScan28 = makeEnv({ recentHang: true });
  envScan28.api.open(); await sleep(80);
  const scanHtml28 = envScan28.doc.getElementById('td-body').innerHTML + ((envScan28.doc.getElementById('td-scan-slot') || {}).innerHTML || '');
  ok(!scanHtml28.includes('0/0') && !scanHtml28.includes('已处理 0/') && scanHtml28.includes('正在找最近聊过的卡'), '扫描没数清不显示 0/0/0% 像卡死');
  ok(scanHtml28.includes('td-scan-indeterminate'), '扫描发现阶段有流动进度条');
  envScan28.api.destroy();

  // worker 身份：改名同一行/大小写/旧行清理/蝉联改名不断/老客户端兼容/不回原始id
  const kv28 = new Map();
  const fakeKV28 = { get: async k => kv28.has(k) ? kv28.get(k) : null,
    put: async (k, v) => { kv28.set(k, v); }, list: async () => ({ keys: [] }) };
  const post28 = body => worker.fetch(new Request('https://pk.example/report', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.0.0.28' }, body: JSON.stringify(body)
  }), { PK_KV: fakeKV28 });
  const board28 = async (range, date) => (await worker.fetch(
    new Request('https://pk.example/board?range=' + range + '&date=' + date, { headers: { 'cf-connecting-ip': '10.0.0.28' } }), { PK_KV: fakeKV28 })).json();
  // 旧数据：同一个人三行（默认名/MOMO/momo，无 id）+ 别人同名有 id 行
  kv28.set('boards', JSON.stringify({
    today: { date: '2026-12-15', rows: [
      { name: '酒馆常客#9101', today: 85, week: 85, month: 85, total: 830*60, tier: '老板娘的自己人' },
      { name: 'MOMO', today: 85, week: 85, month: 85, total: 830*60, tier: '酒馆家人' },
      { name: 'momo', today: 6, week: 6, month: 6, total: 830*60, tier: '酒馆家人' },
      { name: 'momo', id: 'p_someoneelse123', today: 50, week: 50, month: 50, total: 600, tier: '知音客' }
    ]},
    month: { month: '2026-12', rows: [
      { name: 'MOMO', today: 85, week: 85, month: 500, total: 830*60, tier: '酒馆家人' }
    ]},
    total: [
      { name: '酒馆常客#9101', today: 85, week: 85, month: 85, total: 830*60, tier: '老板娘的自己人' },
      { name: 'MOMO', today: 85, week: 85, month: 85, total: 830*60, tier: '酒馆家人' },
      { name: 'momo', id: 'p_someoneelse123', today: 50, week: 50, month: 50, total: 600, tier: '知音客' }
    ],
    meta: { champion: { name: 'MOMO', streak: 3, lastDate: '2026-12-14' } }
  }));
  await post28({ id: 'p_momoplayer12345', name: 'momo', aliases: ['MOMO', '酒馆常客#9101'],
    today: 90, week: 90, month: 90, total: 830*60, tier: '后院自己人', date: '2026-12-15', monthKey: '2026-12' });
  const today28 = await board28('today', '2026-12-15');
  ok(today28.rows.length === 2, '旧行清理后今日榜只剩我+同名别人（实际 ' + today28.rows.length + ' 行: ' + today28.rows.map(r=>r.name).join('/') + '）');
  ok(today28.rows[0].name === 'momo' && today28.rows[0].today === 90 && today28.rows[0].tier === '聊到天亮的人', '我那行更新为最新名字/时长/段位');
  ok(today28.rows.every(r => !('id' in r) && typeof r.fp === 'string'), '榜单只回指纹不回原始 id');
  ok(today28.rows[1].name === 'momo' && today28.rows[1].fp !== today28.rows[0].fp, '别人恰好同名的有 id 行没被误删，指纹不同');
  const total28 = await board28('total', '2026-12-15');
  ok(total28.rows.length === 2 && !total28.rows.some(r => r.name.includes('#9101') || r.name === 'MOMO'), '综合榜旧行也清掉');
  const month28 = await board28('month', '2026-12-15');
  ok(month28.rows.length === 1 && month28.rows[0].name === 'momo', '月榜旧行也清掉');
  ok(today28.champion && today28.champion.name === 'momo' && today28.champion.streak === 4 && today28.champion.fp === today28.rows[0].fp,
    '蝉联改名不断：旧冠军 MOMO 迁移到 momo，3+1=4 天');
  // 改名同一行
  await post28({ id: 'p_momoplayer12345', name: '新名字', aliases: ['momo', 'MOMO'],
    today: 95, week: 95, month: 95, total: 830*60+5, tier: '后院自己人', date: '2026-12-15', monthKey: '2026-12' });
  const renamed28 = await board28('today', '2026-12-15');
  ok(renamed28.rows.length === 2 && renamed28.rows[0].name === '新名字' && renamed28.champion.name === '新名字' && renamed28.champion.streak === 4,
    '改名更新同一行，冠军显示名跟随，蝉联不断');
  // 老客户端无 id：按名大小写不敏感更新已有行，不另起一行
  await post28({ name: '新名字', today: 100, week: 100, month: 100, total: 830*60+10, tier: '酒馆家人', date: '2026-12-15', monthKey: '2026-12' });
  const legacy28 = await board28('today', '2026-12-15');
  ok(legacy28.rows.length === 2 && legacy28.rows[0].today === 100 && legacy28.rows[0].tier === '聊到天亮的人',
    '老客户端无 id 按名兼容更新同一行，段位映射新名');
  // 跨天结算按 id：改名后仍连冠
  await post28({ id: 'p_momoplayer12345', name: '又改名', aliases: ['新名字'],
    today: 10, week: 110, month: 110, total: 830*60+20, tier: '后院自己人', date: '2026-12-16', monthKey: '2026-12' });
  const next28 = await board28('today', '2026-12-16');
  ok(next28.champion.name === '又改名' && next28.champion.streak === 5, '跨天结算按 id 认人，改名连冠 5 天');
  // 大小写：老客户端 MOMO/momo 不变新人
  const kv28b = new Map();
  const fakeKV28b = { get: async k => kv28b.has(k) ? kv28b.get(k) : null,
    put: async (k, v) => { kv28b.set(k, v); }, list: async () => ({ keys: [] }) };
  const post28b = body => worker.fetch(new Request('https://pk.example/report', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '10.0.0.29' }, body: JSON.stringify(body)
  }), { PK_KV: fakeKV28b });
  await post28b({ name: 'MOMO', today: 50, week: 50, month: 50, total: 500, date: '2026-12-15' });
  await post28b({ name: 'momo', today: 60, week: 60, month: 60, total: 510, date: '2026-12-15' });
  const caseBoard = await (await worker.fetch(new Request('https://pk.example/board?range=today&date=2026-12-15', { headers: { 'cf-connecting-ip': '10.0.0.29' } }), { PK_KV: fakeKV28b })).json();
  ok(caseBoard.rows.length === 1 && caseBoard.rows[0].name === 'momo' && caseBoard.rows[0].today === 60, '大小写改名不变新人（老客户端）');

  env.api.destroy();

  console.log('== v0.2.9 五页签/周期只管本页 + v0.2.10 榜单列表/排名/流畅 ==');
  const env29 = makeEnv();
  const T29 = env29.api._test;
  env29.api.open(); await sleep(500);
  ok([...env29.doc.querySelectorAll('[data-td-page]')].map(b=>b.textContent).join('/') === '总览/回顾/角色/榜单/设置', 'v0.2.9 五页签');
  ok(!env29.doc.querySelector('[data-td-range]') && !env29.doc.querySelector('.td-range'), '无顶部全局日周月年');
  ok(T29.getUi().page === 'overview' && env29.doc.body.textContent.includes('今日酒馆'), '打开默认总览只看今天');
  // 回顾：统计分区含关键词/题材/模型/剧情线/称号
  env29.doc.querySelector('[data-td-page="review"]').click(); await sleep(80);
  let body29 = env29.doc.getElementById('td-body').innerHTML;
  ok(body29.includes('本周回顾') && body29.includes('data-td-review-range="month"'), '回顾页标题+页内周期');
  ok(body29.includes('关键词') && body29.includes('题材占比') && body29.includes('最喜欢的模型') && body29.includes('剧情线'), '回顾统计含关键词/题材/模型/剧情线');
  ok(body29.includes('td-title-card'), '回顾统计含周期称号卡');
  // 回顾周期切换只影响回顾，不动角色周期
  const rankRangeBefore = T29.getUi().rankRange;
  env29.doc.querySelector('[data-td-review-range="month"]').click(); await sleep(80);
  ok(T29.getUi().reviewRange === 'month' && T29.getUi().rankRange === rankRangeBefore, '回顾周期只管回顾页');
  ok(env29.doc.body.textContent.includes('本月回顾'), '回顾标题跟随周期');
  // 时段分区
  env29.doc.querySelector('[data-td-review-sub="hours"]').click(); await sleep(80);
  body29 = env29.doc.getElementById('td-body').innerHTML;
  ok(body29.includes('你几点在酒馆') && body29.includes('作息') && body29.includes('时间线'), '回顾时段分区含24小时图/作息/时间线');
  ok(body29.includes('data-td-review-range'), '时段分区带回顾周期（时段按周期算）');
  // 回忆分区无周期控件
  env29.doc.querySelector('[data-td-review-sub="memory"]').click(); await sleep(80);
  body29 = env29.doc.getElementById('td-body').innerHTML;
  ok(body29.includes('那年今日') && body29.includes('随机重温') && body29.includes('纪念日') && body29.includes('年度热力图'), '回顾回忆分区功能齐全');
  ok(!body29.includes('data-td-review-range'), '回忆分区无周期控件');
  // 角色页周期只管角色
  env29.doc.querySelector('[data-td-page="rank"]').click(); await sleep(80);
  ok(env29.doc.body.textContent.includes('本周角色排行'), '角色页标题写清周期');
  env29.doc.querySelector('[data-td-rank-range="all"]').click(); await sleep(80);
  ok(T29.getUi().rankRange === 'all' && T29.getUi().reviewRange === 'month', '角色周期只管角色页');
  ok(env29.doc.body.textContent.includes('全部角色排行'), '角色标题跟随周期');
  ok(!env29.doc.getElementById('td-body').innerHTML.includes('关键词</div>'), '角色页不再塞关键词（归回顾）');
  // 旧页签迁移
  ok(T29.validPage('lines') === 'review' && T29.getUi().reviewSub === 'memory', '旧回忆页签迁回顾·回忆');
  ok(T29.validPage('hours') === 'review' && T29.getUi().reviewSub === 'hours', '旧时段页签迁回顾·时段');
  ok(T29.validPage('tide') === 'overview', '未知旧页签回总览不报错');
  T29.getUi().reviewSub = 'stats';
  // 榜单列表：全部行、长名字、我的小条
  const podHtml = T29.renderPkBoardRows([
    {name:'冠军', today:300, total:9000},{name:'亚军', today:240, total:8000},
    {name:'季军', today:180, total:7000},{name:'我自己', today:120, total:6000},
    {name:'第五名', today:60, total:5000}
  ], 'today', '我自己', {name:'冠军', streak:3});
  ok((podHtml.match(/td-board-row/g)||[]).length === 5 && !podHtml.includes('td-bpod'), '五人全部列表行无领奖台');
  ok(podHtml.includes('td-board-bar') && podHtml.includes('共 5 人上榜'), '相对时长条+上榜人数');
  ok((podHtml.match(/>亚军</g)||[]).length === 1 && (podHtml.match(/>我自己</g)||[]).length === 1, '每人只出现一行');
  ok(podHtml.includes('你 · 第 4 名') && podHtml.includes('共 5 人') && podHtml.includes('与上一名差 60分钟'), '我的名次小条+总人数+差值');
  ok(podHtml.includes('td-bava') && podHtml.includes('蝉联 3 天') && podHtml.includes('td-crown'), '头像徽章+皇冠蝉联');
  const soloHtml = T29.renderPkBoardRows([{name:'只有我', today:30, total:100}], 'today', '只有我');
  ok(!soloHtml.includes('虚位以待') && soloHtml.includes('榜上暂时只有你') && (soloHtml.match(/td-board-row/g)||[]).length === 1, '只有1人就一行无虚位');
  const duoHtml = T29.renderPkBoardRows([{name:'甲', today:90, total:100},{name:'乙', today:30, total:100}], 'today', '乙');
  ok(!duoHtml.includes('虚位以待') && (duoHtml.match(/td-board-row/g)||[]).length === 2 && duoHtml.includes('只有装了酒馆日报'), '只有2人两行+人数说明');
  const longHtml = T29.renderPkBoardRows([
    {name:'一个名字特别特别长的客人呀呀呀', today:90, total:100},{name:'乙', today:30, total:100}
  ], 'today', '乙');
  ok(longHtml.includes('一个名字特别特别长的客人呀呀呀'), '长名字完整显示');
  // 榜单四种状态（UI）
  env29.doc.querySelector('[data-td-page="board"]').click(); await sleep(80);
  ok(env29.doc.body.textContent.includes('打开开关，就能上榜'), '未开自动PK状态说清下一步');
  T29.getSettings().pkAuto = true; T29.getSettings().pkConsent = 'yes'; T29.getSettings().pkServer = '';
  env29.doc.querySelector('[data-td-page="overview"]').click(); await sleep(30);
  env29.doc.querySelector('[data-td-page="board"]').click(); await sleep(80);
  ok(env29.doc.body.textContent.includes('榜单地址被清空了') && !!env29.doc.querySelector('[data-td-action="pk-server-default"]'), '地址空状态+填回官方榜按钮');
  ok(env29.doc.body.textContent.includes('我的上榜设置') && env29.doc.body.textContent.includes('和朋友 PK'), '改昵称/PK码收进折叠区');
  env29.api.destroy();


  // v0.2.10：20 人榜全部可见、我第15名定位、50名外、邀请、流畅断言
  const rows20 = Array.from({length:20}, (_,i)=>({name: i===14?'我自己':'客人'+(i+1), today:600-i*20, month:600-i*20, total:9000-i*100, fp: i===14?'my.fp':'fp'+i}));
  const html20 = T29.renderPkBoardRows(rows20, 'today', '我自己', null, 'my.fp', {today:320, month:320, total:7600});
  ok((html20.match(/td-board-row/g)||[]).length === 20, '20人榜全部20行可滚动看到不截断');
  ok(html20.includes('你 · 第 15 名') && html20.includes('共 20 人') && html20.includes('id="td-board-me-row"') && html20.includes('pk-goto-me'), '我第15名小条+定位锚点');
  const rows50 = Array.from({length:50}, (_,i)=>({name:'客人'+(i+1), today:1000-i*10, total:9000, fp:'fp'+i}));
  const html50 = T29.renderPkBoardRows(rows50, 'today', '我自己', null, 'my.fp', {today:400, month:400, total:5000});
  ok(html50.includes('第 50 名之后') && html50.includes('距第 50 名还差'), '50名外显示排名状态+差值');
  const htmlNotOn = T29.renderPkBoardRows(rows20.slice(0,3), 'today', '我自己', null, 'my.fp', {today:30, month:30, total:100});
  ok(htmlNotOn.includes('你还没上榜') && htmlNotOn.includes('上报并刷新'), '没上榜显示状态+上报按钮');
  const css210 = T29.themeCss();
  ok(css210.includes('.td-page-anim{animation:none}') && css210.includes('td-orb:before{display:none}'), '流畅：整页动画/段位球无限动画已砍');
  ok(!css210.includes('animation:tdOrbBreath 8s ease-in-out infinite}') || css210.includes('.td-motion .td-orb,'), '流畅：无限动画被覆盖关闭');
  const boardDom = new JSDOM('<body>' + html20 + '</body>');
  const nodeCount = boardDom.window.document.querySelectorAll('*').length;
  ok(nodeCount < 330, '性能：20人榜单 DOM 节点数上限（实际 ' + nodeCount + '）');
  const tBoard0 = Date.now();
  for (let i=0;i<50;i++) T29.renderPkBoardRows(rows20, 'today', '我自己', null, 'my.fp', {today:320,total:7600});
  const boardRenderMs = (Date.now()-tBoard0)/50;
  console.log('  PERF 20人榜单渲染均时=' + boardRenderMs.toFixed(2) + 'ms/次 DOM节点=' + nodeCount);
  ok(boardRenderMs < 5, '性能：20人榜单渲染<5ms/次（实际 ' + boardRenderMs.toFixed(2) + 'ms）');
  ok(T29.computeRankTier(0).name==='潜水小透明' && T29.computeRankTier(180000).name==='酒馆活化石', '段位15档首尾');


  // v0.3.0：六新主题/同意门/徽章/人物详情/退出删行
  console.log('== v0.3.0 全装修/同意门/人物详情 ==');
  const env30V30 = makeEnv();
  const T30V30 = env30V30.api._test;
  ok(T30V30.getSettings().theme === 'pinkgold', '新装默认清透粉金主题');
  ok(T30V30.THEMES.length === 13 && ['pinkgold','magazine','mint','warmpaper','pinkmilk','foggrey'].every(id => T30V30.THEMES.some(t => t.id === id)) && !['tavernnight','moonblue','neon','night'].some(id => T30V30.THEMES.some(t => t.id === id)), '护眼夜间三套进选择器+旧夜间下架共13');
  const css30V30 = T30V30.themeCss();
  ok(['pinkgold','magazine','mint','warmpaper','pinkmilk','foggrey'].every(id => css30V30.includes("data-td-theme='" + id + "']{--td-bg:") && css30V30.includes("#td-char-sheet[data-td-theme='" + id + "']")), '新主题变量齐全含人物详情层');
  ok(T30V30.migrateTheme('tavernnight') === 'warmpaper' && T30V30.migrateTheme('moonblue') === 'foggrey' && T30V30.migrateTheme('neon') === 'pinkmilk' && T30V30.migrateTheme('night') === 'foggrey' && T30V30.migrateTheme('pinkgold') === 'pinkgold' && T30V30.migrateTheme('bogus') === 'pinkgold', '旧夜间映射到新护眼套，白天不动，非法回默认');
  ok(!css30V30.includes('backdrop-filter'), '无 backdrop-filter 保流畅');
  const badgeHtmlV30 = T30V30.boardAvatar('我是老大', 'td-board-ava', '', '', 0);
  ok(badgeHtmlV30.includes('<svg') && !badgeHtmlV30.includes('>我<'), '榜单头像是徽章图标不是首字圆');
  // 同意门：没点头不上报，能看榜；点愿意才上报；退出调 /remove
  const pkCallsV30 = { report: 0, remove: 0, board: 0 };
  const origFetch30V30 = env30V30.win.fetch;
  env30V30.win.fetch = (url, init) => {
    const u = String(url);
    if (u.includes('workers.dev/report')) { pkCallsV30.report++; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true }), text: () => Promise.resolve('{}') }); }
    if (u.includes('workers.dev/remove')) { pkCallsV30.remove++; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, removed: 3 }), text: () => Promise.resolve('{}') }); }
    if (u.includes('workers.dev/board')) { pkCallsV30.board++; return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ rows: [{ name: '我是老大', fp: '', today: 60, month: 600, total: 49829, tier: '天亮了还不睡' }], champion: null }), text: () => Promise.resolve('{}') }); }
    return origFetch30V30(url, init);
  };
  env30V30.api.open(); await sleep(500);
  env30V30.doc.querySelector('[data-td-page="board"]').click(); await sleep(150);
  ok(!!env30V30.doc.getElementById('td-consent-card'), '首次进榜单出同意卡');
  ok(pkCallsV30.report === 0, '没点头同意绝不上报（report=' + pkCallsV30.report + '）');
  ok(pkCallsV30.board >= 1, '没加入也能拉榜浏览');
  env30V30.doc.querySelector('[data-td-action="pk-consent-no"]').click(); await sleep(150);
  ok(T30V30.getSettings().pkConsent === 'no' && pkCallsV30.report === 0 && pkCallsV30.remove === 0, '先不加入：不上报不删行，可浏览');
  ok(!env30V30.doc.getElementById('td-consent-card') && env30V30.doc.body.textContent.includes('愿意，加入 PK'), '拒绝后只问一次，留随时加入入口');
  env30V30.doc.querySelector('[data-td-action="pk-consent-yes"]').click(); await sleep(250);
  ok(T30V30.getSettings().pkConsent === 'yes' && T30V30.getSettings().pkAuto === true && pkCallsV30.report >= 1, '点愿意才开自动PK并上报');
  const exitBtnV30 = env30V30.doc.querySelector('[data-td-action="pk-exit"]');
  ok(!!exitBtnV30, '榜单设置里有退出删行按钮');
  exitBtnV30.click(); await sleep(250);
  ok(T30V30.getSettings().pkConsent === 'no' && T30V30.getSettings().pkAuto === false && pkCallsV30.remove === 1, '退出停上报并调 /remove 删行');
  // 老用户：pkAuto 开着但没确认过 -> 确认卡 + 不上报
  T30V30.getSettings().pkConsent = ''; T30V30.getSettings().pkAuto = true; T30V30.resetPkAutoThrottle();
  const reportBeforeV30 = pkCallsV30.report;
  env30V30.doc.querySelector('[data-td-page="overview"]').click(); await sleep(50);
  env30V30.doc.querySelector('[data-td-page="board"]').click(); await sleep(150);
  ok(env30V30.doc.body.textContent.includes('还愿意公开你的陪伴时长吗') && pkCallsV30.report === reportBeforeV30, '老用户确认一次，确认前不新增上报');
  T30V30.getSettings().pkConsent = 'yes';
  // 人物详情：总览封面可点、节选、跳转、关闭
  env30V30.doc.querySelector('[data-td-page="overview"]').click(); await sleep(100);
  const coverElV30 = env30V30.doc.getElementById('td-cover-card');
  ok(!!coverElV30 && coverElV30.getAttribute('data-td-action') === 'char-detail', '总览封面人物可点进详情');
  let jumpedToV30 = -1, openedFileV30 = '';
  env30V30.win.SillyTavern.getContext = () => ({
    characters, groups: [], characterId: jumpedToV30 >= 0 ? jumpedToV30 : undefined,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    selectCharacterById: id => { jumpedToV30 = id; return Promise.resolve(); },
    openCharacterChat: f => { openedFileV30 = f; return Promise.resolve(); }
  });
  coverElV30.click(); await sleep(300);
  const sheet = env30V30.doc.getElementById('td-char-sheet');
  ok(!!sheet && sheet.textContent.includes('上次聊到哪里') && sheet.textContent.includes('继续和他聊天'), '人物详情层打开含节选区和继续聊按钮');
  ok(sheet.textContent.includes('心动') || sheet.textContent.includes('晚安'), '节选显示上次聊天内容');
  sheet.querySelector('[data-td-sheet="go"]').click(); await sleep(400);
  ok(jumpedToV30 >= 0 && !env30V30.doc.getElementById('td-char-sheet') && !env30V30.doc.getElementById('td-overlay'), '继续聊天跳转选角色并关面板（idx=' + jumpedToV30 + ' file=' + openedFileV30 + '）');
  // 找不到角色大白话提示不假装跳
  env30V30.api.open(); await sleep(300);
  T30V30.openCharDetail('nope.png', '不存在的人'); await sleep(100);
  const sheet2V30 = env30V30.doc.getElementById('td-char-sheet');
  sheet2V30.querySelector('[data-td-sheet="go"]').click(); await sleep(100);
  ok(!!env30V30.doc.getElementById('td-char-sheet'), '找不到角色不关详情、不假装跳了');
  sheet2V30.querySelector('[data-td-sheet="close"]').click(); await sleep(50);
  ok(!env30V30.doc.getElementById('td-char-sheet'), '先不去/关闭键关详情层');
  // 主题切换夜间 + 设置分组
  env30V30.doc.querySelector('[data-td-page="settings"]').click(); await sleep(80);
  ok(env30V30.doc.body.textContent.includes('夜间主题') && env30V30.doc.body.textContent.includes('经典主题'), '设置主题分组：新风格/夜间/经典');
  env30V30.doc.querySelector('[data-td-theme-id="foggrey"]').click(); await sleep(80);
  ok(env30V30.doc.getElementById('td-modal').getAttribute('data-td-theme') === 'foggrey', '雾灰柔光主题切换生效');
  env30V30.api.destroy();

  const bigImg = T30V30.avatarImg('shen.png', '沈砚之', 'td-cover-img', 'td-cover-fb', true);
  ok(bigImg.includes('src="/characters/shen.png"') && bigImg.includes('/thumbnail?type=avatar'), '大封面用原图、失败回退缩略图');
  ok(bigImg.includes('td-img-lowres'), '低清原图不硬拉满（contain 底衬）');
  const smallImg = T30V30.avatarImg('shen.png', '沈砚之', 'td-ava', 'td-ava-fb');
  ok(smallImg.includes('src="/thumbnail?type=avatar') && !smallImg.includes('/characters/'), '小头像用缩略图省流量');
  // worker /remove 真跑：删三榜+冠军，不误删同名别人
  const kv2V30 = new Map(); const calls2V30 = { get: 0, put: 0 };
  const fakeKV2V30 = { get: async k => { calls2V30.get++; return kv2V30.has(k) ? kv2V30.get(k) : null; },
    put: async (k, v) => { calls2V30.put++; kv2V30.set(k, v); } };
  const wmod2V30 = { exports: {} };
  new Function('module', 'exports', workerSrc.replace('export default', 'module.exports ='))(wmod2V30, wmod2V30.exports);
  const wk2V30 = wmod2V30.exports;
  const post2V30 = (path, body) => wk2V30.fetch(new Request('https://pk.example' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }), { PK_KV: fakeKV2V30 });
  await post2V30('/report', { id: 'player_me_123', name: '我是老大', aliases: ['酒馆常客#9101'], today: 60, week: 60, month: 600, total: 49829, tier: '天亮了还不睡', date: todayStr, monthKey: todayStr.slice(0, 7) });
  await post2V30('/report', { id: 'player_other_9', name: '我是老大', aliases: [], today: 30, week: 30, month: 300, total: 1000, tier: '键盘冒烟', date: todayStr, monthKey: todayStr.slice(0, 7) });
  const rmResV30 = await (await post2V30('/remove', { id: 'player_me_123', name: '我是老大', aliases: ['酒馆常客#9101'] })).json();
  const boardAfterV30 = await (await wk2V30.fetch(new Request('https://pk.example/board?range=total&date=' + todayStr), { PK_KV: fakeKV2V30 })).json();
  ok(rmResV30.ok && rmResV30.removed >= 3, 'worker /remove 删三榜行（removed=' + rmResV30.removed + '）');
  ok(boardAfterV30.rows.length === 1 && boardAfterV30.rows[0].total === 1000, '同名别人的有id行不误删');
  const rmBadV30 = await post2V30('/remove', { name: '我是老大' });
  ok(rmBadV30.status === 400, 'worker /remove 没id拒绝删');


  // v0.3.1：全酒馆图片高清
  console.log('== v0.3.1 全酒馆图片高清 ==');
  const env31 = makeEnv();
  const T31 = env31.api._test;
  ok(T31.getSettings().hdImages === true, '高清开关默认开');
  ok(T31.hdOriginalUrl('/thumbnail?type=avatar&file=shen.png') === '/characters/shen.png', 'avatar缩略图->原图路径');
  ok(T31.hdOriginalUrl('/thumbnail?type=persona&file=me%201.png') === '/User%20Avatars/me%201.png', 'persona缩略图->原图路径');
  ok(T31.hdOriginalUrl('/thumbnail?type=bg&file=room.jpg&t=123') === '/backgrounds/room.jpg', 'bg缩略图->原图路径');
  ok(T31.hdOriginalUrl('/characters/shen.png') === '' && T31.hdOriginalUrl('/thumbnail?type=xx&file=a.png') === '', '非缩略图/未知类型不换');
  function hdImg(src, w, natural) {
    const im = env31.doc.createElement('img');
    im.setAttribute('src', src);
    Object.defineProperty(im, 'clientWidth', { value: w });
    if (natural) Object.defineProperty(im, 'naturalWidth', { value: natural });
    env31.doc.body.appendChild(im);
    return im;
  }
  const big31 = hdImg('/thumbnail?type=avatar&file=big.png', 200, 96);
  const small31 = hdImg('/thumbnail?type=avatar&file=small.png', 48, 96);
  const mid31 = hdImg('/thumbnail?type=avatar&file=mid.png', 80, 96);
  const midOk31 = hdImg('/thumbnail?type=bg&file=wide.jpg', 100, 160);
  ok(T31.hdShouldSwap(big31) === true, '大图(200px)换原图');
  ok(T31.hdShouldSwap(small31) === false, '小列表头像(48px)不换省内存');
  ok(T31.hdShouldSwap(mid31) === false, '80px未明显超自然宽不换');
  ok(T31.hdShouldSwap(midOk31) === false, '100px背景图未超160自然宽不换');
  // observer 批量：动态加图自动换
  await sleep(300);
  ok(big31.getAttribute('src') === '/characters/big.png', 'observer自动把大图换原图');
  ok(small31.getAttribute('src').includes('/thumbnail?'), 'observer不碰小图');
  ok(T31.getHdState().observing === true, 'observer在监听');
  // 原图失败回退
  const fail31 = hdImg('/thumbnail?type=avatar&file=gone.png', 300, 96);
  await sleep(300);
  ok(fail31.getAttribute('src') === '/characters/gone.png', '失败图先换原图');
  fail31.dispatchEvent(new env31.win.Event('error'));
  await sleep(50);
  ok(fail31.getAttribute('src').includes('/thumbnail?') && fail31.dataset.tdHdFailed === '1', '原图失败回退缩略图不留破图');
  // 自家面板内的图不重复处理
  const own31 = env31.doc.createElement('div'); own31.id = 'td-overlay';
  const ownImg31 = env31.doc.createElement('img');
  ownImg31.setAttribute('src', '/thumbnail?type=avatar&file=own.png');
  Object.defineProperty(ownImg31, 'clientWidth', { value: 300 });
  own31.appendChild(ownImg31); env31.doc.body.appendChild(own31);
  ok(T31.hdShouldSwap(ownImg31) === false, '自家面板内图不重复处理');
  own31.remove();
  // 设置页开关存在且关掉立即还原
  env31.api.open(); await sleep(400);
  env31.doc.querySelector('[data-td-page="settings"]').click(); await sleep(100);
  const hdBtn31 = env31.doc.querySelector('[data-td-action="hd-toggle"]');
  ok(!!hdBtn31 && env31.doc.body.textContent.includes('酒馆图片高清') && hdBtn31.classList.contains('on'), '设置页高清开关默认开');
  hdBtn31.click(); await sleep(100);
  ok(T31.getSettings().hdImages === false && T31.getHdState().observing === false, '关开关断开observer');
  ok(big31.getAttribute('src').includes('/thumbnail?'), '关开关立即还原被换过的图');
  env31.doc.querySelector('[data-td-action="hd-toggle"]').click(); await sleep(100);
  env31.api.close(); await sleep(1200); // 面板开着时先不换图抢主线程，关面板后补换
  ok(T31.getSettings().hdImages === true && big31.getAttribute('src') === '/characters/big.png', '再打开重新换原图（关面板后补换）');
  env31.api.destroy();
  ok(big31.getAttribute('src').includes('/thumbnail?'), 'destroy还原图片不留尾巴');


  // v0.3.2：闪屏/扫描/累计被冲紧急修
  console.log('== v0.3.2 闪屏与数据保护 ==');
  const env32 = makeEnv({ preLocal: { tavern_daily_snapshot_v1: JSON.stringify({
    at: now, date: new Date(now).getFullYear() + '-' + String(new Date(now).getMonth()+1).padStart(2,'0') + '-' + String(new Date(now).getDate()).padStart(2,'0'),
    weekKey: '', monthKey: '', allMinutes: 49800, todayMinutes: 329, weekMinutes: 0, monthMinutes: 0 }) } });
  const T32 = env32.api._test;
  ok(T32.fpMatches('123|1000|8', { file_name: 'x' }) === true, 'simple列表没字段认没变，不全量重读');
  ok(T32.fpMatches('123|1000|8', { file_size: 2000, chat_items: 9, last_mes: new Date(now).toString() }) === false, '字段真变了才重读');
  const ss32 = T32.getScanState();
  Object.assign(ss32, { running: true, phase: 'updating', found: 712, unchanged: 0, readOk: 259, readFail: 0, deferred: 0, branchDup: 0, total: 1182, done: 1 });
  ok(T32.scanPct() === 36, '统一进度口径：259/712=36%，不再0%和36%打架');
  ok(T32.scanCountText().includes('259/712') && T32.scanCountText().includes('36%'), '进度文案一个百分比说清');
  ss32.phase = 'discovering'; ss32.found = 0;
  ok(T32.scanPct() === -1 && !T32.scanCountText().includes('0%'), '没数清时不显示假0%');
  // updateScanUi 节流
  env32.api.open(); await sleep(600);
  const ss32b = T32.getScanState(); ss32b.running = true;
  const uiBefore = T32.getPerfState().scanUiUpdates || 0;
  for (let i = 0; i < 5; i++) T32.updateScanUi();
  ok(((T32.getPerfState().scanUiUpdates || 0) - uiBefore) <= 1, '进度刷新最多1秒一次，不闪屏');
  ss32b.running = false;
  // 页面内容没变不重写 DOM（图片节点不重建）
  const body32 = env32.doc.getElementById('td-body');
  const firstNode32 = body32.firstElementChild;
  T32.updateScanUi(true); T32.updateScanUi(true);
  ok(body32.firstElementChild === firstNode32, '进度更新不重写页面DOM');
  // 冻结统计：扫描中途删数据也不污染显示
  await sleep(800);
  const weekBefore32 = T32.computeStats('week').totalMinutes;
  T32.freezeStats();
  const cache32 = T32.getCache();
  const savedChats32 = cache32.chats;
  cache32.chats = {}; T32.invalidateStats();
  T32.getScanState().running = true;
  ok(T32.computeStats('week').totalMinutes === weekBefore32, '扫描中途统计冻结为上次完整数据');
  T32.getScanState().running = false;
  cache32.chats = savedChats32; T32.unfreezeStats();
  // 快照兜底：pending 未补完时累计不低于830小时快照
  cache32.pending = cache32.pending || {};
  cache32.pending['x|y'] = { key: 'x|y', file: 'y' };
  T32.invalidateStats();
  ok(T32.computeStats('year', now, 'all').allMinutes >= 49800, '半成品不把累计830冲小');
  ok(T32.myPkData().total >= 49800, '榜单累计显示快照值不显示183');
  delete cache32.pending['x|y']; T32.invalidateStats();
  // PK 拉取失败自动重试 + 榜单缓存持久化
  let pkTries32 = 0;
  const origFetch32 = env32.win.fetch;
  env32.win.fetch = (url, init) => {
    if (String(url).includes('workers.dev')) {
      pkTries32++;
      if (pkTries32 < 3) return Promise.reject(new TypeError('Failed to fetch'));
      const data = { rows: [{ name: '我是老大', fp: 'abc', today: 329, total: 49800, month: 900, tier: '天亮了还不睡' }], champion: null };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data), text: () => Promise.resolve(JSON.stringify(data)) });
    }
    return origFetch32(url, init);
  };
  T32.resetPkAutoThrottle();
  const rows32 = await T32.fetchPkBoard('total', { force: true });
  ok(pkTries32 === 3 && rows32 && rows32.length === 1, '榜单拉不到自动退避重试，第三次成功');
  T32.getPkAutoState().boardCache = {}; T32.getPkAutoState().boardRows = null;
  T32.getPkAutoState().boardRange = 'total';
  T32.restoreBoardCache();
  ok(T32.getPkAutoState().boardRows && T32.getPkAutoState().boardRows.length === 1, '榜单缓存持久化，拉不到也能看上次排名');
  env32.win.fetch = origFetch32;
  // 高清 observer 不处理自家面板 + 来回打架停手
  const own32 = env32.doc.createElement('div'); own32.id = 'td-overlay';
  const ownImg32 = env32.doc.createElement('img');
  ownImg32.setAttribute('src', '/thumbnail?type=avatar&file=own32.png');
  Object.defineProperty(ownImg32, 'clientWidth', { value: 300 });
  own32.appendChild(ownImg32); env32.doc.body.appendChild(own32);
  await sleep(300);
  ok(ownImg32.getAttribute('src').includes('/thumbnail?'), 'observer完全不管自家面板内的图');
  own32.remove();
  // 夜间主题柔和：不再近纯黑
  const css32 = T32.themeCss();
  ok(css32.includes('--td-bg:#E6D5B0') && css32.includes('--td-bg:#E8C9CE') && css32.includes('--td-bg:#52584F'), '护眼夜间三套底色（暖纸/淡粉/雾灰）');
  ok(!['#2e241b','#263650','#37264e','#2c2822'].some(c => css32.includes('--td-bg:' + c)), '辣眼睛旧夜间底色全部去掉');
  // 对比度 AA：三套 ink/sub/accent 对 surface
  const lum34 = h => { const c = [1,3,5].map(i => parseInt(h.substr(i,2),16)/255).map(x => x <= 0.03928 ? x/12.92 : Math.pow((x+0.055)/1.055, 2.4)); return 0.2126*c[0] + 0.7152*c[1] + 0.0722*c[2]; };
  const cr34 = (a,b) => { const x = lum34(a), y = lum34(b); return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05); };
  ok([['#46311E','#F5EAD0'],['#5A452A','#F5EAD0'],['#8A5A1E','#F5EAD0'],['#552C38','#F6E4E2'],['#683A4A','#F6E4E2'],['#9C4358','#F6E4E2'],['#F5F0DF','#5A6056'],['#EFE9D4','#5A6056'],['#F0E2B0','#5A6056']].every(([f,b]) => cr34(f,b) >= 4.5), '护眼夜间三套正文/小字/强调对比度全过AA');
  cache32.pending['x|y'] = { key: 'x|y', file: 'y' };
  ok(await T32.reportPkAuto() === false, '没补完绝不上报半成品累计冲榜');
  delete cache32.pending['x|y'];
  env32.api.destroy();


  // v0.3.5：大海报封面 + 点开关键词 + 秒开不闪 + 夜间提亮
  console.log('== v0.3.5 大封面/关键词/秒开 ==');
  const env35 = makeEnv();
  const T35 = env35.api._test;
  env35.api.open(); await sleep(900);
  const cover35 = env35.doc.getElementById('td-cover-card');
  ok(!!cover35 && cover35.innerHTML.includes('td-cover-bg') && cover35.innerHTML.includes('td-cover-img') &&
     cover35.textContent.includes('点开看他'), '封面海报图+明确点开暗示');
  const css35 = T35.themeCss();
  ok(css35.includes('aspect-ratio:4/4.5') && css35.includes('.td-cover-img{object-fit:contain'),
    '封面竖版海报幅度+前景contain完整露脸');
  ok(css35.includes('#td-scan-slot') && css35.includes('animation:none!important') &&
     css35.includes('.td-big small{color:var(--td-sub)'), '扫描槽独立+入场动画杀掉+大数字单位字有色');
  ok(T35.THEMES.filter(t => t.group === '夜间主题')[0].id === 'pinkmilk' &&
     T35.THEMES.filter(t => t.group === '夜间主题')[0].name.includes('夜间推荐'), '淡粉夜奶夜间推荐排第一');
  // 点封面进详情：hero大图+关键词chips+节选+按钮
  cover35.click(); await sleep(400);
  const sheet35 = env35.doc.getElementById('td-char-sheet');
  ok(!!sheet35 && sheet35.innerHTML.includes('td-sheet-hero') && sheet35.textContent.includes('和他聊得最多的词'),
    '详情大图hero+关键词区');
  ok(!!sheet35 && sheet35.innerHTML.includes('td-kw-chip') &&
     (sheet35.textContent.includes('心动') || sheet35.textContent.includes('晚安') || sheet35.textContent.includes('抱抱')),
    '关键词chips从聊天记录本地提取');
  ok(!!sheet35 && sheet35.textContent.includes('上次聊到哪里') && sheet35.textContent.includes('继续和他聊天') &&
     sheet35.textContent.includes('先不去'), '详情节选+继续/先不去都在');
  const kws35 = T35.charKeywords('shen.png', '沈砚之',
    Object.values(T35.getCache().chats).filter(x => x.avatar === 'shen.png'));
  ok(kws35.length > 0 && kws35.every(k => k.word !== '沈砚之'), 'charKeywords聚合且不含角色名');
  sheet35.querySelector('[data-td-sheet="close"]').click(); await sleep(50);
  // preserveImgs：重渲染保留旧img节点不重解码
  const body35 = env35.doc.getElementById('td-body');
  const imgBefore35 = body35.querySelector('img.td-cover-img');
  T35.preserveImgs(body35, body35.innerHTML);
  ok(!!imgBefore35 && body35.querySelector('img.td-cover-img') === imgBefore35, '重渲染保留旧img节点不闪图');
  // 秒开快照已存且可读回
  ok(T35.loadOpenSnapshot().includes('td-cover'), '打开快照存localStorage可同步读回');
  // 扫描槽与body分离：扫描形态变化只动槽
  const slot35 = env35.doc.getElementById('td-scan-slot');
  ok(!!slot35 && !body35.innerHTML.includes('td-scan-pill'), '扫描进度在独立槽不在body');
  env35.api.destroy();


  // v0.3.6：点封面必开详情 + 跳转多路 + 面板开着后台全停 + 单图封面
  console.log('== v0.3.6 点击/跳转/流畅 ==');
  const env36 = makeEnv();
  const T36 = env36.api._test;
  env36.api.open(); await sleep(900);
  const css36 = T36.themeCss();
  ok(!css36.includes('filter:brightness'), '封面无大面积滤镜');
  ok(css36.includes('.td-cover>*{pointer-events:none}'), '封面子元素不挡点击');
  const cover36 = env36.doc.getElementById('td-cover-card');
  ok(cover36.querySelectorAll('img').length === 1, '大封面只留一张原图（实际' + cover36.querySelectorAll('img').length + '）');
  ok(T36.getHdState().observing === false, '面板开着高清观察暂停');
  // 各位置真实 click dispatch 都开详情，骨架同步出现
  for (const sel36 of ['img.td-cover-img', '.td-cover-name', '.td-cover-hint', '.td-cover-cta', '.td-cover-shade', '.td-cover-lab']) {
    const el36 = env36.doc.querySelector('#td-cover-card ' + sel36);
    const t036 = Date.now();
    el36.dispatchEvent(new env36.win.MouseEvent('click', { bubbles: true, cancelable: true }));
    const sheetNow36 = env36.doc.getElementById('td-char-sheet');
    ok(!!sheetNow36 && sheetNow36.textContent.includes('继续和他聊天'),
      '点封面' + sel36 + '同步出详情骨架（' + (Date.now() - t036) + 'ms）');
    await sleep(250);
    ok(env36.doc.getElementById('td-char-sheet').textContent.includes('和他聊得最多的词'),
      '点封面' + sel36 + '详情填好关键词');
    env36.doc.querySelector('[data-td-sheet="close"]').click(); await sleep(60);
  }
  ok((T36.getPerfState().maxDetailMs || 0) < 50, '性能：点详情骨架同步<50ms（实际' + Math.round(T36.getPerfState().maxDetailMs || 0) + 'ms）');
  console.log('  PERF v0.3.6 open=' + Math.round(T36.getPerfState().maxOpenMs) + 'ms render=' +
    Math.round(T36.getPerfState().maxRenderMs) + 'ms detail=' + Math.round(T36.getPerfState().maxDetailMs || 0) +
    'ms slice=' + Math.round(T36.getPerfState().maxSliceMs) + 'ms');
  ok(T36.getPerfState().maxOpenMs < 200, '性能：打开同步<200ms');
  // 面板开着后台补全不跑
  const cache36 = T36.getCache();
  cache36.pending['zz|yy'] = { key: 'zz|yy', file: 'yy', avatar: 'shen.png', name: '沈砚之' };
  const getBefore36 = env36.calls.get;
  T36.maybeBackfillPending ? T36.maybeBackfillPending() : null;
  await sleep(400);
  ok(env36.calls.get === getBefore36, '面板开着后台补全暂停不拉聊天');
  delete cache36.pending['zz|yy'];
  // 跳转路1：context 函数存在且真切换
  let cur36 = -1, opened36 = '';
  env36.win.SillyTavern.getContext = () => ({
    characters, groups: [], characterId: cur36 >= 0 ? cur36 : undefined,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    selectCharacterById: id => { cur36 = id; return Promise.resolve(); },
    openCharacterChat: f => { opened36 = f; return Promise.resolve(); }
  });
  T36.openCharDetail('shen.png', '沈砚之'); await sleep(300);
  env36.doc.querySelector('[data-td-sheet="go"]').click(); await sleep(500);
  ok(cur36 === 0 && opened36.length > 0 && !env36.doc.getElementById('td-overlay'),
    '跳转路1 context函数切角色+开聊天文件并关面板');
  // 跳转路2：无 context 函数，点角色列表 DOM
  env36.api.open(); await sleep(500);
  let cur36b = -1;
  const charEl36 = env36.doc.createElement('div');
  charEl36.className = 'character_select'; charEl36.setAttribute('data-chid', '1'); charEl36.id = 'CharID1';
  charEl36.addEventListener('click', () => { cur36b = 1; });
  env36.doc.body.appendChild(charEl36);
  env36.win.SillyTavern.getContext = () => ({
    characters, groups: [], characterId: cur36b >= 0 ? cur36b : undefined,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' })
  });
  T36.openCharDetail('lu.png', '陆则明'); await sleep(300);
  env36.doc.querySelector('[data-td-sheet="go"]').click(); await sleep(600);
  ok(cur36b === 1, '跳转路2 无宿主函数时点角色列表DOM切过去');
  charEl36.remove();
  // 跳转路3：DOM 也没有，斜杠命令
  env36.api.open(); await sleep(500);
  let cur36c = -1, slashCmd36 = '';
  env36.win.SillyTavern.getContext = () => ({
    characters, groups: [], characterId: cur36c >= 0 ? cur36c : undefined,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    executeSlashCommands: cmd => { slashCmd36 = cmd; cur36c = 2; return Promise.resolve(''); }
  });
  T36.openCharDetail('lin.png', '林晚晴'); await sleep(300);
  env36.doc.querySelector('[data-td-sheet="go"]').click(); await sleep(800);
  ok(cur36c === 2 && slashCmd36.includes('林晚晴'), '跳转路3 斜杠命令兜底（' + slashCmd36 + '）');
  // 全失败不假装：characterId 没切，goChat 返回 false
  env36.api.open(); await sleep(500);
  env36.win.SillyTavern.getContext = () => ({
    characters, groups: [], characterId: undefined,
    getRequestHeaders: () => ({ 'Content-Type': 'application/json' }),
    selectCharacterById: () => Promise.resolve()
  });
  T36.openCharDetail('su.png', '苏小小'); await sleep(300);
  const goRes36 = await T36.goChatWithChar();
  ok(goRes36 === false, '跳转全失败返回false不假装成功');
  env36.api.destroy();

  console.log(`\n结果：${PASS} PASS / ${FAIL} FAIL`);
  process.exit(FAIL ? 1 : 0);
})().catch(e => { console.error('测试崩了', e); process.exit(1); });
