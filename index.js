window.__tdailyEmbeddedMain = function () {
/* 酒馆日报 v0.6.8
 * 像年度总结一样看自己在酒馆的日子：几点在聊、和哪张卡聊、聊了多久、
 * 推进了几条剧情线、关键词、题材占比、称号。
 * 日/周/月/年四档，八套美化主题。
 * 数据全部本地计算：读聊天记录里每条消息的时间，分支复制的旧消息会去重，
 * 不重复算时长和楼数。历史陪伴时长是按消息间隔估算的；在线时长从安装后
 * 开始真实记录。插件版与酒馆助手脚本版二选一，不要双开。
 */
(function () {
  'use strict';
  var VERSION = '0.6.8';
  var DEFAULT_PK_SERVER = 'https://tavern-pk.mary123456abcat.workers.dev'; // 官方榜（公开地址）
  var SUMMARY_SCHEMA = 7; // v7: 开场白/空/纯状态栏只计陪伴时长不计楼（v6整条删掉把累计830算成696），升级自动重读全文纠正
  var SCAN_FETCH_LIMIT = 300; // 首次/补扫单次最多拉全文条数，防 1643 条线卡死
  var SCAN_RECENT_DAYS = 90; // 常规扫描只拉近 90 天有活动的线全文
  var BACKFILL_BATCH = 200; // 待补线后台每批上限，空闲分批补完不卡
  var BACKFILL_FAIL_MAX = 2; // 同一条线连续读失败这么多次就先跳过，不堵后面的线
  var CHANGELOG = 'v0.6.8：打开不再归零——先显上次完整数据秒开，后台悄悄更新当前聊天和增量扫描，不用等数据变回来；补全能真结束——文件不存在/读不到的线明说条数、按估算计并跳过，不再永远卡99%，暂时读失败约1分钟后自动退避重试；补全提速、预计时间跨批次滚动算更准；顶部进度改成页签下浅色小卡+4px细条，填充和数字严格一致。v0.6.7：补全死循环修掉——分支副本算已处理不再永远待补，补全真结束不再反复开批次；进度按真实摘要算（旧高水位不再把还差上千条显示成还差3条100%），没补完百分比最高99%；点重新计算优先打断后台补全立刻开始，不再排队等不到；设置按钮点下立刻有按下反馈并记诊断，长按松手也算点。v0.6.6：累计时长修准——开场白只算陪伴时长不算楼数（上一版整条删掉开场白，几千条线每条少算读开场白的时间，累计被算小一百多小时），升级后自动重扫纠正；完整快照不被更小的数据覆盖，累计明显变小会先按旧记录显示并提示自动核对；今日封面时长和下面总时长统一口径，不再一个3小时一个2小时。v0.6.5：补全进度修准——已补全/还差/百分比/进度条统一一个数，进度只增不减并持久化，关面板继续补、开面板也慢慢补不再死活不变；补全提速（每批200条、并发提高、不再每批重算全量统计和反复整库保存）；设置里补全进度下直接能看状态、速度、预计和最近补全记录。v0.6.4：楼数口径修准——1楼=1条实际消息，你和AI都算，开场白/系统/隐藏/空消息不算，新开线只看开场白不再显示1楼；分支复制只算一次，周期按发出/回完时间归属，旧统计打开就自动重扫纠正（全是7楼不用手动重新计算），多角色同楼数异常自动自检重扫。v0.6.3：升级后旧统计自动重扫纠正楼层（全是7楼不用卸载）；打开日报就检查更新，有新版标题旁提示、自己点才更新，绝不自动更新。v0.6.2：修排行榜两台手机对不上——拉榜强制绕过浏览器缓存（no-store+时间戳），打开榜单页必拉最新，上报后自动拉最新榜，榜下显示数据更新时间；服务器同步可能慢几十秒，刷新后以更新时间为准。刷新酒馆不再回退旧版：热更新缓存新版优先、旧副本自停。';
  var REPO = '1066952783-coder/SillyTavern-Tavern-Daily';
  var SETTINGS_KEY = 'tavern_daily_settings_v1';
  var CACHE_KEY = 'tavern_daily_cache_v2';
  var ONLINE_KEY = 'tavern_daily_online_v1';
  var MAIN_CACHE_KEY = 'tavern_daily_main_cache';
  var MAIN_CACHE_PREV_KEY = 'tavern_daily_main_cache_prev';
  var BOOT_FAIL_KEY = 'tavern_daily_boot_fail';
  var CACHE_BACKUP_IDB_KEY = 'cache_backup_v1';
  var LEGACY_CACHE_KEYS = ['tavern_daily_cache_v1', 'tavern_daily_cache', 'tdaily_cache_v2', 'tdaily_cache_v1'];
  var LEGACY_CACHE_IDB_KEYS = ['cache_v1', 'cache', 'tdaily_cache_v2'];
  var instanceId = 'td' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

  var hostWin = window;
  try { if (window.parent && window.parent !== window && window.parent.document) hostWin = window.parent; } catch (e) {}
  var doc = hostWin.document;

  function verCmp(a, b) {
    var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (var i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); }
    return 0;
  }
  // 双开清理：已有更高版本在跑就自停；同版/低版旧副本先销毁再接管
  var prev = hostWin.__tavernDaily;
  if (prev && prev.version && verCmp(prev.version, VERSION) > 0) return;
  if (prev && prev.destroy) { try { prev.destroy(); } catch (e) {} }

  var destroyed = false;
  var timers = [];
  var listeners = [];
  var logLines = [];
  var BF_LOG_KEY = 'tavern_daily_bf_log_v1';
  var bfLogLines = [];
  try { bfLogLines = JSON.parse(hostWin.localStorage.getItem(BF_LOG_KEY) || '[]') || []; } catch (e) { bfLogLines = []; }
  if (!Array.isArray(bfLogLines)) bfLogLines = [];
  function log(msg) {
    var line = '[' + new Date().toLocaleTimeString() + '] ' + msg;
    logLines.push(line); if (logLines.length > 80) logLines.shift();
    if (/补全|待补|扫描完成|后台/.test(String(msg))) {
      bfLogLines.push(line); if (bfLogLines.length > 30) bfLogLines = bfLogLines.slice(-30);
      try { hostWin.localStorage.setItem(BF_LOG_KEY, JSON.stringify(bfLogLines)); } catch (e) {}
      var bfEl = doc.getElementById('tdaily-backfill-log');
      if (bfEl) bfEl.textContent = bfLogLines.slice(-8).join('\n');
    }
    try { console.log('[酒馆日报]', msg); } catch (e) {}
    var el = doc.getElementById('tdaily-log');
    // 日志只在设置页显示：主页面绝不挂日志容器（扫描卡/错误页曾把诊断日志漏到总览）
    if (el && typeof ui !== 'undefined' && ui.page === 'settings') el.textContent = logLines.join('\n');
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function ctx() {
    try { return hostWin.SillyTavern && hostWin.SillyTavern.getContext ? hostWin.SillyTavern.getContext() : null; }
    catch (e) { return null; }
  }
  function toast(msg, type) {
    try {
      var t = hostWin.toastr;
      if (t && t[type || 'info']) { t[type || 'info'](msg, '酒馆日报'); return; }
    } catch (e) {}
    log(msg);
    var el = doc.getElementById('tdaily-toast');
    if (el) { el.textContent = msg; el.style.display = 'block'; setTimeout(function () { el.style.display = 'none'; }, 3200); }
  }

  // ---------- 设置 ----------
  var THEMES = [
    { id: 'pinkgold', name: '清透粉金 · 推荐', desc: '浅粉底 · 粉金点缀 · 圆润柔光', group: '新风格', sw: ['#fff6f9', '#c95d8d', '#bd8f35'] },
    { id: 'magazine', name: '年度报告杂志', desc: '奶油纸面 · 衬线大字 · 墨绿赭金', group: '新风格', sw: ['#f8f2e7', '#3f7d63', '#a97f3f'] },
    { id: 'mint', name: '清新薄荷手账', desc: '薄荷奶油 · 圆润可爱 · 橙绿点缀', group: '新风格', sw: ['#f0f8f1', '#2f9e77', '#ef9a52'] },
    { id: 'pinkmilk', name: '淡粉夜奶 · 夜间推荐', desc: '夜间护眼 · 浅粉奶油 · 柔和低亮', group: '夜间主题', sw: ['#F0D9DB', '#9C4358', '#552C38'] },
    { id: 'warmpaper', name: '暖纸夜读', desc: '夜间护眼 · 米黄纸面 · 深棕字不发光', group: '夜间主题', sw: ['#EFE2C4', '#8A5A1E', '#46311E'] },
    { id: 'foggrey', name: '雾灰柔光', desc: '夜间护眼 · 雾灰底 · 柔米字不刺眼', group: '夜间主题', sw: ['#585D57', '#E3D29A', '#F2EDDE'] },
    { id: 'nocturne', name: '夜曲粉', desc: '粉色玻璃 · 衬线标题 · 爱心蝴蝶结', group: '经典主题', sw: ['#fdeef4', '#e58bb1', '#f2b183'] },
    { id: 'cream', name: '奶油日报', desc: '奶油纸面 · 薄荷蜜桃', group: '经典主题', sw: ['#fdfbf7', '#4f9278', '#e08a63'] },
    { id: 'mist', name: '雾蓝玻璃', desc: '雾蓝 · 青柠珊瑚', group: '经典主题', sw: ['#eef2f6', '#2f6da3', '#e58a6d'] },
    { id: 'sakura', name: '樱粉手账', desc: '樱粉 · 莓果薄荷', group: '经典主题', sw: ['#fdf1f3', '#b84f78', '#5da88c'] },
    { id: 'celadon', name: '青瓷宣纸', desc: '青瓷釉 · 朱砂 · 赭石', group: '经典主题', sw: ['#f4f1e6', '#4f8271', '#bb4f3a'] },
    { id: 'peach', name: '蜜桃汽水', desc: '蜜桃薄荷 · 莓果点缀', group: '经典主题', sw: ['#fff4ec', '#e8784f', '#3d9b7a'] },
    { id: 'bluetears', name: '蓝眼泪', desc: '星辰大海 · 沙滩珊瑚', group: '经典主题', sw: ['#123a5f', '#2e7bab', '#e58a6d'] }
  ];
  function defaultSettings() { return { theme: 'pinkgold', pkConsent: '', hdImages: true, gapMin: 60, sleepDays: 7, motion: true, gachaLink: true, pkAuto: false, pkServer: DEFAULT_PK_SERVER, pkServerCleared: false }; }
  // v0.3.4 旧夜间下架映射：选过旧夜间的自动落到最接近的新护眼套，不报错不丢设置
  var THEME_MIGRATE = { tavernnight: 'warmpaper', moonblue: 'foggrey', neon: 'pinkmilk', night: 'foggrey' };
  function migrateTheme(id) {
    if (THEME_MIGRATE[id]) return THEME_MIGRATE[id];
    return THEMES.some(function (t) { return t.id === id; }) ? id : 'pinkgold';
  }
  function loadSettings() {
    try {
      var raw = hostWin.localStorage.getItem(SETTINGS_KEY);
      if (raw) { var s = JSON.parse(raw); if (s && typeof s === 'object') { if (s.page === 'tide') delete s.page; if (!s.gapDefaultV2) { if (!s.gapMin || s.gapMin === 30 || s.gapMin === 45) s.gapMin = 60; s.gapDefaultV2 = true; } var merged = Object.assign(defaultSettings(), s); merged.theme = migrateTheme(merged.theme); if (!merged.pkServer && !merged.pkServerCleared) merged.pkServer = DEFAULT_PK_SERVER; return merged; } }
    } catch (e) {}
    return defaultSettings();
  }
  var settings = loadSettings();
  function saveSettings() { try { hostWin.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (e) {} }

  // ---------- 缓存（IndexedDB 大仓库；localStorage 只存设置） ----------
  // 根因修复：localStorage 被抽卡等数据占满时摘要存不进去，每次打开全量重扫=卡死。
  var cache = { chats: {}, chars: {}, pending: {}, updatedAt: 0 };
  function ensureCacheShape() {
    if (!cache || typeof cache !== 'object') cache = { chats: {}, chars: {}, pending: {}, updatedAt: 0 };
    if (!cache.chats) cache.chats = {};
    if (!cache.chars) cache.chars = {};
    if (!cache.pending) cache.pending = {};
    return cache;
  }
  // 有没有可看的数据：缓存线 / 完整快照 / 打开快照任一存在，就绝不出大扫描卡
  function hasUsableData() {
    try {
      ensureCacheShape();
      if (Object.keys(cache.chats || {}).length) return true;
      var snap = loadSnapshot();
      if (snap && snap.allMinutes > 0) return true;
      if (loadOpenSnapshot()) return true;
    } catch (e) {}
    return false;
  }
  var lastClickDiag = { action: '', at: 0, result: '还没点过', target: '' };
  var clickDiagList = []; // 最近8次全保留：点设置看诊断不会把封面那次盖掉
  function recordClick(action, result, targetDesc) {
    lastClickDiag = { action: action || '', at: Date.now(), result: result || '', target: targetDesc || '' };
    clickDiagList.unshift(lastClickDiag);
    if (clickDiagList.length > 8) clickDiagList.length = 8;
    log('最近点击：' + (action || '无') + ' → ' + (result || '') + (targetDesc ? '（点到 ' + targetDesc + '）' : ''));
  }
  function clickDiagHtml() {
    if (!clickDiagList.length) return '还没点过。封面点不开就截这一行发给我';
    return clickDiagList.map(function (d) {
      return esc(new Date(d.at).toLocaleTimeString() + ' ' + (d.action || '无') + ' → ' + d.result +
        (d.target ? '（点到 ' + d.target + '）' : ''));
    }).join('<br>') + '<br>封面点不开就截这一块发给我（最近8次都在）';
  }
  var cacheDirty = false;
  var cacheStore = 'memory'; // 'idb' | 'memory'
  var cacheSaveTimer = 0, cacheSaveWarned = false, cacheSavePending = 0, cacheWriteCount = 0;
  function idbOpen() {
    return new Promise(function (resolve, reject) {
      var idb = hostWin.indexedDB;
      if (!idb) { reject(new Error('此环境没有 IndexedDB')); return; }
      var req;
      try { req = idb.open('tavern-daily', 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        try { req.result.createObjectStore('kv'); } catch (e) {}
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB 打开失败')); };
      req.onblocked = function () { reject(new Error('IndexedDB 被占用')); };
    });
  }
  function idbTx(mode, fn) {
    return idbOpen().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('kv', mode);
        var store = tx.objectStore('kv');
        var req = fn(store);
        tx.oncomplete = function () { try { db.close(); } catch (e) {} resolve(req ? req.result : undefined); };
        tx.onerror = function () { try { db.close(); } catch (e) {} reject(tx.error || new Error('IndexedDB 事务失败')); };
        tx.onabort = tx.onerror;
      });
    });
  }
  function idbGet(key) { return idbTx('readonly', function (st) { return st.get(key); }); }
  function idbPut(key, val) { return idbTx('readwrite', function (st) { return st.put(val, key); }); }
  function idbDel(key) { return idbTx('readwrite', function (st) { return st.delete(key); }); }
  var cacheLoadAbandoned = false;
  // 迟到的好缓存和内存里已扫的部分合并：完整摘要优先，绝不让半成品冲掉完整数据
  function mergeLateCache(saved) {
    if (!saved || !saved.chats) return;
    ensureCacheShape();
    Object.keys(saved.chats).forEach(function (k) {
      var cur = cache.chats[k], old = saved.chats[k];
      if (!cur || (cur.estimated && old && !old.estimated)) cache.chats[k] = old;
    });
    Object.keys(saved.chars || {}).forEach(function (k) { if (!cache.chars[k]) cache.chars[k] = saved.chars[k]; });
    Object.keys(saved.pending || {}).forEach(function (k) {
      var curS = cache.chats[k];
      if (!cache.pending[k] && !(curS && !curS.estimated)) cache.pending[k] = saved.pending[k];
    });
    if ((saved.updatedAt || 0) > (cache.updatedAt || 0)) cache.updatedAt = saved.updatedAt;
    invalidateStats();
  }
  function mergeCacheData(saved) {
    // 旧键/迟到缓存合并：完整摘要优先，绝不让小缓存冲掉大缓存
    if (!saved || !saved.chats) return 0;
    var before = Object.keys(cache.chats || {}).length;
    if (!before) { cache = saved; ensureCacheShape(); }
    else mergeLateCache(saved);
    ensureCacheShape();
    return Math.max(0, Object.keys(cache.chats || {}).length - before);
  }
  function readLegacyLocalCaches() {
    var added = 0;
    [CACHE_KEY].concat(LEGACY_CACHE_KEYS).forEach(function (k) {
      try {
        var raw = hostWin.localStorage.getItem(k);
        if (!raw) return;
        var old = JSON.parse(raw);
        if (old && old.chats) added += mergeCacheData(old);
      } catch (e) {}
    });
    return added;
  }
  var cacheReady = (function () {
    return idbGet('cache_v2').then(function (saved) {
      cacheStore = 'idb';
      if (saved && saved.chats) mergeCacheData(saved);
      // 旧键迁移：哪怕新键已有小缓存，也把旧键里的大缓存合并回来（改名丢数据教训）
      var chain = Promise.resolve();
      LEGACY_CACHE_IDB_KEYS.forEach(function (k) {
        chain = chain.then(function () {
          return idbGet(k).then(function (old) {
            if (old && old.chats) {
              var n = mergeCacheData(old);
              if (n) log('旧缓存键 ' + k + ' 已迁移合并 +' + n + ' 条线');
            }
          }).catch(function () {});
        });
      });
      return chain.then(function () {
        var addedLocal = readLegacyLocalCaches();
        if (addedLocal) log('旧 localStorage 缓存已迁移合并 +' + addedLocal + ' 条线');
        ensureCacheShape();
        if (Object.keys(cache.chats || {}).length) {
          log('缓存已读出（' + Object.keys(cache.chats).length + ' 条线），打开不用重扫');
          return idbPut('cache_v2', cache).then(function () {
            try { hostWin.localStorage.removeItem(CACHE_KEY); } catch (e) {}
            return true;
          }).catch(function () { return true; });
        }
        return true;
      });
    }).catch(function (e) {
      cacheStore = 'memory';
      readLegacyLocalCaches();
      log('IndexedDB 不可用（' + e.message + '），缓存先放内存，关掉酒馆可能要重扫');
      return false;
    });
  })();
  cacheReady = cacheReady.then(function (v) { ensureCacheShape(); return v; });
  // 缓存没读完绝不按空缓存扫描：那会全量重扫，还会把半成品写回覆盖好缓存（累计被冲小的根因）。
  // 等最多15秒；超时就先不扫、提示重试，迟到的缓存到了会合并进来。
  var cacheReadySettled = false;
  cacheReady.then(function () { cacheReadySettled = true; });
  function waitCacheReady() {
    if (cacheReadySettled) return cacheReady;
    var timer = 0;
    return Promise.race([cacheReady.then(function (v) { clearTimeout(timer); return v; }),
      new Promise(function (resolve) {
        timer = setTimeout(function () {
          if (!cacheReadySettled) log('缓存还在读，先不扫描，免得把好数据冲掉');
          resolve(false);
        }, 15000);
      })]);
  }
  // IDB 批量合并写：攒满 20 次保存请求或等 2 秒才真正写一次事务，
  // 扫描时每条线都写盘是安卓 WebView 卡顿源之一。force=true 立即写（扫描结束）。
  function flushCacheSave() {
    if (!cacheReadySettled) return Promise.resolve(false); // 好缓存没读出来前绝不写盘覆盖
    if (cacheSaveTimer) { clearTimeout(cacheSaveTimer); cacheSaveTimer = 0; }
    cacheSavePending = 0;
    cache.updatedAt = Date.now();
    if (cacheStore !== 'idb') { cacheDirty = false; return Promise.resolve(false); }
    cacheWriteCount++;
    return idbPut('cache_v2', cache).then(function () {
      cacheDirty = false; cacheSaveWarned = false;
      return true;
    }).catch(function (e) {
      if (!cacheSaveWarned) { cacheSaveWarned = true; log('缓存存进 IndexedDB 失败（' + e.message + '），结果先放内存里'); }
      return false;
    });
  }
  function saveCache(force) {
    invalidateStats();
    if (force) return flushCacheSave();
    cacheSavePending++;
    if (cacheSavePending >= 40) return flushCacheSave();
    if (!cacheSaveTimer) {
      cacheSaveTimer = setTimeout(function () { cacheSaveTimer = 0; flushCacheSave(); }, 8000); // 整库保存很贵，攒8秒/批次结束再写，补全不再越补越慢
    }
    return Promise.resolve(true);
  }
  function clearCacheStore() {
    if (cacheSaveTimer) { clearTimeout(cacheSaveTimer); cacheSaveTimer = 0; }
    cacheSavePending = 0;
    cache = { chats: {}, chars: {}, pending: {}, updatedAt: 0 };
    invalidateStats();
    try { hostWin.localStorage.removeItem(CACHE_KEY); hostWin.localStorage.removeItem('tavern_daily_bp_high_v1'); } catch (e) {}
    if (cacheStore === 'idb') return idbDel('cache_v2').catch(function () {});
    return Promise.resolve();
  }
  // ---- 时长防丢：重算/清缓存前备份旧统计，新结果腰斩自动回滚 ----
  function cloneCacheData(c) {
    try { return JSON.parse(JSON.stringify(c || { chats: {}, chars: {}, pending: {}, updatedAt: 0 })); }
    catch (e) { return { chats: {}, chars: {}, pending: {}, updatedAt: 0 }; }
  }
  function cacheLineCount(c) { return c && c.chats ? Object.keys(c.chats).length : 0; }
  function backupStatsCache(reason) {
    ensureCacheShape();
    var snap = null;
    try { snap = loadSnapshot(); } catch (e) {}
    var backup = { at: Date.now(), reason: reason || '', cache: cloneCacheData(cache),
      snapshot: snap ? cloneCacheData(snap) : null,
      allMinutes: snap && snap.allMinutes ? snap.allMinutes : 0,
      lines: cacheLineCount(cache) };
    try {
      var st = computeStatsInner('year', Date.now(), 'all');
      if (st && st.allMinutes > backup.allMinutes) backup.allMinutes = Math.round(st.allMinutes);
    } catch (e) {}
    if (cacheStore === 'idb') {
      return idbPut(CACHE_BACKUP_IDB_KEY, backup).then(function () { return backup; })
        .catch(function () { return backup; });
    }
    return Promise.resolve(backup);
  }
  function restoreStatsBackup(backup) {
    if (!backup || !backup.cache || !backup.cache.chats) return false;
    cache = cloneCacheData(backup.cache);
    ensureCacheShape();
    if (backup.snapshot && backup.snapshot.allMinutes) {
      statsSnapshot = cloneCacheData(backup.snapshot);
      try { hostWin.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(statsSnapshot)); } catch (e) {}
    }
    unfreezeStats(); invalidateStats(); cacheDirty = true;
    return saveCache(true).then(function () { return true; });
  }
  function loadStatsBackup() {
    if (cacheStore !== 'idb') return Promise.resolve(null);
    return idbGet(CACHE_BACKUP_IDB_KEY).catch(function () { return null; });
  }
  // 新结果明显小于旧值（<50% 且旧值够大）= 扫描不全/缓存丢了，判定腰斩
  function isStatsCollapse(oldMinutes, newMinutes, oldLines, newLines) {
    if (oldMinutes >= 600 && newMinutes < oldMinutes * 0.5) return true;
    if (oldLines >= 50 && newLines < oldLines * 0.5 && newMinutes < oldMinutes * 0.8) return true;
    return false;
  }
  var perfState = { maxSliceMs: 0, maxRenderMs: 0, maxOpenMs: 0, maxComputeMs: 0, maxDetailMs: 0, yields: 0, deferredChunks: 0 };
  function perfNow() {
    try { return hostWin.performance && hostWin.performance.now ? hostWin.performance.now() : Date.now(); }
    catch (e) { return Date.now(); }
  }
  function noteSlice(ms) { if (ms > perfState.maxSliceMs) perfState.maxSliceMs = ms; }
  function yieldMain() {
    perfState.yields++;
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }

  // ---------- 在线时长记录 ----------
  function dateKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function loadOnline() {
    try { var raw = hostWin.localStorage.getItem(ONLINE_KEY); if (raw) return JSON.parse(raw) || {}; } catch (e) {}
    return {};
  }
  var online = loadOnline();
  function addOnline(sec) {
    var k = dateKey(Date.now());
    online[k] = (online[k] || 0) + sec;
    try { hostWin.localStorage.setItem(ONLINE_KEY, JSON.stringify(online)); } catch (e) {}
  }
  var heartbeat = setInterval(function () {
    if (destroyed) return;
    try { if (doc.visibilityState === 'visible') addOnline(30); } catch (e) {}
  }, 30000);
  timers.push(heartbeat);

  // ---------- 工具 ----------
  function hashStr(s) {
    var h1 = 0x811c9dc5, h2 = 5381;
    for (var i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      h1 ^= c; h1 = (h1 * 0x01000193) >>> 0;
      h2 = ((h2 * 33) ^ c) >>> 0;
    }
    return h1.toString(36) + '.' + h2.toString(36);
  }
  function parseTs(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number') return v > 1e12 ? v : v * 1000;
    var s = String(v).trim();
    if (!s) return 0;
    if (/^\d+(\.\d+)?$/.test(s)) { var num = Number(s); return num > 1e12 ? num : num * 1000; }
    var m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})@(\d{1,2})h(\d{1,2})m(?:(\d{1,2})s)?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
    m = s.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
    var t = Date.parse(s);
    return isNaN(t) ? 0 : t;
  }
  function fmtDur(min) {
    min = Math.round(min);
    if (min < 1) return '不到 1 分钟';
    if (min < 60) return min + ' 分钟';
    var h = Math.floor(min / 60), m = min % 60;
    return m ? h + ' 小时 ' + m + ' 分' : h + ' 小时';
  }
  function fmtWords(n) {
    if (n >= 10000) return (n / 10000).toFixed(1).replace(/\.0$/, '') + ' 万字';
    return n + ' 字';
  }
  function fmtClock(ts) {
    var d = new Date(ts);
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  // 状态栏剥离：[Info ...][Quote ...][Outfit ...]、【状态栏】…、<status>…</status>
  // 这类是给模型看的场景标记，不是正文；节选和关键词都只留正文
  function stripStatusBlocks(s) {
    s = String(s || '');
    if (s.indexOf('[') < 0 && s.indexOf('【') < 0 && s.indexOf('<') < 0 && s.indexOf('状态') < 0) return s;
    return s
      .replace(/<(status|state|info|scene)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/【\s*(状态栏|状态|场景|信息)\s*】[\s\S]*?【\s*\/\s*(状态栏|状态|场景|信息)\s*】/g, ' ')
      .replace(/\[\s*(Info|Quote|Outfit|Status|State|Scene|Time|Date|Location|Weather|状态栏|状态|时间|日期|地点|场景|天气|衣着|服装|心情|好感度?|关系)\b[^\]]*\]/gi, ' ')
      .replace(/\[[^\]\n]{0,400}\]/g, function (blk) {
        return /(星期[一二三四五六日天]|\d+\s*°C|状态栏|Info\b|Quote\b|Outfit\b)/.test(blk) ? ' ' : blk;
      })
      .replace(/^\s*(状态栏|【状态[^】]*】)\s*[:：][^\n]*$/gm, ' ');
  }
  function cleanText(s) {
    s = stripStatusBlocks(String(s || ''));
    if (!/[<`#>*~|\\{]/.test(s)) return s; // 无标记快路，少跑五遍正则
    return s
      .replace(/<(thinking|think|reasoning|thought)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/[#>*`~|\\]/g, ' ')
      .replace(/\{\{[^}]*\}\}/g, ' ');
  }
  var STOP_CHARS = '的了是我你他她它这那就都也还又很把被让给对和与或但如果因为所以什么怎么没有一个自己知道觉得可以不是不要会能要去来上下里中时后前过着地得啊呢吧吗呀哦嗯哈哎么之其为以于从到而及等';
  var STOP_WORDS = {};
  ('我们 你们 他们 她们 自己 什么 怎么 为什么 没有 可以 不是 不要 知道 觉得 认为 以为 一个 这个 那个 时候 现在 已经 还是 就是 这样 那样 因为 所以 但是 如果 虽然 而且 或者 然后 于是 真的 好像 应该 可能 需要 开始 继续 突然 慢慢 轻轻 看着 听着 想着 说着 笑着 走着 站着 坐着 躺着 眼睛 心里 手里 脸上 身上 头上 嘴里 声音 样子 感觉 事情 东西 地方 问题 情况 关系 方式 方法 结果 原因 过程 状态 程度 部分 方面 之间 以后 以前 之前 之后 发生 出现 存在 成为 变成 看起来 听起来 说起来 想到 看到 听到 说到 做到 找到 得到 不知道 没想到 忍不住 不由得 下意识 无意识 不知不觉 轻声 低声 沉声 淡淡 缓缓 微微 悄悄 默默 静静 深深 紧紧 死死 牢牢 狠狠 重重 渐渐 逐渐 终于 终究 到底 究竟 简直 几乎 差点 险些 幸好 幸亏 难怪 原来 果然 竟然 居然 偏偏 恰恰 刚刚 刚才 正在 曾经 一直 始终 从来 永远 迟早 早晚 像是 直接 手机 电脑 今天 明天 昨天 晚上 早上 中午 下午 只是 只有 还有 当然 反正 毕竟 甚至 尤其 特别 非常 十分 相当 比较 更加 越来越 一下 一下子 一会儿 一点 一些 这种 那种 哪里 这里 那里 哪个 别人 大家 有人 没人 面前 身边 周围 空气 时间 世界 生活 日子 手指 眼睛 东西 地方 事情 样子 感觉 心里 脸上 手里 头上 身上 嘴里 目光 呼吸 心跳 身体 房间 门口 窗外 声音 指尖 掌心 耳边 鼻尖 唇边 肩膀 手臂 腿上 脚下 怀里 膝盖 脖子 下巴 额头 眉眼 眼眸 瞳孔 睫毛 皮肤 骨头 血液 脉搏 体温 气息 味道 香味 影子 灯光 阳光 月光 星光 夜色 天色 云层 雨声 风声 水声 脚步声 开门声 关门声 桌子 椅子 床上 沙发 地板 墙壁 天花板 窗户 窗帘 楼梯 走廊 客厅 卧室 厨房 浴室 阳台 街道 路边 车里 店里 学校里 公司里 家里 外面 里面 前面 后面 旁边 对面 角落 中央 边缘 深处 远处 近处 高处 低处').split(' ').forEach(function (w) { STOP_WORDS[w] = 1; });
  // 外貌/衣服/颜色/房间/星期类描写词：每张卡都写，停用或强降权，免得关键词全是衬衫领带
  ('深灰 浅灰 灰色 黑色 白色 红色 蓝色 绿色 粉色 紫色 黄色 棕色 金色 银色 衬衫 西装 领带 眼镜 裙子 外套 大衣 毛衣 卫衣 牛仔裤 长裤 短裤 鞋子 靴子 袜子 帽子 围巾 手套 衣服 衣角 袖口 领口 纽扣 拉链 口袋 头发 发丝 刘海 眼眸 瞳孔 睫毛 眉毛 鼻梁 嘴唇 脸颊 下巴 脖子 肩膀 手指 指尖 掌心 手腕 胸口 腰间 长腿 皮肤 主卧 卧室 客厅 厨房 浴室 阳台 书房 走廊 楼梯 窗帘 沙发 桌子 椅子 床边 床上 星期 周一 周二 周三 周四 周五 周六 周日 月份 日期').split(' ').forEach(function (w) { STOP_WORDS[w] = 1; });
  var APPEARANCE_WORDS = {};
  ('深灰 衬衫 灰色 黑色 西装 领带 眼镜 白色 主卧 星期 衣服 裙子 外套 头发 颜色 房间 窗外 灯光 影子').split(' ').forEach(function (w) { APPEARANCE_WORDS[w] = 1; });
  var EMOTION_WORDS = {};
  ('心动 吃醋 告白 吵架 和好 拥抱 亲吻 喜欢 爱你 想你 眼泪 哭了 笑了 生气 害羞 紧张 温柔 陪伴 约定 秘密 梦里 晚安 早安 牵手 靠近 心跳 脸红 委屈 安慰 守护 等待 重逢 分别 思念 幸福 难过 开心 害怕 勇气 真相 选择 命运 故事 冒险 战斗 胜利 失败 希望 绝望 暧昧 宠溺 撒娇 黏人 哄你 占有 偏执 救赎 遗憾 错过 后悔 原谅 挽回 暗恋 表白 求婚 结婚 离婚 分手 复合 信任 背叛 谎言 坦白 坦诚 依赖 孤独 温暖 安心 心疼 舍不得 放不下 忘不了 在乎 介意 嫉妒 羡慕 惊喜 感动 期待 失望 崩溃 疲惫 治愈 心安').split(' ').forEach(function (w) { EMOTION_WORDS[w] = 1; });
  function kwWeight(word) {
    if (EMOTION_WORDS[word]) return 2.4;
    if (APPEARANCE_WORDS[word] || STOP_WORDS[word]) return 0.12;
    return 1;
  }
  // 关键词提取：词频 × 搭配度（PMI 思路），用户说的话权重更高。
  // texts 可以是字符串数组，也可以是 {text,isUser} 数组。
  function extractKeywords(texts, excludeNames, topN) {
    var counts = {}, rawCounts = {}, charCounts = {}, pairCounts = {}, badCache = {};
    var totalChars = 0;
    var excl = (excludeNames || []).filter(Boolean);
    var fragSet = nameFragments(excl);
    (texts || []).forEach(function (item) {
      var raw = typeof item === 'string' ? item : (item && item.text) || '';
      var weight = (item && item.isUser) ? 3 : 1; // 你说的话权重更高
      var t = (item && item.clean) ? raw : cleanText(raw);
      excl.forEach(function (n) { if (n) t = t.split(n).join(' '); });
      var runs = t.match(/[一-鿿]{2,}/g) || [];
      runs.forEach(function (run) {
        for (var c = 0; c < run.length; c++) {
          charCounts[run[c]] = (charCounts[run[c]] || 0) + weight;
          totalChars += weight;
          if (c + 1 < run.length) {
            var pair = run.substr(c, 2);
            pairCounts[pair] = (pairCounts[pair] || 0) + weight;
          }
        }
        for (var len = 2; len <= 3; len++) {
          for (var i = 0; i + len <= run.length; i++) {
            var w = run.substr(i, len);
            var badKw = badCache[w];
            if (badKw === undefined) badKw = badCache[w] = isBadKeyword(w, fragSet);
            if (badKw) continue;
            var bad = false;
            for (var j = 0; j < w.length; j++) {
              if (STOP_CHARS.indexOf(w[j]) >= 0 && !(len >= 3 && j > 0 && j < w.length - 1)) { bad = true; break; }
            }
            if (bad) continue;
            counts[w] = (counts[w] || 0) + weight;
            rawCounts[w] = (rawCounts[w] || 0) + 1;
          }
        }
      });
    });
    function collocation(w) {
      var vals = [];
      for (var i = 0; i + 1 < w.length; i++) {
        var denom = (charCounts[w[i]] || 1) * (charCounts[w[i + 1]] || 1);
        vals.push(Math.log(((pairCounts[w.substr(i, 2)] || 0) + 0.5) * Math.max(totalChars, 1) / denom));
      }
      var min = Math.min.apply(null, vals);
      return Math.max(0.35, Math.min(1.6, 0.75 + min * 0.18));
    }
    var scored = Object.keys(counts)
      .filter(function (w) { return rawCounts[w] >= 2; })
      .map(function (w) {
        var lenW = w.length === 2 ? 1.15 : 1.0;
        return { word: w, count: counts[w], score: Math.sqrt(counts[w]) * lenW * collocation(w) * kwWeight(w) };
      });
    scored.sort(function (a, b) { return b.word.length - a.word.length || b.score - a.score; });
    var kept = [];
    scored.forEach(function (k) {
      var subsumed = kept.some(function (x) { return x.word.indexOf(k.word) >= 0 && x.score >= k.score * 0.7; });
      if (!subsumed) kept.push(k);
    });
    kept.sort(function (a, b) { return b.score - a.score; });
    return kept.slice(0, topN || 10);
  }

  // ---------- 模型提取与归一化 ----------
  // 只留大概型号（Gemini 3 / Claude Sonnet…），站子/渠道名去掉。
  function normalizeModel(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    s = s.replace(/^\[[^\]]*\]\s*/, '').replace(/^\([^)]*\)\s*/, '');
    if (s.indexOf('/') >= 0) s = s.split('/').pop();
    if (s.indexOf(':') >= 0 && !/^(gpt|claude|gemini)/i.test(s)) s = s.split(':').pop();
    var low = s.toLowerCase().replace(/_/g, '-').replace(/\s+/g, '-');
    var m;
    // 社区别名：哈基咪=Gemini，小克=Claude，细分类保留原名（见 cleanModelName）
    if (/哈基咪|哈吉米|hajimi|杰米尼/.test(low)) {
      m = low.match(/(\d+(?:\.\d+)?)/);
      return m ? 'Gemini ' + m[1] : 'Gemini';
    }
    if (/小克|克\s*\d/.test(low)) {
      if (/opus/.test(low)) return 'Claude Opus';
      if (/haiku/.test(low)) return 'Claude Haiku';
      if (/sonnet/.test(low)) return 'Claude Sonnet';
      return 'Claude';
    }
    if (/深度求索/.test(low)) return 'DeepSeek';
    if (/opus/.test(low)) return 'Claude Opus';
    if (/sonnet/.test(low)) return 'Claude Sonnet';
    if (/haiku/.test(low)) return 'Claude Haiku';
    if (/^(克|小克)/.test(low) || /克\s*\d/.test(low)) return 'Claude';
    if (/gemini/.test(low)) {
      m = low.match(/gemini[- ]?(\d+(?:\.\d+)?)/);
      return m ? 'Gemini ' + m[1] : 'Gemini';
    }
    if (/claude/.test(low)) {
      if (/opus/.test(low)) return 'Claude Opus';
      if (/haiku/.test(low)) return 'Claude Haiku';
      if (/sonnet/.test(low)) return 'Claude Sonnet';
      return 'Claude';
    }
    if (/gpt[- ]?4o/.test(low) || /chatgpt-4o/.test(low)) return 'GPT-4o';
    m = low.match(/gpt[- ]?(\d+(?:\.\d+)?)/);
    if (m) return 'GPT-' + Math.floor(parseFloat(m[1]));
    if (/^o[134](-|$)/.test(low)) return low.slice(0, 2).toUpperCase();
    if (/deepseek/.test(low)) return 'DeepSeek';
    if (/glm/.test(low)) return 'GLM';
    if (/qwen/.test(low)) return 'Qwen';
    if (/grok/.test(low)) return 'Grok';
    if (/llama/.test(low)) return 'Llama';
    if (/mistral|mixtral/.test(low)) return 'Mistral';
    if (/^(openai|anthropic|google|custom|default|unknown|api|chat|text|completion)$/.test(low)) return '';
    // 认不出的归「其他」，不硬塞成假型号；细分类保留原名
    return '其他';
  }
  // 细分类原名：清洗后完整保留站子名，如「昙花 克4.6 Opus」
  function cleanModelName(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';
    s = s.replace(/^[\[\(【]([^\]\)】]+)[\]\)】]\s*/, '$1 ')
      .replace(/[\/\\|]+/g, ' ')
      .replace(/[_]+/g, '-')
      .replace(/\s+/g, ' ').trim();
    return s.slice(0, 48);
  }
  function extractModelDetail(m) {
    if (!m || m.is_user) return { family: '', raw: '' };
    var cands = [];
    if (m.extra) { cands.push(m.extra.model); cands.push(m.extra.api); }
    if (Array.isArray(m.swipe_info)) {
      var idx = typeof m.swipe_id === 'number' ? m.swipe_id : 0;
      var cur = m.swipe_info[idx] || m.swipe_info[0];
      if (cur) {
        if (cur.extra) { cands.push(cur.extra.model); cands.push(cur.extra.api); }
        cands.push(cur.model);
      }
      m.swipe_info.forEach(function (si) {
        if (si && si.extra) cands.push(si.extra.model);
        if (si) cands.push(si.model);
      });
    }
    cands.push(m.model);
    for (var i = 0; i < cands.length; i++) {
      var n = normalizeModel(cands[i]);
      if (n) return { family: n, raw: cleanModelName(cands[i]) || n };
    }
    return { family: '', raw: '' };
  }
  function extractModel(m) { return extractModelDetail(m).family; }
  function normalizeSummaryDefaults(s) {
    if (!s || typeof s !== 'object') return s;
    if (!Array.isArray(s.msgs)) s.msgs = [];
    if (!s.kwByDay) s.kwByDay = {};
    if (!s.kwCtxByDay) s.kwCtxByDay = {};
    if (!s.modelByDay) s.modelByDay = {};
    if (!s.estimated && s._floorsFor !== s.msgs.length) { // 楼数按消息数缓存，不每算全量reduce（切tab卡顿）
      s.totalFloors = s.msgs.reduce(function (a, m) { return a + (m[9] ? 0 : 1); }, 0);
      s._floorsFor = s.msgs.length;
    }
    if (!s.firstTs && s.msgs.length) s.firstTs = s.msgs[0][0] || 0;
    if (!s.lastTs && s.msgs.length) s.lastTs = s.msgs[s.msgs.length - 1][0] || 0;
    // 不在这里盖新 schema：旧摘要没重读全文前保持旧版标记，扫描据此强制重读
    return s;
  }
  function summaryNeedsUpgrade(s) {
    // schema<7 的旧摘要开场白被整条删掉（时长少算），必须重读全文自动纠正（不用卸载）
    return !s || !Array.isArray(s.msgs) || (s.schema || 0) < SUMMARY_SCHEMA;
  }
  function hasStaleSummaries() {
    ensureCacheShape();
    return Object.keys(cache.chats).some(function (k) {
      var c = cache.chats[k];
      return c && !c.estimated && summaryNeedsUpgrade(c);
    });
  }

  // ---------- 聊天摘要 ----------
  function summarizeChat(raw, meta) {
    // raw: 数组，[0] header，其余消息；meta: {avatar, charName, file, fp}
    var header = (raw && raw[0] && (raw[0].chat_metadata || raw[0].create_date || raw[0].user_name)) ? raw[0] : {};
    var msgsRaw = (raw || []).slice(header === raw[0] ? 1 : 0);
    var createTs = parseTs(header.create_date);
    var mainChat = !!(header.chat_metadata && header.chat_metadata.main_chat);
    var userName = header.user_name || '';
    var msgs = [], kwByDay = {}, kwCtxByDay = {}, modelByDay = {};
    var textsByDay = {};
    var lastTs = 0;
    msgsRaw.forEach(function (m, rawIdx) {
      if (!m || m.is_system) return;
      // 开场白/空消息/纯状态栏：不计楼，但保留时间戳计陪伴时长（m[9]=1）。
      // v0.6.4 整条删掉开场白：几千条线每条少算「读开场白到回第一句」的间隔，
      // 累计 830 小时被算成 696 小时。楼数口径不变，时长不能丢。
      var mes0 = String(m.mes || '');
      var hasMedia = !!(m.extra && (m.extra.image || m.extra.video || m.extra.audio || m.extra.file || (m.extra.media && m.extra.media.length)));
      var noFloor = (rawIdx === 0 && !m.is_user) ||
        (!hasMedia && !cleanText(mes0).replace(/\s/g, '').length) ||
        (!hasMedia && mes0.trim().length <= 120 && /^\s*【\s*(状态栏|状态|场景|信息)\s*】[^\n]*$/.test(mes0.trim()));
      var sendTs = parseTs(m.send_date);
      var genFinTs = parseTs(m.gen_finished);
      var genStartTs = parseTs(m.gen_started);
      var ts = sendTs || genFinTs || genStartTs;
      // 精确活动时间：你发出的时刻与 AI 回完的时刻取更晚者（作息用）
      var actTs = Math.max(sendTs || 0, genFinTs || 0) || ts;
      if (!ts) { ts = lastTs; actTs = lastTs; } // 缺时间的老消息先借上一条，之后插值
      if (ts) lastTs = Math.max(lastTs, ts, actTs);
      var mes = String(m.mes || '');
      var cleanedMes = cleanText(mes);
      var len = cleanedMes.replace(/\s/g, '').length;
      var rerollN = Array.isArray(m.swipes) ? Math.max(0, m.swipes.length - 1) : 0;
      var gs0 = genStartTs, gf0 = genFinTs;
      var genWaitN = (gs0 && gf0 && gf0 > gs0 && gf0 - gs0 < 10 * 60 * 1000) ? gf0 - gs0 : 0;
      var modelDetail = extractModelDetail(m);
      var model = modelDetail.family;
      // 瘦身元组：actTs 与 ts 接近就不存（读时回落 ts），genWait 取整秒，尾部空值截断
      var tuple = [ts, m.is_user ? 1 : 0, len, hashStr((m.is_user ? 'u|' : 'a|') + String(m.send_date || ts) + '|' + (m.name || '') + '|' + mes.length + '|' + mes),
        rerollN, Math.round(genWaitN / 1000) * 1000, Math.abs(actTs - ts) > 60000 ? actTs : 0, model,
        modelDetail.raw && modelDetail.raw !== model ? modelDetail.raw : '', noFloor ? 1 : 0];
      while (tuple.length > 4 && !tuple[tuple.length - 1]) tuple.pop();
      msgs.push(tuple);
      if (ts && !noFloor) { // 开场白不进关键词/模型统计，只计时长
        var dk = dateKey(ts);
        // 关键词限量：单条截断 500 字、每卡每天最多喂 40 条，超长聊天不拖慢摘要
        var dayTexts = textsByDay[dk] = textsByDay[dk] || [];
        if (dayTexts.length < 40) dayTexts.push({ text: cleanedMes.slice(0, 500), isUser: !!m.is_user, clean: true });
        if (!m.is_user) {
          var mk = model || '未知';
          var md = modelByDay[dk] = modelByDay[dk] || {};
          var me = md[mk] = md[mk] || { n: 0, words: 0 };
          me.n++; me.words += len;
        }
      }
    });
    // 时间插值：开头缺时间的借第一条有效时间
    var firstValid = 0;
    for (var i = 0; i < msgs.length; i++) if (msgs[i][0]) { firstValid = msgs[i][0]; break; }
    if (!firstValid) firstValid = createTs || parseTs(meta.file) || Date.now(); // 时间全解析失败也不能整段丢时长
    msgs.forEach(function (m) { if (!m[0]) m[0] = firstValid; });
    msgs.sort(function (a, b) { return a[0] - b[0]; });
    Object.keys(textsByDay).forEach(function (dk) {
      var top = extractKeywords(textsByDay[dk], [meta.charName, userName], 10); // 每卡每天只留 top10，摘要瘦身
      if (top.length) {
        kwByDay[dk] = {}; kwCtxByDay[dk] = {};
        var cleanedDay = textsByDay[dk].map(function (x) { return x.text.replace(/\s+/g, ' '); });
        top.forEach(function (k) {
          kwByDay[dk][k.word] = k.count;
          // 出处语境：找第一句含这个词的话，截一小段，关键词不再光秃秃一个词
          for (var ti = 0; ti < cleanedDay.length; ti++) {
            var rawT = cleanedDay[ti];
            var pos = rawT.indexOf(k.word);
            if (pos >= 0) {
              kwCtxByDay[dk][k.word] = rawT.slice(Math.max(0, pos - 8), pos + k.word.length + 10).trim();
              break;
            }
          }
        });
      }
    });
    return {
      avatar: meta.avatar, charName: meta.charName, file: meta.file, fp: meta.fp,
      createTs: createTs || (msgs.length ? msgs[0][0] : 0),
      mainChat: mainChat, userName: userName,
      firstTs: msgs.length ? msgs[0][0] : 0,
      lastTs: msgs.length ? msgs[msgs.length - 1][0] : 0,
      totalFloors: msgs.reduce(function (a, m) { return a + (m[9] ? 0 : 1); }, 0), msgs: msgs,
      kwByDay: kwByDay, kwCtxByDay: kwCtxByDay, modelByDay: modelByDay, schema: SUMMARY_SCHEMA
    };
  }

  // ---------- 扫描 ----------
  var scanState = { running: false, stop: false, done: 0, total: 0, lines: 0, errors: 0, lastRun: 0,
    listOk: 0, listFail: 0, found: 0, readOk: 0, readFail: 0, soloFound: 0, route: '', summary: '',
    emptyLists: 0, listShapes: {}, listFailExamples: [], totalCards: 0, skippedNoChat: 0, firstScan: false,
    unchanged: 0, discovered: 0, requests: 0, deferred: 0, estimated: 0, branchDup: 0, backfill: false,
    phase: 'idle', startedAt: 0, lastProgressAt: 0, error: '', showCard: false, silent: false, runId: 0 };
  var SCAN_DIAG_KEY = 'tavern_daily_scan_diag_v1';
  function loadScanDiag() {
    try {
      var d = JSON.parse(hostWin.localStorage.getItem(SCAN_DIAG_KEY) || 'null');
      if (d && d.lastRun) {
        scanState.lastRun = d.lastRun; scanState.found = d.found || 0;
        scanState.unchanged = d.unchanged || 0; scanState.readOk = d.readOk || 0;
        scanState.readFail = d.readFail || 0; scanState.branchDup = d.branchDup || 0;
        scanState.summary = d.summary || '';
        return d;
      }
    } catch (e) {}
    return null;
  }
  function saveScanDiag() {
    // 存不进去（localStorage 被占满）就缩短摘要重试，绝不静默丢
    var payload = {
      lastRun: scanState.lastRun || Date.now(), found: scanState.found || 0,
      unchanged: scanState.unchanged || 0, readOk: scanState.readOk || 0,
      readFail: scanState.readFail || 0, branchDup: scanState.branchDup || 0,
      summary: scanState.summary || ''
    };
    try { hostWin.localStorage.setItem(SCAN_DIAG_KEY, JSON.stringify(payload)); return true; }
    catch (e) {
      try {
        payload.summary = String(payload.summary || '').slice(0, 80);
        hostWin.localStorage.setItem(SCAN_DIAG_KEY, JSON.stringify(payload));
        return true;
      } catch (e2) { return false; }
    }
  }
  // 扫描诊断显示兜底：持久化没存上/旧版补完的，按缓存真实数据推导，
  // 明明补全1644/1644不许再显示「还没扫过/0条」
  function effectiveScanDiag() {
    var saved = peekScanDiag() || {};
    ensureCacheShape();
    var chatCount = Object.keys(cache.chats || {}).length;
    var pendingCount = Object.keys(cache.pending || {}).length;
    var found = scanState.found || saved.found || chatCount;
    var lastRun = scanState.lastRun || saved.lastRun || cache.updatedAt || 0;
    var summary = scanState.summary || saved.summary || '';
    if (!summary && chatCount) {
      summary = '已存 ' + chatCount + ' 条线' + (pendingCount ? '，还有 ' + pendingCount + ' 条待补' : '，全部补完了，时长是全量算的');
    }
    return {
      lastRun: lastRun, found: found,
      unchanged: scanState.unchanged || saved.unchanged || 0,
      readOk: scanState.readOk || saved.readOk || 0,
      readFail: scanState.readFail || saved.readFail || 0,
      branchDup: scanState.branchDup || saved.branchDup || 0,
      summary: summary
    };
  }
  function peekScanDiag() {
    try { return JSON.parse(hostWin.localStorage.getItem(SCAN_DIAG_KEY) || 'null'); } catch (e) { return null; }
  }
  loadScanDiag(); // 设置页诊断显示上次真实扫描，不许每次打开清零
  function requestHeaders() {
    var c = ctx();
    try {
      if (c && typeof c.getRequestHeaders === 'function') return c.getRequestHeaders();
    } catch (e) {}
    return { 'Content-Type': 'application/json' };
  }
  function postJson(url, body, timeoutMs) {
    var headers = Object.assign({}, requestHeaders());
    if (!headers['Content-Type'] && !headers['content-type']) headers['Content-Type'] = 'application/json';
    var ctrl = null, timer = null;
    try {
      if (typeof AbortController !== 'undefined') {
        ctrl = new AbortController();
        timer = setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, timeoutMs || 20000);
      }
    } catch (e) { ctrl = null; }
    var opts = { method: 'POST', headers: headers, body: JSON.stringify(body || {}) };
    if (ctrl) opts.signal = ctrl.signal;
    var limit = timeoutMs || 20000;
    var request = hostWin.fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error(url + ' 返回 ' + r.status);
      return r.text();
    }).then(function (text) {
      if (text == null || text === '') return null;
      try { return JSON.parse(text); } catch (e) { return text; }
    });
    // 硬超时：个别 WebView 的 fetch 不理 AbortController，也不能无限挂住扫描
    return Promise.race([request, new Promise(function (_, reject) {
      setTimeout(function () { reject(new Error(url + ' 超时没响应')); }, limit);
    })]).then(function (v) {
      if (timer) clearTimeout(timer);
      return v;
    }, function (e) {
      if (timer) clearTimeout(timer);
      if (e && (e.name === 'AbortError' || /abort/i.test(e.message || ''))) throw new Error(url + ' 超时没响应');
      throw e;
    });
  }
  function getCharacters() {
    var c = ctx();
    var chars = (c && c.characters) || hostWin.characters || [];
    return (chars || []).filter(function (ch) { return ch && ch.avatar && ch.name; });
  }
  function stripJsonl(name) { return String(name == null ? '' : name).replace(/\.jsonl$/i, ''); }
  function shapeFingerprint(resp) {
    if (resp === null) return 'null';
    if (resp === undefined) return 'undefined';
    if (typeof resp === 'string') return 'string(' + resp.length + ')';
    if (Array.isArray(resp)) {
      if (!resp.length) return 'array<empty>';
      var f = resp[0];
      if (typeof f === 'string') return 'array<string>×' + resp.length;
      if (f && typeof f === 'object') return 'array<object{' + Object.keys(f).sort().slice(0, 8).join(',') + '}>×' + resp.length;
      return 'array<' + typeof f + '>×' + resp.length;
    }
    if (typeof resp === 'object') return 'object{' + Object.keys(resp).sort().slice(0, 8).join(',') + '}';
    return typeof resp;
  }
  function normalizeListItems(arr) {
    return (arr || []).map(function (it) {
      if (typeof it === 'string') return { file_name: it };
      return it;
    }).filter(function (it) { return it && typeof it === 'object' && itemFileName(it); });
  }
  // SillyTavern 源码（src/endpoints/characters.js /chats）：没聊天文件夹时返回
  // {error:true}，文件夹空返回 []，simple 返回 [{file_name,file_id}]，
  // 否则返回 getChatInfo 数组。{error:true} 是「没聊过」，不是失败。
  function parseListResponse(resp) {
    if (resp === null || resp === undefined || resp === '') return [];
    if (typeof resp === 'string') {
      try { return parseListResponse(JSON.parse(resp)); } catch (e) { return null; }
    }
    if (Array.isArray(resp)) return normalizeListItems(resp);
    if (resp && typeof resp === 'object') {
      var keys = Object.keys(resp);
      if (!keys.length) return [];
      var nested = resp.chats || resp.items || resp.result || resp.data;
      if (nested !== undefined) {
        var inner = parseListResponse(nested);
        if (inner) return inner;
      }
      if (resp.error && !resp.file_name && !resp.file_id && !resp.file) return [];
      if (itemFileName(resp)) return [resp];
      var vals = keys.map(function (k) { return resp[k]; })
        .filter(function (v) { return typeof v === 'string' || (v && typeof v === 'object'); });
      var norm = normalizeListItems(vals);
      if (norm.length) return norm;
    }
    return null;
  }
  function itemFileName(item) {
    if (typeof item === 'string') return stripJsonl(item);
    if (!item || typeof item !== 'object') return '';
    return stripJsonl(item.file_name || item.file_id || item.name || item.file || '');
  }
  function itemFingerprint(item) {
    var last = item.last_mes || item.last_message_time || item.mtime || '';
    var ts = parseTs(last);
    return String(ts || last || '') + '|' +
      String(item.file_size || item.size || '') + '|' +
      String(item.chat_items || item.message_count || item.mes_count || '');
  }
  // 指纹比对：最后时间必须对上，且大小/楼数不能互相矛盾。
  // 以前任一字段对上就认没变，编辑/重roll/删楼后楼数不变会一直用旧缓存。
  // 只放宽 chat_items 差 1（两接口算不算 header 的口径差）。
  function fpMatches(oldFp, item) {
    var probe = itemFingerprint(item || {}).split('|');
    if (!oldFp) return !probe[0] && !probe[1] && !probe[2]; // 两边都没指纹字段才认没变，有字段没旧指纹必须全读
    if (!probe[0] && !probe[1] && !probe[2]) return true; // simple 列表没字段，没法证明变了
    if (oldFp === itemFingerprint(item)) return true;
    var a = String(oldFp).split('|'), b = probe;
    var ats = parseTs(a[0]) || Number(a[0]) || 0, bts = parseTs(b[0]) || Number(b[0]) || 0;
    if (ats && bts && ats !== bts) return false; // 最后活动变了就是有新消息
    if (a[1] && b[1] && a[1] !== b[1]) return false; // 大小变了：编辑/重roll/增删
    if (a[2] && b[2] && Math.abs(Number(a[2]) - Number(b[2])) > 1) return false;
    return !!((ats && bts) || (a[1] && b[1]) || (a[2] && b[2]));
  }
  function itemLastTs(item) {
    if (!item) return 0;
    return parseTs(item.last_mes || item.last_message_time || item.mtime || item.last_ts || item.lastTs) || 0;
  }
  function itemChatItems(item) {
    if (!item) return 0;
    return Number(item.chat_items || item.message_count || item.mes_count || item.totalFloors) || 0;
  }
  function jobLastTs(job) { return job.lastTs || itemLastTs(job.item) || 0; }
  function serializeJob(job, reason) {
    ensureCacheShape();
    var oldPend = cache.pending[job.key] || {};
    return { group: !!job.group, id: job.id || '', avatar: job.avatar || '', name: job.name || '',
      file: job.file, key: job.key, item: job.item || {}, lastTs: jobLastTs(job), reason: reason || 'deferred',
      failCount: job.failCount != null ? job.failCount : (oldPend.failCount || 0),
      nextRetryAt: job.nextRetryAt != null ? job.nextRetryAt : (oldPend.nextRetryAt || 0),
      lastError: job.lastError || oldPend.lastError || '' };
  }
  function resetPendingFails() {
    ensureCacheShape();
    Object.keys(cache.pending).forEach(function (k) { cache.pending[k].failCount = 0; cache.pending[k].nextRetryAt = 0; });
    // 手动继续补全/重新计算：读不到的线也给一次机会，重新排队真读
    var requeued = 0;
    Object.keys(cache.chats).forEach(function (k) {
      var sm = cache.chats[k];
      if (sm && sm.unreadable) {
        requeued++;
        sm.unreadable = false; sm.pending = true;
        cache.pending[k] = { group: !!sm.isGroup, id: sm.isGroup ? String(sm.avatar || '').replace(/^group:/, '') : '',
          avatar: sm.isGroup ? '' : (sm.avatar || ''), name: sm.charName || '', file: sm.file, key: k,
          item: {}, lastTs: sm.lastTs || 0, reason: 'failed', failCount: 0, nextRetryAt: 0, lastError: '' };
      }
    });
    if (requeued && cache.bpHigh) { // 用户明确重试才允许done相应回落，不被高水位掩盖成已补完
      cache.bpHigh.done = Math.max(0, (cache.bpHigh.done || 0) - requeued);
      try { hostWin.localStorage.setItem('tavern_daily_bp_high_v1', JSON.stringify(cache.bpHigh)); } catch (e) {}
    }
  }
  // 永久失败（文件没了/空内容）vs 暂时失败（超时/网络/5xx）：前者跳过估算真结束，后者退避重试
  function isPermanentReadError(e) {
    var m = String((e && e.message) || e || '');
    return /返回\s*(404|410)\b|文件不存在|not found|内容为空|chat not found/i.test(m);
  }
  var BACKFILL_FAIL_TOTAL_MAX = 8; // 暂时失败累计这么多次仍读不到，也按读不到跳过估算，不无限刷请求
  function markUnreadable(job, errMsg) {
    ensureCacheShape();
    var sm = ensureEstimatedSummary(job);
    sm.unreadable = true; sm.pending = false; sm.unreadableReason = String(errMsg || '读不到');
    delete cache.pending[job.key];
    cacheDirty = true;
    return sm;
  }
  // 更早/超限的线：只用 recent 元数据（楼数/最后时间）估算占位，标记待补，不拉全文
  function ensureEstimatedSummary(job) {
    ensureCacheShape();
    var old = cache.chats[job.key];
    if (old && !old.estimated && Array.isArray(old.msgs) && old.msgs.length) {
      if (job.branchDup) { old.branchDup = true; old.pending = false; delete cache.pending[job.key]; }
      else if (!old.unreadable) old.pending = true;
      return old;
    }
    if (old && old.unreadable && !job.branchDup) { old.pending = false; return old; }
    var lastTs = jobLastTs(job);
    var floors = itemChatItems(job.item);
    var s = {
      avatar: job.group ? 'group:' + job.id : job.avatar,
      charName: job.name, file: job.file, fp: itemFingerprint(job.item || {}),
      createTs: lastTs, mainChat: false, userName: '',
      firstTs: lastTs, lastTs: lastTs, totalFloors: floors,
      msgs: (lastTs && !job.branchDup) ? [[lastTs, 0, 0, hashStr('est|' + job.key + '|' + lastTs), 0, 0]] : [], // 分支副本不造假消息，免得重复计时长
      kwByDay: {}, modelByDay: {}, schema: SUMMARY_SCHEMA,
      estimated: true, pending: true
    };
    if (job.group) s.isGroup = true;
    if (job.branchDup) { s.branchDup = true; s.pending = false; delete cache.pending[job.key]; } // 分支副本只估算=已处理，绝不留待补队列反复补
    cache.chats[job.key] = s;
    scanState.estimated++;
    return s;
  }
  function deferJob(job, reason) {
    ensureCacheShape();
    // 已补好的线绝不塞回待补：常规扫描把它们重新排队是进度倒退 2908→2860 的根源。
    // 内容真变了下次扫描会重新发现，不靠待补队列记。
    var doneOld = cache.chats[job.key];
    if (summaryDone(doneOld) && fpMatches(doneOld.fp, job.item || {})) { delete cache.pending[job.key]; scanState.deferred++; return; }
    if (doneOld && doneOld.unreadable) { doneOld.unreadable = false; } // 文件又出现/变了，重新给机会真读
    // 已补好但指纹变了（新消息/编辑/重roll）：必须排队全读，提速不牺牲准确
    if (reason !== 'branch') cache.pending[job.key] = serializeJob(job, reason);
    ensureEstimatedSummary(job);
    scanState.deferred++;
    cacheDirty = true;
  }
  // 选本次真正拉全文的线：近 90 天、按最后活动降序、上限 300；
  // 已标记待补且元数据没变的线常规扫描不再拉（日常重开零全文），年档后台补。
  function selectFetchJobs(changed, backfill) {
    ensureCacheShape();
    var sorted = changed.slice().sort(function (a, b) {
      var ao = cache.chats[a.key], bo = cache.chats[b.key];
      var aStale = ao && summaryNeedsUpgrade(ao) ? 1 : 0, bStale = bo && summaryNeedsUpgrade(bo) ? 1 : 0;
      return bStale - aStale || jobLastTs(b) - jobLastTs(a); // 旧楼层摘要优先重读纠正
    });
    if (backfill) return { fetch: sorted.slice(0, BACKFILL_BATCH), deferred: sorted.slice(BACKFILL_BATCH) };
    var cutoff = Date.now() - SCAN_RECENT_DAYS * 86400000;
    var fetch = [], deferred = [];
    sorted.forEach(function (job) {
      var pend = cache.pending[job.key];
      var oldSum = cache.chats[job.key];
      var pendSame = pend && pend.reason !== 'failed' && !(oldSum && summaryNeedsUpgrade(oldSum)) &&
        fpMatches(itemFingerprint(pend.item || {}), job.item || {}); // 旧楼层摘要不许被待补挡住重读（7楼不纠正根源）
      var lastTs = jobLastTs(job);
      if (pendSame) { deferred.push({ job: job, reason: pend.reason || 'deferred' }); return; }
      if (lastTs && lastTs < cutoff) { deferred.push({ job: job, reason: 'old' }); return; }
      if (fetch.length >= SCAN_FETCH_LIMIT) { deferred.push({ job: job, reason: 'cap' }); return; }
      fetch.push(job);
    });
    return { fetch: fetch, deferred: deferred };
  }
  function parseChatResponse(resp) {
    if (Array.isArray(resp)) return resp;
    if (typeof resp === 'string') {
      var lines = resp.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
      var out = [];
      for (var i = 0; i < lines.length; i++) {
        try { out.push(JSON.parse(lines[i])); } catch (e) { return null; }
      }
      return out.length ? out : null;
    }
    if (resp && typeof resp === 'object') {
      if (Array.isArray(resp.chat)) return resp.chat;
      if (Array.isArray(resp.messages)) return resp.messages;
      if (Array.isArray(resp.data)) return resp.data;
      var keys = Object.keys(resp).filter(function (k) { return /^\d+$/.test(k); })
        .sort(function (a, b) { return Number(a) - Number(b); });
      if (keys.length) return keys.map(function (k) { return resp[k]; });
    }
    return null;
  }
  function noteListShape(resp) {
    var fp = shapeFingerprint(resp);
    scanState.listShapes[fp] = (scanState.listShapes[fp] || 0) + 1;
  }
  function fetchChatList(ch) {
    return postJson('/api/characters/chats', { avatar_url: ch.avatar }).then(function (resp) {
      noteListShape(resp);
      var list = parseListResponse(resp);
      if (list) return list;
      throw new Error('列表形状认不出：' + shapeFingerprint(resp));
    }).catch(function (e1) {
      return postJson('/api/characters/chats', { avatar_url: ch.avatar, simple: true }).then(function (resp) {
        noteListShape(resp);
        var list = parseListResponse(resp);
        if (list) return list;
        throw new Error('列表形状认不出：' + shapeFingerprint(resp) + '（' + e1.message + '）');
      });
    });
  }
  function fetchChatBody(chName, avatar, fileName, timeoutMs) {
    var file = stripJsonl(fileName);
    var attempts = [
      { ch_name: chName, file_name: file, avatar_url: avatar },
      { avatar_url: avatar, file_name: file }
    ];
    var i = 0, lastErr = null;
    function next() {
      if (i >= attempts.length) return Promise.reject(lastErr || new Error('聊天读不到'));
      return postJson('/api/chats/get', attempts[i++], timeoutMs || 8000).then(function (resp) {
        var arr = parseChatResponse(resp);
        if (arr) return arr;
        lastErr = new Error('聊天内容形状认不出');
        return next();
      }).catch(function (e) {
        lastErr = e;
        if (/超时/.test(e.message || '') || isPermanentReadError(e)) throw e; // 404文件不存在换参数也读不到，不白等第二次
        return next();
      });
    }
    return next();
  }
  function scanAll(onProgress, opts) {
    if (scanState.running) return Promise.resolve(false);
    // 等 IndexedDB 缓存读完再扫；没读完宁可这次不扫，也不全量重扫冲数据
    return waitCacheReady().then(function () {
      if (!cacheReadySettled) { failScan('聊天记录缓存还在读，这次先不扫，免得把已有数据冲掉。等几秒点重试。', onProgress); return false; }
      return scanAllInner(onProgress, opts);
    })
      .catch(function (e) { failScan('更新聊天记录没成功：' + e.message + '。已有数据还能看，点重试再试一次。', onProgress); return false; });
  }
  function lastChatTs(ch) { return parseTs(ch && ch.date_last_chat) || 0; }
  function throttleProgress(onProgress) {
    var lastAt = 0;
    return function (st) {
      if (!onProgress) return;
      var t = Date.now();
      if (st.running && t - lastAt < 1000) return; // 进度最多1秒刷一次，不闪屏
      lastAt = t;
      st.lastProgressAt = t;
      onProgress(st);
    };
  }
  var scanRunSeq = 0, scanWatchdogTimer = 0;
  function initScanState(allChars, firstScan, opts) {
    opts = opts || {};
    var now = Date.now();
    var prevRoute = scanState.route || '', prevSummary = scanState.summary || '';
    scanState = { running: true, stop: false, done: 0, total: 0, lines: 0, errors: 0,
      lastRun: scanState.lastRun, listOk: 0, listFail: 0, found: 0, readOk: 0, readFail: 0,
      soloFound: 0, route: '', summary: '', emptyLists: 0, listShapes: {}, listFailExamples: [],
      totalCards: allChars.length, skippedNoChat: 0, firstScan: firstScan,
      unchanged: 0, discovered: 0, requests: 0, deferred: 0, estimated: 0, branchDup: 0, backfill: false,
      phase: opts.phase || 'discovering', startedAt: now, lastProgressAt: now, error: '',
      showCard: !!opts.showCard, silent: !!opts.silent, runId: ++scanRunSeq,
      route: opts.phase === 'backfill' ? prevRoute : '', summary: opts.phase === 'backfill' ? prevSummary : '' };
    startScanWatchdog(scanState.runId);
  }
  function stopScanWatchdog() {
    if (scanWatchdogTimer) { clearInterval(scanWatchdogTimer); scanWatchdogTimer = 0; }
  }
  function failScan(message, onProgress) {
    stopScanWatchdog();
    scanState.running = false;
    scanState.stop = true;
    scanState.phase = 'error';
    scanState.error = message;
    scanState.showCard = false; // 有数据时错误只出小条，绝不大卡盖正文
    scanState.silent = hasUsableData();
    unfreezeStats();
    scanState.lastRun = Date.now();
    saveScanDiag();
    log(message);
    if (onProgress) onProgress(scanState);
    else if (ui.open) renderBody();
    if (hasUsableData()) {
      // 找卡失败/发现0条自动收起，继续显示上次完整数据，不一直挂着
      var errAt = scanState.lastRun;
      setTimeout(function () {
        if (scanState.phase === 'error' && scanState.lastRun === errAt) {
          scanState.error = ''; scanState.phase = 'done';
          if (ui.open) updateScanSlot();
        }
      }, 5000);
    }
  }
  // 看门狗：发现阶段最多 16 秒；非发现阶段 total=0 且 5 秒没推进直接结束。
  // 绝不让面板停在 0/0 无限转圈。迟到的请求回来也会被 stop 挡住。
  function checkScanWatchdog(now) {
    now = now || Date.now();
    if (!scanState.running) { stopScanWatchdog(); return false; }
    if (scanState.phase === 'discovering' && now - scanState.startedAt > 16000) {
      failScan('更新聊天记录超时了，酒馆这次没回话。已有数据还能看，点重试再试一次。');
      return true;
    }
    if (!scanState.total && scanState.phase !== 'discovering' && now - scanState.lastProgressAt > 5000) {
      failScan('更新聊天记录卡住了，已经自动停下。已有数据还能看，点重试再试一次。');
      return true;
    }
    if (scanState.found > 0 && scanProcessed() >= scanState.found && now - scanState.lastProgressAt > 4000) {
      // 全处理完（含全跳过）却卡在收尾：立刻收起扫描卡，不许挂99%
      scanState.showCard = false; scanState.silent = true;
      if (ui.open) updateScanSlot();
    }
    if (scanState.phase !== 'discovering' && now - scanState.lastProgressAt > 45000) {
      failScan('扫描 45 秒没动静，已经自动停下免得假死。已有数据还能看，点重试接着扫。');
      return true;
    }
    return false;
  }
  function startScanWatchdog(runId) {
    stopScanWatchdog();
    scanWatchdogTimer = setInterval(function () {
      if (!scanState.running || scanState.runId !== runId) { stopScanWatchdog(); return; }
      checkScanWatchdog(Date.now());
    }, 500);
  }
  function finishScan(onProgress, needGroups) {
    if (scanState.error) return Promise.resolve(false); // 看门狗已结束，迟到结果不覆盖错误态
    var chain = needGroups
      ? Promise.race([scanGroups(), new Promise(function (r) { setTimeout(r, 8000); })]) // 群聊收尾最多等8秒，不拖住扫描卡收起
      : Promise.resolve();
    return chain.then(function () {
      if (scanState.error) return false;
      includeCurrentChat();
      stopScanWatchdog();
      scanState.running = false;
      scanState.showCard = false; scanState.silent = true; // 完成立刻收起大卡
      ensureCacheShape();
      unfreezeStats(); // 批次/扫描结束必解冻，pending卡住也不能把数字冻死
      saveSnapshot(); // 少量pending也更新今日快照（累计防腰斩守卫在saveSnapshot内）
      scanState.phase = 'done';
      scanState.lastProgressAt = Date.now();
      scanState.lastRun = Date.now();
      saveCache(true);
      invalidateStats();
      var shapeLine = Object.keys(scanState.listShapes).map(function (k) {
        return k + '×' + scanState.listShapes[k];
      }).join('、');
      ensureCacheShape();
      if (!scanState.backfill) scanState.summary = '卡 ' + scanState.totalCards + ' 张 · 发现线 ' + scanState.found +
        ' 条（没变的 ' + scanState.unchanged + ' 条跳过，待补 ' + Object.keys(cache.pending).length +
        ' 条，分支副本 ' + scanState.branchDup + ' 条只估算）· 成功读线 ' + scanState.readOk +
        ' · 读失败 ' + scanState.readFail + ' · 本次请求约 ' + scanState.requests + ' 次' +
        ' · 提取路线：' + scanState.route +
        (shapeLine ? ' · 列表形状：' + shapeLine : '') +
        (scanState.listFailExamples.length ? ' · 失败例子：' + scanState.listFailExamples.join('；') : '');
      saveScanDiag();
      log((scanState.stop ? '扫描已停止，已扫的部分都存好了，下次接着扫。' : '扫描完成。') + scanState.summary);
      if (scanState.backfill && !scanState.stop && !Object.keys(cache.pending).length) {
        var bpDone = backfillProgress();
        toast(bpDone.unreadable ? '补全结束：' + bpDone.unreadable + ' 条读不到已按估算计，其余全量合并' : '聊天记录全部补全完了，时长已按全量更新');
        log('补全完成：已处理 ' + bpDone.done + '/' + bpDone.total + (bpDone.unreadable ? '，其中 ' + bpDone.unreadable + ' 条读不到按估算计' : '，全部实算'));
      }
      if (!Object.keys(cache.pending || {}).length) precomputeStatsSoon();
      if (ui.open) { updateScanSlot(); renderBody(); } // 结束必重渲染一次（滚动/打字由renderBody自己让路）
      if (onProgress) onProgress(scanState);
      try {
        if (ui.open && ui.page === 'board') loadPkBoardUi();
        else if (settings.pkAuto && pkServerBase()) reportPkAuto(); // 只上报不拉榜，节流在 reportPkAuto 里
      } catch (e) {}
      // 只有用户点「停止」才暂停补全；关面板停常规扫描绝不连带暂停补全
      // （旧版关面板→stop→backfillPaused=true，开面板又暂停补全，两头堵死=死活不变）
      if (scanState.stop && scanState.stopReason === 'user') backfillPaused = true;
      if (scanState.backfill) { var bpFin = backfillProgress(); log('本批补全结束：已补全 ' + bpFin.done + '/' + bpFin.total + '（' + bpFin.pct + '%），还差 ' + bpFin.pending + ' 条'); }
      pruneDonePending();
      if (!backfillPaused && !(recalcState.running && recalcState.phase === '排队') && Object.keys(cache.pending).length) {
        backfillQueued = false;
        scheduleIdleBackfill(150); // 有可补的马上续批；只剩退避等待的，schedule会按重试时间排
      } else if (scanState.backfill && !Object.keys(cache.pending).length) {
        log('补全队列已清空，补全结束，不再开新批次');
      }
      return true;
    });
  }
  // 扫描后后台分片预热日/周/累计统计，打开总览直接命中缓存不现算
  var precomputeTimer = 0;
  function precomputeStatsSoon() {
    if (destroyed || precomputeTimer) return;
    var steps = [['day', undefined], ['week', undefined], ['month', undefined]], idx = 0; // 预热常用档，切页不现算
    var cacheAt = cache.updatedAt;
    function step() {
      precomputeTimer = 0;
      if (destroyed || scanState.running || cache.updatedAt !== cacheAt || idx >= steps.length) return;
      if (ui.open && panelScrolling()) { precomputeTimer = setTimeout(step, 300); return; } // 滚动中不预热，停稳空闲预渲染相邻页统计
      try { computeStats(steps[idx][0], Date.now(), steps[idx][1]); } catch (e) {}
      idx++;
      if (idx < steps.length) precomputeTimer = setTimeout(step, 80); // 分片间隔拉开，不和滚动抢帧
    }
    precomputeTimer = setTimeout(step, 200);
  }
  // 一次 recent 发现全部聊天：avatar/file_name/last_mes/file_size/chat_items/group
  function fetchRecentDiscovery() {
    var payloads = [{ max: 3000, metadata: true }, { max: 1000, metadata: true }, {}];
    var pi = 0, deadline = Date.now() + 12000, lastErr = null;
    function next() {
      var remain = deadline - Date.now();
      if (pi >= payloads.length || remain <= 0) {
        scanState.discoveryError = lastErr ? lastErr.message : '超时没响应';
        return Promise.resolve(null);
      }
      var payload = payloads[pi++];
      scanState.requests++;
      scanState.lastProgressAt = Date.now();
      return postJson('/api/chats/recent', payload, remain).then(function (resp) {
        var list = parseListResponse(resp);
        if (!list) throw new Error('最近聊天形状认不出');
        scanState.lastProgressAt = Date.now();
        return { list: list, max: payload.max || 0 };
      }).catch(function (e) { lastErr = e; return next(); });
    }
    return next();
  }
  function normalizeRecentJobs(list) {
    var charsByAvatar = {};
    getCharacters().forEach(function (ch) { charsByAvatar[ch.avatar] = ch; });
    var jobs = [], seen = {};
    list.forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var file = itemFileName(item);
      if (!file) return;
      var avatar = item.avatar_url || item.avatar || '';
      var groupId = item.group_id || item.group || (item.is_group ? (item.id || '') : '');
      if (groupId || (!avatar && item.group_name)) {
        var gid = String(groupId || file);
        var gkey = 'group:' + gid + '|' + file;
        if (seen[gkey]) return; seen[gkey] = 1;
        jobs.push({ group: true, id: gid, file: file, key: gkey, item: item, lastTs: itemLastTs(item),
          name: item.group_name || item.name || '群聊' });
      } else if (avatar) {
        var key = avatar + '|' + file;
        if (seen[key]) return; seen[key] = 1;
        var ch = charsByAvatar[avatar];
        jobs.push({ group: false, avatar: avatar, file: file, key: key, item: item, lastTs: itemLastTs(item),
          name: (ch && ch.name) || item.character_name || item.name || avatar });
      }
    });
    return jobs;
  }
  // 只拉选中的聊天全文：并发 2、每条让出主线程；超限/太旧的线元数据估算+待补
  var backfillQueued = false;
  function runChatJobs(jobs, onProgress, opts) {
    opts = opts || {};
    var sel = opts.preselected ? { fetch: jobs, deferred: [] } : selectFetchJobs(jobs, !!opts.backfill);
    var fetchJobs = sel.fetch;
    scanState.phase = opts.backfill ? 'backfill' : 'updating';
    scanState.total = fetchJobs.length;
    scanState.done = 0;
    scanState.lastProgressAt = Date.now();
    if (onProgress) onProgress(scanState);
    // 待补估算分片：1343 条也不能一口气同步处理，每 40 条让出主线程
    var deferred = sel.deferred, di = 0;
    function deferChunk() {
      var t0 = perfNow(), end = Math.min(deferred.length, di + 20);
      for (; di < end; di++) {
        var d = deferred[di];
        if (d && d.job) deferJob(d.job, d.reason);
        else deferJob(d, opts.backfill ? 'cap' : 'deferred');
      }
      noteSlice(perfNow() - t0);
      perfState.deferredChunks++;
      if (di < deferred.length && !scanState.stop && !destroyed) return yieldMain().then(deferChunk);
      return Promise.resolve();
    }
    return deferChunk().then(function () { return runFetchJobs(fetchJobs, onProgress, opts); });
  }
  function runFetchJobs(fetchJobs, onProgress, opts) {
    var idx = 0;
    function worker() {
      if (scanState.stop || destroyed || idx >= fetchJobs.length) return Promise.resolve();
      var job = fetchJobs[idx++];
      var done = function () {
        scanState.done++;
        scanState.lastProgressAt = Date.now();
        if (cacheDirty && scanState.done % 100 === 0) saveCache(); // 整库保存贵，批次结束force存，中途少存
        if (onProgress) onProgress(scanState);
        // 后台补扫再慢一点，别和用户操作抢主线程；X/切 tab 不受扫描阻塞
        // 面板开着时每条之间歇一下，把主线程让给滚动和点按
        perfState.yields++;
        return new Promise(function (r) { setTimeout(r, ui.open ? 4 : 0); }).then(worker); // 分片让帧但不拖慢读取
      };
      scanState.requests++;
      var fetchBody = job.group
        ? postJson('/api/chats/group/get', { id: job.file }, 8000).then(function (resp) {
            var raw = parseChatResponse(resp);
            if (!raw || !raw.length) throw new Error('群聊内容为空');
            return raw;
          })
        : fetchChatBody(job.name, job.avatar, job.file);
      return fetchBody.then(function (raw) {
        var sliceT0 = perfNow();
        var s = summarizeChat(raw, {
          avatar: job.group ? 'group:' + job.id : job.avatar,
          charName: job.name, file: job.file, fp: itemFingerprint(job.item || {})
        });
        if (job.group) s.isGroup = true;
        cache.chats[job.key] = s;
        ensureCacheShape();
        delete cache.pending[job.key];
        cacheDirty = true; scanState.lines++; scanState.readOk++;
        noteSlice(perfNow() - sliceT0);
      }).catch(function (e) {
        scanState.readFail++; scanState.errors++;
        job.failCount = (job.failCount || 0) + 1;
        job.lastError = e.message || String(e);
        ensureCacheShape();
        if (isPermanentReadError(e) || job.failCount >= BACKFILL_FAIL_TOTAL_MAX) {
          markUnreadable(job, job.lastError);
          log('读「' + job.name + '」的一条线读不到（' + job.lastError + '），已跳过并按估算计，补全不再卡在这条');
        } else {
          // 暂时失败退避：失败1次约60秒、2次约120秒…上限5分钟，到点自动重试
          job.nextRetryAt = Date.now() + Math.min(300000, 60000 * Math.pow(2, Math.min(2, job.failCount - 1)));
          cache.pending[job.key] = serializeJob(job, 'failed');
          ensureEstimatedSummary(job);
          log('读「' + job.name + '」的一条线暂时失败：' + job.lastError + '，约 ' + Math.round((job.nextRetryAt - Date.now()) / 1000) + ' 秒后自动重试');
        }
        cacheDirty = true;
      }).then(done);
    }
    var conc = ui.open ? 3 : (opts.backfill ? 8 : 6); // 面板开着克制并发保流畅，关着放开提速
    var workers = []; for (var wi = 0; wi < conc; wi++) workers.push(worker());
    return Promise.all(workers);
  }
  // 待补补全进度【单一数据源】：所有界面（文字/百分比/进度条/还差/诊断/小药丸）
  // 都从这一个对象渲染，绝不各算各的（三处数不一致根源：局部刷新漏更新百分比行）。
  // 口径：done=已有完整新版摘要的线（分支副本估算占位算已处理），pending=total-done。
  // 不用 pending 队列长度算进度：队列会被常规扫描塞进已补好的线，进度就会倒退。
  // 高水位持久化：done 只增不减（清缓存/总量腰斩才重置）。
  var backfillRate = { samples: [], etaSec: 0, ratePerMin: 0 }; // 跨批次滚动采样，不每批归零
  var BP_HIGH_KEY = 'tavern_daily_bp_high_v1';
  function summaryDone(sm) {
    return !!sm && (!!sm.branchDup || !!sm.unreadable || (!sm.estimated && !summaryNeedsUpgrade(sm)));
  }
  // 同一条线双份缓存合并：旧键格式（.jsonl 后缀/编码头像/旧版本键）与新键并存时
  // 总线数会虚高近双倍（1646 vs 3286）。以摘要自带 avatar+file 为准归一，保留完整的那份。
  function canonicalChatKey(key, sm) {
    var avatar = sm && sm.avatar, file = sm && sm.file;
    if (avatar && file) {
      try { avatar = decodeURIComponent(String(avatar)); } catch (e) { avatar = String(avatar); }
      return avatar + '|' + stripJsonl(String(file));
    }
    var idx = String(key).lastIndexOf('|');
    if (idx < 0) return String(key);
    var av = String(key).slice(0, idx), fl = String(key).slice(idx + 1);
    try { av = decodeURIComponent(av); } catch (e) {}
    return av + '|' + stripJsonl(fl);
  }
  function summaryScore(sm) {
    if (!sm) return -1;
    return (summaryDone(sm) ? 100000 : 0) + (sm.schema || 0) * 1000 +
      (Array.isArray(sm.msgs) ? sm.msgs.length : 0);
  }
  function dedupeCacheKeys() {
    ensureCacheShape();
    var chatCountNow = Object.keys(cache.chats).length;
    if (cache._dedupCount === chatCountNow) return 0; // 线数没变不每帧全库去重（切tab卡顿源）
    cache._dedupCount = chatCountNow;
    var merged = 0, out = {};
    Object.keys(cache.chats).forEach(function (k) {
      var sm = cache.chats[k], ck = canonicalChatKey(k, sm);
      if (!out[ck]) { out[ck] = sm; if (ck !== k) merged++; return; }
      merged++;
      if (summaryScore(sm) > summaryScore(out[ck])) out[ck] = sm;
    });
    if (merged) {
      cache.chats = out;
      var pend = {};
      Object.keys(cache.pending).forEach(function (k) {
        var job = cache.pending[k], ck = canonicalChatKey(k, job && job.avatar ? { avatar: job.group ? 'group:' + job.id : job.avatar, file: job.file } : null);
        if (!pend[ck]) { job.key = ck; pend[ck] = job; }
      });
      cache.pending = pend;
      cacheDirty = true;
      log('缓存里同一条线存了双份，已合并 ' + merged + ' 条，总线数按真实条数算');
    }
    return merged;
  }
  function pruneDonePending() {
    ensureCacheShape();
    var n = 0;
    Object.keys(cache.pending).forEach(function (k) {
      var sm = cache.chats[k], pend = cache.pending[k];
      // 分支副本只估算就是完成，指纹对不上也清出队列（3条分支永远待补根源）
      if (sm && (sm.branchDup || sm.unreadable)) { sm.pending = false; delete cache.pending[k]; n++; return; }
      if (summaryDone(sm) && fpMatches(sm.fp, (pend && pend.item) || {})) { delete cache.pending[k]; n++; }
    });
    return n;
  }
  function pendingRetryWaitMs() {
    ensureCacheShape();
    var now = Date.now(), wait = 0;
    Object.keys(cache.pending).forEach(function (k) {
      var j = cache.pending[k];
      if (j && (j.failCount || 0) >= BACKFILL_FAIL_MAX && (j.nextRetryAt || 0) > now) {
        var w = j.nextRetryAt - now;
        if (!wait || w < wait) wait = w;
      }
    });
    return wait;
  }
  function actionablePendingCount() {
    ensureCacheShape(); pruneDonePending();
    var now = Date.now();
    return Object.keys(cache.pending).filter(function (k) {
      var j = cache.pending[k], sm = cache.chats[k];
      if (!j || !j.file || (sm && (sm.branchDup || sm.unreadable))) return false;
      if ((j.failCount || 0) < BACKFILL_FAIL_MAX) return true;
      return (j.nextRetryAt || 0) <= now; // 退避到点就自动再试，不永久卡住
    }).length;
  }
  function backfillProgress() {
    ensureCacheShape();
    dedupeCacheKeys();
    pruneDonePending(); // 分支副本/已补好线先清出队列，进度与队列同源
    var chatKeys = Object.keys(cache.chats);
    var queueOnly = Object.keys(cache.pending).filter(function (k) { return !cache.chats[k]; }).length;
    var total = chatKeys.length + queueOnly;
    var doneRaw = 0, unreadable = 0;
    for (var i = 0; i < chatKeys.length; i++) { var smBp = cache.chats[chatKeys[i]]; if (summaryDone(smBp)) doneRaw++; if (smBp && smBp.unreadable) unreadable++; }
    var pendKeys = Object.keys(cache.pending);
    var nowBp = Date.now();
    var stuck = pendKeys.filter(function (k) { var j = cache.pending[k]; return (j.failCount || 0) >= BACKFILL_FAIL_MAX && (j.nextRetryAt || 0) > nowBp; }).length;
    var retryWaitMs = pendingRetryWaitMs();
    var high = cache.bpHigh || null;
    if (!high) { try { high = JSON.parse(hostWin.localStorage.getItem(BP_HIGH_KEY) || 'null'); } catch (e) { high = null; } }
    if (high && high.schema !== SUMMARY_SCHEMA) high = null; // 摘要升级要重读全文，旧高水位不许掩盖真实待补（还差1343显示还差3根源）
    if (high && total > 0 && high.total && total < high.total * 0.5) high = null; // 清缓存/换库重置
    var done = doneRaw;
    if (high && high.done > done) done = Math.min(high.done, total); // done只增不减，跨打开/跨批次不倒退
    var newLines = (high && high.total && total > high.total) ? total - high.total : 0; // 真发现新线total变大，done不退、文案说明
    if (doneRaw > ((high && high.done) || 0)) {
      high = { done: Math.max(doneRaw, (high && high.done) || 0), total: total, at: Date.now(), schema: SUMMARY_SCHEMA };
      cache.bpHigh = high;
      try { hostWin.localStorage.setItem(BP_HIGH_KEY, JSON.stringify(high)); } catch (e) {}
      done = Math.min(high.done, total);
    } else if (high) cache.bpHigh = high;
    var pending = Math.max(0, total - done);
    // 滚动速度：保留最近2分钟的(done,时间)采样，跨批次连续算，ETA不跳变
    if (!Array.isArray(backfillRate.samples)) backfillRate.samples = [];
    var lastSample = backfillRate.samples[backfillRate.samples.length - 1];
    if (!lastSample || lastSample.done !== done) backfillRate.samples.push({ at: nowBp, done: done });
    backfillRate.samples = backfillRate.samples.filter(function (x) { return nowBp - x.at <= 120000; });
    var rate = 0, etaSec = 0;
    if (backfillRate.samples.length >= 2) {
      var first = backfillRate.samples[0], gained = done - first.done, elapsed = (nowBp - first.at) / 1000;
      if (gained > 0 && elapsed > 2) {
        rate = Math.round(gained / elapsed * 60);
        etaSec = Math.round(Math.max(0, pending - stuck) / (gained / elapsed));
      }
    }
    backfillRate.ratePerMin = rate; backfillRate.etaSec = etaSec;
    var running = !!(scanState.running && scanState.backfill);
    var retrySec = retryWaitMs ? Math.max(1, Math.ceil(retryWaitMs / 1000)) : 0;
    var status = !pending ? (unreadable ? '已补全结束（' + unreadable + ' 条读不到已跳过估算）' : '已全部补全')
      : (stuck && stuck >= pending) ? stuck + ' 条读失败，约 ' + retrySec + ' 秒后自动重试'
      : running ? '正在补全' + (ui.open ? '（面板开着也补）' : '（关着面板也在补）')
      : (typeof backfillPaused !== 'undefined' && backfillPaused) ? '已暂停，点下面「继续补全」或重新扫描继续'
      : '排队中，马上继续补';
    return { done: done, doneRaw: doneRaw, total: total, pending: pending, queue: pendKeys.length,
      stuck: stuck, unreadable: unreadable, retrySec: retrySec, newLines: newLines,
      pct: !total ? 100 : (pending > 0 ? Math.min(99, Math.floor(done / total * 100)) : 100), // 没补完绝不四舍五入成100%
      etaSec: pending ? etaSec : 0, ratePerMin: pending ? rate : 0, running: running, status: status,
      lastAt: high && high.at ? high.at : 0 };
  }
  function fmtEta(sec) {
    if (!sec || sec < 5) return '';
    if (sec < 90) return '，预计还要约 ' + sec + ' 秒';
    return '，预计还要约 ' + Math.ceil(sec / 60) + ' 分钟';
  }
  var backfillTimer = 0, backfillPaused = false;
  function scheduleIdleBackfill(delayMs) {
    if (destroyed || backfillPaused) return;
    if (typeof recalcState !== 'undefined' && recalcState.running && recalcState.phase === '排队') return; // 重新计算优先，补全不许抢跑重启
    if (backfillTimer && (delayMs || 8000) >= 3000) return;
    if (backfillTimer) cancelIdleBackfill(); // 更急的调度顶掉慢的
    ensureCacheShape();
    var retryWait = pendingRetryWaitMs();
    if (!actionablePendingCount() && !retryWait) return; // 真没待补才不调度
    var fire = function () {
      backfillTimer = 0;
      if (destroyed || backfillPaused) return;
      if (scanState.running) { scheduleIdleBackfill(2000); return; } // 扫描占着就排队等，不丢调度
      maybeBackfillPending();
    };
    // 面板关闭也补：普通定时器最可靠。只剩退避等待时按重试时间排（上限5分钟），到点自动再试
    var waitMs = actionablePendingCount() ? Math.min(delayMs || 1000, 2000)
      : Math.min(300000, Math.max(delayMs || 1000, retryWait));
    backfillTimer = setTimeout(fire, waitMs);
  }
  function cancelIdleBackfill() {
    if (!backfillTimer) return;
    try {
      if (hostWin.cancelIdleCallback) hostWin.cancelIdleCallback(backfillTimer);
      else clearTimeout(backfillTimer);
    } catch (e) {}
    backfillTimer = 0;
  }
  // 后台分批补待补线（面板开/关都行），不堵 UI，可关可切 tab
  function scanPendingBackfill(onProgress) {
    if (recalcState.running && recalcState.phase === '排队') return Promise.resolve(false); // 重新计算排队中，补全让路
    if (scanState.running || destroyed) { backfillQueued = true; return Promise.resolve(false); }
    return waitCacheReady().then(function () {
      if (!cacheReadySettled) return false; // 缓存没读完不补扫
      ensureCacheShape();
      pruneDonePending(); // 已补好的线清出队列，不重复拉全文（慢+进度乱根源）
      var allPending = Object.keys(cache.pending).map(function (k) { return cache.pending[k]; })
        .filter(function (j) { var sm = cache.chats[j.key]; return j && j.key && j.file && !(sm && sm.branchDup) && !(summaryDone(sm) && fpMatches(sm.fp, j.item || {})); });
      var nowJobs = Date.now();
      var jobs = allPending.filter(function (j) { return (j.failCount || 0) < BACKFILL_FAIL_MAX || (j.nextRetryAt || 0) <= nowJobs; })
        .sort(function (a, b) { return (a.failCount || 0) - (b.failCount || 0) || jobLastTs(b) - jobLastTs(a); })
        .slice(0, BACKFILL_BATCH); // 只取本批，不再每批把剩余上千条重新排队处理（O(n²) 越补越慢）
      if (!jobs.length) {
        pruneDonePending();
        if (allPending.length) {
          var waitSec = Math.max(1, Math.ceil(pendingRetryWaitMs() / 1000));
          log('还有 ' + allPending.length + ' 条线读失败退避中，约 ' + waitSec + ' 秒后自动重试');
          scheduleIdleBackfill(pendingRetryWaitMs());
        } else log('补全队列已清空，补全结束');
        return false;
      }
      var allChars = getCharacters();
      // 补全不冻结统计：已补好的线+待补估算实时算，数字不等全部补完才更新
      initScanState(allChars, false, { phase: 'backfill', silent: true, showCard: false });
      scanState.backfillRoute = '待补线后台补全'; // 不覆盖常规扫描诊断路线
      scanState.backfill = true;
      scanState.found = jobs.length;
      scanState.discovered = jobs.length;
      onProgress = throttleProgress(onProgress);
      log('后台补全开始：本批 ' + jobs.length + ' 条，' + backfillText(backfillProgress()));
      return runChatJobs(jobs, onProgress, { backfill: true, preselected: true }).then(function () {
        return finishScan(onProgress, false);
      });
    });
  }
  function maybeBackfillPending(onProgress) {
    if (backfillPaused) return; // 只有用户点停止才暂停；开/关面板都继续补
    if (recalcState.running && recalcState.phase === '排队') return;
    ensureCacheShape();
    if (!actionablePendingCount()) { if (pendingRetryWaitMs()) scheduleIdleBackfill(pendingRetryWaitMs()); return; }
    if (scanState.running) { backfillQueued = true; return; }
    scanPendingBackfill(onProgress || function () { updateScanUi(); }); // 补全中只刷进度卡，批次结束finishScan重渲染一次
  }
  // 重新计算所有时间：先把待补线全部补全，再清时长缓存用最新算法重算。进度可见可停。
  var recalcState = { running: false, stop: false, phase: '', done: 0, total: 0, message: '' };
  function recalcProgressUi() {
    var el = doc.getElementById('tdaily-recalc-progress');
    if (el) el.textContent = recalcState.message;
    var bar = doc.getElementById('tdaily-recalc-bar');
    if (bar) bar.style.width = (recalcState.total ? Math.round(recalcState.done / recalcState.total * 100) : 0) + '%';
  }
  var recalcQueuedTimer = 0;
  function recalculateAllTimes(onProgress) {
    if (recalcState.running) {
      recalcState.message = '正在重新计算中，别重复点，进度看这里：' + (recalcState.message || '');
      recalcProgressUi(); toast('正在重新计算中，进度在按钮上面');
      return Promise.resolve(false);
    }
    if (scanState.running) {
      // 重新计算优先：立刻打断后台补全/扫描批次（在飞的几条读完就停），不再排队等补全一轮轮重启永不开始
      recalcState = { running: true, stop: false, phase: '排队', done: 0, total: 1,
        message: '已收到，正在停下后台' + (scanState.backfill ? '补全' : '扫描') + '，马上开始重新计算…' };
      recalcProgressUi(); toast(recalcState.message);
      log('重新计算优先：打断当前' + (scanState.backfill ? '补全' : '扫描') + '批次，停下后立刻开始');
      cancelIdleBackfill(); backfillQueued = false;
      scanState.stop = true; scanState.stopReason = 'recalc';
      return new Promise(function (resolve) {
        var waited = 0;
        recalcQueuedTimer = setInterval(function () {
          waited += 200;
          if (recalcState.stop || destroyed) { clearInterval(recalcQueuedTimer); recalcState.running = false; recalcState.message = '已取消重新计算'; recalcProgressUi(); resolve(false); return; }
          if (!scanState.running) {
            clearInterval(recalcQueuedTimer); recalcState.running = false;
            resolve(recalculateAllTimes(onProgress));
          } else if (waited % 10000 === 0) {
            recalcState.message = '正在停下后台' + (scanState.backfill ? '补全' : '扫描') + '（已等 ' + Math.round(waited / 1000) + ' 秒），停下立刻重新计算';
            recalcProgressUi();
          }
        }, 200);
      });
    }
    recalcState = { running: true, stop: false, phase: '备份', done: 0, total: 0, message: '准备重新计算…' };
    backfillPaused = false; cancelIdleBackfill(); resetPendingFails();
    var recalcBackup = null;
    function note(msg) {
      recalcState.message = msg; log(msg); recalcProgressUi();
      if (onProgress) onProgress(recalcState);
    }
    return waitCacheReady().then(function () {
      ensureCacheShape();
      return backupStatsCache('recalc');
    }).then(function (backup) {
      recalcBackup = backup;
      note('已备份旧统计（累计 ' + fmtDur(backup.allMinutes || 0) + ' · ' + backup.lines + ' 条线），开始全量扫描全部角色…');
      recalcState.phase = '全量扫描';
      var charsNow = getCharacters();
      recalcState.total = Math.max(1, charsNow.length); recalcState.done = 0;
      return scanAll(function (st) {
        recalcState.done = Math.min(charsNow.length, st.done || 0);
        note('全量扫描：' + charsNow.length + ' 个角色 · 已发现 ' + (st.found || 0) + ' 条线 · 已处理 ' +
          Math.min(scanProcessed(), st.found || 0) + '/' + (st.found || 0) + ' 条');
      }, { fullScan: true, silent: true }).then(function () {
        resetPendingFails();
        ensureCacheShape(); pruneDonePending(); // 分支副本算完成，不进重新计算待补数
        recalcState.phase = '补全';
        var initialPending = actionablePendingCount();
      recalcState.total = Math.max(1, initialPending);
      note(initialPending ? '先补全待补的 ' + initialPending + ' 条线，再重算时间…' : '没有待补线，直接用最新算法重算…');
      function loop() {
        ensureCacheShape(); pruneDonePending();
        var pending = actionablePendingCount();
        recalcState.done = Math.max(0, initialPending - pending);
        if (recalcState.stop || destroyed) return Promise.resolve('stopped');
        if (!pending) return Promise.resolve('done');
        note('补全中：还差 ' + pending + ' 条线（已补 ' + recalcState.done + '/' + initialPending + '）');
        return scanPendingBackfill(function () {
          var left = actionablePendingCount();
          recalcState.done = Math.max(0, initialPending - left);
          recalcProgressUi();
        }).then(function () {
          var left2 = actionablePendingCount();
          if (left2 >= pending) return 'stuck'; // 读失败的线补不动，别死循环
          return loop();
        });
      }
      return loop();
      });
    }).then(function (result) {
      // 清时长/统计缓存，全部已补全线用最新算法重算（摘要里存了原始间隔/字数/等待）
      recalcState.phase = '重算';
      derivedCache = { key: '', allTs: null, allEntries: null, allMinutes: 0, realMinutes: 0, estMinutes: 0, estByYear: {}, minPerFloor: 0, allSessions: [], dailyMinutes: {}, topName: '' };
      invalidateStats(); pkStatsCache.data = null; yearsCache = { key: '', value: null };
      var keys = Object.keys(cache.chats || {});
      recalcState.total = Math.max(1, keys.length); recalcState.done = 0;
      var idx = 0;
      function chunk() {
        var end = Math.min(keys.length, idx + 200);
        for (; idx < end; idx++) normalizeSummaryDefaults(cache.chats[keys[idx]]);
        recalcState.done = idx;
        note('重算中：' + idx + '/' + keys.length + ' 条线');
        if (idx < keys.length && !recalcState.stop && !destroyed) return yieldMain().then(chunk);
        return Promise.resolve();
      }
      return chunk().then(function () {
        var stRaw = computeStatsInner('year', Date.now(), 'all');
        var newLines = Object.keys(cache.chats || {}).length;
        if (!recalcState.stop && recalcBackup &&
            ((recalcBackup.allMinutes || 0) >= 600 && (stRaw.allMinutes || 0) < recalcBackup.allMinutes * 0.97 ||
             isStatsCollapse(recalcBackup.allMinutes || 0, stRaw.allMinutes || 0, recalcBackup.lines || 0, newLines))) {
          // 腰斩：回滚旧统计，绝不把 3 分钟存下去
          return restoreStatsBackup(recalcBackup).then(function () {
            recalcState.running = false;
            note('这次只扫到 ' + newLines + ' 条线、累计 ' + fmtDur(stRaw.allMinutes || 0) +
              '，明显不对（原来 ' + fmtDur(recalcBackup.allMinutes || 0) + '），已自动恢复旧统计，没有覆盖。' +
              '请确认酒馆角色列表能正常打开，再点一次重新计算全量找回；还不行就点重新扫描。');
            toast('扫描不全，已恢复旧统计，没覆盖', 'error');
            if (ui.open) renderBody();
            return false;
          });
        }
        cache.updatedAt = Date.now(); cacheDirty = true; saveCache(true);
        var st = computeStats('year', Date.now(), 'all');
        computeStats('day', Date.now());
        recalcState.running = false;
        var left = Object.keys(cache.pending || {}).length;
        note(recalcState.stop ? '已停止重新计算，已算的部分都存好了'
          : '重新计算完成：全量扫了 ' + getCharacters().length + ' 个角色、' + Object.keys(cache.chats || {}).length + ' 条线，累计陪伴 ' + fmtDur(st.allMinutes) + '（实算 ' + fmtDur(st.realMinutes) +
            (left ? ' + 待补估算 ' + fmtDur(st.estMinutes) + '，还有 ' + left + ' 条线读不到先估算' : '，全部实算') + '）');
        if (ui.open) renderBody();
        toast(recalcState.message);
        return true;
      });
    }).catch(function (e) {
      recalcState.running = false;
      note('重新计算没成功：' + e.message);
      toast(recalcState.message, 'error');
      if (ui.open) renderBody();
      return false;
    });
  }
  function scanViaRecent(disc, onProgress) {
    var jobs = disc.jobs || (disc.jobs = normalizeRecentJobs(disc.list));
    scanState.route = '最近聊天一次发现';
    scanState.phase = 'updating';
    scanState.lastProgressAt = Date.now();
    scanState.discovered = jobs.length;
    scanState.found = jobs.length;
    scanState.soloFound = jobs.filter(function (j) { return !j.group; }).length;
    var changed = [], perAvatar = {};
    // 分支/存档副本去重：同角色同最后时间同楼数只拉一条，其余元数据估算占位
    var branchSeen = {}, dedupedJobs = [];
    jobs.slice().sort(function (a, b) {
      var ao = cache.chats[a.key], bo = cache.chats[b.key];
      var aFull = ao && !ao.estimated ? 1 : 0, bFull = bo && !bo.estimated ? 1 : 0;
      return bFull - aFull || jobLastTs(b) - jobLastTs(a);
    }).forEach(function (job) {
      var lastTs = jobLastTs(job), items = itemChatItems(job.item);
      var bk = lastTs && items ? (job.group ? 'group:' + job.id : job.avatar) + '|' + lastTs + '|' + items : '';
      if (bk && branchSeen[bk]) {
        job.branchDup = true;
        scanState.branchDup++;
        delete cache.pending[job.key]; // 分支副本算已处理
        ensureEstimatedSummary(job);
        cacheDirty = true;
        return;
      }
      if (bk) branchSeen[bk] = 1;
      dedupedJobs.push(job);
    });
    jobs = dedupedJobs;
    jobs.forEach(function (job) {
      if (!job.group) perAvatar[job.avatar] = (perAvatar[job.avatar] || 0) + 1;
      var old = cache.chats[job.key];
      if (old && !old.estimated && !summaryNeedsUpgrade(old) && fpMatches(old.fp, job.item || {})) {
        normalizeSummaryDefaults(old);
        ensureCacheShape();
        if (cache.pending[job.key] && cache.pending[job.key].reason !== 'failed') delete cache.pending[job.key];
        scanState.unchanged++;
        return;
      }
      changed.push(job);
    });
    var allChars = getCharacters();
    var charsByAvatar2 = {};
    allChars.forEach(function (ch) { charsByAvatar2[ch.avatar] = ch; });
    scanState.skippedNoChat = allChars.filter(function (ch) { return !perAvatar[ch.avatar]; }).length;
    Object.keys(perAvatar).forEach(function (avatar) {
      var ch = charsByAvatar2[avatar];
      cache.chars[avatar] = { dateLastChat: ch ? lastChatTs(ch) : 0, scanned: true,
        name: ch ? ch.name : avatar, found: perAvatar[avatar], schema: SUMMARY_SCHEMA };
    });
    cacheDirty = true;
    log('最近聊天一次发现 ' + scanState.found + ' 条线（分支副本 ' + scanState.branchDup +
      ' 条只估算），没变的 ' + scanState.unchanged + ' 条跳过；有变化 ' + changed.length +
      ' 条先拉最近的线全文（上限 ' + SCAN_FETCH_LIMIT + ' 条），其余待补');
    var hasGroupJobs = jobs.some(function (j) { return j.group; });
    var c = ctx();
    var needGroups = !hasGroupJobs && !!(c && c.groups && c.groups.length);
    return runChatJobs(changed, onProgress).then(function () {
      return finishScan(onProgress, needGroups && !scanState.stop);
    });
  }
  // 回退：recent 拿不到/明显不全时，只逐卡扫近 90 天聊过的卡
  function scanViaCardLists(allChars, onProgress, opts) {
    opts = opts || {};
    var anyTs = allChars.some(function (ch) { return lastChatTs(ch) > 0; });
    var curAvatar = '';
    try {
      var c0 = ctx();
      if (c0 && c0.characters && c0.characterId != null && c0.characters[c0.characterId]) {
        curAvatar = c0.characters[c0.characterId].avatar || '';
      }
    } catch (e) {}
    var cutoff = Date.now() - 90 * 86400000;
    var chars = [], skipped = 0;
    allChars.forEach(function (ch) {
      var cached = cache.chars[ch.avatar];
      var hasLines = cached && cached.found > 0;
      var recent90 = lastChatTs(ch) >= cutoff;
      if (!opts.fullScan && anyTs && !recent90 && !hasLines && ch.avatar !== curAvatar) {
        skipped++;
        if (!cached) cache.chars[ch.avatar] = { dateLastChat: lastChatTs(ch), scanned: true, name: ch.name, found: 0, schema: SUMMARY_SCHEMA, noChat: !lastChatTs(ch) };
      } else chars.push(ch);
    });
    chars.sort(function (a, b) { return lastChatTs(b) - lastChatTs(a); });
    scanState.route = '逐卡列表回退';
    scanState.phase = 'updating';
    scanState.skippedNoChat = skipped;
    scanState.total = chars.length;
    scanState.done = 0;
    scanState.lastProgressAt = Date.now();
    log('最近聊天发现不可用，回退逐卡列表：更新最近聊过的 ' + chars.length + ' 张卡（跳过 ' + skipped + ' 张）');
    var idx = 0, syncSkips = 0;
    function worker() {
      if (scanState.stop || destroyed || idx >= chars.length) return Promise.resolve();
      var ch = chars[idx++];
      var charKey = ch.avatar;
      var lastChat = lastChatTs(ch);
      var cachedChar = cache.chars[charKey];
      // 全量恢复：每张卡都真拉列表核对全部线（recent 可能漏、cache.chars 可能撒谎），
      // 聊天全文仍按指纹跳过，不重复拉。常规扫描才用 cache.chars 跳过。
      if (!opts.fullScan && cachedChar && cachedChar.dateLastChat === lastChat && cachedChar.scanned && (cachedChar.schema || 0) >= SUMMARY_SCHEMA) {
        scanState.done++; scanState.listOk++;
        scanState.found += cachedChar.found || 0;
        scanState.soloFound += cachedChar.found || 0;
        scanState.unchanged += cachedChar.found || 0;
        if (onProgress) onProgress(scanState);
        if (++syncSkips >= 40) { syncSkips = 0; return yieldMain().then(worker); }
        return worker();
      }
      syncSkips = 0;
      var listParsed = false, jobFail = 0, foundHere = 0;
      scanState.requests++;
      return fetchChatList(ch)
        .then(function (list) {
          listParsed = true;
          scanState.listOk++;
          if (!list.length) scanState.emptyLists++;
          var jobs = [];
          list.forEach(function (item) {
            var file = itemFileName(item);
            if (!file) return;
            foundHere++;
            var key = ch.avatar + '|' + file;
            var old = cache.chats[key];
            if (old && !old.estimated && fpMatches(old.fp, item) && !summaryNeedsUpgrade(old)) { normalizeSummaryDefaults(old); scanState.unchanged++; return; }
            jobs.push({ group: false, avatar: ch.avatar, name: ch.name, file: file, key: key, item: item });
          });
          jobs.sort(function (a, b) { return jobLastTs(b) - jobLastTs(a); });
          scanState.found += foundHere;
          scanState.soloFound += foundHere;
          var before = scanState.readFail;
          var keepDone = scanState.done;
          return runChatJobs(jobs, null).then(function () {
            jobFail = scanState.readFail - before;
            scanState.total = chars.length; // runChatJobs 改过 total/done，恢复成卡数口径
            scanState.done = keepDone;
          });
        })
        .catch(function (e) {
          scanState.listFail++; scanState.errors++;
          if (scanState.listFailExamples.length < 3) {
            scanState.listFailExamples.push('「' + ch.name + '」' + e.message);
          }
        })
        .then(function () {
          if (listParsed && !jobFail && !scanState.stop) {
            cache.chars[charKey] = { dateLastChat: lastChat, scanned: true, name: ch.name, found: foundHere, schema: SUMMARY_SCHEMA };
          }
          scanState.done++;
          if (cacheDirty && scanState.done % 20 === 0) saveCache();
          if (onProgress) onProgress(scanState);
          return worker();
        });
    }
    return Promise.all([worker(), worker()]).then(function () {
      return finishScan(onProgress, !scanState.stop);
    });
  }
  function scanAllInner(onProgress, opts) {
    if (scanState.running) return Promise.resolve(false);
    opts = opts || {};
    var allChars = getCharacters();
    // 大扫描卡只在完全没数据第一次扫时出现：有缓存/快照的增量检查一律细条。
    // 调用方传的 showCard/silent 不再作数（缓存没读完时误判首次是真机大卡根因）。
    var firstScan = !Object.keys(cache.chats).length && !hasUsableData();
    freezeStats(); // 先冻住当前完整统计，扫描中途不污染页面
    initScanState(allChars, firstScan, { phase: 'discovering', silent: !firstScan, showCard: firstScan });
    onProgress = throttleProgress(onProgress);
    if (onProgress) onProgress(scanState);
    return fetchRecentDiscovery().then(function (disc) {
      if (scanState.stop || destroyed) return finishScan(onProgress, false);
      var jobs = disc ? (disc.jobs || (disc.jobs = normalizeRecentJobs(disc.list))) : [];
      var truncated = disc && disc.max && disc.list.length >= disc.max;
      var anyRecentChar = allChars.some(function (ch) {
        return lastChatTs(ch) >= Date.now() - 90 * 86400000;
      });
      var usable = disc && !truncated && (jobs.length > 0 || !anyRecentChar);
      // 全量扫描（重新计算/恢复）：recent 只当线索，必须再逐卡核对全部角色，
      // recent 漏了的旧卡/旧线靠逐卡列表补回来，绝不只扫当前/最近几条。
      if (opts.fullScan) {
        var recentStep = usable ? scanViaRecent(disc, onProgress) : Promise.resolve();
        return Promise.resolve(recentStep).then(function () {
          if (scanState.stop || destroyed || scanState.error) return false;
          log('全量扫描：逐卡核对全部 ' + allChars.length + ' 个角色的全部线…');
          // scanViaRecent 已 finishScan 关了 running；重新开一轮逐卡核对
          freezeStats();
          initScanState(allChars, false, { phase: 'updating', silent: true, showCard: false });
          scanState.route = '全量逐卡核对';
          return scanViaCardLists(allChars, onProgress, { fullScan: true });
        });
      }
      if (usable) return scanViaRecent(disc, onProgress);
      log('最近聊天发现' + (!disc ? '失败' : truncated ? '可能被截断（返回 ' + disc.list.length + ' 条）' : '为空但有近期聊天') + '，回退逐卡列表');
      return scanViaCardLists(allChars, onProgress);
    });
  }
  function scanRecent(onProgress) {
    return fetchRecentDiscovery().then(function (disc) {
      if (!disc) { log('最近聊天兜底也没拉到'); return false; }
      return scanViaRecent(disc, throttleProgress(onProgress)).then(function () { return true; });
    });
  }
  function includeCurrentChat() {
    try {
      var c = ctx();
      if (!c || !Array.isArray(c.chat) || !c.chat.length) return false;
      var msgs = c.chat.filter(function (m) { return m && !m.is_system && (m.mes || m.send_date); });
      if (!msgs.length) return false;
      var ch = null;
      if (c.characters && c.characterId != null) ch = c.characters[c.characterId];
      var avatar = (ch && ch.avatar) || c.avatar || '';
      var name = (ch && ch.name) || c.name2 || '当前角色';
      if (!avatar && c.groupId) avatar = 'group:' + c.groupId;
      if (!avatar) avatar = 'current:' + name;
      var file = stripJsonl(c.chatId || c.chat_id || '') || '__current__';
      var key = avatar + '|' + file;
      var old = cache.chats[key];
      var lastMsg = msgs[msgs.length - 1] || {};
      var curFp = c.chat.length + '|' + (lastMsg.send_date || '') + '|' + String(lastMsg.mes || '').length +
        '|' + hashStr(String(lastMsg.mes || '').slice(-200));
      if (old && !old.estimated && old.currentFp === curFp) return true; // 当前线没变不重复重算关键词
      var s = summarizeChat(c.chat, { avatar: avatar, charName: name, file: file === '__current__' ? '当前聊天' : file, fp: 'current' });
      s.currentFp = curFp;
      if (String(avatar).indexOf('group:') === 0) s.isGroup = true;
      if (!old || old.estimated || s.totalFloors >= old.totalFloors) {
        cache.chats[key] = s; cacheDirty = true; invalidateStats();
        if (cache.pending[key]) delete cache.pending[key];
      }
      return true;
    } catch (e) { return false; }
  }
  function scanGroups() {
    var c = ctx();
    var groups = (c && c.groups) || [];
    if (!groups.length || scanState.stop) return Promise.resolve();
    var jobs = [];
    groups.forEach(function (g) {
      (g.chats || []).forEach(function (file) {
        jobs.push({ group: g, file: file });
      });
    });
    var i = 0;
    function next() {
      if (i >= jobs.length || scanState.stop || destroyed) return Promise.resolve();
      var job = jobs[i++];
      var key = 'group:' + job.group.id + '|' + job.file;
      return postJson('/api/chats/group/get', { id: job.file })
        .then(function (resp) {
          var raw = parseChatResponse(resp);
          if (!raw || !raw.length) return;
          var fp = hashStr(JSON.stringify(raw).slice(0, 4000) + raw.length);
          if (cache.chats[key] && !cache.chats[key].estimated && cache.chats[key].fp === fp && !summaryNeedsUpgrade(cache.chats[key])) { normalizeSummaryDefaults(cache.chats[key]); return; }
          var s = summarizeChat(raw, { avatar: 'group:' + job.group.id, charName: job.group.name || '群聊', file: job.file, fp: fp });
          s.isGroup = true;
          cache.chats[key] = s; cacheDirty = true; scanState.lines++; scanState.readOk++;
        })
        .catch(function () { /* 群聊接口未验证，失败静默 */ })
        .then(function () { return yieldMain(); })
        .then(next);
    }
    return next();
  }

  // ---------- 统计 ----------
  function rangeBounds(range, now, yearSel) {
    var d = new Date(now); d.setHours(0, 0, 0, 0);
    var start, end = now;
    if (range === 'day') start = d.getTime();
    else if (range === 'week') { var day = (d.getDay() + 6) % 7; start = d.getTime() - day * 86400000; }
    else if (range === 'month') start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    else {
      var sel = yearSel !== undefined ? yearSel : (typeof ui !== 'undefined' ? ui.year : d.getFullYear());
      if (sel === 'all') { start = 0; end = now; }
      else {
        var y = Number(sel) || d.getFullYear();
        start = new Date(y, 0, 1).getTime();
        end = Math.min(now, new Date(y, 11, 31, 23, 59, 59, 999).getTime());
      }
    }
    return { start: start, end: end };
  }
  // 每轮保底分钟：AI 楼 = 生成等待 + 阅读估算（400 字/分钟，上限 5 分钟）；
  // 你发的楼 = 打字/阅读小保底。摘要已存字数 len 与 genWait 原始量，
  // 算法改了直接重算，旧缓存不用重扫。
  function floorMinutes(isUser, len, genWaitMs) {
    var read = Math.min((Number(len) || 0) / 400, 5);
    if (isUser) return Math.min(read, 2);
    return Math.min((Number(genWaitMs) || 0) / 60000, 10) + read;
  }
  function tupleFloor(m) { return floorMinutes(m[1], m[2], m[5]); }
  // entries: 时间戳数字，或 {ts, floor} / [ts, floor]。间隔不超过 gapMin 算同一段；
  // 每段间隔至少按上一轮保底计（长回复只隔 2 分钟也算读完它），
  // 尾巴按最后一轮阅读估算计，不再固定封顶 5 分钟把今日算少。
  function mergeSessions(entries, gapMin) {
    var gap = (gapMin || 60) * 60000, sessions = [], cur = null;
    (entries || []).forEach(function (e) {
      var ts = typeof e === 'number' ? e : (Array.isArray(e) ? e[0] : e.ts);
      var fl = typeof e === 'number' ? 0 : (Array.isArray(e) ? (e[1] || 0) : (e.floor || 0));
      if (ts == null || isNaN(ts)) return;
      if (!cur || ts - cur.last > gap) {
        cur = { start: ts, last: ts, msgs: 1, credited: 0, lastFloor: fl };
        sessions.push(cur);
      } else {
        cur.credited += Math.max((ts - cur.last) / 60000, cur.lastFloor);
        cur.last = ts; cur.msgs++; cur.lastFloor = fl;
      }
    });
    sessions.forEach(function (x) {
      x.minutes = x.credited + Math.max(x.lastFloor, 2);
      x.end = x.start + x.minutes * 60000;
    });
    return sessions;
  }
  function classifyLine(summary, bounds, now, sleepDays) {
    var active = summary.msgs.some(function (m) { return m[0] >= bounds.start && m[0] <= bounds.end; });
    if (active) {
      if (summary.mainChat) return 'branch';
      if (summary.createTs >= bounds.start) return 'new';
      return 'continued';
    }
    if (summary.lastTs && now - summary.lastTs > sleepDays * 86400000) return 'sleeping';
    return 'idle';
  }
  function lineDisplayName(summary) {
    var f = String(summary.file || '').replace(/\.jsonl$/i, '');
    // 默认日期名形如 2026-12-14@20h30m45s123ms，不好看，换说法
    if (/^\d{4}-\d{1,2}-\d{1,2}@/.test(f) || !f) {
      if (summary.mainChat) return '分支线';
      return '主线';
    }
    return f;
  }
  function segmentName(startTs, minutes) {
    var h = new Date(startTs).getHours();
    if (h >= 23 || h < 2) return minutes >= 60 ? '深夜长聊' : '睡前晚安';
    if (h < 6) return '凌晨局';
    if (h < 9) return '早安局';
    if (h < 11) return '上午闲聊';
    if (h < 14) return minutes >= 60 ? '午间长聊' : '午间闲聊';
    if (h < 17) return minutes >= 60 ? '午后长聊' : '午后闲聊';
    if (h < 20) return '傍晚局';
    return minutes >= 60 ? '夜晚长聊' : '饭后闲聊';
  }
  // ---------- 关键词净化 ----------
  // 角色名拆分：柳清越 → 柳清越/柳清/清越，候选词撞上就不要
  function nameFragments(names) {
    var set = {}, seenName = {};
    (names || []).forEach(function (n) {
      var rawName = String(n || '').trim();
      if (seenName[rawName]) return;
      seenName[rawName] = 1;
      n = String(n || '').trim();
      if (n.length < 2) return;
      set[n] = 1;
      for (var len = 2; len <= 3 && len < n.length; len++) {
        for (var i = 0; i + len <= n.length; i++) set[n.substr(i, len)] = 1;
      }
      // 英文名整体也排除
      var en = n.match(/[A-Za-z]{3,}/g) || [];
      en.forEach(function (w) { set[w.toLowerCase()] = 1; });
    });
    return set;
  }
  function isBadKeyword(word, fragSet) {
    if (!word || STOP_WORDS[word]) return true;
    // 三字碎片里夹着停用/外貌词（西装领、领带眼）也不要
    if (word.length >= 3 && !EMOTION_WORDS[word]) {
      for (var si = 0; si + 2 <= word.length; si++) {
        if (STOP_WORDS[word.substr(si, 2)]) return true;
      }
    }
    if (!fragSet) return false;
    if (fragSet[word] || fragSet[String(word).toLowerCase()]) return true;
    // fragSet 已含名字全部 2/3 字碎片，只查词内子串即可。
    // 以前每次 Object.keys(全部名字碎片) 逐个 indexOf，是 1643 线统计卡顿主因之一。
    for (var len = 2; len <= 3 && len < word.length; len++) {
      for (var i = 0; i + len <= word.length; i++) {
        if (fragSet[word.substr(i, len)]) return true;
      }
    }
    return false;
  }
  function kwScore(k) {
    var w = k.word.length === 2 ? 1.15 : k.word.length === 3 ? 1.05 : 0.8;
    return k.count * w;
  }

  // ---------- 题材三级来源 ----------
  // 1) 抽卡插件本地分类（只读 localStorage，不写） 2) 卡自带 tags 3) 规则预估
  var GACHA_BIG_CATS = ['BG', 'BL', 'GL', '多人群像', '系统工具卡'];
  var gachaCache = { fp: '', summaries: null, at: 0, diag: null };
  function stripExt(name) { return String(name || '').replace(/\.(png|jpe?g|webp)$/i, ''); }
  // 抽卡确切结构（查 gacha-v3.js）：localStorage key 插件版 char_gacha_final_v1 / 个人版 char_gacha_v3；
  // state.summaries 以 card.id（= avatar 文件名，无头像时用名字）为 key，
  // 每条 {title, essence, keywords, tags:[大类, 小类...], manual, judge}。
  function readGachaSummaries() {
    if (settings.gachaLink === false) return null; // 关掉联动：完全不读抽卡数据
    // 30 秒内不重读 localStorage（以前每张卡都重读整份存档，是卡顿源之一）
    if (gachaCache.at && Date.now() - gachaCache.at < 30000) return gachaCache.summaries;
    var diag = { keys: [], total: 0, withTags: 0, parseFail: 0 };
    var raws = [];
    ['char_gacha_final_v1', 'char_gacha_v3'].forEach(function (key) {
      var raw = '';
      try { raw = hostWin.localStorage.getItem(key) || ''; } catch (e) {}
      raws.push(raw);
      if (raw) diag.keys.push(key + '(' + Math.round(raw.length / 1024) + 'KB)');
    });
    var fp = raws.map(function (r) { return r.length + ':' + hashStr(r.slice(0, 2000) + r.slice(-2000)); }).join('|');
    if (gachaCache.fp === fp && gachaCache.at) { gachaCache.at = Date.now(); return gachaCache.summaries; }
    var merged = {}, found = false;
    raws.forEach(function (raw) {
      if (!raw) return;
      try {
        var data = JSON.parse(raw);
        var sums = data && data.summaries;
        if (!sums || typeof sums !== 'object') return;
        found = true;
        Object.keys(sums).forEach(function (id) {
          diag.total++;
          var sm = sums[id];
          if (!sm || !Array.isArray(sm.tags) || !sm.tags.length) return;
          diag.withTags++;
          var keys = [id, stripExt(id)].filter(Boolean);
          keys.forEach(function (k) {
            var old = merged[k];
            var score = sm.tags.length + (sm.manual ? 10 : 0);
            var oldScore = old ? old.tags.length + (old.manual ? 10 : 0) : -1;
            if (score >= oldScore) merged[k] = sm;
          });
        });
      } catch (e) { diag.parseFail++; }
    });
    gachaCache = { fp: fp, summaries: found ? merged : null, at: Date.now(), diag: diag };
    return gachaCache.summaries;
  }
  function gachaDiagText(matched, total) {
    if (settings.gachaLink === false) return '联动已关，用日报内部标签';
    var d = gachaCache.diag;
    if (!d || !d.keys.length) return '没找到抽卡数据（两个存档 key 都没有），用日报内部标签（卡自带标签 + 规则预估）';
    return '抽卡数据：' + d.keys.join(' + ') + '，分类记录 ' + d.total + ' 条（有标签 ' + d.withTags +
      ' 条），匹配到 ' + matched + '/' + total + ' 张卡' +
      (d.parseFail ? '，有 ' + d.parseFail + ' 份存档读不出来' : '');
  }
  function gachaInfoFor(avatar, name) {
    return gachaInfoFrom(readGachaSummaries(), avatar, name);
  }
  function gachaInfoFrom(sums, avatar, name) {
    if (!sums) return null;
    var sm = sums[avatar] || sums[stripExt(avatar)] || sums[name];
    if (!sm || !Array.isArray(sm.tags) || !sm.tags.length) return null;
    var small = sm.tags.filter(function (t) {
      return t && GACHA_BIG_CATS.indexOf(t) < 0 && t !== '日常' && t !== '治愈' && t !== '温馨';
    });
    var big = sm.tags.filter(function (t) { return GACHA_BIG_CATS.indexOf(t) >= 0; });
    return { small: small.slice(0, 3), big: big.slice(0, 1), tags: sm.tags };
  }
  function gachaTagsFor(avatar, name) {
    var info = gachaInfoFor(avatar, name);
    if (!info) return null;
    if (info.small.length) return info.small;
    return info.tags.slice(0, 1);
  }
  var GENRE_RULES = [
    ['古风', '王爷 侯府 皇帝 陛下 丞相 太子 公主 郡主 世子 皇后 妃嫔 朝廷 长安 金陵 嫡女 庶女 婚书 嫁娶 府邸 公子 姑娘 客栈 镖局 臣妾'],
    ['仙侠', '修仙 宗门 灵根 渡劫 飞升 仙尊 魔尊 师尊 剑修 丹药 灵力 秘境 仙门 妖兽 上仙 神君'],
    ['现代', '都市 现代 公司 上班 公寓 地铁 咖啡店 便利店 租房 合租 同事 邻居'],
    ['校园', '校园 学校 学长 学姐 同桌 教室 宿舍 考试 毕业 青春 老师 学生 社团 操场'],
    ['职场', '职场 办公室 上司 下属 项目 会议 加班 秘书 助理 实习 升职 客户'],
    ['豪门', '豪门 总裁 集团 联姻 继承人 豪宅 名媛 财阀 家族企业 订婚宴'],
    ['娱乐圈', '娱乐圈 明星 影帝 影后 偶像 综艺 剧组 经纪人 粉丝 舞台 演唱会 选秀'],
    ['末世', '末世 丧尸 废土 基地 异能者 辐射 幸存者 物资 末日'],
    ['星际', '星际 星舰 机甲 帝国元帅 星球 联邦 舰队 虫族'],
    ['科幻', '科幻 机器人 人工智能 实验室 克隆 基因 时间旅行 平行世界 仿生人'],
    ['悬疑', '悬疑 侦探 案件 谜团 线索 凶手 警察 刑警 失踪 真相'],
    ['灵异', '灵异 鬼怪 捉鬼 阴阳 道士 符咒  古宅 怨灵 通灵'],
    ['宫廷', '宫廷 后宫 贵妃 嫔妃 宫女 太监 选秀入宫 皇上 娘娘 宫斗'],
    ['江湖', '江湖 武林 侠客 剑客 门派 掌门 轻功 内力 镖师 侠义'],
    ['异能', '异能 超能力 觉醒 异能者 特殊能力 精神力'],
    ['ABO', 'abo alpha omega 信息素 标记 易感期 发情期'],
    ['哨向', '哨向 哨兵 向导 精神体 结合热 屏障'],
    ['系统', '系统 宿主 任务奖励 积分商城 穿书系统 攻略系统 好感度'],
    ['甜宠', '甜宠 宠溺 撒娇 抱抱 亲亲 心动 晚安 宝贝 黏人 哄你'],
    ['虐恋', '虐恋 虐心 决裂 误会重重 伤痕 累累 绝望 爱而不得'],
    ['病娇', '病娇 占有欲 囚禁 偏执 疯批 锁链 监视 黑化'],
    ['救赎', '救赎 治愈伤口 陪伴走出 阴影 童年阴影 救赎文'],
    ['强制爱', '强制爱 强取豪夺 霸道 囚禁爱 逼迫 契约情人'],
    ['破镜重圆', '破镜重圆 重逢 前任 分手多年 旧情 复燃'],
    ['青梅竹马', '青梅竹马 从小一起长大 邻家哥哥 邻家妹妹 竹马'],
    ['先婚后爱', '先婚后爱 闪婚 婚后 结婚证 夫妻 日久生情'],
    ['双向暗恋', '双向暗恋 暗恋 偷偷喜欢 告白 心跳加速'],
    ['追妻火葬场', '追妻火葬场 追妻 后悔莫及 求原谅 挽回'],
    ['穿越', '穿越 穿到 异世界 古代穿越 现代穿'],
    ['重生', '重生 回到过去 前世 今生 重活一世'],
    ['酸涩', '酸涩 酸楚 遗憾 错过 意难平'],
    ['年上', '年上 大叔 哥哥 年长 成熟稳重'],
    ['年下', '年下 弟弟 小狼狗 奶狗 年轻'],
    ['师生', '师生 老师 学生 教授 导师'],
    ['契约婚姻', '契约婚姻 协议结婚 假结婚 契约夫妻'],
    ['权谋', '权谋 朝堂 谋略 夺嫡 党争 势力 棋局'],
    ['多人群像', '群像 多人 修罗场 众人 团宠'],
    ['BL', '双男主 耽美 攻受 男主攻'],
    ['GL', '百合 双女主 女主攻'],
    ['系统工具卡', '工具卡 助手卡 模拟器 生成器']
  ];
  var GENRE_RULE_WORDS = GENRE_RULES.map(function (r) {
    return r[1].split(' ').filter(Boolean).map(function (w) { return w.toLowerCase(); });
  });
  var GENRE_LOWER = GENRE_RULES.map(function (r) { return r[0].toLowerCase(); });
  var genreEstimateCache = {};
  function estimateGenres(ch, kwWords) {
    var name = ch ? (ch.name || '') : '';
    var tagsText = ch ? ((ch.tags || (ch.data && ch.data.tags) || []).join(' ')) : '';
    var body = ch ? [ch.description, ch.personality, ch.scenario,
      ch.data && ch.data.description, ch.data && ch.data.personality, ch.data && ch.data.scenario]
      .filter(Boolean).join(' ') : '';
    var kwText = (kwWords || []).join(' ');
    var cacheKey = (ch && ch.avatar || name) + '|' + body.length + '|' + kwText.length;
    if (genreEstimateCache[cacheKey]) return genreEstimateCache[cacheKey];
    var headText = (name + ' ' + tagsText).toLowerCase();
    var bodyText = body.slice(0, 1800).toLowerCase();
    var kwLower = kwText.toLowerCase();
    var scored = GENRE_RULES.map(function (rule, ruleIdx) {
      var genre = rule[0], score = 0;
      var words = GENRE_RULE_WORDS[ruleIdx];
      if (headText.indexOf(GENRE_LOWER[ruleIdx]) >= 0) score += 6;
      else if (bodyText.indexOf(GENRE_LOWER[ruleIdx]) >= 0) score += 4;
      words.forEach(function (lw) {
        if (headText.indexOf(lw) >= 0) score += 4;
        var idx = 0, hits = 0;
        while (hits < 3 && (idx = bodyText.indexOf(lw, idx)) >= 0) { hits++; idx += lw.length; }
        score += hits * 2;
        if (kwLower.indexOf(lw) >= 0) score += 2;
      });
      return { name: genre, score: score };
    }).filter(function (g) { return g.score >= 4; })
      .sort(function (a, b) { return b.score - a.score; });
    var out = [];
    if (scored.length) {
      out.push(scored[0].name);
      if (scored[1] && scored[1].score >= scored[0].score * 0.55) out.push(scored[1].name);
    }
    genreEstimateCache[cacheKey] = out;
    return out;
  }
  function howHtml() {
    return '<details class="tdaily-how"><summary>这是怎么算的</summary><div class="tdaily-how-body">' +
      '<p><b>陪伴时长</b>：看聊天记录里每条消息的时间，间隔不超过 ' + (settings.gapMin || 60) +
      ' 分钟的算同一段陪伴。AI 回得长时，按生成等待 + 阅读字数（约 400 字一分钟）保底，不会长回复只算几分钟；最后一条也按读完它算。以前的日子只能这样估算，所以叫「陪伴时长」，不是精确在线时间。</p>' +
      '<p><b>补全与口径</b>：太早的线先估算占位，空闲时后台每批 100 条慢慢补全文，设置里能看补全进度；没补完时数字会标注「含估算」。段位累计和 PK 上报累计是同一个数：全部年份、分支去重后的陪伴时长；年档大数字只算那一年，所以比累计小是正常的。</p>' +
      '<p><b>在线时长</b>：从安装酒馆日报之后开始真实记录你打开酒馆的时间，之前的日子没有这个数。</p>' +
      '<p><b>题材占比</b>：开着「联动抽卡分类」时先看抽卡插件里已经分好的分类（只读，不改你的分类）；关掉或没装抽卡，就用日报内部标签：角色卡自带标签 + 按卡面文字和聊天关键词规则预估。占比按陪伴时长加权，陪得久的卡权重高。</p>' +
      '<p><b>作息</b>：时间来自每条消息自带的时间戳——你发消息的时刻、AI 回完的时刻，精确到秒。18:00 到次日 06:00 算一夜，取最后一刻算「睡前最后活动」；之后没消息只能推测你去睡了，也可能在刷别的，所以叫疑似入睡，是下限估计。起床估计是次日第一条消息的时间，疑似睡眠时长是两者之差。</p>' +
      '<p><b>最喜欢的模型</b>：模型名来自消息记录里存的生成信息，只归一成大概型号（如 Gemini 3、Claude Sonnet），站子/渠道名去掉。老聊天和导入记录可能没存模型信息，会单独标注未知占比。</p>' +
      '<p><b>关键词</b>：词频 × 稀有度 × 搭配度。你说的话权重是 AI 的三倍；外貌衣服颜色房间星期这类每张卡都写的描写词停用降权，心动吃醋告白和好这类剧情情绪词加权；角色名、虚词、思考块和系统注入都去掉。每个词带出处语境，点开排行能看到它在哪句话里。</p>' +
      '<p><b>楼数怎么算</b>：1 楼 = 1 条实际消息，你发的和 AI 回的都算；开场白、系统消息、隐藏消息、空消息不算，所以新开一条线只看了开场白是 0 楼，不会显示 1 楼。分支复制的旧消息只算一次。周期按你发出 / AI 回完的时间归属，跨午夜算回完那天。</p>' +
      '<p><b>剧情线</b>：一个聊天文件就是一条线。分支复制的旧消息会去重，不会把时长和楼数算两遍。</p>' +
      '<p><b>称号和段位是两回事</b>：段位看累计陪了多久，是长期身份；称号看这段时间怎么聊，会跟着习惯变，称号卡上写了为什么是这个称号。</p>' +
      '<p><b>称号</b>：按顺序判定，命中第一个就停：深夜占三成半以上是「熬夜冠军」，早上占三成是「早起打卡王」，大半时间给同一张卡是「只跟他聊」，新开线多是「开新坑狂魔」，分支线多是「旧坑回填员」，一段连聊 3 小时以上是「聊到忘吃饭」，周末占六成是「周末限定上线」，陪的角色多又不偏科是「雨露均沾选手」，连来 7 天是「全勤打卡王」，下午占三成半是「下午茶搭子」，你说的话占比高是「话痨本痨」，新认识的卡多是「新朋友收集者」。聊得太少就给入门称号，不硬凑。' +
      '<p><b>段位</b>：只看全部年份累计陪伴时长。潜水小透明（刚来）、冒泡选手 1 小时、接话选手 5 小时、话匣子选手 10 小时、聊天热身完毕 25 小时、键盘冒烟 50 小时、越聊越精神 100 小时、聊天永动机 150 小时、夜聊常驻嘉宾 250 小时、聊到天亮的人 400 小时、天亮了还不睡 700 小时、人形打字机 1000 小时、打字机成精 1500 小时、酒馆话事人 2000 小时、酒馆活化石 3000 小时。排行榜每行段位都按这个累计算。</p>' +
      '<p><b>页面怎么分</b>：总览只看今天；周/月/年统计、时段作息、回忆都在「回顾」页，周期切换只管回顾页；「角色」页的周期只管角色排行。</p>' +
      '<p><b>PK 和榜单</b>：榜单在「榜单」页（人和人比），「角色」页看你陪了哪张卡。榜单认人不认名字：本机存一个随机匿名记号，昵称只是显示名，改名不丢排名、大小写不变新人，旧名字那行会自动清掉；换设备或清掉浏览器数据记号没了，会当新人。以前用过别的名字、榜上还有旧行，去榜单页填旧名字清理。上报只有匿名记号、昵称、曾用名、时长和段位，永不显示任何人的最长陪伴对象。PK 码是把昵称和时长编码成一小段文本，朋友粘贴导入在本地对比，纯本地零服务器；朋友改名发新码，导入会更新他原来那行。</p>' +
      '<p><b>榜单额度</b>：2 分钟同步一次，今日时长变化不到 2 分钟不报；榜单缓存 30 秒，手动刷新立刻拉最新榜。免费额度每天 1000 次写入，约 20 人够用，超了当天暂停更新、不收费，次日恢复。榜单只在打开榜单页时拉取。</p>' +
      '<p>全部数据只存在你自己的浏览器里，不上传。</p>' +
      '</div></details>';
  }

  var yearsCache = { key: '', value: null };
  function availableYears() {
    var yKey = cache.updatedAt + '|' + Object.keys(cache.chats).length + '|' + scanState.lines;
    if (yearsCache.key === yKey && yearsCache.value) return yearsCache.value;
    var years = {};
    Object.keys(cache.chats).forEach(function (k) {
      var s = cache.chats[k];
      var ts = s.firstTs || s.createTs || 0;
      var last = s.lastTs || ts;
      if (ts) {
        var y0 = new Date(ts).getFullYear(), y1 = new Date(last || ts).getFullYear();
        for (var yy = y0; yy <= y1; yy++) years[yy] = 1;
      }
    });
    var cur = new Date().getFullYear();
    years[cur] = 1;
    var outYears = Object.keys(years).map(Number).sort(function (a, b) { return b - a; }).slice(0, 5);
    yearsCache = { key: yKey, value: outYears };
    return outYears;
  }
  function nightKeyOf(ts) {
    var d = new Date(ts), h = d.getHours();
    if (h >= 18) return dateKey(ts);
    if (h < 6) return dateKey(ts - 86400000);
    return null;
  }
  function clockFromNightOffset(min) {
    var total = (18 * 60 + Math.round(min)) % (24 * 60);
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }
  function fmtNightDate(key) {
    var p = key.split('-');
    return Number(p[1]) + '月' + Number(p[2]) + '日晚';
  }
  // 作息：18:00→次日06:00 为一夜，最后活动 = 该夜最后一条消息的精确活动时间
  function computeSleep(deduped, range, bounds, now) {
    var acts = deduped.filter(function (m) { return m.actTs; })
      .sort(function (a, b) { return a.actTs - b.actTs; });
    var nights = {};
    acts.forEach(function (m) {
      var nk = nightKeyOf(m.actTs);
      if (!nk) return;
      var n = nights[nk] = nights[nk] || { key: nk, lastTs: 0, charName: '', count: 0 };
      n.count++;
      if (m.actTs >= n.lastTs) { n.lastTs = m.actTs; n.charName = m.charName; }
    });
    var startKey = dateKey(bounds.start), endKey = dateKey(bounds.end);
    // 作息收浅：非年档只看所选范围内且最近 30 天内的夜，不往几个月前凑数；
    // 年档放宽到该年（bounds 已限定年份）最近 14 晚。
    var shallowFrom = range === 'year' ? startKey : dateKey(Math.max(bounds.start, now - 30 * 86400000));
    var keys = Object.keys(nights).sort().filter(function (k) {
      if (range === 'day') {
        // 日档看昨晚今晨（+今晚若已开始）
        return k === dateKey(bounds.start - 86400000) || k === startKey;
      }
      return k >= shallowFrom && k <= endKey;
    });
    var list = keys.map(function (k) {
      var n = nights[k];
      var nightStart = parseTs(k + 'T18:00:00');
      n.offsetMin = (n.lastTs - nightStart) / 60000;
      // 起床估计：次日 04:00–18:00 第一条活动
      var wakeFrom = parseTs(k + 'T00:00:00') + 86400000 + 4 * 3600000;
      var wakeTo = parseTs(k + 'T00:00:00') + 86400000 + 18 * 3600000;
      var wake = null;
      var lo = 0, hi = acts.length;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (acts[mid].actTs < wakeFrom) lo = mid + 1; else hi = mid; }
      for (var i = lo; i < acts.length && acts[i].actTs < wakeTo; i++) {
        if (acts[i].actTs > n.lastTs) { wake = acts[i]; break; }
      }
      n.wakeTs = wake ? wake.actTs : 0;
      n.gapMin = wake ? (wake.actTs - n.lastTs) / 60000 : 0;
      // 疑似睡眠只算次日上午有活动、间隔 3-14 小时的夜；超长间隔是没聊，不是睡了
      if (n.gapMin < 3 * 60 || n.gapMin > 14 * 60) n.gapMin = 0;
      return n;
    });
    if (!list.length) return { nights: [], recent: [] };
    var avgOffset = list.reduce(function (a, n) { return a + n.offsetMin; }, 0) / list.length;
    var latest = list.slice().sort(function (a, b) { return b.offsetMin - a.offsetMin; })[0];
    var earliest = list.slice().sort(function (a, b) { return a.offsetMin - b.offsetMin; })[0];
    function streaks(thresholdMin) {
      var best = 0, cur = 0, prevKey = null;
      list.forEach(function (n) {
        var consecutive = prevKey && (parseTs(n.key + 'T12:00:00') - parseTs(prevKey + 'T12:00:00') === 86400000);
        if (n.offsetMin >= thresholdMin) cur = consecutive ? cur + 1 : 1;
        else cur = 0;
        if (cur > best) best = cur;
        prevKey = n.key;
      });
      return { current: cur, best: best };
    }
    var wakes = list.filter(function (n) { return n.wakeTs; });
    var avgWakeMin = wakes.length ? wakes.reduce(function (a, n) {
      var d = new Date(n.wakeTs); return a + d.getHours() * 60 + d.getMinutes();
    }, 0) / wakes.length : 0;
    var earliestWake = wakes.length ? wakes.slice().sort(function (a, b) {
      var da = new Date(a.wakeTs), db = new Date(b.wakeTs);
      return (da.getHours() * 60 + da.getMinutes()) - (db.getHours() * 60 + db.getMinutes());
    })[0] : null;
    var gaps = list.filter(function (n) { return n.gapMin; });
    return {
      nights: list,
      recent: list.slice(-14).reverse(),
      avgLastClock: clockFromNightOffset(avgOffset),
      latest: latest, earliest: earliest,
      past0: streaks(360), past2: streaks(480),
      avgWakeClock: wakes.length ? String(Math.floor(avgWakeMin / 60)).padStart(2, '0') + ':' + String(Math.round(avgWakeMin % 60)).padStart(2, '0') : '',
      earliestWake: earliestWake,
      avgGapMin: gaps.length >= 3 ? gaps.reduce(function (a, n) { return a + n.gapMin; }, 0) / gaps.length : 0,
      gapCount: gaps.length,
      wakeCount: wakes.length
    };
  }
  function modelStageKey(range, ts) {
    var d = new Date(ts);
    if (range === 'year') return { key: d.getFullYear() + '-' + (d.getMonth() + 1), label: (d.getMonth() + 1) + '月', sort: d.getFullYear() * 100 + d.getMonth() };
    if (range === 'month') {
      var w = Math.ceil(d.getDate() / 7);
      return { key: 'w' + w, label: '第' + w + '周', sort: w };
    }
    if (range === 'week') return { key: dateKey(ts), label: (d.getMonth() + 1) + '/' + d.getDate() + ' 周' + '日一二三四五六'[d.getDay()], sort: ts };
    return { key: 'today', label: '今天', sort: 0 };
  }
  function computeModels(inRange, range) {
    var total = {}, totalKnown = 0, totalAi = 0, unknown = 0;
    var stages = {}, stageCache = {};
    inRange.forEach(function (m) {
      if (m.isUser) return;
      totalAi++;
      var model = m.model || '';
      var raw = m.modelRaw || model;
      if (!model) { unknown++; }
      else {
        totalKnown++;
        var e = total[model] = total[model] || { name: model, n: 0, words: 0, subs: {} };
        e.n++; e.words += m.len;
        var sub = e.subs[raw] = e.subs[raw] || { name: raw, n: 0, words: 0 };
        sub.n++; sub.words += m.len;
      }
      var hourBucket = Math.floor(m.ts / 3600000);
      var sk = stageCache[hourBucket] || (stageCache[hourBucket] = modelStageKey(range, m.ts));
      var stg = stages[sk.key] = stages[sk.key] || { label: sk.label, sort: sk.sort, counts: {}, known: 0, ai: 0 };
      stg.ai++;
      if (model) { stg.known++; stg.counts[raw] = (stg.counts[raw] || 0) + 1; }
    });
    var ranking = Object.keys(total).map(function (k) { return total[k]; })
      .sort(function (a, b) { return b.n - a.n || b.words - a.words; })
      .map(function (e) {
        // 口径：大类 % 占全部 AI 楼层；细分类 % 占该大类
        e.pct = totalAi ? Math.round(e.n / totalAi * 100) : 0;
        var subs = Object.keys(e.subs).map(function (k) { return e.subs[k]; })
          .sort(function (a, b) { return b.n - a.n || b.words - a.words; })
          .map(function (sub) { sub.pct = e.n ? Math.round(sub.n / e.n * 100) : 0; return sub; });
        e.subList = subs.slice(0, 5);
        var rest = subs.slice(5);
        e.otherSubs = rest.length ? {
          kinds: rest.length,
          n: rest.reduce(function (a, x) { return a + x.n; }, 0),
          pct: e.n ? Math.round(rest.reduce(function (a, x) { return a + x.n; }, 0) / e.n * 100) : 0
        } : null;
        return e;
      });
    var stageList = Object.keys(stages).map(function (k) {
      var stg = stages[k];
      var top = Object.keys(stg.counts).sort(function (a, b) { return stg.counts[b] - stg.counts[a]; })[0] || '';
      return { label: stg.label, sort: stg.sort, top: top,
        pct: top && stg.ai ? Math.round(stg.counts[top] / stg.ai * 100) : 0,
        n: top ? stg.counts[top] : 0, known: stg.known, ai: stg.ai };
    }).sort(function (a, b) { return a.sort - b.sort; });
    return { ranking: ranking, stages: stageList, totalAi: totalAi,
      known: totalKnown, unknown: unknown,
      unknownPct: totalAi ? Math.round(unknown / totalAi * 100) : 0 };
  }

  // 上次完整数据快照：扫描/补全没完成前，累计和各档时长先显示它，不被半成品冲小
  var SNAPSHOT_KEY = 'tavern_daily_snapshot_v1';
  var OPEN_SNAP_KEY = 'tavern_daily_open_snap_v1';
  var openSnapSavedAt = 0;
  function saveOpenSnapshot(html, force) {
    var now = Date.now();
    if (!force && now - openSnapSavedAt < 5000) return;
    if (!html || html.length > 400000) return; // 上限放宽，存不上就没法秒显上次数据
    try {
      hostWin.localStorage.setItem(OPEN_SNAP_KEY, JSON.stringify({ date: dateKey(now), at: now, html: html }));
      openSnapSavedAt = now;
    } catch (e) {}
  }
  function loadOpenSnapshot() {
    try {
      var raw = hostWin.localStorage.getItem(OPEN_SNAP_KEY);
      if (!raw) return '';
      var snap = JSON.parse(raw);
      if (snap && snap.date === dateKey(Date.now()) && snap.html && snap.html.indexOf('tdaily-') >= 0) return snap.html; // v0.5.1 前的旧类名快照丢弃
    } catch (e) {}
    return '';
  }
  var statsSnapshot = null;
  var durationAnomaly = null; // 累计明显小于上次完整快照：先按旧记录显示+提示，不静默变小
  function loadSnapshot() {
    if (statsSnapshot) return statsSnapshot;
    try { var raw = hostWin.localStorage.getItem(SNAPSHOT_KEY); if (raw) statsSnapshot = JSON.parse(raw); } catch (e) {}
    return statsSnapshot;
  }
  function saveSnapshot() {
    try {
      ensureCacheShape();
      if (!Object.keys(cache.chats || {}).length) return false; // 空缓存绝不覆盖快照（打开归零根源之一）
      var prevSnap = loadSnapshot();
      // 少量pending也更新快照：2条卡住时今日快照不能永远停在旧值；累计防腰斩守卫在下面
      var day = computeStats('day', Date.now());
      var rawAll = day.snapshotRawMinutes != null ? day.snapshotRawMinutes : (day.allMinutes || 0); // 守卫看原始值，不被快照兜底绕过
      if (!(rawAll > 0) && prevSnap && prevSnap.allMinutes > 0) return false;
      var nowD = new Date();
      // 小数据绝不覆盖完整快照：以前只拦腰斩（<50%），696/830=84% 就把830快照冲掉了。
      // 现在累计比上次完整记录小超过3%就不覆盖，保留旧快照并记异常，等重扫核对。
      if (prevSnap && prevSnap.allMinutes >= 600 && rawAll < prevSnap.allMinutes * 0.97) {
        durationAnomaly = { snapMinutes: prevSnap.allMinutes, rawMinutes: Math.round(rawAll), at: Date.now() };
        log('新统计小于上次完整快照（' + fmtDur(rawAll) + ' vs ' + fmtDur(prevSnap.allMinutes) + '），保留旧快照不覆盖，先按旧记录显示');
        return false;
      }
      durationAnomaly = null;
      var dm = day.dailyMinutes || {}, weekMin = 0, monthMin = 0;
      var weekStart = rangeBounds('week', Date.now()).start, monthStart = rangeBounds('month', Date.now()).start;
      Object.keys(dm).forEach(function (dk) {
        var t = parseTs(dk + 'T12:00:00');
        if (t >= weekStart) weekMin += dm[dk];
        if (t >= monthStart) monthMin += dm[dk];
      });
      statsSnapshot = { at: Date.now(), date: dateKey(Date.now()),
        weekKey: dateKey(weekStart), monthKey: nowD.getFullYear() + '-' + (nowD.getMonth() + 1),
        allMinutes: Math.round(rawAll), todayMinutes: Math.round(day.totalMinutes || 0),
        weekMinutes: Math.round(weekMin), monthMinutes: Math.round(monthMin),
        pending: Object.keys(cache.pending || {}).length, unreadable: day.unreadableLines || 0 };
      hostWin.localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(statsSnapshot));
      return true;
    } catch (e) { return false; }
  }
  function snapshotFloor(range) {
    var snap = loadSnapshot();
    if (!snap) return 0;
    var nowD = new Date();
    if (range === 'day') return snap.date === dateKey(Date.now()) ? (snap.todayMinutes || 0) : 0;
    if (range === 'week') return snap.weekKey === dateKey(rangeBounds('week', Date.now()).start) ? (snap.weekMinutes || 0) : 0;
    if (range === 'month') return snap.monthKey === nowD.getFullYear() + '-' + (nowD.getMonth() + 1) ? (snap.monthMinutes || 0) : 0;
    return 0;
  }
  // 扫描期间冻结统计：扫到一半的数据不进总览/回顾/角色，扫完一次性切换
  var frozenStats = null, freezingStats = false;
  function freezeStats() {
    if (frozenStats || freezingStats) return;
    if (!Object.keys(cache.chats || {}).length) return;
    freezingStats = true;
    try {
      frozenStats = { // 走computeStats吃预热memo，不每轮4档全量现算
        day: computeStats('day', Date.now()),
        week: computeStats('week', Date.now()),
        month: computeStats('month', Date.now()),
        all: computeStats('year', Date.now(), 'all')
      };
    } catch (e) { frozenStats = null; }
    freezingStats = false;
  }
  function unfreezeStats() { frozenStats = null; invalidateStats(); }
  var statsMemo = {}; // 多档缓存：总览同时要日/周/累计，单槽会互相挤掉反复重算
  var derivedCache = { key: '', allTs: null, allEntries: null, allMinutes: 0, realMinutes: 0, estMinutes: 0, estByYear: {}, minPerFloor: 0, allSessions: [], dailyMinutes: {}, topName: '' }; // PK/段位轻量派生
  function derivedKey() {
    return [cache.updatedAt, Object.keys(cache.chats).length, scanState.lines, scanState.readOk, Object.keys(cache.pending || {}).length, settings.gapMin].join('|');
  }
  function invalidateStats() { statsMemo = {}; }
  function computeStats(range, now, yearSel, light) {
    now = now || Date.now();
    if (!freezingStats && frozenStats && scanState.running && !scanState.backfill) { // 只在常规扫描运行期冻结，pending卡住不冻数字
      var fz = range === 'year' && yearSel === 'all' ? frozenStats.all : frozenStats[range];
      if (fz) return fz;
    }
    var memoKey = [range, light ? 'light' : 'full', yearSel === undefined ? ui.year : yearSel, settings.gapMin, settings.sleepDays,
      settings.gachaLink === false ? 0 : 1, cache.updatedAt, Object.keys(cache.chats).length,
      scanState.lines, Object.keys(cache.pending || {}).length, dateKey(now)].join('|');
    var memoHit = statsMemo[memoKey];
    if (memoHit && now - memoHit.at < 30000) return memoHit.value;
    var computeT0 = perfNow();
    var result = computeStatsInner(range, now, yearSel, light);
    // 累计不低于上次完整快照（半成品/缓存丢失不许把830冲成3分钟）；
    // 真全量重算出更大或接近的值时快照会被新值更新，不会一直顶着旧数。
    var snap = loadSnapshot();
    if (snap && snap.allMinutes >= 600 && snap.allMinutes > (result.allMinutes || 0) * 1.03) {
      // 累计比上次完整记录小超过3%：不管扫没扫完都先按旧记录显示并标异常。
      // 以前只在扫描中/待补/腰斩时兜底，补完那一刻696就顶掉了830且没任何提示。
      result.snapshotRawMinutes = Math.round(result.allMinutes || 0);
      result.allMinutes = snap.allMinutes;
      result.rankTier = computeRankTier(result.allMinutes);
      result.snapshotFloor = true;
      durationAnomaly = { snapMinutes: snap.allMinutes, rawMinutes: result.snapshotRawMinutes, at: Date.now() };
    } else if (durationAnomaly && snap && (result.allMinutes || 0) >= snap.allMinutes * 0.97) {
      durationAnomaly = null; // 重扫核对回来接近旧记录，异常解除
    }
    result.durationAnomaly = durationAnomaly;
    if (scanState.running || Object.keys(cache.pending || {}).length || !result.scannedLines || !(result.totalMinutes > 0)) {
      var floorMin = snapshotFloor(range); // 空缓存/归零结果用同周期快照兜底，打开不归零
      if (floorMin > (result.totalMinutes || 0)) { result.totalMinutes = floorMin; result.snapshotFloor = true; }
    }
    var computeMs = perfNow() - computeT0;
    if (computeMs > perfState.maxComputeMs) perfState.maxComputeMs = computeMs;
    if (Object.keys(statsMemo).length > 16) statsMemo = {};
    statsMemo[memoKey] = { value: result, at: now };
    return result;
  }
  // 楼层自检：多角色楼数一模一样（如全是7楼）或去重杀掉大半，都是旧指纹误杀信号
  function floorSanity(ranking, total, raw, killed) {
    var byFloors = {}, maxSame = 0, sameVal = 0;
    (ranking || []).forEach(function (c) {
      byFloors[c.floors] = (byFloors[c.floors] || 0) + 1;
      if (byFloors[c.floors] > maxSame) { maxSame = byFloors[c.floors]; sameVal = c.floors; }
    });
    var sum = (ranking || []).reduce(function (a, c) { return a + c.floors; }, 0);
    var anomaly = !!(((ranking || []).length >= 5 && maxSame >= 4 && sameVal > 0 && sameVal <= 20) ||
      (raw >= 50 && killed > raw * 0.5));
    return { floorsSum: sum, floorsOk: sum === total, rawFloors: raw || total, dedupKilled: killed || 0,
      maxSameFloors: maxSame, sameFloorVal: sameVal, anomaly: anomaly };
  }
  var lastFloorSanity = null;
  function computeStatsInner(range, now, yearSel, light) {
    var bounds = rangeBounds(range, now, yearSel);
    ensureCacheShape();
    var summaries = Object.keys(cache.chats).map(function (k) { return normalizeSummaryDefaults(cache.chats[k]); });
    var charsByAvatar = {};
    getCharacters().forEach(function (ch) { charsByAvatar[ch.avatar] = ch; });

    // 一遍扫描：范围内才建消息对象；范围外只留时间戳（累计/连续天数）
    // 和近 30 天活动（作息）。以前 1643 线全部消息先建对象再过滤，是打开卡顿主因。
    var inRange = [], allTs = [], allEntries = [], realEntries = [], sleepActs = [], daySet = {};
    var rawInRange = 0, dedupKilled = 0;
    var estFloors = 0, estFloorsByYear = {};
    var seenByAvatar = {}, estimatedLines = 0, unreadableLines = 0;
    var sleepFrom = range === 'day' ? bounds.start - 86400000
      : range === 'year' ? bounds.start
      : Math.max(bounds.start, now - 30 * 86400000) - 86400000;
    var sleepTo = bounds.end + 18 * 3600000;
    var lines = [], counts = { new: 0, continued: 0, branch: 0, sleeping: 0 };
    var sleepingMaxDays = 0, firstByChar = {};
    var boundsStart = bounds.start, boundsEnd = bounds.end;
    var tzOffsetMs = new Date(now).getTimezoneOffset() * 60000;
    var dKey = derivedKey(), buildDerived = derivedCache.key !== dKey;
    var allByAvatar = buildDerived ? {} : null;
    for (var si = 0; si < summaries.length; si++) {
      var s = summaries[si];
      if (s.estimated) {
        // 待补/读不到线只有元数据：不造假消息进今日/楼层/关键词，时长按楼数估算单独计入累计
        estimatedLines++;
        if (s.unreadable) unreadableLines++;
        if (!s.branchDup) {
          var ef = Math.max(0, s.totalFloors || 0);
          estFloors += ef;
          if (s.lastTs) { var ey = new Date(s.lastTs).getFullYear(); estFloorsByYear[ey] = (estFloorsByYear[ey] || 0) + ef; }
        }
        if (s.lastTs && now - s.lastTs > (settings.sleepDays || 7) * 86400000) {
          counts.sleeping++;
          sleepingMaxDays = Math.max(sleepingMaxDays, Math.floor((now - s.lastTs) / 86400000));
        }
        continue;
      }
      if (s.firstTs && (!firstByChar[s.avatar] || s.firstTs < firstByChar[s.avatar])) firstByChar[s.avatar] = s.firstTs;
      var seen = seenByAvatar[s.avatar] = seenByAvatar[s.avatar] || {};
      var todayFloors = 0;
      var msgsArr = s.msgs;
      for (var mi = 0; mi < msgsArr.length; mi++) {
        var m = msgsArr[mi], ts = m[0];
        // 周期归属按实际活动时间：你发出的时刻 / AI 回完的时刻（跨午夜不串天）
        var floorTs = m[6] || ts;
        // 去重键带身份+时间+字数；同一条线内的消息永不互杀，
        // 只去分支副本跨线复制的那份。先去重再数本线楼数，排行和线列表口径一致。
        var dedupKey = (m[1] ? 'u|' : 'a|') + m[3] + '|' + ts + '|' + (m[2] || 0);
        var noFloor = !!m[9]; // 开场白等：计时长不计楼
        if (!noFloor && floorTs >= boundsStart && floorTs <= boundsEnd) rawInRange++;
        if (!noFloor && floorTs >= boundsStart && floorTs <= boundsEnd) todayFloors++; // 本线楼数按本线实际消息算，角色排行再去重
        if (seen[dedupKey] && seen[dedupKey] !== s.file) { if (floorTs >= boundsStart && floorTs <= boundsEnd) dedupKilled++; continue; }
        if (!seen[dedupKey]) seen[dedupKey] = s.file;
        if (ts) {
          var flOnce = tupleFloor(m);
          if (buildDerived) {
            allTs.push(ts);
            var ent = { ts: ts, floor: flOnce, noFloor: noFloor };
            allEntries.push(ent);
            if (!s.estimated) realEntries.push(ent);
            var avRec = allByAvatar[s.avatar] = allByAvatar[s.avatar] || { name: s.charName, ts: [] };
            avRec.ts.push(ent);
          }
          // 本地日序号（免每条 dateKey 字符串）：时区偏移随 ts 取，夏令时也连续
          daySet[Math.floor((ts - tzOffsetMs) / 86400000)] = 1;
        }
        var actTs = m[6] || ts;
        if (!light && actTs >= sleepFrom && actTs <= sleepTo) {
          sleepActs.push({ actTs: actTs, charName: s.charName });
        }
        if (floorTs >= boundsStart && floorTs <= boundsEnd) {
          inRange.push({ ts: floorTs, isUser: m[1], len: m[2], avatar: s.avatar, charName: s.charName, noFloor: noFloor,
            reroll: m[4] || 0, genWait: m[5] || 0, actTs: actTs, floor: flOnce, model: m[7] || '', modelRaw: m[8] || m[7] || '' });
        }
      }
      var cls;
      if (todayFloors > 0) cls = s.mainChat ? 'branch' : (s.createTs >= boundsStart ? 'new' : 'continued');
      else if (s.lastTs && now - s.lastTs > (settings.sleepDays || 7) * 86400000) cls = 'sleeping';
      else cls = 'idle';
      if (cls === 'sleeping') {
        counts.sleeping++;
        sleepingMaxDays = Math.max(sleepingMaxDays, Math.floor((now - s.lastTs) / 86400000));
      } else if (cls !== 'idle') {
        counts[cls]++;
        lines.push({
          avatar: s.avatar, charName: s.charName, name: lineDisplayName(s), cls: cls,
          todayFloors: todayFloors, totalFloors: s.totalFloors, lastTs: s.lastTs,
          progress: Math.min(1, s.totalFloors / 260)
        });
      }
    }
    inRange.sort(function (a, b) { return a.ts - b.ts; });
    lines.sort(function (a, b) { return b.lastTs - a.lastTs; });

    var gapMin = settings.gapMin || 60;
    var sessions = mergeSessions(inRange, gapMin);
    var totalMinutes = sessions.reduce(function (a, s) { return a + s.minutes; }, 0);

    // 按角色
    var byChar = {};
    inRange.forEach(function (m) {
      var c = byChar[m.avatar] = byChar[m.avatar] || { avatar: m.avatar, name: m.charName, msgs: [], floors: 0, userWords: 0, charWords: 0 };
      c.msgs.push(m); if (!m.noFloor) { c.floors++; if (m.isUser) c.userWords += m.len; else c.charWords += m.len; }
    });
    Object.keys(byChar).forEach(function (k) {
      var c = byChar[k];
      if (light) { c.sessions = []; c.minutes = 0; return; } // 角色页时长下面从derived同源会话填，不重复merge
      c.sessions = mergeSessions(c.msgs, gapMin); // inRange 已排序，按角色追加天然有序
      c.minutes = c.sessions.reduce(function (a, s) { return a + s.minutes; }, 0);
    });
    var ranking = Object.keys(byChar).map(function (k) { return byChar[k]; })
      .sort(function (a, b) { return b.minutes - a.minutes || b.floors - a.floors; });

    // 时段桶：按会话区间分钟分布
    var buckets = new Array(24).fill(0);
    if (!light) sessions.forEach(function (s) {
      var t = s.start;
      while (t < s.end) {
        var d = new Date(t);
        var hourEnd = new Date(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours() + 1).getTime();
        var segEnd = Math.min(hourEnd, s.end);
        buckets[d.getHours()] += (segEnd - t) / 60000;
        t = segEnd;
      }
    });
    var peakStart = 0, peakVal = -1;
    for (var h = 0; h < 24; h++) {
      var v = buckets[h] + buckets[(h + 1) % 24];
      if (v > peakVal) { peakVal = v; peakStart = h; }
    }
    // 时间线段（按角色会话）
    var segments = [];
    if (!light) ranking.forEach(function (c) {
      c.sessions.forEach(function (s) {
        segments.push({ start: s.start, end: s.last, minutes: s.minutes, floors: s.msgs, charName: c.name, avatar: c.avatar, label: segmentName(s.start, s.minutes) });
      });
    });
    segments.sort(function (a, b) { return a.start - b.start; });

    // 关键词/题材：角色页(light)不用，跳过省切tab时间
    var keywords = [], genres = [], bigGenres = [], genreSource = '', gachaMatched = 0;
    if (!light) {
    // 关键词（聚合时再净化一遍：全部角色名+用户名碎片、虚词，旧缓存也干净）
    var fragKey = summaries.length + '|' + Object.keys(charsByAvatar).length + '|' + (cache.updatedAt || 0);
    var kwFragSet;
    if (computeStatsInner._fragCache && computeStatsInner._fragCache.key === fragKey) {
      kwFragSet = computeStatsInner._fragCache.set;
    } else {
      var nameSeen = {}, allNames = [];
      var addName = function (n) { if (n && !nameSeen[n]) { nameSeen[n] = 1; allNames.push(n); } };
      Object.keys(charsByAvatar).forEach(function (av) { addName(charsByAvatar[av].name); });
      ranking.forEach(function (c) { addName(c.name); });
      summaries.forEach(function (s) { addName(s.charName); });
      var c0 = ctx();
      if (c0 && c0.name1) allNames.push(c0.name1);
      kwFragSet = nameFragments(allNames);
      computeStatsInner._fragCache = { key: fragKey, set: kwFragSet };
    }
    var kwCounts = {}, kwByAvatar = {}, kwDocFreq = {}, kwDays = {}, kwTopCard = {}, kwCtx = {};
    var kwDocTotal = 0, kwDayTsCache = {}, kwBadCache = {}, boundsDayKey = dateKey(bounds.start);
    summaries.forEach(function (s) {
      var kwDayKeys = range === 'day'
        ? (s.kwByDay && s.kwByDay[boundsDayKey] ? [boundsDayKey] : [])
        : Object.keys(s.kwByDay || {});
      kwDayKeys.forEach(function (dk) {
        var dayTs = kwDayTsCache[dk];
        if (dayTs === undefined) dayTs = kwDayTsCache[dk] = parseTs(dk + 'T12:00:00');
        if (range !== 'year' || bounds.start > 0) {
          if (dayTs < bounds.start - 43200000 || dayTs > bounds.end + 43200000) return;
        }
        var docWords = Object.keys(s.kwByDay[dk]).filter(function (w) {
          var bad = kwBadCache[w];
          if (bad === undefined) bad = kwBadCache[w] = isBadKeyword(w, kwFragSet);
          return !bad;
        });
        if (!docWords.length) return;
        kwDocTotal++;
        docWords.forEach(function (w) {
          kwDocFreq[w] = (kwDocFreq[w] || 0) + 1;
          (kwDays[w] = kwDays[w] || {})[dk] = 1;
          kwCounts[w] = (kwCounts[w] || 0) + s.kwByDay[dk][w];
          var per = kwByAvatar[s.avatar] = kwByAvatar[s.avatar] || {};
          per[w] = (per[w] || 0) + s.kwByDay[dk][w];
          var tc = kwTopCard[w] = kwTopCard[w] || {};
          tc[s.charName] = (tc[s.charName] || 0) + s.kwByDay[dk][w];
          if (!kwCtx[w] && s.kwCtxByDay && s.kwCtxByDay[dk] && s.kwCtxByDay[dk][w]) kwCtx[w] = s.kwCtxByDay[dk][w];
        });
      });
    });
    // TF-IDF 思路：到处都出现的泛词降权，跨多天出现的主题词适中加权
    var keywords = Object.keys(kwCounts).map(function (w) {
      var df = kwDocFreq[w] || 1;
      var idf = Math.log((kwDocTotal + 2) / (df + 1)) + 0.35;
      var days = Object.keys(kwDays[w] || {}).length;
      var dayBonus = 1 + Math.min(days - 1, 6) * 0.08;
      var lenW = w.length === 2 ? 1.15 : w.length === 3 ? 1.0 : 0.8;
      var topCard = Object.keys(kwTopCard[w] || {}).sort(function (a, b) {
        return kwTopCard[w][b] - kwTopCard[w][a];
      })[0] || '';
      return {
        word: w, count: kwCounts[w], days: days, topCard: topCard, ctx: kwCtx[w] || '',
        score: Math.log1p(kwCounts[w]) * idf * dayBonus * lenW * kwWeight(w)
      };
    }).sort(function (a, b) { return b.score - a.score; }).slice(0, 10);

    // 题材占比：三级来源（抽卡分类 > 卡自带 tags > 规则预估），按陪伴时长加权
    var genreWeight = {}, genreTotal = 0;
    var bigWeight = {}, bigTotal = 0, gachaMatched = 0;
    var genreSrcMin = { gacha: 0, card: 0, rule: 0, none: 0 };
    var gachaSums = settings.gachaLink === false ? null : readGachaSummaries();
    ranking.forEach(function (c) {
      var ch = charsByAvatar[c.avatar];
      var gInfo = gachaInfoFrom(gachaSums, c.avatar, c.name);
      if (gInfo) {
        gachaMatched++;
        gInfo.big.forEach(function (t) { bigWeight[t] = (bigWeight[t] || 0) + c.minutes; bigTotal += c.minutes; });
      }
      var tags = gInfo ? (gInfo.small.length ? gInfo.small : gInfo.tags.slice(0, 1)) : null;
      var srcKind = 'gacha';
      if (!tags) {
        tags = (ch && (ch.tags || (ch.data && ch.data.tags))) || [];
        tags = tags.filter(function (t) { return t && String(t).trim(); }).slice(0, 2);
        srcKind = 'card';
      }
      if (!tags.length) {
        var per = kwByAvatar[c.avatar] || {};
        var kwWords = Object.keys(per).sort(function (a, b) { return per[b] - per[a]; }).slice(0, 30);
        tags = estimateGenres(ch || { name: c.name, avatar: c.avatar }, kwWords);
        srcKind = 'rule';
      }
      if (!tags.length) { tags = ['未分类']; srcKind = 'none'; }
      genreSrcMin[srcKind] += c.minutes;
      tags.forEach(function (t) {
        genreWeight[t] = (genreWeight[t] || 0) + c.minutes / tags.length;
        genreTotal += c.minutes / tags.length;
      });
    });
    var bigGenres = Object.keys(bigWeight).map(function (g) {
      return { name: g, pct: bigTotal ? Math.round(bigWeight[g] / bigTotal * 100) : 0 };
    }).sort(function (a, b) { return b.pct - a.pct; });
    var genreSource = '';
    if (settings.gachaLink === false) {
      genreSource = '题材来自卡自带标签和规则预估（抽卡联动已关）';
    } else if (gachaMatched > 0) {
      genreSource = '题材来自抽卡分类，已匹配 ' + gachaMatched + '/' + ranking.length + ' 张卡';
    } else {
      genreSource = '没读到抽卡分类，题材来自卡自带标签和规则预估';
    }
    // 调试细节只进日志，不糊用户脸上
    try {
      var diagLine = '题材联动诊断：' + gachaDiagText(gachaMatched, ranking.length);
      if (computeStatsInner._lastDiag !== diagLine) { computeStatsInner._lastDiag = diagLine; log(diagLine); }
    } catch (e) {}
    var genresAll = Object.keys(genreWeight).map(function (g) {
      return { name: g, pct: genreTotal ? Math.round(genreWeight[g] / genreTotal * 100) : 0 };
    }).sort(function (a, b) { return b.pct - a.pct; });
    var unclassified = genresAll.filter(function (g) { return g.name === '未分类'; })[0] || null;
    var genres = genresAll.filter(function (g) { return g.name !== '未分类'; });
    if (genres.length > 8) {
      var rest = genres.slice(8).reduce(function (a, g) { return a + g.pct; }, 0);
      genres = genres.slice(0, 8);
      if (rest > 0) genres.push({ name: '其他', pct: rest });
    }
    if (unclassified && unclassified.pct > 0) genres.push(unclassified);
    } // end !light 关键词/题材

    // 连续天数 / 新认识（daySet/firstByChar 已在一遍扫描里算好）
    var streak = 0;
    var dayIdx = Math.floor((now - new Date(now).getTimezoneOffset() * 60000) / 86400000);
    if (!daySet[dayIdx]) dayIdx--;
    while (daySet[dayIdx]) { streak++; dayIdx--; }
    var newCards = Object.keys(firstByChar).filter(function (k) {
      return firstByChar[k] >= bounds.start && firstByChar[k] <= bounds.end;
    }).length;
    // 称号用的行为数据：活跃天数、周末占比、最长一段
    var activeDaySet = {}, weekendMin = 0, sessionMinTotal = 0, longestSessionMin = 0;
    sessions.forEach(function (x) {
      activeDaySet[dateKey(x.start)] = 1;
      sessionMinTotal += x.minutes;
      if (x.minutes > longestSessionMin) longestSessionMin = x.minutes;
      var dow = new Date(x.start).getDay();
      if (dow === 0 || dow === 6) weekendMin += x.minutes;
    });
    var titleStats = {
      activeDays: Object.keys(activeDaySet).length,
      weekendRatio: sessionMinTotal ? weekendMin / sessionMinTotal : 0,
      longestSessionMin: Math.round(longestSessionMin),
      sessionCount: sessions.length
    };

    // 重roll / 等待（跟消息一起去重，分支复制不重复算）
    var reroll = inRange.reduce(function (a, m) { return a + (m.noFloor ? 0 : (m.reroll || 0)); }, 0);
    var genWaitMs = inRange.reduce(function (a, m) { return a + (m.noFloor ? 0 : (m.genWait || 0)); }, 0);

    // 在线时长（记录）
    var onlineSec = 0, onlineKnown = false;
    Object.keys(online).forEach(function (dk) {
      if (range === 'day' && dk !== dateKey(bounds.start)) return;
      var dayTs = parseTs(dk + 'T12:00:00');
      if (dayTs < bounds.start - 43200000 || dayTs > bounds.end + 43200000) return;
      onlineSec += online[dk]; onlineKnown = true;
    });

    var userWords = inRange.reduce(function (a, m) { return a + (!m.noFloor && m.isUser ? m.len : 0); }, 0);
    var charWords = inRange.reduce(function (a, m) { return a + (!m.noFloor && !m.isUser ? m.len : 0); }, 0);
    var floorsTotal = inRange.reduce(function (a, m) { return a + (m.noFloor ? 0 : 1); }, 0);
    var lastMsgTs = inRange.length ? inRange[inRange.length - 1].ts : 0;
    var firstMsgTs = inRange.length ? inRange[0].ts : 0;

    var allMinutes;
    if (buildDerived) {
      allTs.sort(function (a, b) { return a - b; });
      allEntries.sort(function (a, b) { return a.ts - b.ts; });
      var allSessions = mergeSessions(allEntries, gapMin);
      // 会话尾巴不许伸到未来；跨午夜按实际钟点拆到两天，
      // 今日/本周/本月/累计/PK 全部从同一份 dailyMinutes 取，口径统一
      var dailyMinutes = {}, realMinutes = 0;
      allSessions.forEach(function (x) {
        if (x.end > now) { x.minutes = Math.max(0, x.minutes - (x.end - now) / 60000); x.end = now; }
        realMinutes += x.minutes;
        var t = x.start;
        while (t < x.end) {
          var dd = new Date(t);
          var dayEnd = new Date(dd.getFullYear(), dd.getMonth(), dd.getDate() + 1).getTime();
          var segEnd = Math.min(dayEnd, x.end);
          var dk2 = dateKey(t);
          dailyMinutes[dk2] = (dailyMinutes[dk2] || 0) + (segEnd - t) / 60000;
          t = segEnd;
        }
      });
      // 待补估算：楼数 × 已扫实算的每楼平均分钟（自校准），不再每条线只算 2 分钟
      var realFloors = allEntries.reduce(function (a, e) { return a + (e.noFloor ? 0 : 1); }, 0);
      var minPerFloor = realFloors >= 20 ? Math.min(6, Math.max(0.5, realMinutes / realFloors)) : 2.2;
      var estMinutes = estFloors * minPerFloor;
      var estByYear = {};
      Object.keys(estFloorsByYear).forEach(function (y) { estByYear[y] = estFloorsByYear[y] * minPerFloor; });
      allMinutes = realMinutes + estMinutes;
      var topName = '', topMinutes = -1, byAvatarSessions = {};
      Object.keys(allByAvatar).forEach(function (av) {
        var rec = allByAvatar[av];
        rec.ts.sort(function (a, b) { return a.ts - b.ts; });
        var sess = mergeSessions(rec.ts, gapMin);
        sess.forEach(function (x) { if (x.end > now) { x.minutes = Math.max(0, x.minutes - (x.end - now) / 60000); x.end = now; } });
        byAvatarSessions[av] = sess;
        var mins = sess.reduce(function (a, x) { return a + x.minutes; }, 0);
        if (mins > topMinutes) { topMinutes = mins; topName = rec.name; }
      });
      derivedCache = { key: dKey, allTs: allTs, allEntries: allEntries, allSessions: allSessions, byAvatarSessions: byAvatarSessions, allMinutes: allMinutes, realMinutes: realMinutes, estMinutes: estMinutes, estByYear: estByYear, minPerFloor: minPerFloor, dailyMinutes: dailyMinutes, topName: topName };
    } else {
      allMinutes = derivedCache.allMinutes;
    }
    // 本档时长与 dailyMinutes 同源：实算按会话区间与本档重叠计，
    // 年档再加本年待补估算；日/周/月不掺估算（界面标注未计入）
    var rangeRealMinutes = 0;
    (derivedCache.allSessions || []).forEach(function (x) {
      var oStart = Math.max(x.start, bounds.start), oEnd = Math.min(x.end, bounds.end);
      if (oEnd > oStart) rangeRealMinutes += (oEnd - oStart) / 60000;
    });
    var rangeEstMinutes = 0;
    if (range === 'year') {
      var ySel = yearSel !== undefined ? yearSel : ui.year;
      rangeEstMinutes = ySel === 'all' ? (derivedCache.estMinutes || 0)
        : ((derivedCache.estByYear || {})[Number(ySel) || new Date(now).getFullYear()] || 0);
    }
    totalMinutes = rangeRealMinutes + rangeEstMinutes;
    // 角色排行/封面时长与本档总时长同源：同一份会话、同一边界重叠、封顶到现在。
    // 以前封面单独 mergeSessions 不封顶，今日封面3小时而总时长2小时13，对不上。
    ranking.forEach(function (c) {
      var sess = (derivedCache.byAvatarSessions || {})[c.avatar] || [];
      var mins = 0;
      sess.forEach(function (x) {
        var oS = Math.max(x.start, bounds.start), oE = Math.min(x.end, bounds.end);
        if (oE > oS) mins += (oE - oS) / 60000;
      });
      if (sess.length) c.minutes = mins;
    });
    ranking.sort(function (a, b) { return b.minutes - a.minutes || b.floors - a.floors; });
    segments = [];
    if (!light) ranking.forEach(function (c) {
      ((derivedCache.byAvatarSessions || {})[c.avatar] || []).forEach(function (x) {
        if (x.end < bounds.start || x.start > bounds.end) return;
        segments.push({ start: Math.max(x.start, bounds.start), end: x.last, minutes: Math.max(0, (Math.min(x.end, bounds.end) - Math.max(x.start, bounds.start)) / 60000), floors: x.msgs, charName: c.name, avatar: c.avatar, label: segmentName(x.start, x.minutes) });
      });
    });
    segments.sort(function (a, b) { return a.start - b.start; });
    // 时段桶与本档总时长同源（会话区间按小时切）
    buckets = new Array(24).fill(0);
    if (!light) (derivedCache.allSessions || []).forEach(function (x) {
      var t2 = Math.max(x.start, bounds.start), e2 = Math.min(x.end, bounds.end);
      while (t2 < e2) {
        var dh = new Date(t2);
        var hourEnd2 = new Date(dh.getFullYear(), dh.getMonth(), dh.getDate(), dh.getHours() + 1).getTime();
        var segEnd2 = Math.min(hourEnd2, e2);
        buckets[dh.getHours()] += (segEnd2 - t2) / 60000;
        t2 = segEnd2;
      }
    });
    peakStart = 0; peakVal = -1;
    for (var h2 = 0; h2 < 24; h2++) {
      var v2 = buckets[h2] + buckets[(h2 + 1) % 24];
      if (v2 > peakVal) { peakVal = v2; peakStart = h2; }
    }
    return {
      range: range, bounds: bounds, totalMinutes: totalMinutes,
      allMinutes: allMinutes, realMinutes: derivedCache.realMinutes || 0, estMinutes: derivedCache.estMinutes || 0,
      rangeRealMinutes: rangeRealMinutes, rangeEstMinutes: rangeEstMinutes, minPerFloor: derivedCache.minPerFloor || 0, dailyMinutes: derivedCache.dailyMinutes || {}, rankTier: computeRankTier(allMinutes),
      floors: floorsTotal, userWords: userWords, charWords: charWords,
      ranking: ranking, lines: lines, lineCounts: counts,
      sleepingMaxDays: sleepingMaxDays,
      buckets: buckets, peakStart: peakStart, peakMinutes: peakVal,
      segments: segments, keywords: keywords, genres: genres, genreSource: genreSource,
      bigGenres: bigGenres, gachaMatched: gachaMatched, gachaTotal: ranking.length,
      sleep: computeSleep(sleepActs, range, bounds, now),
      models: computeModels(inRange, range),
      streak: streak, newCards: newCards, reroll: reroll, titleStats: titleStats,
      genWaitMin: Math.round(genWaitMs / 60000),
      onlineMin: Math.round(onlineSec / 60), onlineKnown: onlineKnown,
      firstMsgTs: firstMsgTs, lastMsgTs: lastMsgTs,
      hasData: summaries.length > 0, scannedLines: summaries.length,
      sanity: (lastFloorSanity = floorSanity(ranking, floorsTotal, rawInRange, dedupKilled)),
      pendingLines: backfillProgress().pending, // 与设置页进度同一数据源
      unreadableLines: unreadableLines,
      estimatedLines: estimatedLines
    };
  }
  // 称号 = 这段时间（日/周/月/年）怎么聊的行为标签；段位 = 累计陪伴的长期身份。
  // 判定按下面顺序，命中第一个就停，不自相矛盾；数据太少给入门称号不硬凑。
  function pickTitleInfo(st) {
    var total = st.totalMinutes || 0;
    var ts = st.titleStats || {};
    var pct = function (r) { return Math.round(r * 100) + '%'; };
    if (!st.floors || total < 15) {
      return { name: st.floors ? '潜水观察员' : '刚进群的新人',
        reason: st.floors ? '这段时间聊得还不多，先潜水看看，称号会跟着你的习惯变。'
          : '这段时间还没开聊，冒个泡就有称号了。' };
    }
    var nightMin = st.buckets[23] + st.buckets[0] + st.buckets[1] + st.buckets[2];
    var nightRatio = total ? nightMin / total : 0;
    if (nightRatio >= 0.35 && nightMin >= 60) {
      return { name: '熬夜冠军', reason: '深夜 23 点到凌晨 2 点占了这段时间的 ' + pct(nightRatio) + '，越夜越精神。' };
    }
    var morningMin = st.buckets[5] + st.buckets[6] + st.buckets[7] + st.buckets[8];
    var morningRatio = total ? morningMin / total : 0;
    if (morningRatio >= 0.3 && morningMin >= 45) {
      return { name: '早起打卡王', reason: '早上 5 点到 9 点占了这段时间的 ' + pct(morningRatio) + '，别人还在睡，你已经开聊了。' };
    }
    var top = st.ranking && st.ranking[0];
    var topShare = top && total ? top.minutes / total : 0;
    if (top && topShare >= 0.65 && total >= 90) {
      return { name: '只跟他聊', reason: '这段时间 ' + pct(topShare) + ' 都陪着「' + top.name + '」，专情得很。' };
    }
    var newLineNeed = st.range === 'day' ? 2 : st.range === 'week' ? 3 : st.range === 'month' ? 4 : 6;
    if ((st.lineCounts.new || 0) >= newLineNeed) {
      return { name: '开新坑狂魔', reason: '这段时间新开了 ' + st.lineCounts.new + ' 条线，新故事一个接一个。' };
    }
    if ((st.lineCounts.branch || 0) >= 2) {
      return { name: '旧坑回填员', reason: '这段时间有 ' + st.lineCounts.branch + ' 条分支线，旧坑舍不得弃，换个走法再来一遍。' };
    }
    if ((ts.longestSessionMin || 0) >= 180) {
      return { name: '聊到忘吃饭', reason: '最长一段连着聊了 ' + fmtDur(ts.longestSessionMin) + '，聊着聊着饭都忘了吃。' };
    }
    if (st.range !== 'day' && (ts.weekendRatio || 0) >= 0.6 && (ts.activeDays || 0) >= 2 && total >= 120) {
      return { name: '周末限定上线', reason: '这段时间 ' + pct(ts.weekendRatio) + ' 的陪伴都在周末，平时不见人，周末准时到。' };
    }
    if (st.ranking.length >= 6 && topShare < 0.35 && total >= 120) {
      return { name: '雨露均沾选手', reason: '这段时间陪了 ' + st.ranking.length + ' 位角色，谁都不落下。' };
    }
    if ((st.streak || 0) >= 7) {
      return { name: '全勤打卡王', reason: '已经连续来酒馆 ' + st.streak + ' 天了，一天都没缺席。' };
    }
    var aftMin = st.buckets[14] + st.buckets[15] + st.buckets[16] + st.buckets[17];
    var aftRatio = total ? aftMin / total : 0;
    if (aftRatio >= 0.35 && aftMin >= 60) {
      return { name: '下午茶搭子', reason: '下午 2 点到 6 点占了这段时间的 ' + pct(aftRatio) + '，这个点来最顺手。' };
    }
    var wordTotal = (st.userWords || 0) + (st.charWords || 0);
    if (wordTotal && st.userWords / wordTotal >= 0.45 && st.floors >= 50) {
      return { name: '话痨本痨', reason: '这段时间你说的话占了 ' + pct(st.userWords / wordTotal) + '，你的话比对面还多，键盘都敲出火星了。' };
    }
    var newCardNeed = st.range === 'day' ? 2 : 3;
    if ((st.newCards || 0) >= newCardNeed) {
      return { name: '新朋友收集者', reason: '这段时间新认识了 ' + st.newCards + ' 张卡，酒馆里又多了几个熟人。' };
    }
    return { name: '佛系聊天选手', reason: '这段时间没有特别偏科的时段和对象，就是稳稳地陪着，慢慢聊。' };
  }
  function pickTitle(st) { return pickTitleInfo(st).name; }
  function summarySentence(st) {
    if (!st.floors) return '这段时间还没有聊天记录，去抽一张卡开聊吧。';
    var top = st.ranking[0];
    var nightMin = st.buckets[23] + st.buckets[0] + st.buckets[1];
    if (st.totalMinutes && nightMin / st.totalMinutes >= 0.3) return '这段时间的你，在深夜最心动。';
    if (top && st.totalMinutes && top.minutes / st.totalMinutes >= 0.6) return '你把大半时间，都留给了' + top.name + '。';
    if (st.lineCounts.new >= 2) return '新开了 ' + st.lineCounts.new + ' 条线，又认识了新的人。';
    if (st.ranking.length >= 5) return '陪你的人很多，心动也很多。';
    return '慢慢聊，慢慢心动，这段时间过得不错。';
  }

  // ---------- 样式 ----------
  var STYLE_ID = 'tavern-daily-style';
  var themeCssCache = '';
  function themeCss() {
    if (themeCssCache) return themeCssCache;
    themeCssCache = [
      '#tdaily-overlay{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;z-index:2147483640;display:flex;align-items:stretch;justify-content:center;padding:12px;background:rgba(60,48,40,.42);box-sizing:border-box;touch-action:pan-y;overscroll-behavior:contain}',
      '#tdaily-modal{-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;width:100%;max-width:520px;height:100%!important;min-height:70vh;max-height:calc(100vh - 24px);overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;touch-action:pan-y;border-radius:24px;background:var(--tdaily-bg);color:var(--tdaily-ink);box-shadow:0 8px 24px rgba(60,45,35,.16);font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif;line-height:1.6;font-size:15px;box-sizing:border-box;font-variant-numeric:tabular-nums}',
      '#tdaily-modal *{box-sizing:border-box;text-shadow:none!important;-webkit-text-stroke:0!important;filter:none!important}',
      '#tdaily-modal .tdaily-cover-name,#tdaily-modal .tdaily-cover-lab,#tdaily-modal .tdaily-orb-txt{text-shadow:0 1px 8px rgba(0,0,0,.4)!important}',
      '.tdaily-head{display:flex;align-items:center;gap:8px;padding:18px 68px 4px 20px}',
      '.tdaily-title{font-family:var(--tdaily-font-title);font-size:22px;font-weight:700;letter-spacing:.02em}',
      '.tdaily-ver{font-size:12px;color:var(--tdaily-sub)}',
      '.tdaily-head-btn{margin-left:auto;display:flex;gap:8px;align-items:center}',
      '.tdaily-btn{border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-ink);border-radius:999px;padding:7px 14px;font-size:13px;cursor:pointer;position:relative}',
      '.tdaily-btn:active{transform:scale(.97)}',
      '.tdaily-btn-primary{background:var(--tdaily-ink);color:var(--tdaily-bg);border-color:var(--tdaily-ink)}',
      '.tdaily-dot{position:absolute;top:2px;right:2px;width:8px;height:8px;border-radius:50%;background:var(--tdaily-accent2)}',
      '.tdaily-close{width:36px;height:36px;border-radius:50%;border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-ink);font-size:17px;cursor:pointer;line-height:1}',
      '.tdaily-body{padding:10px 18px 30px}',
      '.tdaily-range{display:flex;gap:2px;margin:10px 20px 0;padding:3px;background:var(--tdaily-seg-bg);border-radius:12px;height:36px}',
      '.tdaily-range button{flex:1;padding:0;border-radius:9px;border:none;background:transparent;color:var(--tdaily-sub);font-size:14px;cursor:pointer;font-family:inherit}',
      '.tdaily-range button.on{color:var(--tdaily-ink);font-weight:600}',
      '.tdaily-nav{display:flex;gap:2px;padding:6px 14px 0;border-bottom:1px solid var(--tdaily-line)}',
      '.tdaily-nav button{flex:1;min-width:0;padding:12px 0 11px;background:none;border:none;border-bottom:2px solid transparent;color:var(--tdaily-sub);font-size:14.5px;letter-spacing:.06em;white-space:nowrap;cursor:pointer;font-family:inherit}',
      '.tdaily-nav button.on{color:var(--tdaily-ink);border-bottom-color:var(--tdaily-accent);font-weight:600}',
      '.tdaily-date{color:var(--tdaily-sub);font-size:13px;margin-top:14px}',
      '.tdaily-h1{font-family:var(--tdaily-font-title);font-size:24px;font-weight:700;margin:2px 0 0;line-height:1.3;letter-spacing:.01em}',
      '.tdaily-rule{width:44px;height:3px;background:var(--tdaily-gold);border-radius:2px;margin:12px 0}',
      '.tdaily-big{font-family:var(--tdaily-font-title);font-size:44px;font-weight:700;line-height:1.12}',
      '.tdaily-big small{font-size:20px;font-weight:600;margin:0 4px}',
      '.tdaily-sub{color:var(--tdaily-sub);font-size:13.5px;line-height:1.65}',
      '.tdaily-stack{display:flex;align-items:center;margin:16px 0 4px}',
      '.tdaily-ava{width:44px;height:44px;border-radius:50%;object-fit:cover;border:2px solid var(--tdaily-bg);margin-left:-10px;background:var(--tdaily-chip);flex:none}',
      '.tdaily-ava:first-child{margin-left:0}',
      '.tdaily-ava-fb{display:none;width:44px;height:44px;border-radius:50%;border:2px solid var(--tdaily-bg);margin-left:-10px;background:var(--tdaily-accent);color:#fff;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-size:19px;flex:none}',
      '.tdaily-stack .tdaily-sub{margin-left:12px;font-size:14px;color:var(--tdaily-ink)}',
      '.tdaily-rows{margin-top:14px}',
      '.tdaily-row{display:flex;justify-content:space-between;align-items:baseline;padding:11px 0;border-bottom:1px solid var(--tdaily-line)}',
      '.tdaily-row:last-child{border-bottom:none}',
      '.tdaily-row .lab{color:var(--tdaily-sub);font-size:14px}',
      '.tdaily-row .val{font-size:20px;font-weight:650}',
      '.tdaily-card{background:var(--tdaily-surface);border:1px var(--tdaily-border-style) var(--tdaily-line);border-radius:var(--tdaily-radius);padding:16px;margin-top:12px;box-shadow:var(--tdaily-shadow)}',
      '.tdaily-card-lab{font-size:12px;color:var(--tdaily-accent);font-weight:600}',
      '.tdaily-topcard{display:flex;gap:14px;align-items:center}',
      '.tdaily-topimg{width:64px;height:80px;border-radius:14px;object-fit:cover;background:var(--tdaily-chip);flex:none}',
      '.tdaily-topfb{display:none;width:64px;height:80px;border-radius:14px;background:var(--tdaily-accent);color:#fff;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-size:30px;flex:none}',
      '.tdaily-topname{font-size:20px;font-weight:700;margin:2px 0}',
      '.tdaily-quote{font-family:var(--tdaily-font-title);font-size:17px;color:var(--tdaily-quote);margin-top:18px}',
      '.tdaily-chips{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap}',
      '.tdaily-chip{display:inline-flex;align-items:center;gap:7px;background:var(--tdaily-surface);border:1px var(--tdaily-border-style) var(--tdaily-line);border-radius:999px;padding:6px 14px;font-size:13px}',
      '.tdaily-chip i{width:8px;height:8px;border-radius:50%;display:inline-block}',
      '.tdaily-line-card{background:var(--tdaily-surface);border:1px var(--tdaily-border-style) var(--tdaily-line);border-radius:var(--tdaily-radius);padding:16px;margin-top:12px;box-shadow:var(--tdaily-shadow)}',
      '.tdaily-line-top{display:flex;align-items:center;gap:10px}',
      '.tdaily-line-ava{width:42px;height:42px;border-radius:14px;object-fit:cover;background:var(--tdaily-chip);flex:none}',
      '.tdaily-line-fb{display:none;width:42px;height:42px;border-radius:14px;background:var(--tdaily-accent);color:#fff;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-size:17px;flex:none}',
      '.tdaily-line-name{font-size:16px;font-weight:650}',
      '.tdaily-line-sub{color:var(--tdaily-sub);font-size:12px;margin-left:2px}',
      '.tdaily-pill{margin-left:auto;color:#fff;font-size:12px;border-radius:999px;padding:3px 11px;flex:none}',
      '.tdaily-thread{position:relative;height:4px;border-radius:2px;background:var(--tdaily-track);margin:16px 4px 8px 52px}',
      '.tdaily-thread-fill{position:absolute;left:0;top:0;height:4px;border-radius:2px}',
      '.tdaily-node{position:absolute;top:50%;width:9px;height:9px;border-radius:50%;transform:translate(-50%,-50%);border:2px solid var(--tdaily-surface)}',
      '.tdaily-line-meta{display:flex;justify-content:space-between;margin-left:52px;color:var(--tdaily-sub);font-size:12px}',
      '.tdaily-bars{display:flex;align-items:flex-end;gap:2px;height:150px;margin-top:18px}',
      '.tdaily-bar{flex:1;border-radius:4px 4px 0 0;background:var(--tdaily-bar);min-height:4px}',
      '.tdaily-bar.peak{background:var(--tdaily-accent2)}',
      '.tdaily-bar.mid{background:var(--tdaily-accent)}',
      '.tdaily-axis{display:flex;justify-content:space-between;color:var(--tdaily-sub);font-size:11px;margin-top:6px;border-top:1px solid var(--tdaily-line);padding-top:6px}',
      '.tdaily-peak{background:var(--tdaily-peak-bg);border:1px var(--tdaily-border-style) var(--tdaily-line);border-radius:var(--tdaily-radius);padding:14px 16px;margin-top:16px}',
      '.tdaily-peak .tdaily-card-lab{color:var(--tdaily-accent2)}',
      '.tdaily-peak-val{font-family:var(--tdaily-font-title);font-size:21px;font-weight:700;margin-top:2px}',
      '.tdaily-seg{position:relative;margin-top:14px;padding-left:22px}',
      '.tdaily-seg:before{content:"";position:absolute;left:6px;top:8px;bottom:8px;width:2px;background:var(--tdaily-line)}',
      '.tdaily-seg-item{position:relative;padding:7px 0}',
      '.tdaily-seg-item i{position:absolute;left:-21px;top:13px;width:12px;height:12px;border-radius:50%;border:2px solid var(--tdaily-bg)}',
      '.tdaily-seg-time{font-weight:600;font-size:14px}',
      '.tdaily-seg-name{font-weight:650;margin-left:10px}',
      '.tdaily-seg-note{color:var(--tdaily-sub);font-size:12px}',
      '.tdaily-badge{margin-top:18px;background:var(--tdaily-ink);color:var(--tdaily-bg);text-align:center;border-radius:999px;padding:11px;font-size:14px;font-weight:600}',
      '.tdaily-rank{display:flex;align-items:center;gap:10px;margin-top:16px}',
      '.tdaily-rank-no{font-family:var(--tdaily-font-title);font-size:18px;width:18px;color:var(--tdaily-sub)}',
      '.tdaily-rank-no.first{color:var(--tdaily-gold);font-weight:700}',
      '.tdaily-rank-main{flex:1;min-width:0}',
      '.tdaily-rank-top{display:flex;justify-content:space-between;align-items:baseline;gap:10px}',
      '.tdaily-rank-name{font-size:16px;font-weight:650;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.tdaily-rank-note{color:var(--tdaily-sub);font-size:12px;flex:none;white-space:nowrap;text-align:right}',
      '.tdaily-rank-track{height:8px;border-radius:4px;background:var(--tdaily-track);margin-top:6px;overflow:hidden}',
      '.tdaily-rank-fill{height:8px;border-radius:4px;background:var(--tdaily-accent)}',
      '.tdaily-rank-fill.first{background:var(--tdaily-accent2)}',
      '.tdaily-kw{margin-top:12px;line-height:1.9}',
      '.tdaily-kw span{font-weight:650;margin-right:18px;white-space:nowrap}',
      '.tdaily-genre{display:flex;gap:4px;margin-top:12px}',
      '.tdaily-genre div{height:22px;border-radius:7px}',
      '.tdaily-genre-lab{display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:7px;color:var(--tdaily-sub);font-size:12px}',
      '.tdaily-titlecard{margin-top:12px;border-radius:var(--tdaily-radius);padding:18px;background:linear-gradient(100deg,var(--tdaily-accent2),var(--tdaily-accent));color:#fff}',
      '.tdaily-titlecard .tdaily-card-lab{color:rgba(255,255,255,.85)}',
      '.tdaily-titlecard-name{font-family:var(--tdaily-font-title);font-size:24px;font-weight:700;margin:3px 0 6px}',
      '.tdaily-titlecard-sub{font-size:13px;color:rgba(255,255,255,.9)}',
      '.tdaily-progress{margin-top:14px;background:var(--tdaily-surface);border:1px var(--tdaily-border-style) var(--tdaily-line);border-radius:var(--tdaily-radius);padding:14px 16px}',
      '.tdaily-progress-track{height:4px;border-radius:99px;background:var(--tdaily-track);margin:10px 0;overflow:hidden}',
      '.tdaily-progress-fill{height:100%;background:linear-gradient(90deg,var(--tdaily-accent2),var(--tdaily-accent));border-radius:99px}',
      '.tdaily-theme-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px}',
      '.tdaily-theme{border:1px solid var(--tdaily-line);background:var(--tdaily-surface);border-radius:18px;padding:12px;cursor:pointer;text-align:left;color:var(--tdaily-ink);font-family:inherit}',
      '.tdaily-theme.on{border:2px solid var(--tdaily-accent);padding:11px}',
      '.tdaily-theme-preview{height:52px;border-radius:12px;margin-bottom:10px;position:relative;overflow:hidden;border:1px solid rgba(0,0,0,.05)}',
      '.tdaily-theme-preview i{position:absolute;left:10px;height:5px;border-radius:3px;display:block}',
      '.tdaily-sw{display:flex;gap:5px;margin-bottom:8px}',
      '.tdaily-sw i{width:16px;height:16px;border-radius:50%;display:inline-block;border:1px solid rgba(0,0,0,.08)}',
      '.tdaily-theme-name{font-weight:650;font-size:15px}',
      '.tdaily-theme-desc{color:var(--tdaily-sub);font-size:12.5px;margin-top:2px;line-height:1.5}',
      '.tdaily-set-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 0;border-bottom:1px solid var(--tdaily-line);width:100%;box-sizing:border-box}',
      '.tdaily-set-row:last-child{border-bottom:none}',
      '.tdaily-set-lab{font-size:16px;font-weight:600}',
      '.tdaily-set-desc{color:var(--tdaily-sub);font-size:13px;margin-top:4px;line-height:1.6}',
      '.tdaily-seg-ctl{display:flex;background:var(--tdaily-seg-bg);border:1px solid var(--tdaily-line);border-radius:999px;padding:3px;gap:2px;flex:none}',
      '.tdaily-seg-ctl button{border:none;background:transparent;color:var(--tdaily-sub);padding:7px 14px;font-size:13.5px;cursor:pointer;border-radius:999px;font-family:inherit;transition:background .2s,color .2s}',
      '.tdaily-seg-ctl button.on{background:var(--tdaily-seg-on);color:var(--tdaily-ink);font-weight:650;box-shadow:0 1px 5px rgba(60,45,35,.12)}',
      '.tdaily-log{background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:14px;padding:12px;font-size:12px;white-space:pre-wrap;word-break:break-all;max-height:160px;overflow-y:auto;color:var(--tdaily-sub)}',
      '.tdaily-empty{text-align:center;padding:20px 12px 8px;color:var(--tdaily-sub)}',
      '.tdaily-empty-art{display:block;margin:0 auto 10px}',
      '.tdaily-empty .tdaily-btn{margin:6px 4px 0}',
      '.tdaily-empty .tdaily-h1{color:var(--tdaily-ink);font-size:20px}',
      '#tdaily-toast{display:none;margin:10px 20px 0;background:var(--tdaily-ink);color:var(--tdaily-bg);border-radius:14px;padding:11px 14px;font-size:13px}',

      '.tdaily-range{position:relative}',
      '.tdaily-range-ind{position:absolute;top:3px;left:3px;height:30px;border-radius:9px;background:var(--tdaily-seg-on);box-shadow:0 1px 5px rgba(60,45,35,.14);transition:transform .32s cubic-bezier(.34,1.3,.64,1);pointer-events:none}',
      '.tdaily-range button{position:relative;z-index:1}',
      '.tdaily-range button.on{background:transparent;border-color:transparent}',
      '.tdaily-nav{position:relative}',
      '.tdaily-nav-ind{position:absolute;bottom:-1px;left:14px;height:2px;background:var(--tdaily-accent);transition:transform .32s cubic-bezier(.34,1.3,.64,1);pointer-events:none}',
      '.tdaily-nav button{border-bottom:none}',
      '.tdaily-nav button.on{border-bottom:none}',
      '@keyframes tdFadeRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:translateY(0)}}',
      '@keyframes tdBarGrow{from{transform:scaleY(0)}to{transform:scaleY(1)}}',
      '@keyframes tdPeakPop{0%{transform:scaleY(1)}45%{transform:scaleY(1.07)}100%{transform:scaleY(1)}}',
      '@keyframes tdThreadGrow{from{transform:scaleX(0)}to{transform:scaleX(1)}}',
      '@keyframes tdNodePop{0%{transform:translate(-50%,-50%) scale(.6);opacity:0}60%{transform:translate(-50%,-50%) scale(1.25);opacity:1}100%{transform:translate(-50%,-50%) scale(1);opacity:1}}',
      '@keyframes tdRankGrow{from{transform:scaleX(0)}to{transform:scaleX(1)}}',
      '@keyframes tdKwIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}',
      '@keyframes tdShake{0%,100%{transform:translateX(0)}25%{transform:translateX(-3px)}55%{transform:translateX(3px)}80%{transform:translateX(-2px)}}',
      '@keyframes tdSpin{to{transform:rotate(360deg)}}',
      '@keyframes tdCheck{to{stroke-dashoffset:0}}',
      '.tdaily-motion .tdaily-page-anim{animation:tdFadeRise .34s cubic-bezier(.22,1,.36,1) both}',
      '.tdaily-motion .tdaily-bar{transform-origin:bottom;animation:tdBarGrow .4s cubic-bezier(.22,1,.36,1) both}',
      '.tdaily-motion .tdaily-bar.peak{animation:tdBarGrow .4s cubic-bezier(.22,1,.36,1) both,tdPeakPop .3s ease-out .42s both}',
      '.tdaily-motion .tdaily-thread-fill{transform-origin:left;animation:tdThreadGrow .4s cubic-bezier(.22,1,.36,1) both}',
      '.tdaily-motion .tdaily-node{animation:tdNodePop .34s cubic-bezier(.34,1.4,.64,1) both}',
      '.tdaily-motion .tdaily-rank-fill{transform-origin:left;animation:tdRankGrow .4s cubic-bezier(.22,1,.36,1) both}',
      '.tdaily-motion .tdaily-kw span{display:inline-block;animation:tdKwIn .36s ease-out both}',
      '.tdaily-motion .tdaily-titlecard{animation:tdFadeRise .38s cubic-bezier(.22,1,.36,1) .08s both}',
      '.tdaily-btn:active,.tdaily-theme:active{transform:scale(.98)}',
      '.tdaily-btn,.tdaily-theme,.tdaily-line-card{transition:transform .16s ease-out}',
      '.tdaily-shake{animation:tdShake .36s ease-in-out}',
      '.tdaily-spinner{display:inline-block;width:13px;height:13px;border:2px solid var(--tdaily-line);border-top-color:var(--tdaily-accent);border-radius:50%;vertical-align:-2px;margin-right:6px;animation:tdSpin .7s linear infinite}',
      '.tdaily-check-svg{vertical-align:-3px;margin-right:4px}',
      '.tdaily-check-svg path{stroke-dasharray:20;stroke-dashoffset:20;animation:tdCheck .45s ease-out forwards}',
      '.tdaily-switch{width:47px;height:28px;border-radius:999px;border:1px solid var(--tdaily-line);background:var(--tdaily-track);position:relative;cursor:pointer;flex:none;padding:0}',
      '.tdaily-switch i{position:absolute;top:2px;left:2px;width:22px;height:22px;border-radius:50%;background:var(--tdaily-surface);box-shadow:0 1px 4px rgba(60,45,35,.25);transition:transform .34s cubic-bezier(.34,1.56,.64,1)}',
      '.tdaily-switch.on{background:var(--tdaily-accent);border-color:var(--tdaily-accent)}',
      '.tdaily-switch.on i{transform:translateX(19px)}',
      '.tdaily-ring-wrap{display:flex;align-items:center;gap:16px}',
      '.tdaily-ring{transform:rotate(-90deg);flex:none}',
      '.tdaily-ring circle{fill:none;stroke-width:6}',
      '.tdaily-ring-bg{stroke:var(--tdaily-track)}',
      '.tdaily-ring-fg{stroke:var(--tdaily-accent);stroke-linecap:round;transition:stroke-dashoffset .35s ease-out}',
      '#tdaily-modal[data-tdaily-theme="mist"] .tdaily-card,#tdaily-modal[data-tdaily-theme="mist"] .tdaily-line-card,#tdaily-modal[data-tdaily-theme="mist"] .tdaily-peak{box-shadow:inset 0 1px 0 rgba(255,255,255,.8),var(--tdaily-shadow)}',
      '#tdaily-modal[data-tdaily-theme="sakura"] .tdaily-pill{border:1.5px solid rgba(255,255,255,.85)}',
      '#tdaily-modal[data-tdaily-theme="sakura"] .tdaily-chip{transform:rotate(-.6deg)}',
      '#tdaily-modal[data-tdaily-theme="celadon"] .tdaily-line-card{border-left:3px solid var(--tdaily-accent)}',
      '#tdaily-modal[data-tdaily-theme="celadon"] .tdaily-rule{position:relative}',
      '#tdaily-modal[data-tdaily-theme="celadon"] .tdaily-rule:after{content:"";position:absolute;right:-16px;top:-4px;width:11px;height:11px;border-radius:2px;background:var(--tdaily-accent2)}',
      '.tdaily-coast{display:none}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-coast{display:block;position:relative;height:112px;border-radius:18px;margin:14px 0 6px;overflow:hidden;background:linear-gradient(102deg,#0a2947 0%,#124a78 52%,#2e7bab 100%)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-coast svg{position:absolute;left:0;right:0;bottom:-1px;width:100%;height:34px;display:block}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-coast-lab{position:absolute;left:18px;top:16px;color:rgba(235,245,252,.92);font-family:var(--tdaily-font-title);font-size:15px;letter-spacing:.35em}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-bar{background:linear-gradient(180deg,#7fb2d9,#14507f)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-bar.mid{background:linear-gradient(180deg,#a8cde8,#2e7bab)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-bar.peak{background:linear-gradient(180deg,#eaf6ff,#7fb2d9);box-shadow:0 0 10px rgba(127,178,217,.65)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-thread{height:2px}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-thread-fill{height:2px}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-node{width:7px;height:7px;box-shadow:0 0 6px rgba(127,178,217,.9)}',
      '.tdaily-kw-rows{margin-top:10px}',
      '.tdaily-kw-row{display:flex;align-items:center;gap:12px;padding:9px 0;border-bottom:1px solid var(--tdaily-line);font-size:14px}',
      '.tdaily-kw-row:last-child{border-bottom:none}',
      '.tdaily-kw-row .w{flex:none;min-width:64px}',
      '.tdaily-kw-row .ln{flex:1;height:1px;background:var(--tdaily-line);position:relative}',
      '.tdaily-kw-row .ln i{position:absolute;left:0;top:0;height:1px;background:var(--tdaily-accent2);display:block}',
      '.tdaily-kw-row .pc{flex:none;color:var(--tdaily-sub);font-size:13px}',
      '.tdaily-years{display:flex;gap:6px;margin:8px 20px 0;flex-wrap:wrap}',
      '.tdaily-years button{border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-sub);border-radius:999px;padding:5px 13px;font-size:13px;cursor:pointer;font-family:inherit}',
      '.tdaily-years button.on{background:var(--tdaily-accent);color:#fff;border-color:var(--tdaily-accent);font-weight:650}',
      '.tdaily-sleep-list{margin-top:8px}',
      '.tdaily-sleep-row{display:flex;align-items:baseline;gap:12px;padding:8px 0;border-bottom:1px solid var(--tdaily-line);font-size:14px}',
      '.tdaily-sleep-row:last-child{border-bottom:none}',
      '.tdaily-sleep-time{font-family:var(--tdaily-font-title);font-size:18px;font-weight:700;flex:none}',
      '.tdaily-sleep-char{margin-left:auto;color:var(--tdaily-sub);font-size:13px;text-align:right}',
      '.tdaily-model-list{margin-top:10px}',
      '.tdaily-model-row{display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--tdaily-line);font-size:14px}',
      '.tdaily-model-row:last-child{border-bottom:none}',
      '.tdaily-model-name{flex:none;min-width:104px;font-weight:600}',
      '.tdaily-model-track{flex:1;height:8px;border-radius:4px;background:var(--tdaily-track);overflow:hidden}',
      '.tdaily-model-track i{display:block;height:8px;border-radius:4px;background:var(--tdaily-accent)}',
      '.tdaily-model-pc{flex:none;color:var(--tdaily-sub);font-size:13px}',
      '.tdaily-model-details{margin:2px 0 8px 116px;font-size:13px}',
      '.tdaily-model-details summary{cursor:pointer;color:var(--tdaily-accent);font-size:12.5px}',
      '.tdaily-model-sub{display:flex;justify-content:space-between;gap:12px;padding:6px 0;border-bottom:1px dashed var(--tdaily-line);color:var(--tdaily-ink)}',
      '.tdaily-kw-ctx{font-size:11px;color:var(--tdaily-sub);font-weight:400;margin-left:3px}',
      '.tdaily-pk-input{flex:1;min-width:0;border:1px solid var(--tdaily-line);border-radius:12px;background:var(--tdaily-surface);color:var(--tdaily-ink);padding:9px 12px;font-size:14px;font-family:inherit}',
      '.tdaily-pk-area{width:100%;border:1px solid var(--tdaily-line);border-radius:12px;background:var(--tdaily-surface);color:var(--tdaily-ink);padding:10px 12px;font-size:12px;font-family:inherit;margin-top:10px;word-break:break-all;resize:vertical}',
      '.tdaily-pk-mini-row{display:grid;grid-template-columns:26px minmax(0,1fr) auto;grid-template-areas:"rank name today" ". meta meta";align-items:center;column-gap:10px;row-gap:2px;padding:10px 2px;border-bottom:1px solid var(--tdaily-line)}',
      '.tdaily-pk-mini-row:last-child{border-bottom:none}',
      '.tdaily-pk-mini-name{grid-area:name;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}',
      '.tdaily-pk-mini-today{grid-area:today;white-space:nowrap;font-family:var(--tdaily-font-title);font-weight:700}',
      '.tdaily-pk-mini-meta{grid-area:meta;color:var(--tdaily-sub);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.tdaily-pk-details{margin-top:10px}',
      '.tdaily-pk-details summary{cursor:pointer;color:var(--tdaily-accent);font-size:13px;font-weight:600}',
      '.tdaily-scan-mini{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin:0 0 8px;color:var(--tdaily-sub);font-size:12px;text-align:right}',
      '.tdaily-scan-mini button{border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-accent);border-radius:999px;padding:2px 10px;font-size:12px;cursor:pointer;font-family:inherit}',
      '.tdaily-scan-error{margin:0 0 12px;border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);background:var(--tdaily-surface);padding:14px 16px;color:var(--tdaily-ink);font-size:14px;line-height:1.6}',
      '.tdaily-board-wrap{margin-top:10px;border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);background:var(--tdaily-surface);padding:4px 12px 8px}',
      '.tdaily-board-seg{display:inline-flex;background:var(--tdaily-seg-bg);border-radius:999px;padding:3px;gap:2px}',
      '.tdaily-board-seg button{border:none;background:transparent;color:var(--tdaily-sub);border-radius:999px;padding:6px 16px;font-size:13px;cursor:pointer;font-family:inherit;transition:transform .3s cubic-bezier(.34,1.8,.64,1),background-color .2s ease,color .2s ease}',
      '.tdaily-board-seg button.on{background:var(--tdaily-seg-on);color:var(--tdaily-ink);font-weight:700;box-shadow:var(--tdaily-shadow)}',
      '.tdaily-board-refresh{margin-left:auto;display:inline-flex;align-items:center;gap:6px}',
      '.tdaily-refresh-ico{display:inline-block;width:14px;height:14px}',
      '.tdaily-refresh-ico.spin{animation:tdSpin .8s linear infinite}',
      '@keyframes tdSpin{to{transform:rotate(360deg)}}',
      '.tdaily-board-row{display:grid;grid-template-columns:30px 40px minmax(0,1fr) auto;grid-template-areas:"rank ava main dur" ". ava gap gap";align-items:center;column-gap:9px;row-gap:2px;padding:11px 6px;border-bottom:1px solid var(--tdaily-line)}',
      '.tdaily-board-row:last-child{border-bottom:none}',
      '.tdaily-board-me{border:1.5px solid var(--tdaily-accent);border-radius:14px;background:var(--tdaily-peak-bg);margin:6px 0;padding-left:10px;padding-right:10px}',
      '.tdaily-medal{grid-area:rank;flex:none;width:34px;height:34px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-size:19px;font-weight:700;background:transparent}',
      '.tdaily-medal-gold{border:2px solid #c9a227;color:#a8841a;box-shadow:inset 0 0 0 3px var(--tdaily-surface),inset 0 0 0 4px rgba(201,162,39,.45)}',
      '.tdaily-medal-silver{border:2px solid #9aa5ad;color:#75828c;box-shadow:inset 0 0 0 3px var(--tdaily-surface),inset 0 0 0 4px rgba(154,165,173,.45)}',
      '.tdaily-medal-bronze{border:2px solid #b0764a;color:#96603a;box-shadow:inset 0 0 0 3px var(--tdaily-surface),inset 0 0 0 4px rgba(176,118,74,.45)}',
      '.tdaily-rank-num{grid-area:rank;flex:none;width:30px;text-align:center;font-family:var(--tdaily-font-title);font-size:16px;color:var(--tdaily-sub);font-variant-numeric:tabular-nums}',
      '.tdaily-board-main{grid-area:main;min-width:0;overflow:hidden}',
      '.tdaily-board-name{display:flex;align-items:center;gap:4px;font-size:15px;font-weight:600;color:var(--tdaily-ink);line-height:1.35;white-space:nowrap;min-width:0}',
      '.tdaily-board-name-txt{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.tdaily-board-name-long{font-size:13.5px}',
      '.tdaily-board-name-xlong{font-size:12.5px}',
      '.tdaily-board-meta{margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
      '.tdaily-tier-dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;vertical-align:1px}',
      '.tdaily-me-badge{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:999px;background:var(--tdaily-accent);color:#fff;font-size:11px;font-weight:700;vertical-align:2px}',
      '.tdaily-tier-pill{display:inline-flex;align-items:center;flex:none;white-space:nowrap;padding:1px 8px;border-radius:999px;background:var(--tdaily-chip);color:var(--tdaily-quote);font-size:11px}',
      '.tdaily-board-top{font-size:12px;color:var(--tdaily-sub);margin-top:2px;overflow-wrap:anywhere}',
      '.tdaily-board-dur{grid-area:dur;white-space:nowrap;text-align:right;font-family:var(--tdaily-font-title);font-size:15.5px;font-weight:700;color:var(--tdaily-ink);font-variant-numeric:tabular-nums}',
      '.tdaily-board-dur small{display:block;white-space:nowrap;font-size:11px;font-weight:400;color:var(--tdaily-sub);font-family:inherit}',
      '.tdaily-board-empty{text-align:center;padding:22px 10px 16px;color:var(--tdaily-sub);font-size:14px}',
      '.tdaily-crown{width:16px;height:16px;flex:none;color:var(--tdaily-gold);vertical-align:-3px;margin-right:4px}',
      '.tdaily-streak-pill{display:inline-flex;flex:none;white-space:nowrap;background:var(--tdaily-peak-bg);color:var(--tdaily-accent2);border:1px solid var(--tdaily-line);border-radius:999px;padding:1px 8px;font-size:11px;font-weight:700}',
      '.tdaily-board-gaps{grid-area:gap;display:block;min-width:0}',
      '.tdaily-board-gap{display:block;font-size:12px;color:var(--tdaily-accent);font-weight:600;line-height:1.55;white-space:normal;margin-top:2px}',
      '.tdaily-board-rule{font-size:11.5px;color:var(--tdaily-sub);line-height:1.55;padding:9px 2px 2px;border-top:1px solid var(--tdaily-line);margin-top:2px}',
      '.tdaily-dur-nowrap{white-space:nowrap}',
      '.tdaily-board-dur-long{font-size:13.5px}',
      '.tdaily-board-entry{display:flex;align-items:center;gap:12px}',
      '.tdaily-board-entry-main{flex:1;min-width:0}',
      '.tdaily-board-entry-rank{font-family:var(--tdaily-font-title);font-size:19px;font-weight:700;line-height:1.35;overflow-wrap:anywhere}',
      '.tdaily-concept{font-size:12.5px;color:var(--tdaily-sub);margin-top:6px;line-height:1.6}',
      '.tdaily-titlecard .tdaily-concept{color:rgba(255,255,255,.88)}',
      '@keyframes tdScanSlide{0%{transform:translateX(-110%)}100%{transform:translateX(320%)}}',
      '.tdaily-scan-indeterminate{overflow:hidden;position:relative}',
      '.tdaily-scan-indeterminate .tdaily-progress-fill{width:32%!important;animation:tdScanSlide 1.1s ease-in-out infinite}',
      '@media (prefers-reduced-motion:reduce){.tdaily-scan-indeterminate .tdaily-progress-fill{animation:none}}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-board-wrap{border-top:2px solid #2e7bab}',
      '.tdaily-line-card,.tdaily-rank,.tdaily-board-row,.tdaily-sleep-row,.tdaily-model-row{contain:layout style}',
      '.tdaily-mem-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:12px 0}',
      '.tdaily-mem-card{background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);padding:14px;text-align:center}',
      '.tdaily-mem-ava{width:64px;height:64px;border-radius:50%;object-fit:cover;object-position:50% 18%}',
      '.tdaily-mem-fb{display:none;width:64px;height:64px;border-radius:50%;background:var(--tdaily-chip);align-items:center;justify-content:center;font-size:24px;font-weight:700;margin:0 auto}',
      '.tdaily-mem-name{font-weight:700;margin-top:8px;overflow-wrap:anywhere}',
      '.tdaily-heatmap{display:grid;grid-template-columns:repeat(53,1fr);gap:2px;margin-top:12px}',
      '.tdaily-heat{aspect-ratio:1;border:none;border-radius:2px;padding:0;cursor:pointer;background:var(--tdaily-track)}',
      '.tdaily-heat-1{background:var(--tdaily-bar)}.tdaily-heat-2{background:var(--tdaily-accent);opacity:.55}',
      '.tdaily-heat-3{background:var(--tdaily-accent);opacity:.8}.tdaily-heat-4{background:var(--tdaily-accent)}',
      '.tdaily-heat.on{outline:2px solid var(--tdaily-accent2);outline-offset:1px}',
      '.tdaily-board-row{min-height:56px}',
      '.tdaily-bar{background:linear-gradient(180deg,var(--tdaily-accent3),var(--tdaily-accent))}',
      '.tdaily-bar.mid{background:linear-gradient(180deg,var(--tdaily-accent2),var(--tdaily-accent))}',
      '.tdaily-bar.peak{background:linear-gradient(180deg,var(--tdaily-gold),var(--tdaily-accent2))}',
      '.tdaily-card,.tdaily-line-card,.tdaily-peak{box-shadow:0 1px 6px rgba(60,45,35,.05)}',
      '.tdaily-card{border-top:1px solid var(--tdaily-line)}',
      '#tdaily-pk-board-card{border-top-color:var(--tdaily-accent2)}',
      '#tdaily-tier-card{border-top-color:var(--tdaily-gold)}',
      '.tdaily-tier-ladder{margin-top:6px}',
      '.tdaily-tier-row{display:flex;align-items:center;gap:9px;padding:7px 10px;border-radius:11px;font-size:13.5px;color:var(--tdaily-sub)}',
      '.tdaily-tier-row.on{background:var(--tdaily-peak-bg);color:var(--tdaily-ink);font-weight:700;outline:1.5px solid var(--tdaily-gold)}',
      '.tdaily-tier-row.done{color:var(--tdaily-ink)}',
      '.tdaily-tier-dot{display:inline-block;width:9px;height:9px;border-radius:50%;flex:none;vertical-align:0;margin-right:5px}',
      '.tdaily-tier-row-name{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.tdaily-tier-row-min{flex:none;color:var(--tdaily-sub);font-size:12.5px}',
      '.tdaily-tier-row-state{flex:none;font-size:12px;font-weight:700;color:var(--tdaily-accent)}',
      '.tdaily-tier-row.on .tdaily-tier-row-state{color:var(--tdaily-accent2)}',
      '.tdaily-heat-1{background:var(--tdaily-accent3);opacity:.45}.tdaily-heat-2{background:var(--tdaily-accent);opacity:.6}',
      '.tdaily-heat-3{background:var(--tdaily-accent2);opacity:.85}.tdaily-heat-4{background:var(--tdaily-gold)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"]{background:linear-gradient(165deg,#fff9fb 0%,#fdf2f6 52%,#fff8f1 100%)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-card,#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-line-card,#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-board-wrap{background:#ffffff;border:1px solid #efd6e0;box-shadow:0 3px 14px rgba(180,105,140,.08)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-head:after{content:"TAVERN DAILY";font-size:10px;letter-spacing:.34em;color:var(--tdaily-accent);margin-left:2px}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-title{font-family:var(--tdaily-font-title);letter-spacing:.06em}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-range{border-radius:999px;padding:4px;background:rgba(255,255,255,.92);border:1px solid var(--tdaily-line)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-range-ind{border-radius:999px;background:#f7dbe7}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-nav button{position:relative}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-nav button.on:after{content:"";position:absolute;left:50%;bottom:4px;width:6px;height:6px;border-radius:50%;background:var(--tdaily-accent);transform:translateX(-50%)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-orb{background:radial-gradient(circle at 32% 26%,rgba(255,255,255,.98),rgba(255,255,255,.3) 30%,transparent 48%),radial-gradient(circle at 72% 80%,#f0a35e,transparent 64%),linear-gradient(145deg,#f2a7c3,#d96f9b)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-cover{border:3px solid #f4c6d8;border-radius:28px;box-shadow:0 8px 26px rgba(217,111,155,.28)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-cover-shade{background:linear-gradient(180deg,rgba(253,238,244,.12) 30%,rgba(168,84,120,.62))}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-cover-lab{background:rgba(255,255,255,.82);color:#a85478;border-radius:999px;padding:3px 10px;text-shadow:none}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-streak-pill{background:#fdeef4;color:#b84f78;border-color:#f0c3d4}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-medal-gold{border-color:#e3ac72;color:#b87a2a;background:#fff6ea}',
      '.tdaily-how{margin-top:16px;border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);background:var(--tdaily-surface);padding:12px 16px}',
      '.tdaily-how summary{cursor:pointer;font-size:14px;font-weight:600;color:var(--tdaily-ink)}',
      '.tdaily-how-body{margin-top:8px;font-size:13px;line-height:1.7;color:var(--tdaily-sub)}',
      '.tdaily-how-body p{margin:6px 0}',
      '.tdaily-how-body b{color:var(--tdaily-ink)}',
      '#tdaily-error-bar{position:fixed;left:12px;right:12px;bottom:14px;z-index:2147483646;background:#4a3428;color:#fdf6ee;border-radius:16px;padding:13px 16px;font-size:14px;line-height:1.55;box-shadow:0 10px 30px rgba(0,0,0,.3);display:flex;gap:12px;align-items:center}',
      '#tdaily-error-bar button{flex:none;border:1px solid rgba(255,255,255,.5);background:transparent;color:#fff;border-radius:999px;padding:7px 16px;font-size:13.5px;cursor:pointer;font-family:inherit}',
      '.tdaily-tier-flex{display:flex;gap:16px;align-items:center;min-width:0}',
      '.tdaily-cover{position:relative;height:196px;border-radius:20px;overflow:hidden;margin-top:12px;background:linear-gradient(135deg,var(--tdaily-accent),var(--tdaily-accent2));box-shadow:var(--tdaily-shadow)}',
      '.tdaily-cover-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:50% 18%}',
      '.tdaily-cover-fb{display:none;position:absolute;inset:0;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-size:64px;color:rgba(255,255,255,.9)}',
      '.tdaily-cover-shade{position:absolute;inset:0;background:linear-gradient(180deg,transparent 42%,rgba(20,14,10,.68))}',
      '.tdaily-cover-lab{position:absolute;top:12px;left:14px;color:#fff;font-size:11px;letter-spacing:.28em;text-shadow:0 1px 6px rgba(0,0,0,.45)}',
      '.tdaily-cover-txt{position:absolute;left:16px;right:16px;bottom:13px;color:#fff}',
      '.tdaily-cover-name{font-family:var(--tdaily-font-title);font-size:26px;font-weight:700;line-height:1.25;text-shadow:0 1px 8px rgba(0,0,0,.4)}',
      '.tdaily-cover-sub{font-size:13px;opacity:.94;margin-top:2px}',
      '.tdaily-tier-avas{display:flex;align-items:center;margin-top:12px;min-width:0}',
      '.tdaily-tier-avas .tdaily-ava:first-child{margin-left:0}',
      '.tdaily-tier-avas-lab{margin-left:12px;white-space:nowrap;flex:none;font-size:13.5px;color:var(--tdaily-sub)}',
      '.tdaily-title-ava{width:34px;height:34px;border-radius:50%;object-fit:cover;object-position:50% 18%;border:2px solid rgba(255,255,255,.85);vertical-align:-10px;margin-right:8px}',
      '.tdaily-title-avfb{display:none;width:34px;height:34px;border-radius:50%;background:rgba(255,255,255,.35);color:#fff;align-items:center;justify-content:center;vertical-align:-10px;margin-right:8px;font-weight:700}',
      '.tdaily-orb-wrap{flex:none;text-align:center}',
      '.tdaily-orb{--tdaily-orb-a:var(--tdaily-accent);--tdaily-orb-b:var(--tdaily-accent2);width:94px;height:94px;border-radius:50%;position:relative;overflow:hidden;display:flex;align-items:center;justify-content:center;color:#fff;background:radial-gradient(circle at 32% 26%,rgba(255,255,255,.95),rgba(255,255,255,.28) 30%,transparent 48%),radial-gradient(circle at 72% 80%,var(--tdaily-orb-b),transparent 64%),linear-gradient(145deg,var(--tdaily-orb-a),var(--tdaily-orb-b));box-shadow:inset -10px -14px 24px rgba(0,0,0,.16),inset 8px 10px 18px rgba(255,255,255,.32),0 10px 22px rgba(60,45,35,.16)}',
      '.tdaily-orb:before{content:"";position:absolute;inset:-22%;background:radial-gradient(circle at 30% 70%,rgba(255,255,255,.5),transparent 42%),radial-gradient(circle at 74% 26%,rgba(255,255,255,.34),transparent 40%);border-radius:50%}',
      '.tdaily-orb-txt{position:relative;z-index:1;text-align:center;padding:0 10px;text-shadow:0 1px 6px rgba(0,0,0,.22)}',
      '.tdaily-orb-tier{font-family:var(--tdaily-font-title);font-size:16px;font-weight:700;line-height:1.35;letter-spacing:.02em}',
      '.tdaily-orb-sub{font-size:10.5px;opacity:.92;margin-top:2px;white-space:nowrap}',
      '.tdaily-orb-cap{font-size:12px;color:var(--tdaily-sub);margin-top:9px}',
      '@keyframes tdOrbBreath{0%,100%{transform:scale(1)}50%{transform:scale(1.045)}}',
      '@keyframes tdOrbSwirl{to{transform:rotate(360deg)}}',
      '.tdaily-motion .tdaily-orb{animation:tdOrbBreath 8s ease-in-out infinite}',
      '.tdaily-motion .tdaily-orb:before{animation:tdOrbSwirl 18s linear infinite}',
      '.tdaily-motion .tdaily-board-row{animation:tdFadeRise .36s cubic-bezier(.22,1,.36,1) both}',
      '.tdaily-motion .tdaily-rank{animation:tdFadeRise .34s cubic-bezier(.22,1,.36,1) both}',
      '.tdaily-motion .tdaily-line-card{animation:tdFadeRise .34s cubic-bezier(.22,1,.36,1) both}',
      '.tdaily-btn,.tdaily-theme,.tdaily-line-card,.tdaily-chip,.tdaily-close,.tdaily-seg-ctl button,.tdaily-board-seg button,.tdaily-years button,.tdaily-nav button,.tdaily-range button{transition:transform .3s cubic-bezier(.34,1.8,.64,1),background-color .2s ease,color .2s ease,border-color .2s ease}',
      '.tdaily-btn:active,.tdaily-theme:active,.tdaily-line-card:active,.tdaily-chip:active,.tdaily-close:active,.tdaily-seg-ctl button:active,.tdaily-board-seg button:active,.tdaily-years button:active,.tdaily-nav button:active,.tdaily-range button:active{transform:scale(.97)}',
      '.tdaily-switch{transition:background-color .25s ease,border-color .25s ease}',
      '.tdaily-switch:active i{transform:scale(1.16,.9)}',
      '.tdaily-switch.on:active i{transform:translateX(19px) scale(1.16,.9)}',
      '.tdaily-range-ind,.tdaily-nav-ind{transition:transform .38s cubic-bezier(.34,1.45,.64,1)}',
      '.tdaily-h1{letter-spacing:-.01em}',
      '.tdaily-big{letter-spacing:-.02em}',
      '.tdaily-title{letter-spacing:-.01em}',
      '.tdaily-btn{font-weight:550}',
      '.tdaily-theme-preview{border-radius:calc(var(--tdaily-radius) - 6px)}',
      '#tdaily-modal button:focus-visible,#tdaily-modal input:focus-visible,#tdaily-modal textarea:focus-visible{outline:2px solid var(--tdaily-accent);outline-offset:2px}',
      '@media (prefers-reduced-motion:reduce){#tdaily-modal *,#tdaily-modal *:before,#tdaily-modal *:after{animation:none!important;transition:none!important}}',

      /* v0.2.3 八主题招牌视觉：细边柔影、衬线标题、三色配套 */
      '.tdaily-card,.tdaily-line-card,.tdaily-board-wrap,.tdaily-mem-card,.tdaily-how{position:relative}',
      '.tdaily-card{padding:18px;margin-top:14px}',
      '.tdaily-card-lab{letter-spacing:.14em;font-size:12.5px}',
      '.tdaily-big{font-size:46px}',
      '.tdaily-btn-primary{background:linear-gradient(120deg,var(--tdaily-accent),var(--tdaily-accent2));color:#fff;border-color:transparent;box-shadow:0 4px 14px rgba(60,45,35,.16)}',
      '.tdaily-switch.on{background:linear-gradient(120deg,var(--tdaily-accent),var(--tdaily-accent2));border-color:transparent}',
      '.tdaily-medal-gold{background:radial-gradient(circle at 34% 28%,#fff8df,#f3d98b 58%,#d9ae4a);border-color:#c79a3f;color:#7d5a12}',
      '.tdaily-medal-silver{background:radial-gradient(circle at 34% 28%,#ffffff,#dfe6ec 58%,#aebbc6);border-color:#93a5b2;color:#526674}',
      '.tdaily-medal-bronze{background:radial-gradient(circle at 34% 28%,#fff0e2,#e8b98d 58%,#c07f4e);border-color:#b0764a;color:#75451f}',
      '.tdaily-orb{border:3px solid var(--tdaily-gold);outline:2px solid var(--tdaily-surface);box-shadow:0 0 0 5px var(--tdaily-chip),0 12px 24px rgba(60,45,35,.18)}',
      '.tdaily-titlecard{position:relative;overflow:hidden;box-shadow:var(--tdaily-shadow)}',
      '.tdaily-kw span:nth-child(3n+1){color:var(--tdaily-accent)}',
      '.tdaily-kw span:nth-child(3n+2){color:var(--tdaily-accent2)}',
      '.tdaily-kw span:nth-child(3n){color:var(--tdaily-accent3)}',
      '.tdaily-heat{border-radius:3px}',
      '.tdaily-cover{border:2px solid var(--tdaily-gold)}',
      /* 夜曲粉：粉金玻璃+蝴蝶结爱心+宝石段位 */
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-cover{border-color:#e7c98a;box-shadow:0 10px 28px rgba(201,93,141,.22)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-orb{border-color:#e7c98a;background:radial-gradient(circle at 34% 24%,#ffffff,#ffd9e8 34%,#f49ac0 68%,#d96f9b);color:#6d2c47}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-orb-txt{text-shadow:none}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-titlecard{background:linear-gradient(115deg,#e58bb1,#c95d8d 55%,#e39a63)}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-card{border-color:#efd6e0;border-top:2px solid #e7c98a}',
      /* 奶油日报：奶油纸面+薄荷蜜桃 */
      '#tdaily-modal[data-tdaily-theme="cream"]{background:linear-gradient(170deg,#fbf6ea,#f7f1e6 55%,#fdf0e4)}',
      '#tdaily-modal[data-tdaily-theme="cream"] .tdaily-card{border-top:2px solid var(--tdaily-accent);background:linear-gradient(180deg,#ffffff,#fffaf0)}',
      '#tdaily-modal[data-tdaily-theme="cream"] .tdaily-titlecard{background:linear-gradient(115deg,#3f8a6d,#7aa7c7 60%,#d97f63)}',
      /* 雾蓝玻璃：雾蓝+青柠珊瑚 */
      '#tdaily-modal[data-tdaily-theme="mist"]{background:linear-gradient(170deg,#eef6fb,#d7e7f3 55%,#e7f4ec)}',
      '#tdaily-modal[data-tdaily-theme="mist"] .tdaily-card{background:linear-gradient(180deg,#ffffff,#f2f8fc);border-color:#b9d2e4;border-top:2px solid var(--tdaily-accent3)}',
      '#tdaily-modal[data-tdaily-theme="mist"] .tdaily-titlecard{background:linear-gradient(115deg,#2f6da3,#58a88f 60%,#e58a6d)}',
      /* 樱粉手账：缝边贴纸 */
      '#tdaily-modal[data-tdaily-theme="sakura"]{background:linear-gradient(170deg,#fff5f8,#fbe7ee 55%,#fdf3e7)}',
      '#tdaily-modal[data-tdaily-theme="sakura"] .tdaily-card{border:1.5px dashed #d99ab2;border-top:1.5px dashed #d99ab2;box-shadow:0 4px 16px rgba(184,79,120,.12)}',
      '#tdaily-modal[data-tdaily-theme="sakura"] .tdaily-chip{border:1px dashed #d99ab2}',
      '#tdaily-modal[data-tdaily-theme="sakura"] .tdaily-titlecard{background:linear-gradient(115deg,#d97b9c,#b84f78 60%,#5da88c)}',
      /* 夜读墨色：深底金线星点 */
      /* 青瓷宣纸：朱砂印章竖线 */
      '#tdaily-modal[data-tdaily-theme="celadon"]{background:linear-gradient(170deg,#f4f6e8,#e9eedd 55%,#f7efdd)}',
      '#tdaily-modal[data-tdaily-theme="celadon"] .tdaily-card{border-left:3px solid var(--tdaily-accent);border-top:1px solid var(--tdaily-line)}',
      '#tdaily-modal[data-tdaily-theme="celadon"] .tdaily-card-lab:after{content:" 印";display:inline-block;margin-left:6px;padding:0 4px;border-radius:3px;background:var(--tdaily-accent2);color:#fff;font-size:10px;letter-spacing:0;vertical-align:2px}',
      '#tdaily-modal[data-tdaily-theme="celadon"] .tdaily-titlecard{background:linear-gradient(115deg,#4f8271,#7d9b76 55%,#bb4f3a)}',
      /* 蜜桃汽水：气泡大圆角 */
      '#tdaily-modal[data-tdaily-theme="peach"]{background:radial-gradient(circle at 14% 10%,rgba(255,255,255,.85) 0 18px,transparent 19px),radial-gradient(circle at 88% 18%,rgba(255,255,255,.7) 0 12px,transparent 13px),linear-gradient(170deg,#fff7ec,#fff0e2 55%,#ffe9ee)}',
      '#tdaily-modal[data-tdaily-theme="peach"] .tdaily-card{border-radius:28px;border-top:2px solid var(--tdaily-accent2)}',
      '#tdaily-modal[data-tdaily-theme="peach"] .tdaily-btn{border-radius:999px}',
      '#tdaily-modal[data-tdaily-theme="peach"] .tdaily-titlecard{background:linear-gradient(115deg,#e8784f,#d97b9c 55%,#3d9b7a)}',
      /* 蓝眼泪：海岸线星点 */
      '#tdaily-modal[data-tdaily-theme="bluetears"]{background:radial-gradient(circle at 20% 6%,rgba(127,178,217,.28),transparent 36%),linear-gradient(170deg,#f2f7f7,#e8efec 55%,#e3eef5)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-card{border-top:2px solid var(--tdaily-accent2)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-card-lab:before{content:"✦ ";color:var(--tdaily-accent2)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-titlecard{background:linear-gradient(115deg,#14507f,#2e7bab 55%,#e58a6d)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-orb{border-color:#a8cde8}',
      '.tdaily-progress-card{margin:14px 2px 4px;padding:11px 13px 12px;background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:16px;box-sizing:border-box}',
      '.tdaily-progress-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;font-size:13px;color:var(--tdaily-sub)}',
      '.tdaily-progress-row b{font-size:13.5px;color:var(--tdaily-ink)}',
      '.tdaily-progress-pct{font-weight:750;color:var(--tdaily-accent);white-space:nowrap}',
      '.tdaily-top-progress{height:4px;border-radius:99px;background:var(--tdaily-track);overflow:hidden;margin:9px 0 8px}',
      '.tdaily-top-progress-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,var(--tdaily-accent2),var(--tdaily-accent))}',
      '.tdaily-progress-note{font-size:12.5px;line-height:1.55;color:var(--tdaily-sub)}',
      '.tdaily-podium{display:flex;align-items:flex-end;gap:10px;margin-top:14px}',
      '.tdaily-podium-col{flex:1;min-width:0;overflow:hidden;box-sizing:border-box;text-align:center;background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);padding:12px 6px 14px;box-shadow:var(--tdaily-shadow)}',
      '.tdaily-podium-col.first{padding-top:18px;border-color:var(--tdaily-gold);background:linear-gradient(180deg,var(--tdaily-peak-bg),var(--tdaily-surface))}',
      '.tdaily-podium-medal{width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;margin:0 auto;font-family:var(--tdaily-font-title);font-size:17px;font-weight:700}',
      '.tdaily-podium-col.first .tdaily-podium-medal{width:44px;height:44px;font-size:20px}',
      '.tdaily-podium-ava{width:56px;height:56px;border-radius:50%;object-fit:cover;object-position:50% 18%;border:2px solid var(--tdaily-gold);display:block;margin:4px auto 0}',
      '.tdaily-podium-fb{display:none;width:56px;height:56px;border-radius:50%;background:var(--tdaily-chip);align-items:center;justify-content:center;font-size:22px;font-weight:700;margin:4px auto 0}',
      '.tdaily-podium-name{font-weight:700;font-size:15px;margin-top:7px;min-height:42px;line-height:1.4;overflow-wrap:anywhere}',
      '.tdaily-podium-dur{color:var(--tdaily-sub);font-size:11.5px;line-height:1.45;margin-top:3px;white-space:nowrap}',
      '.tdaily-podium-floors{color:var(--tdaily-sub);font-size:11.5px;line-height:1.4;white-space:nowrap}',
      '.tdaily-sleep-head{display:flex;align-items:center;justify-content:space-between;margin-top:22px}',
      '.tdaily-heat{border-radius:50%}',
      '.tdaily-set-group{margin-top:20px}',
      '.tdaily-set-group-title{font-size:13px;font-weight:700;letter-spacing:.16em;color:var(--tdaily-accent);margin:0 2px 8px}',
      '.tdaily-set-list{display:block;background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);padding:2px 16px;box-shadow:var(--tdaily-shadow)}',
      '.tdaily-set-main{flex:1;min-width:0}',
      '.tdaily-set-col{align-items:flex-start;flex-wrap:wrap}',
      '.tdaily-set-col .tdaily-set-main{flex:1 1 100%}',
      '.tdaily-theme-sw{display:flex;gap:4px;flex:none;align-items:center}',
      '.tdaily-theme-sw i{width:15px;height:15px;border-radius:50%;display:inline-block;border:1px solid rgba(0,0,0,.1)}',
      '.tdaily-set-input-row{display:flex;gap:8px;margin-top:9px}',
      '.tdaily-theme-row{display:flex;align-items:center;gap:14px;width:100%;text-align:left;background:none;border:none;border-bottom:1px solid var(--tdaily-line);padding:12px 2px;cursor:pointer;color:var(--tdaily-ink);font-family:inherit}',
      '.tdaily-theme-row:last-child{border-bottom:none}',
      '.tdaily-theme-row-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
      '.tdaily-theme-check{flex:none;color:var(--tdaily-accent);font-weight:700;font-size:13px}',
      '.tdaily-theme-row.on .tdaily-theme-name{color:var(--tdaily-accent)}',

      /* v0.2.9 五页签信息架构 + 榜单领奖台 */
      '.tdaily-masthead{margin-top:14px;text-align:left}',
      '.tdaily-masthead-kicker{font-size:11px;letter-spacing:.34em;color:var(--tdaily-accent);font-weight:700}',
      '.tdaily-masthead-title{font-family:var(--tdaily-font-title);font-size:27px;font-weight:700;line-height:1.25;margin-top:3px;letter-spacing:.01em}',
      '.tdaily-masthead-sub{color:var(--tdaily-sub);font-size:13px;margin-top:4px;line-height:1.6}',
      '.tdaily-masthead-rule{display:flex;align-items:center;gap:8px;margin:11px 0 2px}',
      '.tdaily-masthead-rule i{height:1px;background:var(--tdaily-line);flex:1}',
      '.tdaily-masthead-rule b{width:7px;height:7px;border-radius:50%;background:var(--tdaily-gold);flex:none}',
      '.tdaily-period-seg{display:flex;background:var(--tdaily-seg-bg);border:1px solid var(--tdaily-line);border-radius:999px;padding:3px;gap:2px;margin-top:12px}',
      '.tdaily-period-seg button{flex:1;min-width:0;border:none;background:transparent;color:var(--tdaily-sub);border-radius:999px;padding:7px 2px;font-size:13.5px;cursor:pointer;font-family:inherit;white-space:nowrap;transition:transform .3s cubic-bezier(.34,1.8,.64,1),background-color .2s ease,color .2s ease}',
      '.tdaily-period-seg button.on{background:var(--tdaily-seg-on);color:var(--tdaily-ink);font-weight:700;box-shadow:0 1px 6px rgba(60,45,35,.13)}',
      '.tdaily-period-seg button:active{transform:scale(.97)}',
      '.tdaily-sub-seg{display:flex;gap:6px;margin-top:10px}',
      '.tdaily-sub-seg button{flex:1;border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-sub);border-radius:999px;padding:7px 2px;font-size:13.5px;cursor:pointer;font-family:inherit;white-space:nowrap}',
      '.tdaily-sub-seg button.on{border-color:var(--tdaily-accent);color:var(--tdaily-accent);font-weight:700;background:var(--tdaily-chip)}',
      '.tdaily-year-chips{display:flex;gap:6px;flex-wrap:wrap;margin-top:9px}',
      '.tdaily-year-chips button{border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-sub);border-radius:999px;padding:5px 13px;font-size:13px;cursor:pointer;font-family:inherit}',
      '.tdaily-year-chips button.on{background:var(--tdaily-accent);border-color:var(--tdaily-accent);color:#fff;font-weight:650}',
      '.tdaily-section-title{font-family:var(--tdaily-font-title);font-size:19px;font-weight:700;margin:24px 0 4px;line-height:1.35}',
      '.tdaily-section-sub{color:var(--tdaily-sub);font-size:12.5px;line-height:1.6}',
      '.tdaily-review-big{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-top:8px}',
      '.tdaily-review-big .tdaily-big{font-size:40px}',
      '.tdaily-board-card{margin-top:12px;border:1px solid var(--tdaily-line);border-top:2px solid var(--tdaily-accent);border-radius:var(--tdaily-radius);background:linear-gradient(180deg,var(--tdaily-surface),var(--tdaily-peak-bg) 160%);padding:16px 14px 12px;box-shadow:var(--tdaily-shadow);position:relative;overflow:hidden}',
      '.tdaily-board-head{display:flex;align-items:flex-start;gap:10px}',
      '.tdaily-board-head-main{flex:1;min-width:0}',
      '.tdaily-board-kicker{font-size:10.5px;letter-spacing:.32em;color:var(--tdaily-accent);font-weight:700}',
      '.tdaily-board-title{font-family:var(--tdaily-font-title);font-size:22px;font-weight:700;line-height:1.3;margin-top:2px}',
      '.tdaily-board-date{color:var(--tdaily-sub);font-size:12.5px;margin-top:2px}',
      '.tdaily-board-toolbar{display:flex;align-items:center;gap:8px;margin-top:13px}',
      '.tdaily-board-seg{flex:1;display:flex;background:var(--tdaily-seg-bg);border:1px solid var(--tdaily-line);border-radius:999px;padding:3px;gap:2px}',
      '.tdaily-board-seg button{flex:1;min-width:0;padding:7px 2px;font-size:13.5px;white-space:nowrap}',
      '.tdaily-board-refresh{flex:none;display:inline-flex;align-items:center;gap:5px;padding:7px 13px;font-size:13px}',
      '.tdaily-my-strip{display:flex;align-items:center;gap:10px;margin-top:12px;padding:9px 12px;border:1.5px solid var(--tdaily-accent);border-radius:14px;background:var(--tdaily-chip)}',
      '.tdaily-my-strip-main{flex:1;min-width:0}',
      '.tdaily-my-strip-rank{font-family:var(--tdaily-font-title);font-size:16px;font-weight:700;white-space:nowrap}',
      '.tdaily-my-strip .tdaily-board-gaps{margin:0}',
      '.tdaily-bpod{display:flex;align-items:flex-end;gap:8px;margin-top:16px}',
      '.tdaily-bpod-col{flex:1;min-width:0;box-sizing:border-box;text-align:center;display:flex;flex-direction:column;align-items:center}',
      '.tdaily-bpod-card{width:100%;box-sizing:border-box;border:1px solid var(--tdaily-line);border-radius:16px;background:var(--tdaily-surface);padding:14px 5px 11px;position:relative}',
      '.tdaily-bpod-col.first .tdaily-bpod-card{border-color:var(--tdaily-gold);background:linear-gradient(180deg,var(--tdaily-peak-bg),var(--tdaily-surface) 78%);box-shadow:0 6px 18px rgba(160,120,50,.16);padding-top:20px}',
      '.tdaily-bpod-col.me .tdaily-bpod-card{outline:2px solid var(--tdaily-accent);outline-offset:1px}',
      '.tdaily-bpod-ghost .tdaily-bpod-card{border-style:dashed;background:transparent;box-shadow:none}',
      '.tdaily-bpod-crown{position:absolute;top:-13px;left:50%;transform:translateX(-50%);width:26px;height:26px;color:var(--tdaily-gold)}',
      '.tdaily-bava{border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-weight:700;flex:none;margin:0 auto;position:relative}',
      '.tdaily-bpod .tdaily-bava{width:48px;height:48px;font-size:20px;border:2px solid var(--tdaily-line)}',
      '.tdaily-bpod-col.first .tdaily-bava{width:60px;height:60px;font-size:25px;border-color:var(--tdaily-gold)}',
      '.tdaily-bpod-col.second .tdaily-bava{border-color:#aebbc6}',
      '.tdaily-bpod-col.third .tdaily-bava{border-color:#c79a72}',
      '.tdaily-bpod-ghost .tdaily-bava{background:var(--tdaily-track);color:var(--tdaily-sub);border-style:dashed}',
      '.tdaily-bpod-medal{position:absolute;right:-7px;bottom:-5px;width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-size:12.5px;font-weight:700;border:1.5px solid var(--tdaily-surface)}',
      '.tdaily-bpod-name{font-weight:700;font-size:14.5px;line-height:1.4;margin-top:9px;min-height:40px;display:flex;align-items:flex-start;justify-content:center;overflow-wrap:anywhere;word-break:break-word;max-width:100%}',
      '.tdaily-bpod-col.first .tdaily-bpod-name{font-size:16px}',
      '.tdaily-bpod-name .tdaily-board-name-txt{overflow:visible;text-overflow:clip;white-space:normal}',
      '.tdaily-bpod-name-long{font-size:12.5px!important}',
      '.tdaily-bpod-meta{margin-top:3px;display:flex;flex-direction:column;align-items:center;gap:4px;min-height:24px}',
      '.tdaily-bpod-dur{font-family:var(--tdaily-font-title);font-size:16px;font-weight:700;white-space:nowrap;margin-top:5px;font-variant-numeric:tabular-nums}',
      '.tdaily-bpod-col.first .tdaily-bpod-dur{font-size:18px}',
      '.tdaily-bpod-dur-long{font-size:13px!important}',
      '.tdaily-bpod-lab{font-size:11px;color:var(--tdaily-sub);white-space:nowrap}',
      '.tdaily-bpod-base{width:100%;margin-top:8px;border-radius:10px 10px 4px 4px;background:linear-gradient(180deg,var(--tdaily-chip),var(--tdaily-track));border:1px solid var(--tdaily-line);display:flex;align-items:center;justify-content:center;font-family:var(--tdaily-font-title);font-weight:700;color:var(--tdaily-sub)}',
      '.tdaily-bpod-col.first .tdaily-bpod-base{height:38px;font-size:19px;color:var(--tdaily-gold);border-color:var(--tdaily-gold)}',
      '.tdaily-bpod-col.second .tdaily-bpod-base{height:27px;font-size:16px}',
      '.tdaily-bpod-col.third .tdaily-bpod-base{height:19px;font-size:14px}',
      '.tdaily-bpod-ghost .tdaily-bpod-base{background:transparent;border-style:dashed}',
      '.tdaily-board-list{margin-top:8px}',
      '.tdaily-board-list-title{display:flex;align-items:center;gap:8px;color:var(--tdaily-sub);font-size:11.5px;letter-spacing:.22em;margin:14px 2px 2px}',
      '.tdaily-board-list-title i{flex:1;height:1px;background:var(--tdaily-line)}',
      '.tdaily-board-ava{grid-area:ava;width:40px;height:40px;font-size:16px;border:1.5px solid var(--tdaily-line)}',
      '.tdaily-board-bar{height:4px;border-radius:3px;background:var(--tdaily-track);margin-top:6px;overflow:hidden}',
      '.tdaily-board-fill{display:block;height:100%;width:100%;border-radius:3px;background:linear-gradient(90deg,var(--tdaily-accent3),var(--tdaily-accent));transform-origin:left;transform:scaleX(var(--tdaily-bar-scale,0))}',
      '.tdaily-motion .tdaily-board-fill{animation:tdBarGrow .7s cubic-bezier(.22,1,.36,1) both}',
      '@keyframes tdBarGrow{from{transform:scaleX(0)}to{transform:scaleX(var(--tdaily-bar-scale,0))}}',
      '.tdaily-board-state{text-align:center;padding:20px 12px 14px}',
      '.tdaily-board-state-title{font-family:var(--tdaily-font-title);font-size:18px;font-weight:700;margin-top:8px}',
      '.tdaily-board-state p{color:var(--tdaily-sub);font-size:13.5px;line-height:1.65;margin:6px auto 0;max-width:340px}',
      '.tdaily-board-state-btns{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:14px}',
      '.tdaily-board-skel{display:flex;align-items:flex-end;gap:8px;margin-top:16px}',
      '.tdaily-board-skel i{flex:1;border-radius:16px;background:var(--tdaily-track);display:block}',
      '.tdaily-motion .tdaily-board-skel i{animation:tdSkelPulse 1.1s ease-in-out infinite alternate}',
      '@keyframes tdSkelPulse{from{opacity:.45}to{opacity:1}}',
      '.tdaily-board-foot{font-size:11.5px;color:var(--tdaily-sub);line-height:1.6;padding:10px 2px 2px;border-top:1px solid var(--tdaily-line);margin-top:10px;text-align:center}',
      '.tdaily-board-foot a{color:var(--tdaily-accent);font-weight:600;text-decoration:none}',
      '.tdaily-fold-card{margin-top:12px;border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);background:var(--tdaily-surface);padding:4px 16px 12px;box-shadow:var(--tdaily-shadow)}',
      '.tdaily-fold-card>summary{cursor:pointer;font-weight:650;font-size:14.5px;padding:12px 0 8px;color:var(--tdaily-ink);list-style:none}',
      '.tdaily-fold-card>summary::-webkit-details-marker{display:none}',
      '.tdaily-fold-card>summary:after{content:"›";float:right;color:var(--tdaily-sub);font-size:17px;line-height:1.2}',
      '.tdaily-fold-card[open]>summary:after{content:"⌄"}',
      '.tdaily-board-entry-card{position:relative;overflow:hidden}',
      '.tdaily-board-entry-card:before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:linear-gradient(180deg,var(--tdaily-gold),var(--tdaily-accent2),var(--tdaily-accent))}',
      '.tdaily-board-entry-ava{width:46px;height:46px;font-size:19px;border:2px solid var(--tdaily-gold)}',
      '.tdaily-board-entry-sub{color:var(--tdaily-sub);font-size:12.5px;margin-top:2px;line-height:1.55}',
      '.tdaily-board-main .tdaily-board-name{flex-wrap:wrap;align-items:flex-start}',
      '.tdaily-board-main .tdaily-board-name-txt{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere}',
      '#tdaily-modal .tdaily-head h2{white-space:nowrap}',
      '#tdaily-modal .tdaily-head .tdaily-btn{white-space:nowrap;flex:none}',
      '.tdaily-genre-chip{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}',
      '.tdaily-genre-chip i{width:8px;height:8px;border-radius:50%;flex:none}',
      '.tdaily-anniv-row{display:grid;grid-template-columns:minmax(72px,1fr) auto;grid-template-areas:"name days" "name since";column-gap:12px;align-items:center}',
      '.tdaily-anniv-name{grid-area:name;font-weight:650;overflow-wrap:anywhere}',
      '.tdaily-anniv-row .tdaily-sleep-time{grid-area:days;text-align:right;white-space:nowrap}',
      '.tdaily-anniv-row .tdaily-sleep-char{grid-area:since;text-align:right}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-board-card{border-top-color:#e7c98a;box-shadow:0 4px 18px rgba(180,105,140,.13)}',
      '#tdaily-modal[data-tdaily-theme="mist"] .tdaily-board-card{border-top-color:var(--tdaily-accent3)}',
      '#tdaily-modal[data-tdaily-theme="sakura"] .tdaily-board-card{border:1.5px dashed #d99ab2;border-top:1.5px dashed #d99ab2}',
      '#tdaily-modal[data-tdaily-theme="celadon"] .tdaily-board-card{border-left:3px solid var(--tdaily-accent);border-top:1px solid var(--tdaily-line)}',
      '#tdaily-modal[data-tdaily-theme="peach"] .tdaily-board-card{border-radius:28px;border-top-color:var(--tdaily-accent2)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-board-card{border-top-color:var(--tdaily-accent2)}',

      /* v0.2.10 榜单干净列表 + 流畅优先：砍领奖台/虚位/双框/大阴影/整页动画重播 */
      '#tdaily-modal{box-shadow:0 4px 16px rgba(60,45,35,.12)}',
      '.tdaily-card,.tdaily-line-card,.tdaily-peak,.tdaily-set-list,.tdaily-fold-card,.tdaily-board-card,.tdaily-titlecard,.tdaily-cover{box-shadow:none}',
      '#tdaily-modal[data-tdaily-theme="nocturne"]{background:var(--tdaily-bg)}',
      '#tdaily-modal[data-tdaily-theme="sakura"] .tdaily-board-card{border:1px solid var(--tdaily-line)}',
      '.tdaily-masthead{margin-top:12px}',
      '.tdaily-masthead-title{font-size:23px}',
      '.tdaily-board-card{margin-top:12px;border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);background:var(--tdaily-surface);padding:16px 16px 8px}',
      '.tdaily-board-title{font-size:20px}',
      '.tdaily-my-strip{display:flex;align-items:center;gap:10px;margin-top:12px;padding:9px 12px;border:none;border-radius:12px;background:var(--tdaily-chip);cursor:pointer}',
      '.tdaily-my-strip-main{flex:1;min-width:0}',
      '.tdaily-my-strip-rank{font-family:var(--tdaily-font-title);font-size:15.5px;font-weight:700;white-space:nowrap}',
      '.tdaily-my-strip-of{font-size:12.5px;color:var(--tdaily-sub);font-weight:400}',
      '.tdaily-my-strip-gap{font-size:12.5px;color:var(--tdaily-sub);line-height:1.5}',
      '.tdaily-board-list{margin-top:6px}',
      '.tdaily-board-row{display:grid;grid-template-columns:28px 38px minmax(0,1fr) auto;grid-template-areas:"rank ava main dur";align-items:center;column-gap:10px;padding:12px 4px;border-bottom:1px solid var(--tdaily-line);min-height:0}',
      '.tdaily-board-row:last-child{border-bottom:none}',
      '.tdaily-board-first{padding:16px 4px 14px}',
      '.tdaily-board-first .tdaily-board-ava{width:46px;height:46px;font-size:19px;border-color:var(--tdaily-gold)}',
      '.tdaily-board-first .tdaily-board-name{font-size:17px}',
      '.tdaily-board-first .tdaily-board-dur{font-size:18px;color:var(--tdaily-gold)}',
      '.tdaily-board-ava{grid-area:ava;width:38px;height:38px;font-size:15px;border:1px solid var(--tdaily-line);margin:0}',
      '.tdaily-board-name{display:flex;align-items:center;gap:2px;font-size:15px;font-weight:650;line-height:1.4;min-width:0}',
      '.tdaily-board-name-txt{flex:0 1 auto;min-width:0;overflow-wrap:anywhere;white-space:normal}',
      '.tdaily-board-meta{display:block;margin-top:2px;font-size:12px;color:var(--tdaily-sub);line-height:1.5}',
      '.tdaily-board-bar{height:3px;border-radius:2px;background:var(--tdaily-track);margin-top:7px;overflow:hidden}',
      '.tdaily-board-bar i{display:block;height:100%;border-radius:2px;background:var(--tdaily-accent)}',
      '.tdaily-board-first .tdaily-board-bar i{background:var(--tdaily-gold)}',
      '.tdaily-board-me{border:none;border-radius:12px;background:var(--tdaily-chip);margin:4px -8px;padding-left:12px;padding-right:12px}',
      '.tdaily-board-dur{font-size:15px;white-space:nowrap}',
      '.tdaily-board-count{font-size:12px;color:var(--tdaily-sub);line-height:1.6;padding:10px 2px 6px}',
      '.tdaily-board-note{display:flex;align-items:center;gap:8px;margin-top:10px;font-size:12.5px;color:var(--tdaily-accent2)}',
      '.tdaily-board-note button{border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-accent);border-radius:999px;padding:2px 10px;font-size:12px;cursor:pointer;font-family:inherit}',
      '.tdaily-board-skel{display:block;margin-top:14px}',
      '.tdaily-board-skel i{display:block;height:52px;border-radius:12px;background:var(--tdaily-track);opacity:.55;margin-top:8px}',
      '.tdaily-board-foot{font-size:11.5px;color:var(--tdaily-sub);line-height:1.6;padding:9px 2px 8px;border-top:1px solid var(--tdaily-line);margin-top:4px;text-align:left}',
      '.tdaily-invite-row{display:flex;align-items:center;gap:10px;margin-top:14px;padding:4px 2px;font-size:13.5px;color:var(--tdaily-sub)}',
      '.tdaily-invite-row span{flex:1;min-width:0}',
      '.tdaily-fold-card{margin-top:6px;border:none;border-top:1px solid var(--tdaily-line);border-radius:0;background:transparent;padding:2px 2px 10px}',
      '.tdaily-fold-card>summary{padding:12px 0 6px;font-size:14px}',
      '.tdaily-tier-row{display:flex;align-items:flex-start;gap:9px;padding:8px 10px;border-radius:11px;font-size:13.5px;color:var(--tdaily-sub)}',
      '.tdaily-tier-row.on{outline:none;background:var(--tdaily-chip)}',
      '.tdaily-tier-row-main{flex:1;min-width:0;display:flex;flex-direction:column}',
      '.tdaily-tier-row-name{white-space:nowrap;font-weight:650;color:var(--tdaily-ink)}',
      '.tdaily-tier-row-note{font-size:12px;color:var(--tdaily-sub);line-height:1.5}',
      '.tdaily-tier-row-min{flex:none;color:var(--tdaily-sub);font-size:12.5px;padding-top:2px;white-space:nowrap}',
      '.tdaily-tier-row-state{flex:none;font-size:12px;font-weight:700;color:var(--tdaily-accent);padding-top:2px;white-space:nowrap}',
      '.tdaily-orb{width:84px;height:84px;border:2px solid var(--tdaily-gold);outline:none;box-shadow:none;background:linear-gradient(145deg,var(--tdaily-orb-a),var(--tdaily-orb-b))}',
      '.tdaily-orb:before{display:none}',
      '.tdaily-orb-txt{padding:0 8px;max-width:100%}',
      '.tdaily-orb-tier{font-size:15px;overflow-wrap:anywhere}',
      '.tdaily-bar,.tdaily-bar.mid,.tdaily-bar.peak{background:var(--tdaily-accent)}',
      '.tdaily-bar.peak{background:var(--tdaily-accent2);box-shadow:none}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-bar,#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-bar.mid{background:var(--tdaily-accent2)}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-bar.peak{background:var(--tdaily-accent);box-shadow:none}',
      '#tdaily-modal[data-tdaily-theme="bluetears"] .tdaily-node{box-shadow:none}',
      '.tdaily-btn-primary{box-shadow:none}',
      /* 动效只留短反馈：整页/逐行/无限动画全砍，滚动不重播 */
      '.tdaily-page-anim{animation:none!important;transform:none!important;opacity:1!important}',
      '.tdaily-motion .tdaily-bar,.tdaily-motion .tdaily-node,.tdaily-motion .tdaily-thread-fill,.tdaily-motion .tdaily-rank-fill,.tdaily-motion .tdaily-kw span,.tdaily-motion .tdaily-titlecard,.tdaily-motion .tdaily-board-row,.tdaily-motion .tdaily-rank,.tdaily-motion .tdaily-line-card,.tdaily-motion .tdaily-orb,.tdaily-motion .tdaily-orb:before,.tdaily-motion .tdaily-board-fill,.tdaily-motion .tdaily-board-skel i{animation:none}',
      '.tdaily-btn,.tdaily-theme,.tdaily-line-card,.tdaily-chip,.tdaily-close,.tdaily-seg-ctl button,.tdaily-board-seg button,.tdaily-years button,.tdaily-nav button,.tdaily-range button,.tdaily-period-seg button{transition:background-color .15s ease,color .15s ease,border-color .15s ease}',
      '.tdaily-btn:active,.tdaily-theme:active,.tdaily-line-card:active,.tdaily-chip:active,.tdaily-close:active,.tdaily-board-seg button:active,.tdaily-nav button:active{transform:none}',
      '.tdaily-nav-ind,.tdaily-range-ind{transition:none!important}',
      '.tdaily-switch i{transition:transform .2s ease-out}',
      // 主题变量
      '#tdaily-modal[data-tdaily-theme="cream"]{--tdaily-bg:#f7f1e6;--tdaily-surface:#ffffff;--tdaily-ink:#2e241c;--tdaily-sub:#5f4f42;--tdaily-line:#e3d5c2;--tdaily-accent:#3f8a6d;--tdaily-accent2:#d97f63;--tdaily-accent3:#7aa7c7;--tdaily-gold:#b99256;--tdaily-chip:#eef3ec;--tdaily-bar:#cfe3d8;--tdaily-track:#f1ebe0;--tdaily-peak-bg:#fdf1e9;--tdaily-quote:#7d5f47;--tdaily-radius:18px;--tdaily-border-style:solid;--tdaily-shadow:0 2px 14px rgba(96,74,54,.06);--tdaily-seg-bg:#f1ebe0;--tdaily-seg-on:#ffffff;--tdaily-deco:#b99256;--tdaily-font-title:"Noto Serif SC","Songti SC","SimSun",serif}',
      '#tdaily-modal[data-tdaily-theme="nocturne"]{--tdaily-bg:#fdf3f7;--tdaily-surface:#ffffff;--tdaily-ink:#3d2430;--tdaily-sub:#6f4a5a;--tdaily-line:#ecd3dd;--tdaily-accent:#ad4272;--tdaily-accent2:#e39a63;--tdaily-accent3:#7fb8a4;--tdaily-gold:#c79a3f;--tdaily-chip:#fbe9f0;--tdaily-bar:#efc3d4;--tdaily-track:#f5e3ea;--tdaily-peak-bg:#fff6ef;--tdaily-quote:#9c4a6d;--tdaily-radius:24px;--tdaily-border-style:solid;--tdaily-shadow:0 3px 14px rgba(180,105,140,.08);--tdaily-seg-bg:#f7e7ee;--tdaily-seg-on:#ffffff;--tdaily-deco:#d98bab;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme="mist"]{--tdaily-bg:#d7e7f3;--tdaily-surface:#ffffff;--tdaily-ink:#10263a;--tdaily-sub:#2b465e;--tdaily-line:#8fb2cb;--tdaily-accent:#2f6da3;--tdaily-accent2:#e58a6d;--tdaily-accent3:#58a88f;--tdaily-gold:#8a7a4a;--tdaily-chip:#dcebf5;--tdaily-bar:#a9c8e0;--tdaily-track:#d7e6f2;--tdaily-peak-bg:#fdeee7;--tdaily-quote:#33566f;--tdaily-radius:20px;--tdaily-border-style:solid;--tdaily-shadow:0 2px 10px rgba(50,90,130,.12);--tdaily-seg-bg:#bcd4e8;--tdaily-seg-on:#ffffff;--tdaily-deco:#4a90c4;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme="sakura"]{--tdaily-bg:#fbe7ee;--tdaily-surface:#ffffff;--tdaily-ink:#3d1f2a;--tdaily-sub:#6d3549;--tdaily-line:#d99ab2;--tdaily-accent:#b84f78;--tdaily-accent2:#d97b9c;--tdaily-accent3:#5da88c;--tdaily-gold:#b98a4a;--tdaily-chip:#f7dbe4;--tdaily-bar:#eeb9cb;--tdaily-track:#f3d3de;--tdaily-peak-bg:#fdeef3;--tdaily-quote:#8a3f5c;--tdaily-radius:20px;--tdaily-border-style:solid;--tdaily-shadow:0 2px 12px rgba(160,80,115,.14);--tdaily-seg-bg:#f3d3de;--tdaily-seg-on:#ffffff;--tdaily-deco:#d97b9c;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme="celadon"]{--tdaily-bg:#e9eedd;--tdaily-surface:#fffdf4;--tdaily-ink:#22332a;--tdaily-sub:#46584a;--tdaily-line:#b3c29c;--tdaily-accent:#4f8271;--tdaily-accent2:#bb4f3a;--tdaily-accent3:#c99a3f;--tdaily-gold:#a98f57;--tdaily-chip:#e2ead2;--tdaily-bar:#c9dcbc;--tdaily-track:#e6e8d2;--tdaily-peak-bg:#f7e9dc;--tdaily-quote:#546a5b;--tdaily-radius:14px;--tdaily-border-style:solid;--tdaily-shadow:0 2px 12px rgba(90,110,85,.1);--tdaily-seg-bg:#e6e8d2;--tdaily-seg-on:#fdfbf3;--tdaily-deco:#bb4f3a;--tdaily-font-title:"Noto Serif SC","Songti SC","SimSun",serif}',
      '#tdaily-modal[data-tdaily-theme="peach"]{--tdaily-bg:#fff0e2;--tdaily-surface:#ffffff;--tdaily-ink:#3c2a20;--tdaily-sub:#6f5040;--tdaily-line:#eda87e;--tdaily-accent:#3d9b7a;--tdaily-accent2:#e8784f;--tdaily-accent3:#d97b9c;--tdaily-gold:#c9933f;--tdaily-chip:#fde3d2;--tdaily-bar:#f7cdb2;--tdaily-track:#fde6d4;--tdaily-peak-bg:#fff0e2;--tdaily-quote:#a85f3f;--tdaily-radius:24px;--tdaily-border-style:solid;--tdaily-shadow:0 3px 16px rgba(220,140,95,.13);--tdaily-seg-bg:#fde6d4;--tdaily-seg-on:#ffffff;--tdaily-deco:#e8784f;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme="bluetears"]{--tdaily-bg:#e8efec;--tdaily-surface:#ffffff;--tdaily-ink:#0f2c47;--tdaily-sub:#38546e;--tdaily-line:#b9c8bd;--tdaily-accent:#14507f;--tdaily-accent2:#2e7bab;--tdaily-accent3:#e58a6d;--tdaily-gold:#c9a86a;--tdaily-chip:#d8e5ec;--tdaily-bar:#a9c8de;--tdaily-track:#d8e2da;--tdaily-peak-bg:#fdeee7;--tdaily-quote:#3d6079;--tdaily-radius:16px;--tdaily-border-style:solid;--tdaily-shadow:0 2px 14px rgba(30,60,90,.1);--tdaily-seg-bg:#d8e2da;--tdaily-seg-on:#ffffff;--tdaily-deco:#7fb2d9;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '/* v0.3.0 全装修：预览六风格 + 同意卡 + 人物详情，流畅底线不变 */',
      '.tdaily-masthead-kicker{letter-spacing:.3em}',
      '.tdaily-masthead-title{font-size:26px}',
      '.tdaily-h1{font-size:26px}',
      '.tdaily-card-lab{letter-spacing:.18em}',
      '.tdaily-board-row{grid-template-columns:26px 42px minmax(0,1fr) auto;column-gap:10px;padding:13px 4px}',
      '.tdaily-board-first{padding:15px 4px 13px}',
      '.tdaily-board-ava{width:42px;height:42px;border:1px solid var(--tdaily-line)}',
      '.tdaily-board-first .tdaily-board-ava{width:48px;height:48px;border-color:var(--tdaily-gold)}',
      '.tdaily-badge-ico{width:58%;height:58%;display:block}',
      '.tdaily-board-name{font-size:16px;font-weight:700}',
      '.tdaily-board-first .tdaily-board-name{font-size:17.5px}',
      '.tdaily-board-meta{font-size:12.5px;margin-top:3px}',
      '.tdaily-board-dur{font-size:15px}',
      '.tdaily-my-strip{padding:12px 14px;border-radius:16px;background:var(--tdaily-chip)}',
      '.tdaily-my-strip-rank{font-size:17px}',
      '.tdaily-orb{width:88px;height:88px;border:2px solid var(--tdaily-gold);background:var(--tdaily-chip);color:var(--tdaily-ink);box-shadow:none}',
      '.tdaily-orb-moon{width:30px;height:30px;color:var(--tdaily-gold);display:block;margin:0 auto 3px}',
      '.tdaily-orb-tier{font-size:14.5px;color:var(--tdaily-ink)}',
      '.tdaily-clickable{cursor:pointer}',
      '.tdaily-click-hint{font-size:12px;color:var(--tdaily-accent);font-weight:650;white-space:nowrap}',
      '.tdaily-consent{margin-top:12px;border:1.5px solid var(--tdaily-accent);border-radius:var(--tdaily-radius);background:var(--tdaily-surface);padding:18px 16px}',
      '.tdaily-consent-title{font-family:var(--tdaily-font-title);font-size:20px;font-weight:700;line-height:1.4}',
      '.tdaily-consent p{color:var(--tdaily-sub);font-size:13.5px;line-height:1.7;margin:8px 0 0}',
      '.tdaily-consent p b{color:var(--tdaily-ink)}',
      '.tdaily-consent-btns{display:flex;gap:10px;margin-top:16px;flex-wrap:wrap}',
      '.tdaily-consent-btns .tdaily-btn{flex:1;min-width:140px;padding:12px 10px;font-size:14.5px;font-weight:700}',
      '.tdaily-join-strip{display:flex;align-items:center;gap:10px;margin-top:12px;padding:12px 14px;border-radius:16px;background:var(--tdaily-chip);font-size:13.5px}',
      '.tdaily-join-strip span{flex:1;min-width:0;line-height:1.6}',
      '.tdaily-detail-page{color:var(--tdaily-ink)}',
      '.tdaily-detail-back{margin:2px 0 10px;padding:8px 16px;font-size:14px;font-weight:700;border-radius:999px;border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-ink);cursor:pointer;font-family:inherit;touch-action:manipulation}',
      '.tdaily-detail-page .tdaily-sheet-hero{margin:0 -18px}',
      '.tdaily-sheet-card{width:100%;max-width:520px;max-height:calc(100vh - 40px);overflow-y:auto;background:var(--tdaily-bg);color:var(--tdaily-ink);border-radius:24px 24px 0 0;padding:18px 18px 26px;box-sizing:border-box;font-family:\'Noto Sans SC\',\'PingFang SC\',\'Microsoft YaHei\',sans-serif;line-height:1.6;font-size:15px}',
      '.tdaily-sheet-card *{box-sizing:border-box}',
      '.tdaily-sheet-head{display:flex;align-items:flex-start;gap:12px}',
      '.tdaily-sheet-ava{width:76px;height:96px;border-radius:16px;object-fit:cover;object-position:50% 18%;background:var(--tdaily-chip);flex:none;border:2px solid var(--tdaily-gold)}',
      '.tdaily-sheet-fb{display:none;width:76px;height:96px;border-radius:16px;background:var(--tdaily-chip);color:var(--tdaily-gold);align-items:center;justify-content:center;flex:none;border:2px solid var(--tdaily-gold)}',
      '.tdaily-sheet-name{font-family:var(--tdaily-font-title);font-size:24px;font-weight:700;line-height:1.3;overflow-wrap:anywhere}',
      '.tdaily-sheet-stats{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}',
      '.tdaily-sheet-stat{background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:14px;padding:9px 13px;font-size:13px;color:var(--tdaily-sub)}',
      '.tdaily-sheet-stat b{display:block;font-size:16px;color:var(--tdaily-ink)}',
      '.tdaily-sheet-lab{font-size:12px;letter-spacing:.18em;color:var(--tdaily-accent);font-weight:700;margin:18px 0 8px}',
      '.tdaily-excerpt{background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:16px;padding:12px 14px}',
      '.tdaily-excerpt-row{padding:8px 0;border-bottom:1px solid var(--tdaily-line)}',
      '.tdaily-excerpt-row:last-child{border-bottom:none}',
      '.tdaily-excerpt-who{font-size:12px;color:var(--tdaily-accent);font-weight:700}',
      '.tdaily-excerpt-who.me{color:var(--tdaily-accent2)}',
      '.tdaily-excerpt-time{font-size:11.5px;color:var(--tdaily-sub);margin-left:8px;font-weight:400}',
      '.tdaily-excerpt-text{font-size:14px;line-height:1.65;margin-top:2px;overflow-wrap:anywhere}',
      '.tdaily-sheet-btns{display:flex;gap:10px;margin-top:18px}',
      '.tdaily-sheet-btns .tdaily-btn{flex:1;padding:13px 10px;font-size:15px;font-weight:700;border-radius:999px;border:1px solid var(--tdaily-line);background:var(--tdaily-surface);color:var(--tdaily-ink);cursor:pointer;font-family:inherit}',
      '.tdaily-sheet-btns .tdaily-btn-primary{background:var(--tdaily-accent);color:#fff;border-color:var(--tdaily-accent)}',
      '.tdaily-theme-group-lab{font-size:12px;font-weight:700;letter-spacing:.2em;color:var(--tdaily-accent);padding:14px 2px 2px}',
      '#tdaily-modal[data-tdaily-theme=\'magazine\'] .tdaily-card{border-top:2px solid var(--tdaily-gold)}',
      '#tdaily-modal[data-tdaily-theme=\'magazine\'] .tdaily-titlecard{background:linear-gradient(115deg,#3f7d63,#7a9a6d 60%,#c96f4a)}',
      '#tdaily-modal[data-tdaily-theme=\'pinkgold\'] .tdaily-card{border-top:2px solid #e7c98a}',
      '#tdaily-modal[data-tdaily-theme=\'pinkgold\'] .tdaily-titlecard{background:linear-gradient(115deg,#e58bb1,#c95d8d 55%,#e39a63)}',
      '#tdaily-modal[data-tdaily-theme=\'pinkgold\'] .tdaily-cover{border:2px solid #e7c98a}',
      '#tdaily-modal[data-tdaily-theme=\'mint\'] .tdaily-card{border:1.5px dashed #a9d8bf}',
      '#tdaily-modal[data-tdaily-theme=\'mint\'] .tdaily-chip{border:1px dashed #a9d8bf}',
      '#tdaily-modal[data-tdaily-theme=\'mint\'] .tdaily-titlecard{background:linear-gradient(115deg,#2f9e77,#57b98a 55%,#ef9a52)}',
      '#tdaily-modal[data-tdaily-theme=\'warmpaper\']{background:linear-gradient(170deg,#EFE2C4,#E6D5B0)}',
      '#tdaily-modal[data-tdaily-theme=\'warmpaper\'] .tdaily-card-lab:before{content:\'✦ \';color:var(--tdaily-gold)}',
      '#tdaily-modal[data-tdaily-theme=\'warmpaper\'] .tdaily-titlecard{background:linear-gradient(115deg,#A8763A,#C49A58 55%,#B07A4F);color:#3A2812}',
      '#tdaily-modal[data-tdaily-theme=\'warmpaper\'] .tdaily-titlecard .tdaily-card-lab,#tdaily-modal[data-tdaily-theme=\'warmpaper\'] .tdaily-titlecard-sub,#tdaily-modal[data-tdaily-theme=\'warmpaper\'] .tdaily-titlecard .tdaily-concept{color:rgba(58,40,18,.88)}',
      '#tdaily-modal[data-tdaily-theme=\'pinkmilk\']{background:linear-gradient(170deg,#F0D9DB,#E8C9CE)}',
      '#tdaily-modal[data-tdaily-theme=\'pinkmilk\'] .tdaily-card{border-radius:24px}',
      '#tdaily-modal[data-tdaily-theme=\'pinkmilk\'] .tdaily-titlecard{background:linear-gradient(115deg,#C4748A,#A85A72 55%,#C98A6A);color:#FFF6F2}',
      '#tdaily-modal[data-tdaily-theme=\'foggrey\']{background:linear-gradient(170deg,#5C6259,#52584F)}',
      '#tdaily-modal[data-tdaily-theme=\'foggrey\'] .tdaily-card-lab:before{content:\'☾ \';color:var(--tdaily-gold)}',
      '#tdaily-modal[data-tdaily-theme=\'foggrey\'] .tdaily-titlecard{background:linear-gradient(115deg,#6E7468,#8A927E 55%,#A89A72);color:#2E332B}',
      '#tdaily-modal[data-tdaily-theme=\'foggrey\'] .tdaily-titlecard .tdaily-card-lab,#tdaily-modal[data-tdaily-theme=\'foggrey\'] .tdaily-titlecard-sub,#tdaily-modal[data-tdaily-theme=\'foggrey\'] .tdaily-titlecard .tdaily-concept{color:rgba(46,51,43,.88)}',
      '#tdaily-modal .tdaily-page-anim{animation:none!important;transform:none!important;opacity:1!important}',
      '.tdaily-cover-img{object-position:50% 12%}',
      '.tdaily-cover-img.tdaily-img-lowres{object-fit:contain;background:linear-gradient(160deg,var(--tdaily-chip),var(--tdaily-peak-bg))}',
      '.tdaily-sheet-ava.tdaily-img-lowres,.tdaily-topimg.tdaily-img-lowres{object-fit:contain;background:var(--tdaily-chip)}',
      '.tdaily-sheet-ava{object-position:50% 12%}',
      '.tdaily-board-row{grid-template-columns:24px 40px minmax(0,1fr) auto;column-gap:8px}',
      '.tdaily-board-ava{width:40px;height:40px}',
      '.tdaily-board-first .tdaily-board-ava{width:46px;height:46px}',
      '.tdaily-board-name{font-size:15.5px}',
      '.tdaily-board-first .tdaily-board-name{font-size:16.5px}',
      '.tdaily-board-name-txt{word-break:keep-all}',
      '.tdaily-board-meta{font-size:12px;white-space:normal}',
      '.tdaily-board-dur{font-size:14.5px}',
      '.tdaily-board-first .tdaily-board-dur{font-size:16px}',
      '.tdaily-consent-btns .tdaily-btn-primary{flex:1.25}',
      '.tdaily-consent-btns .tdaily-btn{font-size:14px;white-space:nowrap}',
      '#tdaily-modal[data-tdaily-theme=\'pinkgold\']{--tdaily-bg:#fff6f9;--tdaily-surface:#ffffff;--tdaily-ink:#402631;--tdaily-sub:#7d5566;--tdaily-line:#f0d7e1;--tdaily-accent:#ad4272;--tdaily-accent2:#e39a63;--tdaily-accent3:#7fb8a4;--tdaily-gold:#a87c28;--tdaily-chip:#fbe9f0;--tdaily-bar:#efc3d4;--tdaily-track:#f5e3ea;--tdaily-peak-bg:#fff6ef;--tdaily-quote:#9c4a6d;--tdaily-radius:22px;--tdaily-border-style:solid;--tdaily-shadow:none;--tdaily-seg-bg:#f7e7ee;--tdaily-seg-on:#ffffff;--tdaily-deco:#d98bab;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme=\'magazine\']{--tdaily-bg:#f8f2e7;--tdaily-surface:#fffdf7;--tdaily-ink:#2d2117;--tdaily-sub:#6f5c44;--tdaily-line:#e0d2ba;--tdaily-accent:#33684f;--tdaily-accent2:#c96f4a;--tdaily-accent3:#7aa7c7;--tdaily-gold:#96702f;--tdaily-chip:#efe6d2;--tdaily-bar:#cfe3d8;--tdaily-track:#efe6d2;--tdaily-peak-bg:#fdf1e9;--tdaily-quote:#7d5f47;--tdaily-radius:14px;--tdaily-border-style:solid;--tdaily-shadow:none;--tdaily-seg-bg:#efe6d2;--tdaily-seg-on:#fffdf7;--tdaily-deco:#a97f3f;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme=\'mint\']{--tdaily-bg:#f0f8f1;--tdaily-surface:#ffffff;--tdaily-ink:#21352b;--tdaily-sub:#4f6d5b;--tdaily-line:#cfe6d8;--tdaily-accent:#22795a;--tdaily-accent2:#d97c33;--tdaily-accent3:#5da88c;--tdaily-gold:#96702f;--tdaily-chip:#e2f2e7;--tdaily-bar:#bfe3cf;--tdaily-track:#e2f2e7;--tdaily-peak-bg:#fdf3e7;--tdaily-quote:#3f6d57;--tdaily-radius:22px;--tdaily-border-style:solid;--tdaily-shadow:none;--tdaily-seg-bg:#e2f2e7;--tdaily-seg-on:#ffffff;--tdaily-deco:#2f9e77;--tdaily-font-title:"Noto Sans SC","PingFang SC",sans-serif}',
      '#tdaily-modal[data-tdaily-theme=\'warmpaper\']{--tdaily-bg:#E6D5B0;--tdaily-surface:#F5EAD0;--tdaily-ink:#46311E;--tdaily-sub:#5A452A;--tdaily-line:#D8C39A;--tdaily-accent:#8A5A1E;--tdaily-accent2:#8F5A20;--tdaily-accent3:#6E7F4E;--tdaily-gold:#7E5C12;--tdaily-chip:#EBDCBB;--tdaily-bar:#C8A96A;--tdaily-track:#E4D2AC;--tdaily-peak-bg:#F0E0BC;--tdaily-quote:#7A5A34;--tdaily-radius:18px;--tdaily-border-style:solid;--tdaily-shadow:none;--tdaily-seg-bg:#E7D6B2;--tdaily-seg-on:#F8EFDA;--tdaily-deco:#B07A3F;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme=\'pinkmilk\']{--tdaily-bg:#E8C9CE;--tdaily-surface:#F6E4E2;--tdaily-ink:#552C38;--tdaily-sub:#683A4A;--tdaily-line:#DDB4BA;--tdaily-accent:#9C4358;--tdaily-accent2:#96503F;--tdaily-accent3:#6E8A72;--tdaily-gold:#7E5E1E;--tdaily-chip:#F0D5D8;--tdaily-bar:#D9A3AC;--tdaily-track:#EDD2D5;--tdaily-peak-bg:#F3DEDC;--tdaily-quote:#8A4A5A;--tdaily-radius:22px;--tdaily-border-style:solid;--tdaily-shadow:none;--tdaily-seg-bg:#EFD3D6;--tdaily-seg-on:#FBF0EE;--tdaily-deco:#C47A8A;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '#tdaily-modal[data-tdaily-theme=\'foggrey\']{--tdaily-bg:#52584F;--tdaily-surface:#5A6056;--tdaily-ink:#F5F0DF;--tdaily-sub:#EFE9D4;--tdaily-line:#878D80;--tdaily-accent:#F0E2B0;--tdaily-accent2:#D8E4C4;--tdaily-accent3:#B9CDB4;--tdaily-gold:#F0E2B0;--tdaily-chip:#565B53;--tdaily-bar:#9AA48E;--tdaily-track:#565B53;--tdaily-peak-bg:#666B62;--tdaily-quote:#E8E2CE;--tdaily-radius:18px;--tdaily-border-style:solid;--tdaily-shadow:none;--tdaily-seg-bg:#565B53;--tdaily-seg-on:#6E7468;--tdaily-deco:#B9C4A8;--tdaily-font-title:"Noto Serif SC","Songti SC",serif}',
      '/* v0.3.5 大海报封面+详情hero+秒开不闪+夜间提亮 */',
      '.tdaily-cover{height:auto;aspect-ratio:4/4.5;max-height:64vh;min-height:330px;border-radius:22px}',
      '.tdaily-cover-mem{aspect-ratio:4/4.1;min-height:300px}',
      '.tdaily-cover-bg{position:absolute;inset:0;background:linear-gradient(160deg,var(--tdaily-chip),var(--tdaily-peak-bg))}',
      '.tdaily-cover-img{object-fit:cover;object-position:50% 16%}',
      '.tdaily-cover-hint{position:absolute;top:12px;right:12px;z-index:3;background:rgba(20,14,10,.55);color:#fff;font-size:12.5px;font-weight:650;border-radius:999px;padding:5px 12px}',
      '.tdaily-cover-cta{opacity:.92;font-size:12.5px;margin-top:3px}',
      '.tdaily-cover-name{font-size:30px}',
      '.tdaily-cover:active{transform:scale(.995)}',
      '.tdaily-clickable{cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}',
      '.tdaily-cover>*{pointer-events:none}',
      '.tdaily-sheet-hero>*{pointer-events:none}',
      '.tdaily-sheet-hero .tdaily-sheet-x{pointer-events:auto}',
      '.tdaily-modal,.tdaily-body{box-shadow:none}',
      '.tdaily-sheet-hero{position:relative;margin:-18px -18px 0;aspect-ratio:4/4.2;max-height:56vh;min-height:300px;overflow:hidden;border-radius:24px 24px 20px 20px;background:var(--tdaily-chip)}',
      '.tdaily-sheet-x{position:absolute;top:12px;right:12px;z-index:4;background:rgba(255,255,255,.92)}',
      '.tdaily-sheet-heroname{font-size:32px}',
      '.tdaily-kw-chips{display:flex;flex-wrap:wrap;gap:8px}',
      '.tdaily-kw-chip{background:var(--tdaily-chip);border:1px solid var(--tdaily-line);border-radius:999px;padding:6px 13px;font-size:14px;font-weight:650;color:var(--tdaily-ink)}',
      '.tdaily-kw-chip small{color:var(--tdaily-sub);font-weight:400;margin-left:5px;font-size:12px}',
      '.tdaily-big small{color:var(--tdaily-sub);opacity:1}',
      '#tdaily-scan-slot{position:relative;margin:0 18px}',
      '#tdaily-scan-slot:empty{margin:0}',
      '.tdaily-scan-pill{display:inline-block;background:var(--tdaily-surface);border:1px solid var(--tdaily-line);color:var(--tdaily-sub);font-size:11.5px;border-radius:999px;padding:3px 10px;pointer-events:none;white-space:nowrap;margin-top:8px}',
      '#tdaily-scan-slot .tdaily-progress,#tdaily-scan-slot .tdaily-scan-error,#tdaily-scan-slot .tdaily-scan-mini{margin-top:10px}',
      '#tdaily-modal .tdaily-bar,#tdaily-modal .tdaily-kw span,#tdaily-modal .tdaily-titlecard,#tdaily-modal .tdaily-rank-fill,#tdaily-modal .tdaily-thread-fill,#tdaily-modal .tdaily-node{animation:none!important}',
      '.tdaily-mem-ava{width:100%;height:118px;border-radius:14px;object-fit:cover;object-position:50% 15%}',
      '.tdaily-mem-fb{width:100%;height:118px;border-radius:14px}',
      '.tdaily-line-ava{width:52px;height:64px;border-radius:12px;object-position:50% 15%}',
      '.tdaily-line-fb{width:52px;height:64px;border-radius:12px}',
      '.tdaily-topimg{width:76px;height:96px;object-position:50% 12%}',
      '.tdaily-topfb{width:76px;height:96px}',
      '.tdaily-ava{object-position:50% 15%}',
      /* v0.3.8 扫描槽不溢出盖正文 + 段位卡排版 + 点击反馈 */
      '#tdaily-scan-slot{height:auto;min-height:0}',
      '#tdaily-scan-slot .tdaily-progress{margin:10px 0 4px}',
      '.tdaily-orb{width:96px;height:96px;flex:none}',
      '.tdaily-orb-tier{white-space:nowrap;overflow:visible}',
      '.tdaily-tier-next{margin:8px 0 0;line-height:1.6}',
      '.tdaily-tier-avas-lab{margin:14px 0 8px;white-space:normal}',
      '.tdaily-tier-avas{display:flex;gap:14px;flex-wrap:wrap;margin-top:0}',
      '.tdaily-tier-recent{display:flex;flex-direction:column;align-items:center;gap:5px;max-width:84px;text-align:center}',
      '.tdaily-tier-recent .tdaily-ava,.tdaily-tier-recent .tdaily-ava-fb{margin:0}',
      '.tdaily-tier-recent-name{font-size:12.5px;color:var(--tdaily-ink);line-height:1.35;overflow-wrap:anywhere}',
      '.tdaily-pressed{outline:3px solid var(--tdaily-accent);outline-offset:-3px}',
      /* v0.4.3 萌头像/奶油称号卡/柔和按下/设置抽屉/榜单引导/整体收边 */
      '.tdaily-bava{border:2px solid var(--tdaily-surface);box-shadow:0 0 0 1.5px var(--tdaily-line)}',
      '.tdaily-bava-spark{position:absolute;top:-4px;right:-3px;font-style:normal;font-size:10px;line-height:1;color:var(--tdaily-gold)}',
      '.tdaily-orb{position:relative;border:2.5px solid var(--tdaily-surface);box-shadow:0 0 0 1.5px var(--tdaily-line);background:var(--tdaily-chip)}',
      '.tdaily-orb-spark{position:absolute;font-style:normal;line-height:1;color:var(--tdaily-gold)}',
      '.tdaily-orb-spark-a{top:9px;right:13px;font-size:12px}',
      '.tdaily-orb-spark-b{bottom:11px;left:12px;font-size:10px;color:var(--tdaily-accent2)}',
      '.tdaily-tier-recent .tdaily-ava,.tdaily-tier-recent .tdaily-ava-fb{width:54px;height:54px;border:2.5px solid var(--tdaily-surface);box-shadow:0 0 0 1.5px var(--tdaily-line)}',
      '.tdaily-ava{border:2px solid var(--tdaily-surface);box-shadow:0 0 0 1px var(--tdaily-line)}',
      '.tdaily-ava-fb,.tdaily-line-fb,.tdaily-topfb,.tdaily-mem-fb{background:var(--tdaily-chip);color:var(--tdaily-gold)}',
      '.tdaily-line-ava{border-radius:16px;border:2px solid var(--tdaily-surface);box-shadow:0 0 0 1px var(--tdaily-line)}',
      '#tdaily-modal[data-tdaily-theme] .tdaily-titlecard{background:var(--tdaily-surface)!important;color:var(--tdaily-ink)!important;border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);padding:18px;box-shadow:none}',
      '#tdaily-modal[data-tdaily-theme] .tdaily-titlecard .tdaily-card-lab{color:var(--tdaily-accent)!important}',
      '#tdaily-modal[data-tdaily-theme] .tdaily-titlecard-sub{color:var(--tdaily-sub)!important}',
      '#tdaily-modal[data-tdaily-theme] .tdaily-titlecard .tdaily-concept{color:var(--tdaily-sub)!important;border-top:1px solid var(--tdaily-line);padding-top:9px;margin-top:11px;font-size:12.5px;line-height:1.65}',
      '.tdaily-title-lab{display:flex;align-items:center;gap:6px}',
      '.tdaily-title-ico{width:15px;height:15px;color:var(--tdaily-gold);flex:none}',
      '.tdaily-titlecard-name{display:flex;align-items:center;gap:10px;font-size:25px;letter-spacing:.02em}',
      '.tdaily-title-ava{width:38px;height:38px;border-radius:50%;object-fit:cover;border:2px solid var(--tdaily-surface);box-shadow:0 0 0 1.5px var(--tdaily-line);flex:none}',
      '.tdaily-pressed{outline:none!important;background:var(--tdaily-chip)!important}',
      '.tdaily-clickable{transition:transform .12s ease,background-color .12s ease}',
      '.tdaily-rank-go{flex:none;border:1px solid var(--tdaily-line);background:var(--tdaily-chip);color:var(--tdaily-accent);border-radius:999px;padding:7px 13px;font-size:13px;font-weight:700;cursor:pointer;font-family:inherit;touch-action:manipulation}',
      '.tdaily-rank-go:active{transform:scale(.96)}',
      '.tdaily-card{padding:18px}',
      '.tdaily-body{padding:10px 18px 34px}',
      '.tdaily-h1{letter-spacing:.02em}',
      '.tdaily-card-lab{letter-spacing:.16em}',
      '.tdaily-sub{line-height:1.7}',
      '.tdaily-row{padding:12px 0}',
      '.tdaily-btn-primary{background:var(--tdaily-accent);border-color:var(--tdaily-accent);color:#fff;box-shadow:none}',
      '.tdaily-switch.on{background:var(--tdaily-accent);box-shadow:none}',
      '.tdaily-set-drawer{margin-top:12px;background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:var(--tdaily-radius);overflow:hidden}',
      '.tdaily-set-drawer-head{display:flex;align-items:center;gap:10px;padding:16px 18px;cursor:pointer;list-style:none;touch-action:manipulation}',
      '.tdaily-set-drawer-head::-webkit-details-marker{display:none}',
      '.tdaily-set-drawer-head .tdaily-set-group-title{margin:0;font-size:15px;letter-spacing:.1em;color:var(--tdaily-ink)}',
      '.tdaily-set-drawer-sub{flex:1;min-width:0;color:var(--tdaily-sub);font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}',
      '.tdaily-set-drawer-chev{flex:none;color:var(--tdaily-sub);font-size:18px;line-height:1;transition:transform .15s ease}',
      '.tdaily-set-drawer[open] .tdaily-set-drawer-chev{transform:rotate(90deg)}',
      '.tdaily-set-drawer .tdaily-set-list{border:none;border-radius:0;border-top:1px solid var(--tdaily-line);padding:2px 18px 8px;box-shadow:none}',
      '.tdaily-guide-step{display:flex;gap:11px;margin-top:14px;align-items:flex-start}',
      '.tdaily-guide-no{flex:none;width:24px;height:24px;border-radius:50%;background:var(--tdaily-chip);border:1.5px solid var(--tdaily-line);color:var(--tdaily-accent);font-size:13px;font-weight:700;display:flex;align-items:center;justify-content:center;margin-top:1px}',
      '.tdaily-guide-main{flex:1;min-width:0}',
      '.tdaily-guide-lab{font-weight:700;font-size:14.5px;margin-bottom:7px}',
      '.tdaily-guide-main p{margin:0}',
      '.tdaily-consent .tdaily-pk-input{width:100%;box-sizing:border-box}',
      '.tdaily-consent{border:1px solid var(--tdaily-line);background:var(--tdaily-surface)}',
      '.tdaily-detail-page .tdaily-sheet-btns .tdaily-btn{touch-action:manipulation}',

      /* v0.4.4 谷歌设计全审：对比度AA/44px点击区/字阶收敛/间距刻度/去装饰/流畅 */
      '#tdaily-modal{--tdaily-on-accent:#ffffff}',
      '#tdaily-modal[data-tdaily-theme="nocturne"]{--tdaily-accent2:#8d5f3d;--tdaily-accent3:#4d7064;--tdaily-gold:#816429;}',
      '#tdaily-modal[data-tdaily-theme="cream"]{--tdaily-accent:#36755d;--tdaily-accent2:#985945;--tdaily-accent3:#4f6d81;--tdaily-gold:#80653b;}',
      '#tdaily-modal[data-tdaily-theme="mist"]{--tdaily-accent:#275c89;--tdaily-accent2:#7e4c3c;--tdaily-accent3:#336153;--tdaily-gold:#635835;}',
      '#tdaily-modal[data-tdaily-theme="sakura"]{--tdaily-accent:#994264;--tdaily-accent2:#894d62;--tdaily-accent3:#3a6857;--tdaily-gold:#785a30;}',
      '#tdaily-modal[data-tdaily-theme="celadon"]{--tdaily-accent:#436e60;--tdaily-accent2:#aa4835;--tdaily-accent3:#7f6128;--tdaily-gold:#76643d;}',
      '#tdaily-modal[data-tdaily-theme="peach"]{--tdaily-accent:#2d735a;--tdaily-accent2:#9e5236;--tdaily-accent3:#94546a;--tdaily-gold:#85612a;--tdaily-quote:#995639;}',
      '#tdaily-modal[data-tdaily-theme="bluetears"]{--tdaily-accent2:#276790;--tdaily-accent3:#8c5442;--tdaily-gold:#73603c;}',
      '#tdaily-modal[data-tdaily-theme="pinkgold"]{--tdaily-accent2:#8d5f3d;--tdaily-accent3:#4d7064;--tdaily-gold:#866320;}',
      '#tdaily-modal[data-tdaily-theme="magazine"]{--tdaily-accent2:#995438;--tdaily-accent3:#4d697d;--tdaily-gold:#826129;}',
      '#tdaily-modal[data-tdaily-theme="mint"]{--tdaily-accent2:#9c5925;--tdaily-accent3:#407461;--tdaily-gold:#87652a;}',
      '#tdaily-modal[data-tdaily-theme="warmpaper"]{--tdaily-accent:#7f531c;--tdaily-accent2:#82521d;--tdaily-accent3:#54613b;--tdaily-gold:#785711;--tdaily-quote:#765732;}',
      '#tdaily-modal[data-tdaily-theme="pinkmilk"]{--tdaily-accent:#903e51;--tdaily-accent2:#864738;--tdaily-accent3:#4a5c4c;--tdaily-gold:#70541b;--tdaily-quote:#834656;}',
      '#tdaily-modal[data-tdaily-theme="foggrey"]{--tdaily-accent:#fcf9ee;--tdaily-ink:#fbf9f1;--tdaily-sub:#faf9f3;--tdaily-accent2:#f7faf3;--tdaily-accent3:#f7faf7;--tdaily-gold:#fcf9ee;--tdaily-quote:#faf9f4;--tdaily-on-accent:#2e332b;}',
      '.tdaily-btn-primary{color:var(--tdaily-on-accent)}',
      /* 点击区≥44px，间距防误触 */
      '.tdaily-btn,.tdaily-nav button,.tdaily-period-seg button,.tdaily-sub-seg button,.tdaily-board-seg button,.tdaily-range button,.tdaily-seg-ctl button,.tdaily-years button,.tdaily-rank-go,.tdaily-detail-back,.tdaily-set-drawer-head,.tdaily-theme,.tdaily-board-note button,.tdaily-scan-mini button,.tdaily-model-details summary{min-height:44px}',
      '.tdaily-btn{padding:8px 16px;font-size:14px;line-height:1.5}',
      '.tdaily-nav button{padding:12px 0;font-size:15px}',
      '.tdaily-period-seg button,.tdaily-sub-seg button,.tdaily-board-seg button{padding:12px 4px;font-size:14px}',
      '.tdaily-rank-go{padding:12px 16px;font-size:14px}',
      '.tdaily-detail-back{padding:12px 16px;margin:0 0 12px}',
      '.tdaily-set-drawer-head{padding:12px 16px}',
      '.tdaily-switch{width:52px;height:44px;background:transparent;border:none}',
      '.tdaily-switch:before{content:"";position:absolute;left:2px;top:8px;width:48px;height:28px;border-radius:999px;background:var(--tdaily-track);border:1px solid var(--tdaily-line);box-sizing:border-box}',
      '.tdaily-switch.on{background:transparent}',
      '.tdaily-switch.on:before{background:var(--tdaily-accent);border-color:var(--tdaily-accent)}',
      '.tdaily-switch i{top:10px;left:4px;width:24px;height:24px;box-shadow:none}',
      '.tdaily-switch.on i{transform:translateX(20px)}',
      '.tdaily-switch:active i{transform:scale(.94)}',
      '.tdaily-switch.on:active i{transform:translateX(20px) scale(.94)}',
      '.tdaily-close{width:44px;height:44px}',
      'button.tdaily-chip,.tdaily-chip button{min-height:44px}',
      '.tdaily-kw span{min-height:44px;display:inline-flex;align-items:center}',
      /* 字阶：正文13/14/15三档+展示档，行高1.5，名字不截断 */
      '#tdaily-modal{font-size:14px;line-height:1.5}',
      '.tdaily-axis,.tdaily-board-count,.tdaily-board-date,.tdaily-board-dur small,.tdaily-board-entry-sub,.tdaily-board-foot,.tdaily-board-gap,.tdaily-board-kicker,.tdaily-board-list-title,.tdaily-board-meta,.tdaily-board-name-xlong,.tdaily-board-note,.tdaily-board-rule,.tdaily-board-top,.tdaily-bpod-lab,.tdaily-bpod-medal,.tdaily-bpod-name-long,.tdaily-card-lab,.tdaily-click-hint,.tdaily-concept,.tdaily-cover-cta,.tdaily-cover-hint,.tdaily-cover-lab,.tdaily-excerpt-time,.tdaily-excerpt-who,.tdaily-genre-lab,.tdaily-kw-chip small,.tdaily-kw-ctx,.tdaily-line-meta,.tdaily-line-sub,.tdaily-log,.tdaily-me-badge,.tdaily-model-details summary,.tdaily-my-strip-gap,.tdaily-my-strip-of,.tdaily-orb-cap,.tdaily-orb-sub,.tdaily-pill,.tdaily-pk-area,.tdaily-pk-mini-meta,.tdaily-podium-dur,.tdaily-podium-floors,.tdaily-rank-note,.tdaily-scan-mini,.tdaily-scan-pill,.tdaily-section-sub,.tdaily-seg-note,.tdaily-set-drawer-sub,.tdaily-sheet-lab,.tdaily-streak-pill,.tdaily-theme-desc,.tdaily-theme-group-lab,.tdaily-tier-pill,.tdaily-tier-recent-name,.tdaily-tier-row-min,.tdaily-tier-row-note,.tdaily-tier-row-state,.tdaily-ver{font-size:13px;line-height:1.5}',
      '.tdaily-sub,.tdaily-set-desc,.tdaily-masthead-sub{font-size:14px;line-height:1.5}',
      '.tdaily-masthead-kicker{display:none}',
      '#tdaily-modal[data-tdaily-theme="nocturne"] .tdaily-head:after{content:none}',
      '.tdaily-board-name,.tdaily-rank-name,.tdaily-tier-recent-name{overflow-wrap:anywhere;white-space:normal}',
      /* 间距刻度 4/8/12/16/24/32；删嵌套卡阴影 */
      '.tdaily-body{padding:12px 16px 32px}',
      '.tdaily-card{padding:16px;margin-top:16px;box-shadow:none}',
      '.tdaily-head{padding:12px 64px 0 16px;min-height:56px;box-sizing:border-box}',
      '.tdaily-nav{padding:0 8px;gap:4px}',
      '#tdaily-scan-slot{margin:0 16px}',
      '.tdaily-set-drawer{margin-top:12px;box-shadow:none}',
      '.tdaily-set-drawer .tdaily-set-list{padding:4px 16px 8px}',
      '.tdaily-guide-step{gap:12px;margin-top:16px}',
      '.tdaily-row{padding:12px 0}',
      '.tdaily-card .tdaily-card{box-shadow:none;border:none;padding:0;margin-top:12px}',
      /* 颜色角色与流畅：去大渐变/重阴影，动画≤300ms只动transform/opacity */
      '#tdaily-modal[data-tdaily-theme]{background:var(--tdaily-bg)}',
      '#tdaily-modal .tdaily-card,#tdaily-modal .tdaily-line-card,#tdaily-modal .tdaily-board-wrap,#tdaily-modal .tdaily-cover{box-shadow:none}',
      '.tdaily-btn,.tdaily-theme,.tdaily-line-card,.tdaily-chip,.tdaily-close,.tdaily-seg-ctl button,.tdaily-board-seg button,.tdaily-years button,.tdaily-nav button,.tdaily-range button,.tdaily-period-seg button,.tdaily-sub-seg button,.tdaily-rank-go,.tdaily-detail-back,.tdaily-clickable{transition:transform .18s ease-out,background-color .18s ease,color .18s ease}',
      '.tdaily-btn:active,.tdaily-theme:active,.tdaily-chip:active,.tdaily-close:active,.tdaily-board-seg button:active,.tdaily-nav button:active,.tdaily-period-seg button:active,.tdaily-sub-seg button:active,.tdaily-rank-go:active,.tdaily-detail-back:active{transform:scale(.97)}',
      '.tdaily-switch i{transition:transform .18s ease-out}',
      '.tdaily-nav-ind,.tdaily-range-ind{transition:none}',
      '#tdaily-modal .tdaily-bar,#tdaily-modal .tdaily-kw span,#tdaily-modal .tdaily-titlecard,#tdaily-modal .tdaily-rank-fill,#tdaily-modal .tdaily-thread-fill,#tdaily-modal .tdaily-node,#tdaily-modal .tdaily-orb,#tdaily-modal .tdaily-orb:before{animation:none!important}',
      '@media (prefers-reduced-motion:reduce){#tdaily-modal *,#tdaily-modal *:before,#tdaily-modal *:after{animation:none!important;transition:none!important}}',
      /* 主操作与关闭不滚动可见：头+页签吸顶，详情主按钮吸底（关闭键本就fixed） */
      '.tdaily-head{position:sticky;top:0;z-index:7;background:var(--tdaily-bg)}',
      '.tdaily-nav{position:sticky;top:56px;z-index:7;background:var(--tdaily-bg)}',
      '.tdaily-detail-page .tdaily-sheet-btns{position:sticky;bottom:12px;z-index:6;background:var(--tdaily-surface);border:1px solid var(--tdaily-line);border-radius:999px;padding:4px}',
      '.tdaily-detail-page .tdaily-sheet-btns .tdaily-btn{min-height:48px}',
      /* 颜色不单独表意：开关带状态字已在行内，选中页签加粗+下划指示，进度带百分比文字 */
      '.tdaily-nav button.on{font-weight:700}',
      '.tdaily-period-seg button.on,.tdaily-board-seg button.on{font-weight:700;text-decoration:underline;text-underline-offset:4px}',
      /* v0.4.5 名字完整+排行分批：名字独占一行绝不省略号，看他不挤名字 */
      '.tdaily-rank{align-items:center;gap:12px}',
      '.tdaily-rank-main{flex:1;min-width:0}',
      '.tdaily-rank-name{display:block;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;line-height:1.4}',
      '.tdaily-rank-name-long{font-size:15px}',
      '.tdaily-rank-name-xlong{font-size:14px}',
      '.tdaily-rank-note{display:block;text-align:left;white-space:normal;overflow:visible;text-overflow:clip;margin-top:2px;line-height:1.5}',
      '.tdaily-rank-track{margin-top:8px}',
      '.tdaily-rank-go{min-height:44px;min-width:72px;flex:none;align-self:center}',
      '.tdaily-rank-go.tdaily-pressed{background:var(--tdaily-accent)!important;color:var(--tdaily-on-accent)}',
      '.tdaily-rank-more{display:block;width:100%;min-height:48px;margin-top:16px}',
      '.tdaily-board-name{flex-wrap:wrap;white-space:normal;overflow:visible}',
      '.tdaily-board-name-txt,.tdaily-pk-mini-name,.tdaily-tier-recent-name,.tdaily-cover-name,.tdaily-sheet-heroname{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere}',
      '.tdaily-pk-mini-meta{white-space:normal;overflow:visible;text-overflow:clip}',
      '.tdaily-tier-recent{max-width:96px}',
      '.tdaily-line-ava{width:52px;height:64px;flex:none}',
      /* v0.4.6 流畅优先：删吸顶/吸底（滚动整层重绘）、按钮过渡、按压缩放、大阴影 */
      '.tdaily-head,.tdaily-nav{position:static}',
      '.tdaily-detail-page .tdaily-sheet-btns{position:static;background:transparent;border:none;padding:0}',
      '#tdaily-modal{box-shadow:none}',
      '.tdaily-btn,.tdaily-theme,.tdaily-line-card,.tdaily-chip,.tdaily-close,.tdaily-seg-ctl button,.tdaily-board-seg button,.tdaily-years button,.tdaily-nav button,.tdaily-range button,.tdaily-period-seg button,.tdaily-sub-seg button,.tdaily-rank-go,.tdaily-detail-back,.tdaily-clickable{transition:none}',
      '.tdaily-btn:active,.tdaily-theme:active,.tdaily-chip:active,.tdaily-close:active,.tdaily-board-seg button:active,.tdaily-nav button:active,.tdaily-period-seg button:active,.tdaily-sub-seg button:active,.tdaily-rank-go:active,.tdaily-detail-back:active,.tdaily-cover:active,.tdaily-rank-go:active{transform:none}',
      '.tdaily-pressed{transform:none}',
      '.tdaily-board-refresh-status{margin-top:8px;font-size:13px;line-height:1.5;color:var(--tdaily-sub)}',
      '.tdaily-board-refresh-status[data-kind="ok"]{color:var(--tdaily-accent);font-weight:650}',
      '.tdaily-board-refresh-status[data-kind="err"]{color:var(--tdaily-accent2);font-weight:650}',
      '.tdaily-board-refresh[disabled]{opacity:.65}',
      /* v0.4.7 滚动流畅：单滚动容器、删残留sticky、关滚动锚定防乱跳、封面减重绘 */
      '#tdaily-overlay{overflow:hidden!important}',
      '#tdaily-modal{overflow-anchor:none;scroll-behavior:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;touch-action:pan-y}',
      '.tdaily-body,#tdaily-scan-slot,#tdaily-modal *{overflow-anchor:none}',
      '.tdaily-top-progress{position:static}',
      '.tdaily-log{overflow-y:visible;max-height:none}',
      /* v0.5.2 剧情线名字横排：名字独占一行完整显示，线名在下一行可断行，徽章不挤 */
      '.tdaily-line-main{flex:1;min-width:0}',
      '.tdaily-line-name{display:block;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;line-height:1.4}',
      '.tdaily-line-sub{display:block;white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;line-height:1.5;margin-top:2px}',
      '.tdaily-line-top .tdaily-pill{flex:none;align-self:flex-start}',
      '.tdaily-line-ava{object-fit:cover}',
      '.tdaily-sheet-card{overflow-y:visible;max-height:none}',
      '#tdaily-modal .tdaily-ava,#tdaily-modal .tdaily-bava,#tdaily-modal .tdaily-line-ava,#tdaily-modal .tdaily-title-ava,#tdaily-modal .tdaily-tier-recent .tdaily-ava,#tdaily-modal .tdaily-orb{box-shadow:none}',
      '.tdaily-cover{max-height:54vh;min-height:300px;contain:paint}',
      '.tdaily-cover-shade{top:auto;height:46%}',
      '.tdaily-cover-bg{display:none}',
      '.tdaily-sheet-hero{max-height:50vh;contain:paint}',
      /* 横线固定：删漂移的页签指示线，选中态用按钮下边框（不随滚动跑） */
      '.tdaily-nav-ind{display:none!important}',
      '.tdaily-nav button{border-bottom:2px solid transparent}',
      '.tdaily-nav button.on{border-bottom:2px solid var(--tdaily-accent)}',
      /* v0.5.4 标题横排/诊断隐藏/切页不闪：标题绝不被版本号+更新按钮挤竖 */
      '.tdaily-head{flex-wrap:nowrap}',
      '.tdaily-title{white-space:nowrap!important;flex:none!important;word-break:keep-all}',
      '.tdaily-ver{white-space:nowrap;flex:none}',
      '#tdaily-diag{display:none}',
      '.tdaily-head-btn{flex:none;margin-left:auto}',
      '.tdaily-head .tdaily-btn{white-space:nowrap}',
      '.tdaily-nav button{transition:none!important;transform:none!important}',
      '.tdaily-body{background:var(--tdaily-bg)}',
      /* 纪念日行：头像+完整名字+天数徽章，整行可点进详情，不挤不竖排 */
      '.tdaily-anniv-row{display:flex;align-items:center;gap:12px;min-height:56px;padding:10px 0;border-bottom:1px solid var(--tdaily-line)}',
      '.tdaily-anniv-row:last-child{border-bottom:none}',
      '.tdaily-anniv-ava{width:44px;height:44px;border-radius:50%;object-fit:cover;flex:none;border:2.5px solid var(--tdaily-surface);outline:1.5px solid var(--tdaily-line)}',
      '.tdaily-anniv-ava-fb{width:44px;height:44px;border-radius:50%;flex:none;display:none;align-items:center;justify-content:center;background:var(--tdaily-chip);color:var(--tdaily-accent)}',
      '.tdaily-anniv-main{flex:1;min-width:0}',
      '.tdaily-anniv-name{display:block;font-weight:700;font-size:15px;line-height:1.4;overflow-wrap:anywhere;white-space:normal}',
      '.tdaily-anniv-sub{display:block;color:var(--tdaily-sub);font-size:13px;line-height:1.5;overflow-wrap:anywhere}',
      '.tdaily-anniv-badge{flex:none;background:var(--tdaily-chip);color:var(--tdaily-accent);border:1px solid var(--tdaily-line);border-radius:999px;padding:4px 10px;font-size:13px;font-weight:700;white-space:nowrap}',
      '.tdaily-anniv-chev{flex:none;color:var(--tdaily-sub);font-size:18px}',
      /* v0.6.0 图片：首字占位垫底，图到了盖上；加载中/失败绝不空白 */
      '.tdaily-img-wrap{position:relative;display:inline-flex;flex:none;overflow:hidden;background:var(--tdaily-chip);vertical-align:middle}',
      '.tdaily-img-wrap>img{width:100%!important;height:100%!important;margin:0!important;position:relative;z-index:1;opacity:0}',
      '.tdaily-img-wrap>img.tdaily-img-ok{opacity:1}',
      '.tdaily-img-wrap>.tdaily-img-fb{position:absolute!important;inset:0;width:auto!important;height:auto!important;margin:0!important;display:flex!important;align-items:center;justify-content:center;background:var(--tdaily-chip);color:var(--tdaily-accent);font-family:var(--tdaily-font-title);font-weight:700;z-index:0}',
      '.tdaily-wrap-ava{width:44px;height:44px;border-radius:50%;margin-left:-10px}',
      '.tdaily-wrap-ava:first-child{margin-left:0}',
      '.tdaily-tier-recent .tdaily-wrap-ava{width:54px;height:54px;margin:0}',
      '.tdaily-wrap-line{width:52px;height:64px;border-radius:12px}',
      '.tdaily-wrap-anniv{width:44px;height:44px;border-radius:50%}',
      '.tdaily-wrap-top{width:76px;height:96px;border-radius:14px}',
      '.tdaily-wrap-mem{width:100%;height:118px;border-radius:14px;display:flex}',
      '.tdaily-wrap-title{width:38px;height:38px;border-radius:50%;margin-right:8px;vertical-align:-10px}',
      '.tdaily-cover-fb{display:flex!important;z-index:0;background:linear-gradient(160deg,var(--tdaily-chip),var(--tdaily-peak-bg));color:var(--tdaily-accent)}',
      '.tdaily-cover-img{opacity:0}.tdaily-cover-img.tdaily-img-ok{opacity:1}',
      /* v0.6.0 滑动：滚动中暂停动画、减阴影重绘；不用 content-visibility（安卓 WebView 面板塌陷坑） */
      '#tdaily-modal.tdaily-scrolling *,#tdaily-modal.tdaily-scrolling *::before,#tdaily-modal.tdaily-scrolling *::after{animation-play-state:paused!important;transition:none!important}',
      '#tdaily-modal .tdaily-card,#tdaily-modal .tdaily-line-card,#tdaily-modal .tdaily-mem-card,#tdaily-modal .tdaily-rank{box-shadow:none;contain:layout style}',
      '#tdaily-modal img{image-rendering:auto}',
    ].join('\n');
    return themeCssCache;
  }
  var styleWrittenFor = '';
  function ensureStyle() {
    var el = doc.getElementById(STYLE_ID);
    if (!el) {
      el = doc.createElement('style');
      el.id = STYLE_ID;
      el.textContent = themeCss();
      styleWrittenFor = VERSION;
      (doc.head || doc.documentElement).appendChild(el);
    } else if (styleWrittenFor !== VERSION) {
      el.textContent = themeCss(); // 热更新换新样式；巡逻时不读回大段 textContent 比对
      styleWrittenFor = VERSION;
    }
    try { var hd = doc.head || doc.documentElement; if (hd && hd.lastElementChild !== el) hd.appendChild(el); } catch (e) {}
  }

  // ---------- 面板 ----------
  var ui = { range: 'day', page: 'overview', open: false, updateAvailable: '', updateChecked: false, debugThrowRender: false, year: new Date().getFullYear(), reviewRange: 'week', reviewYear: new Date().getFullYear(), reviewSub: 'stats', rankRange: 'week', rankShow: 30, detail: null }; // range/year 只是当前页渲染上下文，不是全局切换
  var VALID_PAGES = ['overview', 'review', 'rank', 'board', 'settings'];
  function validPage(p) {
    if (p === 'lines') { ui.reviewSub = 'memory'; return 'review'; } // 旧回忆页签迁到回顾·回忆
    if (p === 'hours') { ui.reviewSub = 'hours'; return 'review'; } // 旧时段页签迁到回顾·时段
    return VALID_PAGES.indexOf(p) >= 0 ? p : 'overview';
  }
  var countUpRaf = 0, prevBodyOverflow = null;
  // 独立退出按钮：不依赖面板渲染，内联样式、最高层级，渲染崩/扫描卡都能点
  function ensureEmergencyClose() {
    var btn = doc.getElementById('tdaily-emergency-close');
    if (!btn) {
      btn = doc.createElement('button');
      btn.id = 'tdaily-emergency-close';
      btn.setAttribute('data-no-capture', '1');
      btn.textContent = '✕';
      btn.setAttribute('aria-label', '关闭酒馆日报');
      btn.style.cssText = 'position:fixed!important;top:14px;right:14px;z-index:2147483647!important;' +
        'width:44px;height:44px;min-width:44px;min-height:44px;border-radius:50%;border:1px solid rgba(0,0,0,.12);' +
        'background:rgba(255,255,255,.96);color:#3f342c;font-size:19px;line-height:1;cursor:pointer;' +
        'box-shadow:0 4px 16px rgba(0,0,0,.25);pointer-events:auto!important;touch-action:manipulation;padding:0';
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        forceClosePanel();
      }, true);
      (doc.documentElement || doc.body).appendChild(btn);
    }
    btn.style.display = 'block';
    try { (doc.documentElement || doc.body).appendChild(btn); } catch (e) {} // 永远压在进度条等浮层上面
    ensureForceExit();
    return btn;
  }
  // 独立强制退出：右下角固定小按钮，独立 DOM 挂 body、最高层级、内联样式、capture 点击。
  // 不依赖面板渲染；扫描分片让出主线程保证点击能响应。正常关闭时同步消失。
  function showForceExitToast() {
    try {
      var old = doc.getElementById('tdaily-force-exit-toast');
      if (old) old.remove();
      var el = doc.createElement('div');
      el.id = 'tdaily-force-exit-toast';
      el.textContent = '已强制退出酒馆日报';
      el.style.cssText = 'position:fixed!important;left:50%;bottom:76px;transform:translateX(-50%);' +
        'z-index:2147483647;background:rgba(46,36,28,.94);color:#fff;padding:9px 16px;border-radius:999px;' +
        'font-size:14px;line-height:1.4;pointer-events:none;box-shadow:0 6px 20px rgba(0,0,0,.28)';
      doc.body.appendChild(el);
      setTimeout(function () { try { el.remove(); } catch (e) {} }, 2200);
    } catch (e) {}
    try { if (hostWin.toastr && hostWin.toastr.info) hostWin.toastr.info('已强制退出酒馆日报', '酒馆日报'); } catch (e) {}
  }
  function ensureForceExit() {
    var btn = doc.getElementById('tdaily-force-exit');
    if (!btn) {
      btn = doc.createElement('button');
      btn.id = 'tdaily-force-exit';
      btn.setAttribute('data-no-capture', '1');
      btn.textContent = '强制退出';
      btn.setAttribute('aria-label', '强制退出酒馆日报');
      btn.style.cssText = 'position:fixed!important;right:14px;bottom:calc(14px + env(safe-area-inset-bottom,0px));' +
        'z-index:2147483647!important;min-width:76px;min-height:40px;padding:8px 14px;border-radius:999px;' +
        'border:1px solid rgba(120,45,35,.35);background:rgba(255,248,245,.97);color:#8a3324;' +
        'font-size:14px;font-weight:700;line-height:1;cursor:pointer;pointer-events:auto!important;' +
        'touch-action:manipulation;box-shadow:0 6px 20px rgba(0,0,0,.28)';
      btn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        forceClosePanel(true);
      }, true);
      (doc.documentElement || doc.body).appendChild(btn);
    }
    btn.style.display = 'block';
    try { (doc.documentElement || doc.body).appendChild(btn); } catch (e) {}
    return btn;
  }
  function showErrorBar(msg) {
    try {
      ensureStyle();
      var bar = doc.getElementById('tdaily-error-bar');
      if (!bar) {
        bar = doc.createElement('div');
        bar.id = 'tdaily-error-bar';
        doc.body.appendChild(bar);
      }
      bar.innerHTML = '<span style="flex:1">日报出了一点问题：' + esc(msg) + '。点右边退出不会卡住，重新打开就好。</span>' +
        '<button id="tdaily-error-close">退出日报</button>';
      bar.style.display = 'flex';
      var cb = doc.getElementById('tdaily-error-close');
      if (cb) cb.addEventListener('click', function () { forceClosePanel(); });
      ensureEmergencyClose();
    } catch (e) {}
  }
  function hideErrorBar() {
    var bar = doc.getElementById('tdaily-error-bar');
    if (bar) bar.remove();
  }
  // capture 委托：点到退出按钮 id 就关，不依赖面板内部绑定
  // 关闭守卫按版本换新：旧闭包的 forceClosePanel 关的是旧 ui，热更新后必须换成新版
  if (hostWin.__tavernDailyCloseGuard !== VERSION) {
    try { if (hostWin.__tavernDailyCloseHandler) doc.removeEventListener('click', hostWin.__tavernDailyCloseHandler, true); } catch (e) {}
    hostWin.__tavernDailyCloseGuard = VERSION;
    hostWin.__tavernDailyCloseHandler = function (e) {
      var t = e.target;
      if (t && (t.id === 'tdaily-emergency-close' || t.id === 'tdaily-close' || t.id === 'tdaily-error-close' || t.id === 'tdaily-force-exit')) {
        e.preventDefault(); e.stopPropagation();
        forceClosePanel(t.id === 'tdaily-force-exit');
      }
    };
    doc.addEventListener('click', hostWin.__tavernDailyCloseHandler, true);
  }
  // 全局错误兜底（只装一次）：面板开着时出错显示人话错误条，绝不白屏卡死
  if (!hostWin.__tavernDailyErrGuard) {
    hostWin.__tavernDailyErrGuard = true;
    hostWin.addEventListener('error', function (e) {
      try {
        if (ui.open) { log('全局错误捕获：' + (e.message || '未知')); showErrorBar(e.message || '未知错误'); }
      } catch (err) {}
    });
    hostWin.addEventListener('unhandledrejection', function (e) {
      try {
        if (ui.open) {
          var m = e.reason && e.reason.message ? e.reason.message : String(e.reason || '未知');
          log('未处理拒绝捕获：' + m); showErrorBar(m);
        }
      } catch (err) {}
    });
  }
  function forceClosePanel(forced) {
    var wasOpen = ui.open || !!doc.getElementById('tdaily-overlay');
    if (wasOpen) { // 关面板强制存快照，下次点开秒显上次数据不归零
      try {
        var bodySnap = doc.getElementById('tdaily-body');
        if (bodySnap && bodySnap._lastPageHtml && ui.page === 'overview' && !ui.detail) saveOpenSnapshot(bodySnap._lastPageHtml, true);
        saveSnapshot();
      } catch (e) {}
    }
    if (scanState.running && !scanState.backfill) {
      try { scanState.stop = true; scanState.stopReason = 'close'; } catch (e) {} // 常规扫描停，后台补全继续（绝不连带暂停）
    }
    backfillPaused = false; // 关面板不是暂停补全，关了继续补
    backfillQueued = false;
    // 关闭红线：更新中关面板立刻取消下载、拆进度条，绝不留浮层挡路
    try {
      ui._updateCancelled = true;
      if (ui._updateAbort) ui._updateAbort.abort();
      ui._updateAbort = null; ui._updating = false;
      doc.querySelectorAll('#tdaily-update-progress').forEach(function (el) { el.remove(); });
      ui._updateProgress = null;
    } catch (e) {}
    if (countUpRaf) { try { hostWin.cancelAnimationFrame(countUpRaf); } catch (e) {} countUpRaf = 0; }
    hideErrorBar();
    // 同 id 重复节点全清：只删第一个时第二份 overlay 会留在下面成叠影、还会压住详情层
    ['tdaily-emergency-close', 'tdaily-force-exit', 'tdaily-overlay', 'tdaily-char-sheet', 'td-emergency-close', 'td-force-exit', 'td-overlay', 'td-char-sheet'].forEach(function (id) {
      doc.querySelectorAll('#' + id).forEach(function (el) { el.remove(); });
    });
    if (prevBodyOverflow !== null) {
      try { doc.body.style.overflow = prevBodyOverflow; } catch (e) {}
      prevBodyOverflow = null;
    }
    ui.open = false;
    ui.detail = null; // 关面板清详情状态
    if (forced && wasOpen) showForceExitToast();
    if (wasOpen) {
      try { if (settings.hdImages !== false) hdStart(); } catch (e) {}
      setTimeout(function () {
        if (destroyed || ui.open) return;
        scheduleIdleBackfill(300); // 关面板立刻接着补
        if (!forced) { maybeScan({}); checkUpdate(false); }
      }, 500);
    }
  }
  var RANGE_LABEL = { day: '今日', week: '本周', month: '本月', year: '今年' };
  function rangeLabel() {
    if (ui.range !== 'year') return RANGE_LABEL[ui.range];
    if (ui.year === 'all') return '这些年';
    if (Number(ui.year) === new Date().getFullYear()) return '今年';
    return ui.year + ' 年';
  }
  // v0.6.0 图片策略：列表缩略图快速出（首屏 eager、其余 lazy+低优先级），
  // 大图/封面先缩略图再渐进原图；失败重试缩略图→原图→首字占位，绝不空白。
  function imgInitial(name) {
    var t = String(name || '').replace(/^[\s\p{Extended_Pictographic}\uFE0F]+/u, '');
    return esc((t || String(name || '酒')).slice(0, 1) || '酒');
  }
  function imgWrapCls(cls) {
    if (cls === 'tdaily-line-ava') return 'tdaily-wrap-line';
    if (cls === 'tdaily-anniv-ava') return 'tdaily-wrap-anniv';
    if (cls === 'tdaily-topimg') return 'tdaily-wrap-top';
    if (cls === 'tdaily-mem-ava') return 'tdaily-wrap-mem';
    if (cls === 'tdaily-title-ava') return 'tdaily-wrap-title';
    return 'tdaily-wrap-ava';
  }
  function imgDims(cls) {
    if (cls === 'tdaily-line-ava') return 'width="52" height="64" ';
    if (cls === 'tdaily-anniv-ava' || cls === 'tdaily-ava') return 'width="44" height="44" ';
    if (cls === 'tdaily-topimg') return 'width="76" height="96" ';
    if (cls === 'tdaily-title-ava') return 'width="38" height="38" ';
    return '';
  }
  hostWin.__tdailyImgLoad = function (im) {
    try {
      if (!im) return;
      im.classList.add('tdaily-img-ok');
      delete im.dataset.tdailyImgBad;
      if (im.naturalWidth && im.naturalWidth < 420 && im.dataset.tdailyBig) im.classList.add('tdaily-img-lowres');
      var orig = im.dataset.tdailyOrig;
      if (orig && !im.dataset.tdailyOrigDone && im.getAttribute('src') !== orig) {
        // 滚动中不抢帧换原图：停稳后再渐进
        if (panelScrolling()) {
          setTimeout(function () { if (im.isConnected) hostWin.__tdailyImgLoad(im); }, 450);
          return;
        }
        im.dataset.tdailyOrigDone = '1';
        var o = new hostWin.Image();
        o.onload = function () { if (im.isConnected) { im.src = orig; im.classList.remove('tdaily-img-lowres'); } };
        o.onerror = function () { /* 原图失败保留缩略图，不空白 */ };
        o.src = orig;
      }
    } catch (e) {}
  };
  hostWin.__tdailyImgErr = function (im) {
    try {
      if (!im) return;
      var step = Number(im.dataset.tdailyRetry || 0);
      var thumb = im.dataset.tdailyThumb || '';
      var orig = im.dataset.tdailyOrig || '';
      im.dataset.tdailyRetry = String(step + 1);
      if (step === 0 && thumb) {
        // 缩略图瞬时失败重试一次（加标记绕过坏缓存）
        setTimeout(function () { if (im.isConnected) im.src = thumb + (thumb.indexOf('?') >= 0 ? '&' : '?') + '_tdr=1'; }, 500);
      } else if (step === 1 && orig && im.getAttribute('src') !== orig) {
        // 缩略图服务对个别文件失败时原图兜底（空白头像真凶之一）
        im.dataset.tdailyOrigDone = '1';
        im.src = orig;
      } else if (step === 2 && thumb && im.getAttribute('src') !== thumb) {
        im.src = thumb;
      } else {
        im.dataset.tdailyImgBad = '1';
        im.classList.remove('tdaily-img-ok');
        im.style.display = 'none'; // 首字占位垫底露出，绝不空白
      }
    } catch (e) {}
  };
  function avatarImg(avatar, name, cls, fbCls, big, eager) {
    var ini = imgInitial(name);
    if (!avatar || String(avatar).indexOf('group:') === 0) {
      return '<span class="tdaily-img-wrap ' + imgWrapCls(cls) + '"><span class="' + fbCls + ' tdaily-img-fb" aria-hidden="true">' + ini + '</span></span>';
    }
    var thumb = '/thumbnail?type=avatar&file=' + encodeURIComponent(avatar);
    var orig = '/characters/' + encodeURIComponent(avatar);
    // 大图也先缩略图秒出，再渐进原图；小头像只缩略图，失败才原图兜底
    return '<span class="tdaily-img-wrap ' + imgWrapCls(cls) + '">' +
      '<span class="' + fbCls + ' tdaily-img-fb" aria-hidden="true">' + ini + '</span>' +
      '<img class="' + cls + '" src="' + thumb + '" alt="" ' + imgDims(cls) +
      (eager ? 'loading="eager" fetchpriority="high" ' : 'loading="lazy" fetchpriority="low" ') +
      'decoding="async" draggable="false" data-tdaily-thumb="' + thumb + '"' +
      (big ? ' data-tdaily-big="1" data-tdaily-orig="' + orig + '"' : ' data-tdaily-orig="' + orig + '"') +
      ' onload="window.__tdailyImgLoad&&window.__tdailyImgLoad(this)"' +
      ' onerror="window.__tdailyImgErr&&window.__tdailyImgErr(this)"></span>';
  }
  // 海报封面：首字占位+渐变垫底（绝不空白），缩略图 eager 秒出，再渐进原图，失败重试
  function posterImgs(avatar, name) {
    var ini = imgInitial(name);
    if (!avatar || String(avatar).indexOf('group:') === 0) {
      return '<span class="tdaily-cover-fb" style="display:flex" aria-hidden="true">' + ini + '</span>';
    }
    var thumb = '/thumbnail?type=avatar&file=' + encodeURIComponent(avatar);
    var orig = '/characters/' + encodeURIComponent(avatar);
    return '<div class="tdaily-cover-bg" aria-hidden="true"></div>' +
      '<span class="tdaily-cover-fb" aria-hidden="true">' + ini + '</span>' +
      '<img class="tdaily-cover-img" src="' + thumb + '" alt="" loading="eager" decoding="async" fetchpriority="high" draggable="false"' +
      ' data-tdaily-big="1" data-tdaily-thumb="' + thumb + '" data-tdaily-orig="' + orig + '"' +
      ' onload="window.__tdailyImgLoad&&window.__tdailyImgLoad(this)"' +
      ' onerror="window.__tdailyImgErr&&window.__tdailyImgErr(this)">';
  }
  function charAttrs(avatar, name) {
    // 终极笨办法：内联 onclick 自带点击，切周期/切页重渲染出的新封面不用等绑定时机；
    // 委托和直绑保留兜底，openCharDetail 内双发去重只开一次
    return ' data-tdaily-action="char-detail" data-tdaily-avatar="' + esc(avatar || '') +
      '" data-tdaily-name="' + esc(name || '') + '" role="button" title="点开看陪伴详情"' +
      ' onclick="return window.__tdailyOpenChar&&window.__tdailyOpenChar(this,event)"';
  }
  function rangeTitle() {
    var now = new Date();
    if (ui.range === 'day') return (now.getMonth() + 1) + '月' + now.getDate() + '日 · 星期' + '日一二三四五六'[now.getDay()];
    if (ui.range === 'week') return '这一周';
    if (ui.range === 'month') return now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月';
    return ui.year === 'all' ? '有数据以来' : (ui.year || now.getFullYear()) + ' 年';
  }
  function setRenderRange(range, yearSel) {
    ui.range = range;
    if (yearSel !== undefined) ui.year = yearSel;
  }
  function reviewPeriodLabel() {
    if (ui.reviewRange === 'week') return '本周';
    if (ui.reviewRange === 'month') return '本月';
    if (ui.reviewRange === 'all') return '全部';
    var curY = new Date().getFullYear();
    return Number(ui.reviewYear) === curY ? '今年' : ui.reviewYear + ' 年';
  }
  function rankPeriodLabel() {
    return { day: '今日', week: '本周', month: '本月', year: '今年', all: '全部' }[ui.rankRange] || '本周';
  }
  function reviewSegHtml() {
    var opts = [['week', '本周'], ['month', '本月'], ['year', '按年'], ['all', '全部']];
    var seg = '<div class="tdaily-period-seg" role="tablist" aria-label="回顾周期">' + opts.map(function (o) {
      return '<button class="' + (ui.reviewRange === o[0] ? 'on' : '') + '" data-tdaily-review-range="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div>';
    if (ui.reviewRange !== 'year') return seg;
    var curY = new Date().getFullYear();
    var years = availableYears();
    if (years.indexOf(curY) < 0) years = [curY].concat(years);
    return seg + '<div class="tdaily-year-chips">' + years.map(function (y) {
      var lab = y === curY ? '今年' : y === curY - 1 ? '去年' : y === curY - 2 ? '前年' : y + '年';
      return '<button class="' + (String(ui.reviewYear) === String(y) ? 'on' : '') + '" data-tdaily-review-year="' + y + '">' + lab + '</button>';
    }).join('') + '</div>';
  }
  function reviewSubSegHtml() {
    var opts = [['stats', '统计'], ['hours', '时段'], ['memory', '回忆']];
    return '<div class="tdaily-sub-seg" role="tablist" aria-label="回顾分区">' + opts.map(function (o) {
      return '<button class="' + (ui.reviewSub === o[0] ? 'on' : '') + '" data-tdaily-review-sub="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  function rankSegHtml() {
    var opts = [['day', '今日'], ['week', '本周'], ['month', '本月'], ['year', '今年'], ['all', '全部']];
    return '<div class="tdaily-period-seg" role="tablist" aria-label="角色排行周期">' + opts.map(function (o) {
      return '<button class="' + (ui.rankRange === o[0] ? 'on' : '') + '" data-tdaily-rank-range="' + o[0] + '">' + o[1] + '</button>';
    }).join('') + '</div>';
  }
  function bigDurHtml(minutes) {
    var min = Math.round(minutes);
    if (min < 60) return min + '<small>分钟</small>';
    var h = Math.floor(min / 60), m = min % 60;
    return h + '<small>小时</small>' + (m ? m + '<small>分钟</small>' : '');
  }
  function emptyArt() {
    return '<svg class="tdaily-empty-art" width="120" height="84" viewBox="0 0 120 84" fill="none" aria-hidden="true">' +
      '<path d="M78 12a26 26 0 1 0 14 44A30 30 0 0 1 78 12z" stroke="var(--tdaily-gold)" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M30 22v10M25 27h10" stroke="var(--tdaily-accent)" stroke-width="2" stroke-linecap="round"/>' +
      '<path d="M98 52v8M94 56h8" stroke="var(--tdaily-accent2)" stroke-width="2" stroke-linecap="round"/>' +
      '<circle cx="46" cy="58" r="2.4" fill="var(--tdaily-gold)"/><circle cx="18" cy="48" r="1.8" fill="var(--tdaily-accent)"/>' +
      '<path d="M14 74h92" stroke="var(--tdaily-line)" stroke-width="2" stroke-linecap="round"/></svg>';
  }
  function extractFailed() {
    return scanState.listFail > 0 || scanState.readFail > 0 ||
      (scanState.lastRun > 0 && scanState.soloFound === 0 && scanState.total > 0);
  }
  // ---------- 段位与 PK 码（纯本地，零服务器） ----------
  // 段位 = 累计陪伴的长期身份（称号看这段时间怎么聊，两回事）
  // 段位配置表（唯一出处）：名字+小注+门槛，改名只改这里和 TIER_NAME_MAP
  var RANK_TIERS = [
    { min: 0, name: '潜水小透明', note: '先看看你们聊什么' },
    { min: 60, name: '冒泡选手', note: '偶尔冒个泡，证明还在' },
    { min: 300, name: '接话选手', note: '接得上话了' },
    { min: 600, name: '话匣子选手', note: '一开口就停不下来' },
    { min: 1500, name: '聊天热身完毕', note: '手热了，正式开聊' },
    { min: 3000, name: '键盘冒烟', note: '打字快到冒烟' },
    { min: 6000, name: '越聊越精神', note: '越聊越来劲' },
    { min: 9000, name: '聊天永动机', note: '不用充电，越聊越精神' },
    { min: 15000, name: '夜聊常驻嘉宾', note: '夜里总有你' },
    { min: 24000, name: '聊到天亮的人', note: '天不亮不下线' },
    { min: 42000, name: '天亮了还不睡', note: '天都亮了，还在聊' },
    { min: 60000, name: '人形打字机', note: '字多到像台机器' },
    { min: 90000, name: '打字机成精', note: '打字机都成精了' },
    { min: 120000, name: '酒馆话事人', note: '这酒馆你说了算' },
    { min: 180000, name: '酒馆活化石', note: '酒馆的历史，你都在场' }
  ];
  // 旧段位名全部映射到聊天套（按旧门槛对应档位；段位本就按累计时长重算）
  var TIER_NAME_MAP = {
    '初来乍到': '潜水小透明', '初访客': '潜水小透明', '推门客': '潜水小透明',
    '酒馆常客': '冒泡选手', '座上客': '冒泡选手', '吧台熟脸': '冒泡选手', '小坐客': '冒泡选手',
    '熟客': '话匣子选手', '知音客': '话匣子选手', '靠窗常客': '话匣子选手', '常来客': '话匣子选手',
    '包间贵客': '键盘冒烟', '雅间上宾': '键盘冒烟', '雅间留座': '键盘冒烟',
    '镇店之宝': '聊天永动机', '镇店之光': '聊天永动机', '掌柜的贵客': '聊天永动机', '贵客': '聊天永动机',
    '老板娘的自己人': '聊到天亮的人', '酒馆家人': '聊到天亮的人', '后院自己人': '聊到天亮的人', '知音': '聊到天亮的人',
    '酒馆传说': '人形打字机', '酒馆传奇': '人形打字机', '酒馆活招牌': '人形打字机',
    '半个掌柜': '酒馆话事人'
  };
  function mapTierName(name) { return TIER_NAME_MAP[String(name || '')] || String(name || ''); }
  function computeRankTier(totalMinutes) {
    var idx = 0;
    RANK_TIERS.forEach(function (t, i) { if (totalMinutes >= t.min) idx = i; });
    var cur = RANK_TIERS[idx], next = RANK_TIERS[idx + 1] || null;
    return {
      name: cur.name, level: idx, totalMinutes: totalMinutes,
      next: next ? next.name : '', nextMin: next ? next.min : 0,
      remainMin: next ? Math.max(0, next.min - totalMinutes) : 0,
      progress: next ? Math.min(1, Math.max(0, (totalMinutes - cur.min) / (next.min - cur.min))) : 1
    };
  }
  var TIER_COLORS = ['#b8a88f', '#7fb069', '#5da88c', '#4f9da6', '#e08a63', '#d97b6c', '#c99a3f', '#d97b9c', '#9b7bc0', '#8b7bb8', '#6c63a6', '#b8860b', '#a86a3a', '#8a5a2b', '#7a4a2b'];
  function tierThresholdText(t) {
    return t.min <= 0 ? '刚进门' : '累计 ' + Math.round(t.min / 60) + ' 小时';
  }
  function tierLadderHtml(st) {
    var curLevel = st.rankTier.level;
    var rowHtml = function (t, i) {
      var state = i === curLevel ? '你在这里' : i < curLevel ? '已拿到' : '还没到';
      return '<div class="tdaily-tier-row' + (i === curLevel ? ' on' : '') + (i < curLevel ? ' done' : '') + '">' +
        '<span class="tdaily-tier-dot" style="background:' + TIER_COLORS[i % TIER_COLORS.length] + '"></span>' +
        '<span class="tdaily-tier-row-main"><span class="tdaily-tier-row-name">' + esc(t.name) + '</span>' +
        '<span class="tdaily-tier-row-note">' + esc(t.note || '') + '</span></span>' +
        '<span class="tdaily-tier-row-min">' + tierThresholdText(t) + '</span>' +
        '<span class="tdaily-tier-row-state">' + state + '</span></div>';
    };
    // 15 档默认只露当前档附近（前后各 2 档），点开看全部，总览不被阶梯撑长
    var from = Math.max(0, Math.min(curLevel - 2, RANK_TIERS.length - 5));
    var near = RANK_TIERS.slice(from, from + 5).map(function (t, k) { return rowHtml(t, from + k); }).join('');
    var all = RANK_TIERS.map(rowHtml).join('');
    return '<div class="tdaily-tier-ladder" id="tdaily-tier-ladder">' +
      '<div class="tdaily-card-lab" style="margin-top:14px">段位阶梯（共 ' + RANK_TIERS.length + ' 档，按累计陪伴时长）</div>' +
      '<div class="tdaily-concept">段位看累计陪了多久，是长期身份；称号看这段时间怎么聊，会变。</div>' +
      near +
      '<details class="tdaily-pk-details tdaily-tier-all"><summary>查看全部 ' + RANK_TIERS.length + ' 档</summary>' + all + '</details></div>';
  }
  var PK_KEY = 'tavern_daily_pk_v1';
  // 排行榜身份：随机匿名 playerId 存在设置里，昵称只是显示名。
  // 改名不丢排名；换设备/清浏览器数据会当新人（id 没了认不出来）。
  function newPlayerId() {
    var rand = '';
    try {
      var buf = new Uint8Array(12);
      (hostWin.crypto || crypto).getRandomValues(buf);
      buf.forEach(function (b) { rand += ('0' + b.toString(16)).slice(-2); });
    } catch (e) {
      rand = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now().toString(36);
    }
    return 'p_' + rand.slice(0, 32);
  }
  function cleanAliases(list, currentName) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (a) {
      var name = String(a || '').trim().slice(0, 24);
      var key = name.toLowerCase();
      if (!name || seen[key] || name === String(currentName || '').trim()) return;
      seen[key] = 1; out.push(name);
    });
    return out.slice(-8); // 只留最近 8 个曾用名
  }
  function playerFp(id) { return id ? hashStr(String(id)) : ''; } // 榜单只回传指纹，不回传原始 id，防冒充
  function loadPk() {
    var stored = {};
    try {
      var raw = hostWin.localStorage.getItem(PK_KEY);
      if (raw) { var d = JSON.parse(raw); if (d && typeof d === 'object') stored = d; }
    } catch (e) {}
    var name = stored.name || '酒馆常客#' + (1000 + Math.floor(Math.random() * 9000));
    var playerId = settings.pkPlayerId || stored.playerId || '';
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(playerId)) playerId = newPlayerId();
    var aliases = cleanAliases(settings.pkAliases || stored.aliases || [], name);
    var pk = { name: name, friends: Array.isArray(stored.friends) ? stored.friends : [],
      playerId: playerId, aliases: aliases };
    if (settings.pkPlayerId !== playerId || JSON.stringify(settings.pkAliases || []) !== JSON.stringify(aliases) || !stored.name) {
      settings.pkPlayerId = playerId; settings.pkAliases = aliases; saveSettings();
      savePk(pk);
    }
    return pk;
  }
  function savePk(d) {
    try {
      hostWin.localStorage.setItem(PK_KEY, JSON.stringify({
        name: d.name, friends: d.friends || [], playerId: d.playerId || '', aliases: d.aliases || []
      }));
    } catch (e) {}
    if (d.playerId) { settings.pkPlayerId = d.playerId; settings.pkAliases = d.aliases || []; saveSettings(); }
  }
  // v0.5.9 身份多处备份：以前 playerId/昵称/同意只存 localStorage，
  // 有的手机清缓存/换浏览器/配额满写不进去，榜单就当新人重新引导起昵称。
  // 现在同步备份到 IndexedDB identity_v1，启动时自动恢复并上榜。
  function identitySnapshot() {
    var pk = null;
    try { var raw = hostWin.localStorage.getItem(PK_KEY); if (raw) pk = JSON.parse(raw); } catch (e) {}
    pk = pk || {};
    return { playerId: settings.pkPlayerId || pk.playerId || '', name: pk.name || '',
      aliases: settings.pkAliases || pk.aliases || [], consent: settings.pkConsent || '',
      pkAuto: !!settings.pkAuto, at: Date.now() };
  }
  function backupIdentity() {
    try { var snap = identitySnapshot(); if (snap.playerId) idbPut('identity_v1', snap).catch(function () {}); } catch (e) {}
  }
  function applyIdentity(snap) {
    if (!snap || !snap.playerId || !/^[A-Za-z0-9_-]{8,64}$/.test(snap.playerId)) return false;
    var changed = false;
    if (settings.pkPlayerId !== snap.playerId) { settings.pkPlayerId = snap.playerId; changed = true; }
    if (snap.aliases && snap.aliases.length) { settings.pkAliases = cleanAliases(snap.aliases, snap.name); changed = true; }
    if (snap.consent === 'yes' && settings.pkConsent !== 'yes') { settings.pkConsent = 'yes'; settings.pkAuto = true; changed = true; }
    if (snap.consent === 'no' && !settings.pkConsent) { settings.pkConsent = 'no'; changed = true; }
    var cur = {};
    try { var raw = hostWin.localStorage.getItem(PK_KEY); if (raw) cur = JSON.parse(raw) || {}; } catch (e) {}
    if (snap.name && (!cur.name || /^酒馆常客#\d+$/.test(cur.name))) { cur.name = snap.name; changed = true; }
    cur.playerId = snap.playerId;
    if (snap.aliases) cur.aliases = cleanAliases(snap.aliases, cur.name);
    try { hostWin.localStorage.setItem(PK_KEY, JSON.stringify(cur)); } catch (e) {}
    if (changed) saveSettings();
    return changed;
  }
  function restoreIdentity() {
    // 旧键全迁移：localStorage 各种历史键名 + IndexedDB 备份
    var keys = ['tavern_daily_pk', 'tdaily_pk_v1', 'tdaily_pk', 'tavern_daily_identity_v1'];
    keys.forEach(function (k) {
      try { var raw = hostWin.localStorage.getItem(k); if (raw) applyIdentity(JSON.parse(raw)); } catch (e) {}
    });
    ['tavern_daily_settings', 'tdaily_settings_v1', 'tdaily_settings'].forEach(function (k) {
      try { var raw = hostWin.localStorage.getItem(k); if (!raw) return; var o = JSON.parse(raw);
        if (o && (o.pkPlayerId || o.pkConsent)) applyIdentity({ playerId: o.pkPlayerId, aliases: o.pkAliases, consent: o.pkConsent, pkAuto: o.pkAuto });
      } catch (e) {}
    });
    return idbGet('identity_v1').then(function (snap) {
      var changed = applyIdentity(snap);
      if (changed) {
        log('榜单身份已从备份恢复：' + (snap.name || '') + (settings.pkConsent === 'yes' ? '，自动上榜' : ''));
        if (typeof ui !== 'undefined' && ui.open && ui.page === 'board') { renderBody(); loadPkBoardUi(); }
        else if (settings.pkConsent === 'yes' && settings.pkAuto) reportPkAuto();
      } else backupIdentity();
      return changed;
    }).catch(function () { backupIdentity(); return false; });
  }
  function b64Encode(str) {
    var bytes = unescape(encodeURIComponent(str));
    var b64 = typeof btoa !== 'undefined' ? btoa(bytes) : '';
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64Decode(s) {
    var b64 = String(s).replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    return decodeURIComponent(escape(atob(b64)));
  }
  function encodePk(data) {
    var payload = {
      v: 1, name: String(data.name || '酒馆常客').slice(0, 20),
      today: Math.round(data.today || 0), week: Math.round(data.week || 0),
      total: Math.round(data.total || 0), tier: mapTierName(data.tier || ''),
      // 只带身份指纹不带原始 id：朋友导入新码能认出是同一个人改了名，又不能拿去冒充上榜
      fp: String(data.fp || (data.playerId ? playerFp(data.playerId) : '')).slice(0, 40),
      at: data.at || Date.now()
    };
    var body = b64Encode(JSON.stringify(payload));
    return 'TD1.' + body + '.' + hashStr(body);
  }
  function decodePk(code) {
    var m = String(code || '').trim().match(/TD1\.([A-Za-z0-9_-]+)\.([A-Za-z0-9.]+)/);
    if (!m) return null;
    if (hashStr(m[1]) !== m[2]) return null;
    try {
      var d = JSON.parse(b64Decode(m[1]));
      if (!d || d.v !== 1 || typeof d.today !== 'number') return null;
      d.tier = mapTierName(d.tier || ''); // 旧 PK 码段位映射新名
      d.fp = String(d.fp || ''); // 旧码没有指纹，兼容导入
      delete d.top; // 最长陪伴对象不进榜单数据
      return d;
    } catch (e) { return null; }
  }
  function pkLeaderboard(me, friends) {
    var rows = [{ name: me.name, today: me.today, week: me.week, total: me.total, tier: me.tier, fp: me.fp || '', isMe: true }]
      .concat((friends || []).map(function (f, i) {
        return { name: f.name, today: f.today, week: f.week, total: f.total, tier: f.tier, fp: f.fp || '', isMe: false, idx: i };
      }));
    rows.sort(function (a, b) { return b.today - a.today || b.total - a.total; });
    return rows;
  }
  var pkStatsCache = { at: 0, data: null };
  function myPkData() {
    var now = Date.now();
    if (pkStatsCache.data && now - pkStatsCache.at < 60000 && pkStatsCache.cacheAt === cache.updatedAt) {
      return pkStatsCache.data;
    }
    var day = computeStats('day', now); // 日档顺带建好派生缓存
    // 今日/本周/本月全部从 dailyMinutes 求和，与总览大数字同一口径；
    // 累计=实算+待补估算，与段位同一口径
    var daily = derivedCache.dailyMinutes || {};
    function sumDays(fromTs, toTs) {
      var sum = 0, t = fromTs;
      while (t <= toTs) { sum += daily[dateKey(t)] || 0; t += 86400000; }
      return sum;
    }
    var weekMinutes = sumDays(rangeBounds('week', now).start, now);
    var monthMinutes = sumDays(rangeBounds('month', now).start, now);
    var totalMinutes = derivedCache.allMinutes;
    if (true) { // 累计明显小于上次完整记录时 PK 也不许把小数据报上榜（696顶830教训）
      var snapPk = loadSnapshot();
      if (snapPk && snapPk.allMinutes >= 600 && snapPk.allMinutes > totalMinutes * 1.03) totalMinutes = snapPk.allMinutes;
      else if (scanState.running || Object.keys(cache.pending || {}).length) {
        if (snapPk && snapPk.allMinutes > totalMinutes) totalMinutes = snapPk.allMinutes;
      }
      // 还没有快照时，用榜上自己那行的累计兜底显示（服务器上还是完整成绩）
      try {
        var pkSelf = loadPk(), selfFp = playerFp(pkSelf.playerId);
        var totalRows = (pkAutoState.boardCache && pkAutoState.boardCache.total) || [];
        totalRows.forEach(function (r) {
          if (r && ((selfFp && r.fp === selfFp) || r.name === pkSelf.name) && r.total > totalMinutes) totalMinutes = r.total;
        });
      } catch (e) {}
    }
    var topName = derivedCache.topName;
    var pk = loadPk();
    var data = {
      name: pk.name, playerId: pk.playerId, aliases: pk.aliases, fp: playerFp(pk.playerId),
      today: Math.round(daily[dateKey(now)] || 0), week: Math.round(weekMinutes), month: Math.round(monthMinutes),
      total: Math.round(totalMinutes), tier: computeRankTier(totalMinutes).name,
      top: topName, at: now
    };
    pkStatsCache = { at: now, cacheAt: cache.updatedAt, data: data };
    return data;
  }
  // 自动 PK 排行榜客户端：默认关，地址空=未启用；失败静默只记日志
  function pkServerBase() {
    return String(settings.pkServer || '').trim().replace(/\/+$/, '');
  }
  function pkReportPayload(me) {
    var pk = loadPk();
    return {
      id: me.playerId || pk.playerId, name: me.name,
      aliases: cleanAliases(me.aliases || pk.aliases, me.name),
      today: me.today, week: me.week, month: me.month || 0, total: me.total,
      tier: mapTierName(me.tier), date: dateKey(Date.now()), monthKey: dateKey(Date.now()).slice(0, 7)
    }; // 只上报匿名 id/昵称/曾用名/时长/段位，不报最长陪伴对象和聊天内容
  }
  var pkAutoState = {
    lastReport: 0, lastReportToday: null, lastReportTotal: null, lastReportDate: '',
    boardRange: 'today', boardRows: null, boardChampion: null, boardError: '', boardLoading: false,
    boardCache: {}, boardChampionCache: {}, boardFetchedAt: {}, lastManualRefresh: 0, refreshing: false,
    refreshMsg: '', refreshMsgKind: '', refreshSeq: 0
  };
  var PK_REPORT_GAP = 2 * 60000; // 小圈子使用：自动上报最多每 2 分钟一次
  var PK_BOARD_CACHE = 30000; // 榜单缓存 30 秒（读额度宽裕）
  var PK_MANUAL_REFRESH_GAP = 10000; // 手动刷新立刻拉最新榜
  function resetPkAutoThrottle() {
    pkAutoState.lastReport = 0; pkAutoState.lastReportToday = null; pkAutoState.lastReportTotal = null; pkAutoState.lastReportDate = '';
    pkAutoState.boardRows = null; pkAutoState.boardChampion = null;
    pkAutoState.boardCache = {}; pkAutoState.boardChampionCache = {}; pkAutoState.boardFetchedAt = {};
    pkAutoState.lastManualRefresh = 0; pkAutoState.refreshing = false; pkAutoState.boardLoading = false;
    pkAutoState.refreshMsg = ''; pkAutoState.refreshMsgKind = ''; pkAutoState.refreshSeq++;
  }
  var BOARD_CACHE_KEY = 'tavern_daily_board_v1';
  function persistBoardCache() {
    try {
      hostWin.localStorage.setItem(BOARD_CACHE_KEY, JSON.stringify({
        cache: pkAutoState.boardCache, champ: pkAutoState.boardChampionCache, at: pkAutoState.boardFetchedAt
      }));
    } catch (e) {}
  }
  function restoreBoardCache() {
    try {
      var raw = hostWin.localStorage.getItem(BOARD_CACHE_KEY);
      if (!raw) return;
      var d = JSON.parse(raw);
      if (d && d.cache) {
        pkAutoState.boardCache = d.cache || {};
        pkAutoState.boardChampionCache = d.champ || {};
        pkAutoState.boardFetchedAt = d.at || {};
        var r = pkAutoState.boardRange;
        if (pkAutoState.boardCache[r]) {
          pkAutoState.boardRows = pkAutoState.boardCache[r];
          pkAutoState.boardChampion = pkAutoState.boardChampionCache[r] || null;
        }
      }
    } catch (e) {}
  }
  function pkFetch(url, opts) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 10000) : null;
    var o = opts || {};
    if (!o.cache) o.cache = 'no-store'; // 榜单绝不吃浏览器HTTP缓存，两台手机才对得上
    if (ctrl) o.signal = ctrl.signal;
    return hostWin.fetch(url, o).then(function (r) {
      if (timer) clearTimeout(timer);
      return r;
    }, function (e) {
      if (timer) clearTimeout(timer);
      if (e && (e.name === 'AbortError' || /abort/i.test(e.message || ''))) throw new Error('请求超时（10 秒没响应），网络可能不通');
      // TypeError: Failed to fetch 常见于 CSP/跨域拦截，日志里写清类型方便排查
      if (!o.quiet) log('PK 请求失败类型：' + (e && e.name ? e.name : 'Error') + ' / ' + (e && e.message ? e.message : '未知'));
      throw new Error('网络连不上服务器（' + (e && e.name ? e.name + ': ' : '') + (e && e.message ? e.message : '未知错误') + '，可能是酒馆 CSP 拦截了外部请求）');
    });
  }
  function pkHttpError(r) {
    return r.text().then(function (t) {
      var extra = '';
      try { var d = JSON.parse(t); if (d && d.error) extra = '：' + d.error; } catch (e) {}
      throw new Error('服务器返回 HTTP ' + r.status + extra);
    }, function () { throw new Error('服务器返回 HTTP ' + r.status); });
  }
  function reportPkAuto(opts) {
    var forceReport = !!(opts && opts.force);
    if (settings.pkConsent !== 'yes' || !settings.pkAuto || !pkServerBase()) return Promise.resolve(false); // 没点头同意绝不上报
    if (scanState.running) return Promise.resolve(false); // 上报等数据扫完；看榜不受扫描影响
    ensureCacheShape();
    if (Object.keys(cache.pending || {}).length) return Promise.resolve(false); // 没补完绝不上报半成品累计，免得冲掉榜上成绩
    var payload = pkReportPayload(myPkData());
    var now = Date.now();
    if (!forceReport && pkAutoState.lastReport && now - pkAutoState.lastReport < PK_REPORT_GAP) return Promise.resolve(false);
    // 今日分钟没怎么变就不上报，省 KV 写额度；新的一天照常上报
    if (!forceReport && pkAutoState.lastReportDate === payload.date && pkAutoState.lastReportToday != null &&
        Math.abs(payload.today - pkAutoState.lastReportToday) < 2 &&
        Math.abs(payload.total - (pkAutoState.lastReportTotal == null ? payload.total : pkAutoState.lastReportTotal)) < 10) return Promise.resolve(false);
    pkAutoState.lastReport = now;
    return pkFetch(pkServerBase() + '/report', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }).then(function (r) {
      if (!r.ok) return pkHttpError(r);
      pkAutoState.lastReportToday = payload.today; pkAutoState.lastReportTotal = payload.total;
      pkAutoState.lastReportDate = payload.date;
      log('自动 PK 已上报：' + payload.name + ' 今日 ' + payload.today + ' 分钟');
      return true;
    }).catch(function (e) {
      log('自动 PK 上报失败（不影响日报）：' + e.message);
      return false;
    });
  }
  function fetchPkBoard(range, opts) {
    if (!pkServerBase()) return Promise.resolve(null);
    range = range === 'total' || range === 'month' ? range : 'today';
    var force = !!(opts && opts.force);
    var cachedAt = pkAutoState.boardFetchedAt[range] || 0;
    if (!force && pkAutoState.boardCache[range] && Date.now() - cachedAt < PK_BOARD_CACHE) {
      pkAutoState.boardRows = pkAutoState.boardCache[range];
      pkAutoState.boardChampion = pkAutoState.boardChampionCache[range] || null;
      pkAutoState.boardError = '';
      return Promise.resolve(pkAutoState.boardRows);
    }
    var url = pkServerBase() + '/board?range=' + range + '&date=' + dateKey(Date.now()) + '&_=' + Date.now(); // 时间戳绕HTTP/边缘缓存
    log('拉取排行榜：' + range + ' 榜');
    pkAutoState.boardLoading = true;
    // 拉不到自动退避重试2次（网络抖动常见），日志只记最后结果不刷屏
    var maxAttempt = (opts && opts.manual) ? 0 : 2; // 手动刷新只试一次+10秒超时，不拖30多秒像没反应
    function tryFetch(attempt) {
      return pkFetch(url, { quiet: attempt < maxAttempt }).catch(function (e) {
        if (attempt >= maxAttempt) throw e;
        return new Promise(function (r) { setTimeout(r, attempt === 0 ? 800 : 2000); })
          .then(function () { return tryFetch(attempt + 1); });
      });
    }
    return tryFetch(0).then(function (r) {
      if (!r.ok) return pkHttpError(r);
      return r.json();
    }).then(function (d) {
      pkAutoState.boardLoading = false;
      var rows = (d && Array.isArray(d.rows)) ? d.rows : [];
      pkAutoState.boardRows = rows.filter(function (r) { return r && r.name; })
        .map(function (r) {
          return { name: String(r.name), fp: String(r.fp || ''), today: Number(r.today) || 0, week: Number(r.week) || 0,
            total: Number(r.total) || 0, month: Number(r.month) || 0, tier: mapTierName(r.tier || '') };
        })
        .sort(function (a, b) {
          return range === 'total' ? b.total - a.total
            : range === 'month' ? b.month - a.month || b.total - a.total
            : b.today - a.today || b.total - a.total;
        });
      // 服务器未更新时没有 champion 字段：置空不显示、不报错
      var champ = d && d.champion && d.champion.name
        ? { name: String(d.champion.name), fp: String(d.champion.fp || ''),
            streak: Math.max(1, Math.round(Number(d.champion.streak) || 1)) }
        : null;
      pkAutoState.boardChampion = champ;
      pkAutoState.boardCache[range] = pkAutoState.boardRows;
      pkAutoState.boardChampionCache[range] = champ;
      pkAutoState.boardFetchedAt[range] = Date.now();
      pkAutoState.boardError = '';
      persistBoardCache(); // 存下来，下次打开/拉不到时先显示上次排名
      log('排行榜拉取成功：' + range + ' 榜 ' + pkAutoState.boardRows.length + ' 人');
      return pkAutoState.boardRows;
    }).catch(function (e) {
      pkAutoState.boardLoading = false;
      // 拉失败保留上次的榜（排名还看得到），只标错误，不清空
      pkAutoState.boardRows = pkAutoState.boardCache[range] || null;
      pkAutoState.boardChampion = pkAutoState.boardChampionCache[range] || null;
      pkAutoState.boardError = e.message;
      log('自动 PK 榜单拉取失败：' + e.message);
      return null;
    });
  }

  function refreshBtnHtml() {
    return '<svg class="tdaily-refresh-ico' + (pkAutoState.refreshing ? ' spin' : '') + '" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v4h-4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
      (pkAutoState.refreshing ? '刷新中…' : '刷新');
  }
  function paintRefreshUi() {
    // 只改按钮和状态行，不整页重渲染（流畅+立刻有反应）
    try {
      doc.querySelectorAll('[data-tdaily-action="pk-refresh"]').forEach(function (b) {
        b.disabled = !!pkAutoState.refreshing;
        b.innerHTML = refreshBtnHtml();
      });
      var st = doc.getElementById('tdaily-board-refresh-status');
      if (st) {
        st.textContent = pkAutoState.refreshMsg || '';
        st.style.display = pkAutoState.refreshMsg ? 'block' : 'none';
        st.setAttribute('data-kind', pkAutoState.refreshMsgKind || '');
      }
    } catch (e) {}
  }
  function manualRefreshBoard(btn) {
    if (pkAutoState.refreshing) {
      recordClick('pk-refresh', '正在刷新中，连点忽略', '刷新按钮');
      return Promise.resolve(false);
    }
    var seq = ++pkAutoState.refreshSeq;
    pkAutoState.refreshing = true;
    pkAutoState.lastManualRefresh = Date.now();
    pkAutoState.refreshMsg = '正在刷新榜单…';
    pkAutoState.refreshMsgKind = 'ing';
    paintRefreshUi(); // 点下去立刻变「刷新中…」并禁用，不等网络
    recordClick('pk-refresh', '开始刷新（绕过缓存节流）', '刷新按钮');
    var range = pkAutoState.boardRange;
    var work = Promise.resolve()
      .then(function () { return reportPkAuto({ force: true }); })
      .then(function () { return fetchPkBoard(range, { force: true, manual: true }); })
      .then(function (rows) {
        if (rows == null) throw new Error(pkAutoState.boardError || '榜单没拉下来');
        return rows;
      });
    var timeout = new Promise(function (resolve, reject) {
      setTimeout(function () { reject(new Error('刷新超时（10 秒没响应），网络可能不通')); }, 10000);
    });
    function finish(okFlag, detail) {
      if (seq !== pkAutoState.refreshSeq) return okFlag; // 已有更新一轮，旧结果不许盖新状态
      pkAutoState.refreshing = false;
      pkAutoState.refreshMsg = detail;
      pkAutoState.refreshMsgKind = okFlag ? 'ok' : 'err';
      recordClick('pk-refresh', detail, '刷新按钮');
      toast(detail, okFlag ? 'success' : 'error');
      if (ui.open && ui.page === 'board') renderBody(); else paintRefreshUi();
      return okFlag;
    }
    return Promise.race([work, timeout]).then(function (rows) {
      var t = new Date();
      var hh = ('0' + t.getHours()).slice(-2), mm = ('0' + t.getMinutes()).slice(-2), ss = ('0' + t.getSeconds()).slice(-2);
      return finish(true, '已刷新 ' + hh + ':' + mm + ':' + ss + ' · 共 ' + rows.length + ' 人上榜');
    }, function (e) {
      return finish(false, '没刷新成功：' + (e && e.message ? e.message : '未知错误') + '。先看上次的榜，网络好了再点刷新');
    });
  }
  function renamePk(rawName) {
    var name = String(rawName == null ? '' : rawName).trim();
    if (!name) { toast('昵称不能为空，写一个吧', 'error'); return false; }
    if (name.length > 20) { toast('昵称最多 20 个字，短一点吧', 'error'); return false; }
    var pk = loadPk();
    if (pk.name === name) { toast('昵称没变，还是「' + name + '」'); return true; }
    // 旧名字记进曾用名：上报时服务器据此清掉旧名字那行，改名不丢排名、不变新人
    pk.aliases = cleanAliases((pk.aliases || []).concat([pk.name]), name);
    pk.name = name; savePk(pk);
    pkStatsCache.data = null;
    resetPkAutoThrottle(); // 改名后立即重新上报，不等节流
    renderBody();
    toast('昵称已改成「' + name + '」，排名还是你的，不会变新人');
    if (pkJoined() && pkServerBase()) {
      reportPkAuto().then(function () {
        if (ui.open && ui.page === 'board') {
          return fetchPkBoard(pkAutoState.boardRange, { force: true })
            .then(function () { if (ui.open && ui.page === 'board') renderBody(); });
        }
      });
    }
    return true;
  }
  function addPkAlias(rawName) {
    var name = String(rawName == null ? '' : rawName).trim();
    if (!name) { toast('把以前用过的旧名字填进来', 'error'); return false; }
    var pk = loadPk();
    if (name.toLowerCase() === pk.name.toLowerCase()) { toast('这就是你现在的名字，不用清'); return false; }
    pk.aliases = cleanAliases((pk.aliases || []).concat([name]), pk.name);
    savePk(pk);
    resetPkAutoThrottle();
    renderBody();
    toast('记下了，正在把「' + name + '」那行旧的合并掉，清完只留你一行');
    if (pkJoined() && pkServerBase()) {
      reportPkAuto().then(function () {
        if (ui.open && ui.page === 'board') {
          return fetchPkBoard(pkAutoState.boardRange, { force: true })
            .then(function () { if (ui.open && ui.page === 'board') renderBody(); });
        }
      });
    } else {
      toast('还没加入 PK，加入后上报一次就会清掉旧行', 'warning');
    }
    return true;
  }
  var BOARD_AVA_COLORS = [
    ['#fde8ef', '#a84a6d'], ['#e3f0e8', '#35705a'], ['#e2ecf7', '#33658c'], ['#fdf0dd', '#9a6420'],
    ['#ece7f7', '#63539c'], ['#fdeadd', '#a8552f'], ['#e0f2f0', '#2f7268'], ['#f7e8e4', '#96504a']
  ];
  var BADGE_ICONS = {
    crown: '<path d="M3 18h18M4 16l-1-8 5 4 4-7 4 7 5-4-1 8z"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 1 0 10.5 10.5z"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8z"/>',
    cup: '<path d="M5 4h14l-1.5 7a5.5 5.5 0 0 1-11 0zM12 16v4M8 21h8"/>',
    leaf: '<path d="M5 19C5 10 11 4 20 4c0 9-6 15-15 15zM5 19c3-6 7-10 12-12"/>'
  };
  function badgeIcon(kind, cls) {
    return '<svg class="' + (cls || 'tdaily-badge-ico') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (BADGE_ICONS[kind] || BADGE_ICONS.star) + '</svg>';
  }
  function boardAvatar(name, cls, extra, style, rank) {
    var n = String(name || '客');
    var h = 0;
    for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0;
    var c = BOARD_AVA_COLORS[h % BOARD_AVA_COLORS.length];
    var kind = rank === 0 ? 'crown' : rank === 1 ? 'moon' : rank === 2 ? 'star'
      : ['cup', 'leaf', 'moon', 'star'][h % 4];
    return '<span class="tdaily-bava ' + cls + '" style="background:' + c[0] + ';color:' + c[1] + (style ? ';' + style : '') + '" aria-hidden="true">' +
      badgeIcon(kind) + '<i class="tdaily-bava-spark">✦</i>' + (extra || '') + '</span>';
  }
  function pkJoined() { return settings.pkConsent === 'yes' && !!settings.pkAuto; }
  function consentCardHtml() {
    var pk = loadPk();
    if (settings.pkConsent === 'yes') {
      return '<div class="tdaily-join-strip"><span>你已加入时长 PK，榜上昵称是「' + esc(pk.name) + '」。改名不丢排名。</span>' +
        '<button class="tdaily-btn" data-tdaily-action="pk-rename-focus" style="flex:none">改昵称</button>' +
        '<button class="tdaily-btn" data-tdaily-action="pk-exit" style="flex:none">退出排行榜</button></div>';
    }
    var oldUser = !!settings.pkAuto;
    var isDefaultName = /^酒馆常客#\d+$/.test(pk.name || '');
    // 引导顺序：先起昵称 -> 看清只公开什么 -> 点愿意加入
    return '<div class="tdaily-consent" id="tdaily-consent-card">' +
      '<div class="tdaily-card-lab">加入时长 PK，先花十秒</div>' +
      '<div class="tdaily-consent-title">' + (oldUser
        ? '还愿意公开你的陪伴时长吗？'
        : '起个昵称，就能和朋友比谁在酒馆待得久') + '</div>' +
      '<div class="tdaily-guide-step"><span class="tdaily-guide-no">1</span><div class="tdaily-guide-main">' +
      '<div class="tdaily-guide-lab">榜上显示什么名字？</div>' +
      '<input id="tdaily-pk-guide-name" class="tdaily-pk-input" maxlength="24" value="' + (isDefaultName ? '' : esc(pk.name)) + '" placeholder="比如：小月亮（最多20个字）">' +
      '</div></div>' +
      '<div class="tdaily-guide-step"><span class="tdaily-guide-no">2</span><div class="tdaily-guide-main">' +
      '<div class="tdaily-guide-lab">只公开这三样</div>' +
      '<p>榜上只显示你的<b>昵称、陪伴时长和段位</b>。<b>不会公开</b>你和谁聊、聊了什么，聊天内容永远只在你自己手机里。改名不丢排名，随时能退出，退出会把榜上你那行删掉。</p>' +
      '</div></div>' +
      '<div class="tdaily-consent-btns">' +
      '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-consent-yes">' + (oldUser ? '愿意，继续公开' : '愿意，加入 PK') + '</button>' +
      '<button class="tdaily-btn" data-tdaily-action="pk-consent-no">' + (oldUser ? '不愿意，退出 PK' : '先不加入，只看看') + '</button>' +
      '</div><p>不点愿意，绝不会把你的时长报上去；榜单可以随便看。</p></div>';
  }
  function joinPk() {
    var nameEl = doc.getElementById('tdaily-pk-guide-name');
    if (nameEl) {
      var name = String(nameEl.value || '').trim();
      if (!name) { toast('先起个昵称，榜上就显示这个名字', 'warning'); try { nameEl.focus(); } catch (e) {} return false; }
      if (name.length > 20) { toast('昵称最多 20 个字，短一点吧', 'error'); return false; }
      var pk = loadPk();
      if (pk.name !== name) {
        pk.aliases = cleanAliases((pk.aliases || []).concat([pk.name]), name);
        pk.name = name; savePk(pk); pkStatsCache.data = null;
      }
    }
    settings.pkConsent = 'yes'; settings.pkAuto = true; saveSettings(); backupIdentity();
    resetPkAutoThrottle(); renderBody();
    toast(pkServerBase() ? '已加入时长 PK，正在上榜' : '已加入，但榜单地址是空的，填上官方榜地址就能上榜');
    loadPkBoardUi();
    return true;
  }
  function removePkRow() {
    if (!pkServerBase()) return Promise.resolve('noserver');
    var pk = loadPk();
    return pkFetch(pkServerBase() + '/remove', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: pk.playerId, name: pk.name, aliases: pk.aliases || [] })
    }).then(function (r) {
      if (!r.ok) return pkHttpError(r);
      pkAutoState.boardCache = {}; pkAutoState.boardFetchedAt = {}; pkAutoState.boardChampionCache = {};
      pkAutoState.boardRows = null; pkAutoState.boardChampion = null;
      return 'ok';
    }).catch(function (e) { log('退出 PK 删行失败：' + e.message); return 'fail'; });
  }
  function exitPk() {
    var wasOn = !!settings.pkAuto;
    if (wasOn) { try { if (hostWin.confirm && !hostWin.confirm('退出排行榜？榜上你那行会删掉，之后可以重新加入。')) return; } catch (e) {} }
    settings.pkConsent = 'no'; settings.pkAuto = false; saveSettings(); backupIdentity();
    resetPkAutoThrottle(); renderBody();
    if (!wasOn) { toast('好，先不加入，榜单随便看，不会上报你的时长'); loadPkBoardUi(); return; }
    toast('已停止上报，正在把榜上你那行删掉…');
    removePkRow().then(function (res) {
      if (res === 'ok') toast('已退出 PK，榜上你那行删掉了');
      else if (res === 'noserver') toast('已退出 PK，不再上报（榜单地址是空的）');
      else toast('已停止上报；服务器还没更新，榜上旧行暂时删不掉，等服务器更新后在设置里再点一次退出', 'warning');
      if (ui.open && ui.page === 'board') { renderBody(); loadPkBoardUi(); }
    });
  }
  // ---------- 人物详情页（面板内页面，不用浮层） ----------
  // v0.4.2 换思路：浮层在真机酒馆环境反复被面板卡片堆叠上下文压住（z 数值没用，
  // 诊断真检报通过用户却说「好像在后面」）。详情改成面板 body 里的页面视图：
  // 点封面 body 直接换成详情页，返回键恢复原页/周期/滚动。没有新浮层、没有层级问题。
  var charSheetState = { avatar: '', name: '', file: '' };
  // 内联 onclick 全局入口：防重复注册（新版接管旧版），报错也给提示不静默
  hostWin.__tdailyOpenChar = function (el, ev) {
    try {
      if (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (e) {} }
      if (destroyed) return false;
      if (typeof suppressCharClickUntil !== 'undefined' && Date.now() < suppressCharClickUntil) return false; // 滑动松手补的 click 不误触
      var avatar = el && el.getAttribute ? (el.getAttribute('data-tdaily-avatar') || '') : '';
      var name = el && el.getAttribute ? (el.getAttribute('data-tdaily-name') || '') : '';
      recordClick('char-detail', '封面内联点击已收到', describeTapTarget(ev && ev.target));
      openCharDetail(avatar, name);
    } catch (err) {
      try { recordClick('char-detail', '内联点击出错：' + err.message, '封面'); } catch (e) {}
      try { toast('详情没打开（' + err.message + '），去设置看最近点击诊断', 'error'); } catch (e) {}
    }
    return false;
  };
  function restorePanelScroll() {
    try {
      var modal = doc.getElementById('tdaily-modal');
      if (modal) {
        modal.style.overflowY = 'auto';
        modal.style.touchAction = 'pan-y';
        modal.style.webkitOverflowScrolling = 'touch';
      }
      if (prevBodyOverflow !== null && !doc.getElementById('tdaily-overlay')) {
        doc.body.style.overflow = prevBodyOverflow; prevBodyOverflow = null;
      }
    } catch (e) {}
  }
  function cleanupResidualLayers() {
    // 旧版详情浮层残留绝不许盖面板：打开面板/返回时清干净（新版不再创建浮层）
    try {
      doc.querySelectorAll('#tdaily-char-sheet,.tdaily-char-sheet-residual').forEach(function (el) { el.remove(); });
    } catch (e) {}
    restorePanelScroll();
  }
  function closeCharDetail() {
    // 返回：恢复打开详情前的页/周期/滚动位置。只渲染一次：
    // 委托+直绑双发、双击、后台旧渲染都不许把详情/旧页闪回来
    if (!ui.detail || ui._closingDetail) return;
    ui._closingDetail = true;
    ui._detailGen = (ui._detailGen || 0) + 1; // 作废详情异步填充的旧回调
    cleanupResidualLayers();
    var d = ui.detail;
    ui.detail = null;
    ui.page = d.returnPage;
    ui.reviewRange = d.returnReviewRange;
    ui.reviewYear = d.returnReviewYear;
    ui.reviewSub = d.returnReviewSub;
    ui.rankRange = d.returnRankRange;
    recordClick('char-detail', '详情页已返回（' + (d.name || '') + '）', '返回');
    ui._forceRender = true;
    renderBody();
    var modal = doc.getElementById('tdaily-modal');
    if (modal) modal.scrollTop = d.returnScroll || 0;
    restorePanelScroll();
    setTimeout(function () { ui._closingDetail = false; }, 500);
  }
  function renderCharDetailPage() {
    var d = ui.detail || {};
    var heroImg = '';
    try { heroImg = posterImgs(d.avatar, d.name); } catch (e) { heroImg = ''; }
    return '<div class="tdaily-detail-page" id="tdaily-char-detail">' +
      '<button class="tdaily-detail-back" data-tdaily-sheet="back">‹ 返回列表</button>' +
      '<div class="tdaily-sheet-hero">' + heroImg +
      '<div class="tdaily-cover-shade"></div>' +
      '<div class="tdaily-cover-txt"><div class="tdaily-cover-lab" style="position:static">陪伴详情</div>' +
      '<div class="tdaily-cover-name tdaily-sheet-heroname">' + esc(d.name || '这位角色') + '</div>' +
      '<div class="tdaily-cover-sub" id="tdaily-sheet-sub">正在翻你们的聊天…</div></div></div>' +
      '<div id="tdaily-sheet-body"><div class="tdaily-sub" style="margin-top:14px">正在整理和他聊的关键词…</div></div>' +
      '<div class="tdaily-sheet-btns">' +
      '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-sheet="go">继续和他聊天</button>' +
      '<button class="tdaily-btn" data-tdaily-sheet="close">先不去</button></div>' +
      '<p class="tdaily-sub" style="margin-top:10px">关键词和节选都只在你手机上算、只给你看，不会上传。看完再决定要不要继续聊。</p></div>';
  }
  function excerptTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return (d.getMonth() + 1) + '月' + d.getDate() + '日 ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  // 和他聊得最多的词：聚合该角色全部线的 kwByDay（本地摘要，不外传）
  function charKeywords(avatar, name, sums) {
    var counts = {}, ctxs = {};
    (sums || []).forEach(function (x) {
      Object.keys(x.kwByDay || {}).forEach(function (dk) {
        var day = x.kwByDay[dk] || {};
        Object.keys(day).forEach(function (w) {
          counts[w] = (counts[w] || 0) + (day[w] || 0);
          if (!ctxs[w] && x.kwCtxByDay && x.kwCtxByDay[dk] && x.kwCtxByDay[dk][w]) ctxs[w] = x.kwCtxByDay[dk][w];
        });
      });
    });
    var fragSet = nameFragments([name]);
    var STATUS_KW = { '状态栏': 1, '星期': 1, '江雾': 1, '大平层': 1, '主卧': 1, '书房': 1, '餐厅': 1, '阴天': 1, '雨歇': 1, '定制': 1, '西装': 1, '马甲': 1, '衬衫': 1, '袖口': 1, '领口': 1, '纽扣': 1 };
    return Object.keys(counts)
      .filter(function (w) { return counts[w] >= 2 && !isBadKeyword(w, fragSet) && w !== name && !STATUS_KW[w]; })
      .map(function (w) { return { word: w, count: Math.round(counts[w]), score: Math.sqrt(counts[w]) * kwWeight(w), ctx: stripStatusBlocks(ctxs[w] || '').replace(/\s+/g, ' ').trim() }; })
      .sort(function (a, b) { return b.score - a.score; })
      .slice(0, 12);
  }
  // 点开详情不现算全量统计（那是点开慢的原因）：只读已算好的冻结/备忘统计
  function peekCharMinutes(avatar, name) {
    var pools = [];
    if (frozenStats) pools.push(frozenStats.all, frozenStats.month, frozenStats.week, frozenStats.day);
    Object.keys(statsMemo).forEach(function (k) { pools.push(statsMemo[k].value); });
    for (var i = 0; i < pools.length; i++) {
      var st = pools[i];
      if (!st || !st.ranking) continue;
      var hit = st.ranking.filter(function (c) { return avatar ? c.avatar === avatar : c.name === name; })[0];
      if (hit) return hit;
    }
    return null;
  }
  var kwCache = {};
  var lastSheetOpenAt = 0, lastSheetKey = '';
  function openCharDetail(avatar, name) {
    var sheetKey = (avatar || '') + '|' + (name || '');
    if (ui.detail && ui.detail.key === sheetKey) return; // 内联+直绑+委托双发只开一次
    lastSheetKey = sheetKey; lastSheetOpenAt = Date.now();
    ui._closingDetail = false;
    var detailGen = ui._detailGen = (ui._detailGen || 0) + 1;
    var t0 = perfNow();
    try { scheduleIdleBackfill(3000); } catch (e) {} // 打开详情补全稍让路，但不丢调度
    try { ensureStyle(); } catch (e) {}
    try { cleanupResidualLayers(); } catch (e) {}
    if (!doc.getElementById('tdaily-body')) openPanel(); // 面板没开先开面板，详情页在面板里
    var modal = doc.getElementById('tdaily-modal');
    var prev = ui.detail; // 从详情页再点另一个人：返回目标仍是最初那页
    ui.detail = {
      key: sheetKey, avatar: avatar || '', name: name || '',
      returnPage: prev ? prev.returnPage : ui.page,
      returnReviewRange: prev ? prev.returnReviewRange : ui.reviewRange,
      returnReviewYear: prev ? prev.returnReviewYear : ui.reviewYear,
      returnReviewSub: prev ? prev.returnReviewSub : ui.reviewSub,
      returnRankRange: prev ? prev.returnRankRange : ui.rankRange,
      returnScroll: prev ? prev.returnScroll : (modal ? modal.scrollTop : 0)
    };
    charSheetState = { avatar: avatar || '', name: name || '', file: '' };
    // 同步把 body 换成详情页骨架（立刻有反应），关键词/节选下一帧再填
    ui._forceRender = true;
    renderBody();
    modal = doc.getElementById('tdaily-modal');
    if (modal) modal.scrollTop = 0;
    perfState.maxDetailMs = Math.max(perfState.maxDetailMs || 0, perfNow() - t0);
    recordClick('char-detail', '详情页已打开：' + (name || avatar || '') + '（面板内页面）', '封面');
    // 分帧填：骨架先同步出，下一帧再算关键词/拉节选，不堵点开那一下
    var nextFrame = hostWin.requestAnimationFrame
      ? function (fn) { hostWin.requestAnimationFrame(function () { setTimeout(fn, 0); }); }
      : function (fn) { setTimeout(fn, 16); };
    nextFrame(function () {
      if (!ui.detail || ui.detail.key !== sheetKey || ui._detailGen !== detailGen) return; // 已返回就不许把详情画回来
      try { fillCharDetail(avatar, name); }
      catch (err) {
        var body = doc.getElementById('tdaily-sheet-body');
        if (body) body.innerHTML = '<div class="tdaily-sub" style="margin-top:14px">详情没整理出来（' + esc(err.message) + '），点「继续和他聊天」进去也能看。</div>';
      }
    });
  }
  function fillCharDetail(avatar, name) {
    if (!ui.detail || ui.detail.avatar !== (avatar || '') || ui.detail.name !== (name || '')) return;
    var sums = memorySummaries().filter(function (x) {
      return avatar ? x.avatar === avatar : x.charName === name;
    });
    var latest = null, floors = 0, firstTs = 0;
    var seenFloor = {};
    sums.forEach(function (x) {
      if (x.branchDup) { /* 分支副本不重复计楼 */ }
      else if (x.estimated) floors += x.totalFloors || 0;
      else (x.msgs || []).forEach(function (mm) {
        var dk = (mm[1] ? 'u|' : 'a|') + mm[3] + '|' + mm[0] + '|' + (mm[2] || 0);
        if (seenFloor[dk] && seenFloor[dk] !== x.file) return;
        seenFloor[dk] = x.file; if (!mm[9]) floors++; // 开场白不计楼
      });
      if (!latest || (x.lastTs || 0) > (latest.lastTs || 0)) latest = x;
      var f = x.firstTs || x.createTs || 0;
      if (f && (!firstTs || f < firstTs)) firstTs = f;
    });
    var minutes = null;
    var hit = peekCharMinutes(avatar, name);
    if (hit) { minutes = hit.minutes; if (!floors) floors = hit.floors; }
    var displayName = name || (latest && latest.charName) || '这位角色';
    charSheetState.name = displayName;
    charSheetState.file = latest ? (latest.file || '') : '';
    var kwKey = (avatar || name || '') + '|' + sums.length + '|' + (latest ? latest.lastTs : 0);
    var kws = kwCache[kwKey] || (kwCache[kwKey] = charKeywords(avatar, displayName, sums));
    var kwHtml = kws.length
      ? '<div class="tdaily-kw-chips">' + kws.map(function (k) {
          return '<span class="tdaily-kw-chip">' + esc(k.word) + '<small>×' + k.count + '</small></span>';
        }).join('') + '</div>' +
        (kws[0] && kws[0].ctx ? '<p class="tdaily-sub" style="margin-top:8px">比如聊到「' + esc(kws[0].word) + '」时：…' + esc(kws[0].ctx) + '…</p>' : '')
      : '<div class="tdaily-sub" id="tdaily-kw-empty">还没提取到他专属的关键词，多聊几条、等后台补全完再点开看看。</div>';
    var sub = doc.getElementById('tdaily-sheet-sub');
    if (sub) sub.textContent = (latest && latest.lastTs
      ? '最近一次聊天 ' + excerptTime(latest.lastTs) : '还没有聊天记录') +
      (firstTs ? ' · 第一次聊天 ' + fmtDate(firstTs) : '');
    var body = doc.getElementById('tdaily-sheet-body');
    if (!body) return;
    body.innerHTML =
      '<div class="tdaily-sheet-stats">' +
      (minutes != null ? '<span class="tdaily-sheet-stat">累计陪伴<b>' + fmtDur(minutes) + '</b></span>' : '') +
      '<span class="tdaily-sheet-stat">对话楼层<b>' + floors + ' 楼</b></span>' +
      '<span class="tdaily-sheet-stat">剧情线<b>' + sums.length + ' 条</b></span></div>' +
      '<div class="tdaily-sheet-lab">和他聊得最多的词</div>' + kwHtml +
      '<div class="tdaily-sheet-lab">上次聊到哪里</div>' +
      '<div class="tdaily-excerpt" id="tdaily-excerpt"><div class="tdaily-sub">' +
      (latest && latest.file ? '正在翻上次聊到哪里…（最多等 6 秒，翻不到会直说）' : '还没有可以翻的聊天记录。') + '</div></div>';
    if (latest && latest.file) {
      fetchChatBody(displayName, avatar, latest.file, 6000).then(function (arr) {
        if (!ui.detail || ui.detail.avatar !== (avatar || '')) return;
        var box = doc.getElementById('tdaily-excerpt');
        if (!box) return;
        // 只处理尾部 40 条：长线全文逐条清洗是详情卡死主因
        var msgs = (arr || []).slice(-40).filter(function (m) {
          return m && !m.is_system && String(m.mes || '').trim() &&
            cleanText(String(m.mes || '').slice(0, 800)).replace(/\s/g, '').length > 0;
        }).slice(-4);
        if (!msgs.length) { box.innerHTML = '<div class="tdaily-sub">这条线里没翻到消息。</div>'; return; }
        var kwEmpty = doc.getElementById('tdaily-kw-empty');
        if (kwEmpty) {
          var liveKws = extractKeywords((arr || []).slice(-200).filter(function (m) { return m && !m.is_system; })
            .map(function (m) { return { text: String(m.mes || ''), isUser: !!m.is_user }; }),
            [displayName], 12);
          if (liveKws.length) kwEmpty.outerHTML = '<div class="tdaily-kw-chips">' + liveKws.map(function (k) {
            return '<span class="tdaily-kw-chip">' + esc(k.word) + '<small>×' + Math.round(k.count) + '</small></span>';
          }).join('') + '</div>';
        }
        box.innerHTML = msgs.map(function (m) {
          var text = cleanText(String(m.mes || '').slice(0, 800)).replace(/\s+/g, ' ').trim();
          if (text.length > 160) text = text.slice(0, 160) + '…';
          return '<div class="tdaily-excerpt-row"><span class="tdaily-excerpt-who' + (m.is_user ? ' me' : '') + '">' +
            (m.is_user ? '你' : esc(displayName)) + '</span>' +
            '<span class="tdaily-excerpt-time">' + excerptTime(parseTs(m.send_date)) + '</span>' +
            '<div class="tdaily-excerpt-text">' + esc(text) + '</div></div>';
        }).join('');
      }).catch(function (e) {
        if (!ui.detail || ui.detail.avatar !== (avatar || '')) return;
        var box = doc.getElementById('tdaily-excerpt');
        if (box) box.innerHTML = '<div class="tdaily-sub">上次聊天没翻出来（' + esc(e.message) + '），点继续聊天进去也能看到。</div>';
      });
    }
  }
  // 跳转证据（SillyTavern 本体 st-context.js）：getContext() 真暴露
  // selectCharacterById / openCharacterChat / characterId / chatId / executeSlashCommands。
  // 多路兜底：context 函数 -> 角色列表 DOM 点击 -> 斜杠命令；跳完验 characterId 真切了才算成功。
  function currentCharIdx() {
    var c = ctx();
    if (!c) return -1;
    if (c.characterId !== undefined && c.characterId !== null && c.characterId !== '') return Number(c.characterId);
    return -1;
  }
  function waitCharSwitched(idx, tries) {
    return new Promise(function (resolve) {
      var n = 0;
      (function check() {
        if (currentCharIdx() === idx) return resolve(true);
        if (++n > (tries || 25)) return resolve(false);
        setTimeout(check, 120);
      })();
    });
  }
  function goChatWithChar() {
    var avatar = charSheetState.avatar, name = charSheetState.name, file = charSheetState.file;
    if (avatar && String(avatar).indexOf('group:') === 0) {
      toast('这是群聊，日报里跳不过去，去酒馆群聊列表点开「' + name + '」吧', 'warning'); return Promise.resolve(false);
    }
    var c = ctx();
    var chars = (c && c.characters) || hostWin.characters || [];
    var idx = -1;
    chars.forEach(function (ch, i) { if (idx < 0 && ch && avatar && ch.avatar === avatar) idx = i; });
    if (idx < 0) chars.forEach(function (ch, i) { if (idx < 0 && ch && name && ch.name === name) idx = i; });
    if (idx < 0) {
      toast('酒馆里没找到「' + name + '」这张卡，可能改名或删了，去角色列表找找', 'error');
      return Promise.resolve(false);
    }
    toast('正在打开和「' + name + '」的聊天…');
    ui.detail = null; cleanupResidualLayers(); forceClosePanel();
    var sel = (c && c.selectCharacterById) || hostWin.selectCharacterById;
    var openChat = (c && c.openCharacterChat) || hostWin.openCharacterChat;
    var slash = (c && (c.executeSlashCommandsWithOptions || c.executeSlashCommands)) ||
      hostWin.executeSlashCommandsWithOptions || hostWin.executeSlashCommands;
    function tryDomClick() {
      var el = doc.querySelector('.character_select[data-chid="' + idx + '"]') ||
        doc.getElementById('CharID' + idx) ||
        doc.querySelector('.character_select[chid="' + idx + '"]');
      if (!el) return Promise.reject(new Error('角色列表里没找到入口'));
      el.click();
      return waitCharSwitched(idx);
    }
    function trySlash() {
      if (typeof slash !== 'function' || !name) return Promise.reject(new Error('斜杠命令不可用'));
      var cmd = '/go ' + String(name).replace(/[|\n]/g, ' ');
      var p;
      try { p = slash === (c && c.executeSlashCommandsWithOptions) ? slash(cmd, {}) : slash(cmd); }
      catch (e) { return Promise.reject(e); }
      return Promise.resolve(p).then(function () { return waitCharSwitched(idx); });
    }
    var chain;
    if (typeof sel === 'function') {
      chain = Promise.resolve().then(function () { return sel(idx); })
        .then(function () { return waitCharSwitched(idx, 8); })
        .then(function (okSw) { return okSw ? true : tryDomClick(); })
        .catch(function () { return tryDomClick(); });
    } else {
      chain = tryDomClick().catch(function () { return trySlash(); });
    }
    return chain.then(function (switched) {
      if (!switched && currentCharIdx() !== idx) {
        // 函数在但没切过去：再试斜杠
        return trySlash().then(function (ok2) { return ok2; }, function () { return false; });
      }
      return true;
    }).then(function (switched) {
      if (!switched) throw new Error('角色没切过去');
      if (file && typeof openChat === 'function') {
        return Promise.resolve(openChat(stripJsonl(file))).then(function () { return true; },
          function () { return true; }); // 角色已切到，文件打开失败也算跳到了人
      }
      return true;
    }).then(function () {
      toast('已打开和「' + name + '」的聊天，接着聊吧');
      return true;
    }).catch(function (e) {
      toast('没跳过去（' + e.message + '）。去角色列表点「' + name + '」就能继续聊', 'error');
      return false;
    });
  }
  function renderPkBoardRows(rows, range, myName, champion, myFp, myData) {
    var rangeLab = range === 'total' ? '综合累计' : range === 'month' ? '本月陪伴' : '今日陪伴';
    var val = function (r) { return Math.round(range === 'total' ? (r.total || 0) : range === 'month' ? (r.month || 0) : (r.today || 0)); };
    var myVal = myData ? val(myData) : null;
    if (!rows || !rows.length) {
      return '<div class="tdaily-my-strip"><div class="tdaily-my-strip-main">' +
        '<div class="tdaily-my-strip-rank">你还没上榜</div>' +
        '<div class="tdaily-my-strip-gap">' + rangeLab + (myVal != null ? ' ' + fmtDur(myVal) : '') + (pkJoined() ? '，点刷新上报一次就会出现在这里' : '，愿意公开时长就能上榜') + '</div></div>' +
        (pkJoined()
          ? '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-retry" style="flex:none">上报并刷新</button>'
          : '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-consent-yes" style="flex:none">愿意，加入 PK</button>') + '</div>' +
        '<div class="tdaily-board-empty tdaily-board-state">' + emptyArt() +
        '<div class="tdaily-board-state-title">榜上还没人，你来当第一个</div>' +
        '<p>只有装了酒馆日报并打开自动 PK 的人才会出现在这里。</p></div>';
    }
    var sorted = rows.slice().sort(function (a, b) {
      return range === 'total' ? (b.total || 0) - (a.total || 0)
        : range === 'month' ? (b.month || 0) - (a.month || 0) || (b.total || 0) - (a.total || 0)
        : (b.today || 0) - (a.today || 0) || (b.total || 0) - (a.total || 0);
    }).slice(0, 50);
    var topVal = Math.max(1, val(sorted[0]));
    var isMine = function (r) { return (myFp && r.fp) ? r.fp === myFp : r.name === myName; };
    var isChampRow = function (r, i) {
      return range === 'today' && i === 0 && champion &&
        ((champion.fp && r.fp) ? champion.fp === r.fp : champion.name === r.name);
    };
    var gapPhrase = function (diff) { return diff < 120 ? diff + '分钟' : fmtDur(diff).replace(/ /g, ''); };
    var myIdx = -1;
    sorted.forEach(function (r, i) { if (myIdx < 0 && isMine(r)) myIdx = i; });
    // 我的排名常驻薄条：任何情况都看得到自己在哪
    var myStrip;
    if (myIdx >= 0) {
      var meRow = sorted[myIdx], myGap;
      if (sorted.length === 1) myGap = '榜上暂时只有你，邀请朋友来比一比';
      else if (myIdx === 0) myGap = '你就是榜首，领先第二名 ' + gapPhrase(val(meRow) - val(sorted[1]));
      else if (val(sorted[myIdx - 1]) === val(meRow)) myGap = '和上一名并列，再聊一会儿就超过去了';
      else myGap = '与上一名差 ' + gapPhrase(val(sorted[myIdx - 1]) - val(meRow));
      myStrip = '<div class="tdaily-my-strip" data-tdaily-action="pk-goto-me" role="button" title="点一下定位到我那行">' +
        '<div class="tdaily-my-strip-main"><div class="tdaily-my-strip-rank">你 · 第 ' + (myIdx + 1) + ' 名<span class="tdaily-my-strip-of"> / 共 ' + sorted.length + ' 人</span></div>' +
        '<div class="tdaily-my-strip-gap">' + esc(myGap) + '</div></div>' +
        '<div class="tdaily-board-dur"><span class="tdaily-dur-nowrap">' + fmtDur(val(meRow)) + '</span><small>' + rangeLab + '</small></div></div>';
    } else if (sorted.length >= 50) {
      var lastVal = val(sorted[49]);
      myStrip = '<div class="tdaily-my-strip"><div class="tdaily-my-strip-main">' +
        '<div class="tdaily-my-strip-rank">你 · 第 50 名之后</div>' +
        '<div class="tdaily-my-strip-gap">' + (myVal != null
          ? '你的' + rangeLab + ' ' + fmtDur(myVal) + '，距第 50 名还差 ' + gapPhrase(Math.max(0, lastVal - myVal))
          : '榜单只显示前 50 名') + '</div></div>' +
        (myVal != null ? '<div class="tdaily-board-dur"><span class="tdaily-dur-nowrap">' + fmtDur(myVal) + '</span><small>' + rangeLab + '</small></div>' : '') + '</div>';
    } else {
      myStrip = '<div class="tdaily-my-strip"><div class="tdaily-my-strip-main">' +
        '<div class="tdaily-my-strip-rank">你还没上榜</div>' +
        '<div class="tdaily-my-strip-gap">你的' + rangeLab + (myVal != null ? ' ' + fmtDur(myVal) : '') + (pkJoined() ? '，上报一次就会出现在这里' : '，愿意公开时长就能上榜') + '</div></div>' +
        (pkJoined()
          ? '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-retry" style="flex:none">上报并刷新</button>'
          : '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-consent-yes" style="flex:none">愿意，加入 PK</button>') + '</div>';
    }
    var crown = '<svg class="tdaily-crown" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' +
      '<path d="M3 18h18M4 16l-1-8 5 4 4-7 4 7 5-4-1 8z"/></svg>';
    var list = sorted.map(function (r, i) {
      var mine = isMine(r), champ = isChampRow(r, i);
      var tierInfo = computeRankTier(Math.round(r.total || 0));
      var diff = i > 0 ? val(sorted[i - 1]) - val(r) : 0;
      var gap = i === 0 ? '' : (diff <= 0 ? '与上一名并列' : '差上一名 ' + gapPhrase(diff));
      var ratio = Math.max(2, Math.min(100, Math.round(val(r) / topVal * 100)));
      var durText = fmtDur(val(r)).replace(/ /g, '');
      return '<div class="tdaily-board-row' + (i === 0 ? ' tdaily-board-first' : '') + (mine ? ' tdaily-board-me' : '') + '"' +
        (mine ? ' id="tdaily-board-me-row"' : '') + '>' +
        '<span class="tdaily-rank-num' + (i === 0 ? ' first' : '') + '">' + (i + 1) + '</span>' +
        boardAvatar(r.name, 'tdaily-board-ava', '', '', i) +
        '<div class="tdaily-board-main"><div class="tdaily-board-name">' + (champ ? crown : '') +
        '<span class="tdaily-board-name-txt">' + esc(r.name) + '</span>' +
        (mine ? '<span class="tdaily-me-badge">我</span>' : '') + '</div>' +
        '<div class="tdaily-board-meta"><span class="tdaily-tier-dot" style="background:' +
        TIER_COLORS[Math.min(tierInfo.level, TIER_COLORS.length - 1)] + '"></span>' + esc(tierInfo.name) +
        (champ ? ' · 蝉联 ' + Math.max(1, Math.round(champion.streak || 1)) + ' 天' : '') +
        (gap ? ' · ' + esc(gap) : '') + '</div>' +
        '<div class="tdaily-board-bar"><i style="width:' + ratio + '%"></i></div></div>' +
        '<div class="tdaily-board-dur' + (durText.length > 8 ? ' tdaily-board-dur-long' : '') + '">' +
        '<span class="tdaily-dur-nowrap">' + durText + '</span><small>' + rangeLab + '</small></div></div>';
    }).join('');
    var countLine = '<div class="tdaily-board-count">' + (range === 'total' ? '综合榜' : range === 'month' ? '本月' : '今日') +
      '共 ' + sorted.length + ' 人上榜' + (sorted.length >= 50 ? '（显示前 50 名）' : '') +
      (sorted.length <= 3 ? ' · 只有装了酒馆日报并打开自动 PK 的人才会出现在这里，朋友装了打开开关就会上榜' : '') + '</div>';
    return myStrip + '<div class="tdaily-board-list">' + list + '</div>' + countLine;
  }
  function boardHeadHtml(title, sub) {
    var now = new Date();
    var dateText = (now.getMonth() + 1) + '月' + now.getDate() + '日 · 星期' + '日一二三四五六'[now.getDay()];
    return '<div class="tdaily-board-head"><div class="tdaily-board-head-main">' +
      '<div class="tdaily-board-kicker">自动排行榜 · TAVERN BOARD</div>' +
      '<div class="tdaily-board-title">' + esc(title) + '</div>' +
      '<div class="tdaily-board-date">' + dateText + (sub ? ' · ' + esc(sub) : '') + '</div></div></div>';
  }
  function renderPkAuto(me) {
    var range = pkAutoState.boardRange;
    var rangeLab = range === 'total' ? '综合累计' : range === 'month' ? '本月陪伴' : '今日陪伴';
    var myVal = Math.round(range === 'total' ? (me.total || 0) : range === 'month' ? (me.month || 0) : (me.today || 0));
    if (!pkServerBase()) {
      return '<div class="tdaily-card tdaily-board-card" id="tdaily-pk-board-card">' + boardHeadHtml('酒馆榜单', '地址是空的') +
        '<div class="tdaily-board-state">' + emptyArt() +
        '<div class="tdaily-board-state-title">榜单地址被清空了</div>' +
        '<p>开关开着，但服务器地址是空的，所以没法上榜。点下面填回官方榜地址就行；想自己开榜，去设置里换成自己的地址。</p>' +
        '<div class="tdaily-board-state-btns"><button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-server-default">填回官方榜地址</button>' +
        '<button class="tdaily-btn" data-tdaily-action="goto-settings">去设置看看</button></div></div></div>';
    }
    var title = range === 'month' ? '本月酒馆榜' : range === 'total' ? '综合酒馆榜' : '今日酒馆榜';
    var sub = range === 'month' ? '这个月谁在酒馆待最久' : range === 'total' ? '累计陪伴时长总榜' : '今天谁在酒馆待最久';
    var tabs = '<div class="tdaily-board-toolbar"><span class="tdaily-board-seg">' +
      '<button class="' + (range === 'today' ? 'on' : '') + '" data-tdaily-action="pk-board" data-tdaily-value="today">日榜</button>' +
      '<button class="' + (range === 'month' ? 'on' : '') + '" data-tdaily-action="pk-board" data-tdaily-value="month">月榜</button>' +
      '<button class="' + (range === 'total' ? 'on' : '') + '" data-tdaily-action="pk-board" data-tdaily-value="total">综合榜</button></span>' +
      '<button class="tdaily-btn tdaily-board-refresh" data-tdaily-action="pk-refresh"' + (pkAutoState.refreshing ? ' disabled' : '') + '>' + refreshBtnHtml() + '</button></div>' +
      '<div class="tdaily-board-refresh-status" id="tdaily-board-refresh-status" data-kind="' + esc(pkAutoState.refreshMsgKind || '') + '"' +
      (pkAutoState.refreshMsg ? '' : ' style="display:none"') + '>' + esc(pkAutoState.refreshMsg || '') + '</div>';
    var body;
    if (pkAutoState.boardRows) {
      body = (pkAutoState.boardError
        ? '<div class="tdaily-board-note" id="tdaily-pk-board-note">这次没拉到新榜，先看上次的。' +
          '<button data-tdaily-action="pk-retry">重试</button></div>' : '') +
        renderPkBoardRows(pkAutoState.boardRows, range, me.name, pkAutoState.boardChampion, me.fp, me);
    } else if (pkAutoState.boardError) {
      body = '<div class="tdaily-my-strip"><div class="tdaily-my-strip-main">' +
        '<div class="tdaily-my-strip-rank">排名暂时没拉到</div>' +
        '<div class="tdaily-my-strip-gap">你的' + rangeLab + ' ' + fmtDur(myVal) + '，网络好了点重试就能看到排名</div></div>' +
        '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-retry" style="flex:none">重试</button></div>' +
        '<div class="tdaily-board-state" id="tdaily-pk-board-note">' + emptyArt() +
        '<div class="tdaily-board-state-title">榜单没拉下来</div>' +
        '<p>' + esc(pkAutoState.boardError) + '。先看看网络，再点重试；还不行可以在浏览器里打开榜单看。</p>' +
        '<div class="tdaily-board-state-btns"><button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-retry">重试</button>' +
        '<a class="tdaily-btn" href="' + esc(pkServerBase()) + '/" target="_blank" rel="noopener" style="text-decoration:none">在浏览器打开榜单</a></div></div>';
    } else {
      body = '<div class="tdaily-my-strip"><div class="tdaily-my-strip-main">' +
        '<div class="tdaily-my-strip-rank">正在拉你的排名…</div>' +
        '<div class="tdaily-my-strip-gap">你的' + rangeLab + ' ' + fmtDur(myVal) + '</div></div></div>' +
        '<div class="tdaily-board-skel" aria-hidden="true"><i></i><i></i><i></i></div>';
    }
    var fetchedAt = pkAutoState.boardFetchedAt[range] || 0;
    var fetchedTxt = fetchedAt ? ('数据更新于 ' + ('0' + new Date(fetchedAt).getHours()).slice(-2) + ':' + ('0' + new Date(fetchedAt).getMinutes()).slice(-2) + ':' + ('0' + new Date(fetchedAt).getSeconds()).slice(-2) + ' · 服务器同步可能慢几十秒，对不上点刷新 · ') : '';
    return '<div class="tdaily-card tdaily-board-card" id="tdaily-pk-board-card">' + boardHeadHtml(title, sub) + tabs + body +
      '<div class="tdaily-board-foot">' + fetchedTxt + '只显示昵称、时长和段位，改名不丢排名 · 蝉联按天结算，改名不断 · ' +
      '<a href="' + esc(pkServerBase()) + '/" target="_blank" rel="noopener">在浏览器打开榜单</a></div></div>';
  }
  // 总览只留紧凑入口卡，完整榜单在「榜单」页；总览不拉榜，保流畅
  function renderBoardEntry() {
    var pk = loadPk();
    var me = myPkData();
    var ava = boardAvatar(pk.name, 'tdaily-board-entry-ava', '');
    if (!pkJoined()) {
      return '<div class="tdaily-card tdaily-board-entry-card" id="tdaily-board-entry"><div class="tdaily-board-entry">' + ava +
        '<div class="tdaily-board-entry-main"><div class="tdaily-card-lab">酒馆榜单</div>' +
        '<div class="tdaily-board-entry-rank">还没上榜</div>' +
        '<div class="tdaily-board-entry-sub">' + (settings.pkConsent === 'no'
          ? '你还没加入时长 PK，榜单可以随便看，想比随时加入。'
          : '第一次进榜单会先问你愿不愿意公开时长，愿意才加入 PK。') + '</div></div>' +
        '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="goto-board" style="flex:none">去榜单</button></div></div>';
    }
    var rows = pkAutoState.boardCache.today || (pkAutoState.boardRange === 'today' ? pkAutoState.boardRows : null);
    var rankText = '今日陪伴 ' + fmtDur(me.today);
    var subText = '点开看日榜 / 月榜 / 综合榜，改名不丢排名。';
    if (rows && rows.length) {
      var sorted = rows.slice().sort(function (a, b) { return (b.today || 0) - (a.today || 0) || (b.total || 0) - (a.total || 0); });
      var idx = -1;
      sorted.forEach(function (r, i) {
        if (idx < 0 && ((me.fp && r.fp) ? r.fp === me.fp : r.name === pk.name)) idx = i;
      });
      if (idx >= 0) {
        rankText = '今日第 ' + (idx + 1) + ' 名 · ' + fmtDur(me.today);
        if (idx === 0 && sorted.length > 1) subText = '你就是今日榜首，领先第二名 ' + Math.max(0, Math.round((sorted[0].today || 0) - (sorted[1].today || 0))) + ' 分钟。';
        else if (idx > 0) subText = '榜首是「' + sorted[0].name + '」，与上一名差 ' + Math.max(0, Math.round((sorted[idx - 1].today || 0) - (sorted[idx].today || 0))) + ' 分钟。';
      } else {
        rankText = '今日陪伴 ' + fmtDur(me.today) + ' · 还没同步上榜';
      }
    }
    return '<div class="tdaily-card tdaily-board-entry-card" id="tdaily-board-entry"><div class="tdaily-board-entry">' + ava +
      '<div class="tdaily-board-entry-main"><div class="tdaily-card-lab">酒馆榜单 · ' + esc(pk.name) + '</div>' +
      '<div class="tdaily-board-entry-rank">' + esc(rankText) + '</div>' +
      '<div class="tdaily-board-entry-sub">' + esc(subText) + '</div></div>' +
      '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="goto-board" style="flex:none">看榜单 ›</button></div></div>';
  }
  function renderBoardPage() {
    var pk = loadPk();
    var me = Object.assign({}, myPkData(), { name: pk.name, fp: playerFp(pk.playerId) });
    return '<div class="tdaily-masthead"><div class="tdaily-masthead-title">酒馆榜单</div>' +
      '<div class="tdaily-masthead-sub">和朋友比谁在酒馆待得久。改名不丢排名。</div></div>' +
      consentCardHtml() + renderPkAuto(me) +
      '<div class="tdaily-invite-row"><span>榜上人少？邀请朋友一起上榜</span>' +
      '<button class="tdaily-btn" data-tdaily-action="pk-copy-invite" style="flex:none">复制邀请</button></div>' +
      '<details class="tdaily-fold-card" id="tdaily-pk-settings-fold"><summary>我的上榜设置 · 昵称「' + esc(pk.name) + '」· 点开改名</summary>' +
      '<div class="tdaily-card-lab" style="margin-top:6px">上榜昵称</div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;align-items:center"><input id="tdaily-pk-name" class="tdaily-pk-input" maxlength="24" value="' + esc(pk.name) + '" placeholder="上榜昵称，自己起一个">' +
      '<button class="tdaily-btn" style="flex:none" data-tdaily-action="pk-name" data-tdaily-value="board">保存昵称</button></div>' +
      '<p class="tdaily-sub" style="margin-top:6px">最多 20 个字。改名只是换显示的名字，排名和蝉联都还是你的，旧名字那行会自动清掉。</p>' +
      '<details class="tdaily-pk-details"><summary>以前用过别的名字，榜上还有旧的那行？</summary>' +
      '<p class="tdaily-sub">把旧名字填进来（比如以前的默认名），点清理，榜上那行旧的就会删掉，只留你现在这一行。清完人数变少是正常的，那本来就是你自己的重复行。</p>' +
      '<div style="display:flex;gap:8px;margin-top:8px;align-items:center"><input id="tdaily-pk-alias" class="tdaily-pk-input" maxlength="24" placeholder="以前用过的旧名字">' +
      '<button class="tdaily-btn" style="flex:none" data-tdaily-action="pk-alias-add">清理旧行</button></div>' +
      (pk.aliases && pk.aliases.length
        ? '<p class="tdaily-sub" style="margin-top:6px">已记下的曾用名：' + esc(pk.aliases.join('、')) + '</p>' : '') +
      '</details>' +
      (settings.pkConsent === 'yes'
        ? '<div style="margin-top:12px"><button class="tdaily-btn" data-tdaily-action="pk-exit">退出时长 PK，删掉榜上我那行</button>' +
          '<p class="tdaily-sub" style="margin-top:6px">退出后不再上报，榜上你的昵称、时长、段位都会删掉。想回来随时再加入。</p></div>'
        : '') +
      '</details>' +
      renderPk();
  }
  function loadPkBoardUi() {
    // 榜单只在打开「榜单」页时拉取；先显示缓存，上报和拉榜合并成一轮，不重复整页重渲染
    if (ui.page !== 'board' || !pkServerBase() || pkAutoState.boardLoading) return; // 没加入也能看榜，上报由同意门拦
    var range = pkAutoState.boardRange;
    var hadCache = !!pkAutoState.boardCache[range];
    var fresh = hadCache && Date.now() - (pkAutoState.boardFetchedAt[range] || 0) < PK_BOARD_CACHE;
    reportPkAuto().then(function (did) {
      if (!ui.open || ui.page !== 'board') return;
      // 打开榜单页必拉最新（先显示缓存垫底）；上报成功更要拉，免得自己那行还是旧的
      return fetchPkBoard(range, { force: true })
        .then(function () { if (ui.open && ui.page === 'board') renderBody(); });
    });
  }
  function renderPk() {
    var pk = loadPk();
    var me = myPkData();
    var code = encodePk(me);
    var rows = pkLeaderboard(me, pk.friends).map(function (r, i) {
      var tierName = computeRankTier(Math.round(r.total || 0)).name;
      return '<div class="tdaily-pk-mini-row"><span class="tdaily-rank-num" style="width:26px">' + (i + 1) + '</span>' +
        '<span class="tdaily-pk-mini-name">' + esc(r.name) + (r.isMe ? '<span class="tdaily-me-badge">我</span>' : '') + '</span>' +
        '<span class="tdaily-pk-mini-today">今日 ' + fmtDur(r.today) + '</span>' +
        '<span class="tdaily-pk-mini-meta">累计 ' + fmtDur(r.total) + ' · ' + esc(tierName) + '</span>' +
        (r.isMe ? '' : '<button class="tdaily-btn" style="padding:2px 10px;flex:none" data-tdaily-action="pk-delete" data-tdaily-value="' + r.idx + '">删除</button>') +
        '</div>';
    }).join('');
    return '<details class="tdaily-fold-card" id="tdaily-pk-card"><summary>和朋友 PK（纯本地，不用服务器）</summary>' +
      '<p class="tdaily-sub">把你的 PK 码复制发给朋友，朋友在日报里粘贴就能和你比今日谁呆得久。PK 码不用服务器，数据由对方自愿分享；朋友改名后发新码，导入会更新他原来那行，不会多出一行。</p>' +
      '<div style="display:flex;gap:8px;align-items:center;margin-top:10px">' +
      '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="pk-copy">复制我的 PK 码</button>' +
      '<span class="tdaily-sub" id="tdaily-pk-copy-note">码不展示，点复制发给朋友就行</span></div>' +
      '<details class="tdaily-pk-details"><summary>展开查看 PK 码</summary>' +
      '<textarea id="tdaily-pk-code" class="tdaily-pk-area" readonly rows="3">' + esc(code) + '</textarea></details>' +
      '<details class="tdaily-pk-details"><summary>导入朋友的 PK 码</summary>' +
      '<textarea id="tdaily-pk-import" class="tdaily-pk-area" rows="2" placeholder="把朋友的 PK 码粘贴到这里"></textarea>' +
      '<button class="tdaily-btn" data-tdaily-action="pk-import" style="margin-top:8px">导入</button></details>' +
      '<div class="tdaily-card-lab" style="margin-top:16px">小榜单（按今日时长）</div>' +
      '<div class="tdaily-sleep-list">' + rows + '</div></details>';
  }
  var ORB_COLORS = [
    ['#a9c6bb', '#6eaf9a'], ['#7fc8ae', '#4f9278'], ['#f2b183', '#e07f5f'],
    ['#e8c07a', '#c99a3f'], ['#e59bb4', '#c96f92'], ['#b39ddb', '#7e6bb8'],
    ['#f0d48a', '#b8860b'], ['#c98a5e', '#7a4a2b']
  ];
  function orbHtml(st) {
    return '<div class="tdaily-orb-wrap"><div class="tdaily-orb" role="img" aria-label="段位 ' + esc(st.rankTier.name) + '">' +
      '<i class="tdaily-orb-spark tdaily-orb-spark-a">✦</i><i class="tdaily-orb-spark tdaily-orb-spark-b">✧</i>' +
      '<div class="tdaily-orb-txt">' + badgeIcon('moon', 'tdaily-orb-moon') +
      '<div class="tdaily-orb-tier" style="font-size:' + (st.rankTier.name.length >= 7 ? 12 : st.rankTier.name.length >= 6 ? 13 : 14.5) + 'px">' + esc(st.rankTier.name) + '</div></div></div>' +
      '<div class="tdaily-orb-cap">酒馆段位</div></div>';
  }
  function titleCardHtml(st) {
    var info = pickTitleInfo(st);
    var sub = info.reason +
      (scanState.running ? '（扫描中，先用已有数据算的）' : '');
    var topAva = st.ranking && st.ranking[0]
      ? avatarImg(st.ranking[0].avatar, st.ranking[0].name, 'tdaily-title-ava', 'tdaily-title-avfb', false, true) : '';
    return '<div class="tdaily-titlecard" id="tdaily-title-card">' + '<div class="tdaily-card-lab tdaily-title-lab">' + badgeIcon('moon', 'tdaily-title-ico') + rangeLabel() + '称号</div>' +
      '<div class="tdaily-titlecard-name">' + topAva + esc(info.name) + '</div>' +
      '<div class="tdaily-titlecard-sub">' + esc(sub) + '</div>' +
      '<div class="tdaily-concept">称号看' + rangeLabel() + '怎么聊，会变；段位看累计陪了多久，是长期身份。</div></div>';
  }
  function recentCharsForTier(st) {
    if (st.ranking && st.ranking.length) return st.ranking.slice(0, 3);
    // 今天还没聊时 ranking 是空的：用最近聊过的角色兜底，不留空位错位
    var seen = {}, out = [];
    memorySummaries().slice().sort(function (a, b) { return (b.lastTs || 0) - (a.lastTs || 0); })
      .forEach(function (x) {
        if (out.length >= 3 || seen[x.avatar]) return;
        seen[x.avatar] = 1;
        out.push({ avatar: x.avatar, name: x.charName });
      });
    return out;
  }
  function tierCardHtml(st) {
    var recent = recentCharsForTier(st);
    var recentHtml = recent.length
      ? '<div class="tdaily-tier-avas-lab">最近陪你的角色</div><div class="tdaily-tier-avas">' + recent.map(function (c) {
          return '<span class="tdaily-tier-recent tdaily-clickable"' + charAttrs(c.avatar, c.name) + '>' +
            avatarImg(c.avatar, c.name, 'tdaily-ava', 'tdaily-ava-fb', false, true) +
            '<span class="tdaily-tier-recent-name">' + esc(c.name) + '</span></span>';
        }).join('') + '</div>'
      : '<div class="tdaily-tier-avas-lab">最近陪你的角色</div><p class="tdaily-sub" style="margin:4px 0 0">还没聊过，去抽一张卡开聊吧。</p>';
    return '<div class="tdaily-card" id="tdaily-tier-card"><div class="tdaily-tier-flex">' + orbHtml(st) +
      '<div style="flex:1;min-width:0"><div class="tdaily-card-lab">酒馆段位 · 累计陪伴 ' + fmtDur(st.allMinutes) + ((st.pendingLines || st.unreadableLines) ? '（实算 ' + fmtDur(st.realMinutes) + ' + 估算 ' + fmtDur(st.estMinutes) + '）' : '（全部实算）') + '</div>' +
      '<div class="tdaily-topname">' + esc(st.rankTier.name) + '</div>' +
      '<div class="tdaily-rank-track"><div class="tdaily-rank-fill first" style="width:' + Math.max(3, Math.round(st.rankTier.progress * 100)) + '%"></div></div>' +
      (st.durationAnomaly ? '<p class="tdaily-sub" style="color:var(--tdaily-accent);font-weight:650">这次扫出的累计（' + fmtDur(st.durationAnomaly.rawMinutes) + '）比上次完整记录（' + fmtDur(st.durationAnomaly.snapMinutes) + '）少了一截，先按上次完整记录显示，没有覆盖。等自动重扫补完会自己核对；一直不对就去设置点「重新计算」。</p>' : '') +
      '<p class="tdaily-sub tdaily-tier-next">' + (st.rankTier.next
        ? '距「' + esc(st.rankTier.next) + '」还差 ' + fmtDur(st.rankTier.remainMin)
        : '已经是最高段位了') + (st.pendingLines ? '。还有 ' + st.pendingLines + ' 条线补全中，补完自动合并' : (st.unreadableLines ? '。' + st.unreadableLines + ' 条线读不到，已按估算计' : '')) + '。</p></div></div>' +
      recentHtml + tierLadderHtml(st) + '</div>';
  }
  function coverHtml(st) {
    var top = st.ranking[0];
    if (!top) return '';
    return '<div class="tdaily-cover tdaily-clickable" id="tdaily-cover-card"' + charAttrs(top.avatar, top.name) + '>' +
      posterImgs(top.avatar, top.name) +
      '<div class="tdaily-cover-shade"></div>' +
      '<div class="tdaily-cover-lab">酒馆日报 × 角色卡</div>' +
      '<span class="tdaily-cover-hint">点开看他 ›</span>' +
      '<div class="tdaily-cover-txt"><div class="tdaily-cover-name">' + esc(top.name) + '</div>' +
      '<div class="tdaily-cover-sub">' + rangeLabel() + '最常陪你 · ' + fmtDur(top.minutes) + ' · ' + top.floors + ' 楼</div>' +
      '<div class="tdaily-cover-sub tdaily-cover-cta">点一下看和他聊的关键词，再决定要不要继续聊</div></div></div>';
  }
  function renderOverview(st) {
    if (!st.floors) {
      if (!scanState.running && extractFailed()) {
        return '<div class="tdaily-empty">' + emptyArt() +
          '<div class="tdaily-h1">聊天记录没提取出来</div>' +
          '<p>不是你没聊，是这次读取没成功。可以重新扫描一次；还不行就去设置页看扫描日志，截图发给我。</p>' +
          '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="rescan">重新扫描</button>' +
          '<button class="tdaily-btn" data-tdaily-action="goto-settings">去设置看日志</button></div>';
      }
      return '<div class="tdaily-empty">' + emptyArt() + '<div class="tdaily-h1">今天还没聊过</div>' +
        '<p>去抽一张卡开聊，回来这里就会有你的今日酒馆。想看以前的日子，去「回顾」页。</p>' +
        '<button class="tdaily-btn" data-tdaily-action="goto-review">去回顾看看</button></div>' +
        tierCardHtml(st) + titleCardHtml(st) + renderBoardEntry();
    }
    var L = rangeLabel();
    var stack = st.ranking.slice(0, 5).map(function (c) { return avatarImg(c.avatar, c.name, 'tdaily-ava', 'tdaily-ava-fb', false, true); }).join('');
    var top = st.ranking[0];
    var onlineHtml = st.onlineKnown
      ? '<div class="tdaily-row"><span class="lab">在线时长（真实记录）</span><span class="val">' + fmtDur(st.onlineMin) + '</span></div>'
      : '<div class="tdaily-row"><span class="lab">在线时长</span><span class="val" style="font-size:15px">从今天起开始记录</span></div>';
    return '' +
      '<div class="tdaily-coast" aria-hidden="true"><span class="tdaily-coast-lab">蓝 眼 泪</span>' +
      '<svg viewBox="0 0 480 34" preserveAspectRatio="none"><path d="M0 20 C60 6 110 30 175 20 C240 10 300 32 365 20 C415 12 450 24 480 16 L480 34 L0 34 Z" fill="var(--tdaily-bg)"/></svg></div>' +
      '<div class="tdaily-date">' + esc(rangeTitle()) + '</div>' +
      '<div class="tdaily-h1">' + L + '酒馆</div><div class="tdaily-rule"></div>' + coverHtml(st) +
      '<div class="tdaily-big" id="tdaily-big-dur" data-minutes="' + Math.round(st.totalMinutes) + '">' + bigDurHtml(st.totalMinutes) + '</div>' +
      '<div class="tdaily-sub">陪伴时长（按聊天记录估算）' + (ui.range === 'year'
        ? (st.pendingLines
          ? ' · 已扫实算 ' + fmtDur(st.rangeRealMinutes) + ' + 待补估算 ' + fmtDur(st.rangeEstMinutes) + '（' + st.pendingLines + ' 条线后台补全中，补完合并；累计 ' + fmtDur(st.allMinutes) + ' = 实算 ' + fmtDur(st.realMinutes) + ' + 估算 ' + fmtDur(st.estMinutes) + '）'
          : ' · 全部已扫实算')
        : (st.pendingLines ? ' · 还有 ' + st.pendingLines + ' 条线补全中，今日先按已读到的算，补完自动合并' : (st.unreadableLines ? ' · ' + st.unreadableLines + ' 条线读不到，今日先按已读到的算，累计已含估算' : ''))) + '</div>' +
      '<div class="tdaily-stack">' + stack + '<span class="tdaily-sub">' + st.ranking.length + ' 位角色陪你' +
      (top ? ' · 今日最常陪你的是 ' + esc(top.name) : '') + '</span></div>' +
      renderBoardEntry() + tierCardHtml(st) + titleCardHtml(st) +
      '<div class="tdaily-rows">' +
      '<div class="tdaily-row"><span class="lab">对话楼层</span><span class="val">' + st.floors + ' 楼</span></div>' +
      '<div class="tdaily-row"><span class="lab">推进剧情线</span><span class="val">' + st.lines.length + ' 条</span></div>' +
      '<div class="tdaily-row"><span class="lab">你说的话</span><span class="val">' + fmtWords(st.userWords) + '</span></div>' +
      '<div class="tdaily-row"><span class="lab">他回的话</span><span class="val">' + fmtWords(st.charWords) + '</span></div>' +
      onlineHtml +
      (st.reroll ? '<div class="tdaily-row"><span class="lab">重roll</span><span class="val">' + st.reroll + ' 次</span></div>' : '') +
      (st.genWaitMin ? '<div class="tdaily-row"><span class="lab">等他回话</span><span class="val">' + fmtDur(st.genWaitMin) + '</span></div>' : '') +
      '</div>' +
      (top ? '<div class="tdaily-card tdaily-topcard tdaily-clickable"' + charAttrs(top.avatar, top.name) + '>' + avatarImg(top.avatar, top.name, 'tdaily-topimg', 'tdaily-topfb', true, true) +
        '<div style="flex:1;min-width:0"><div class="tdaily-card-lab">最长陪伴</div><div class="tdaily-topname">' + esc(top.name) + '</div>' +
        '<div class="tdaily-sub">' + fmtDur(top.minutes) + ' · ' + top.floors + ' 楼</div></div><span class="tdaily-click-hint">点开看 ›</span></div>' : '') +
      '<div class="tdaily-quote">“' + esc(summarySentence(st)) + '”</div>';
  }
  function memorySummaries() {
    ensureCacheShape();
    return Object.keys(cache.chats).map(function (k) { return cache.chats[k]; })
      .filter(function (x) { return x && x.charName && (x.totalFloors || (x.msgs && x.msgs.length)); });
  }
  function fmtDate(ts) {
    if (!ts) return '—';
    var d = new Date(ts);
    return d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
  }
  function renderMemory(st, embedded) {
    var now = Date.now(), nd = new Date(now);
    var sums = memorySummaries();
    // 那年今日 / 上月今日：索引一遍建好缓存，1643 线不再每次渲染全扫消息
    var memKey = cache.updatedAt + '|' + sums.length + '|' + scanState.lines;
    if (!renderMemory._idx || renderMemory._idx.key !== memKey) {
      var idx = {};
      sums.forEach(function (x) {
        if (x.estimated) return;
        var perDay = {};
        (x.msgs || []).forEach(function (m) {
          if (!m[0] || m[9]) return; // 回忆楼数不算开场白
          var dk = dateKey(m[0]);
          perDay[dk] = (perDay[dk] || 0) + 1;
        });
        Object.keys(perDay).forEach(function (dk) {
          var parts = dk.split('-');
          var md = parts[1] + '-' + parts[2];
          (idx[md] = idx[md] || []).push({ s: x, floors: perDay[dk], when: parseTs(dk + 'T12:00:00'), year: Number(parts[0]) });
        });
      });
      renderMemory._idx = { key: memKey, idx: idx };
    }
    function onThisDay(month, day, excludeYear) {
      var md = String(month + 1).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      return (renderMemory._idx.idx[md] || [])
        .filter(function (x) { return x.year !== excludeYear; })
        .sort(function (a, b) { return b.when - a.when; }).slice(0, 6);
    }
    function nearestMemory() {
      // 兜底：最近一个有聊天记录的日子（今天之前），那年今日没有也不空白
      var daily = st.dailyMinutes || {};
      var keys = Object.keys(daily).filter(function (dk) { return daily[dk] > 0 && dk < dateKey(now); }).sort();
      if (!keys.length) return null;
      var dk = keys[keys.length - 1];
      var parts = dk.split('-');
      var list = onThisDay(Number(parts[1]) - 1, Number(parts[2]), -1)
        .filter(function (x) { return x.year === Number(parts[0]); });
      return list.length ? { dk: dk, list: list } : null;
    }
    var lastMonth = new Date(nd.getFullYear(), nd.getMonth() - 1, 1);
    var todayMem = onThisDay(nd.getMonth(), nd.getDate(), nd.getFullYear());
    var lastMonthMem = onThisDay(lastMonth.getMonth(), nd.getDate(), -1)
      .filter(function (x) { return new Date(x.when).getFullYear() === lastMonth.getFullYear(); });
    function memCards(list, emptyText) {
      if (!list.length) return '<p class="tdaily-sub">' + emptyText + '</p>';
      return '<div class="tdaily-mem-grid">' + list.map(function (x, xi) {
        return '<div class="tdaily-mem-card tdaily-clickable"' + charAttrs(x.s.avatar, x.s.charName) + '>' + avatarImg(x.s.avatar, x.s.charName, 'tdaily-mem-ava', 'tdaily-mem-fb', false, xi < 4) +
          '<div class="tdaily-mem-name">' + esc(x.s.charName) + '</div>' +
          '<div class="tdaily-sub">' + fmtDate(x.when) + ' · 当时 ' + x.floors + ' 楼</div></div>';
      }).join('') + '</div>';
    }
    // 随机重温：旧线随机抽（优先 7 天前开的）
    var oldLines = sums.filter(function (x) { return !x.estimated && x.firstTs && now - x.firstTs > 7 * 86400000; });
    if (!oldLines.length) oldLines = sums.filter(function (x) { return !x.estimated; });
    if (!oldLines.length) oldLines = sums;
    var pick = null;
    if (oldLines.length) {
      ui.memorySeenKeys = ui.memorySeenKeys || [];
      var pk = ui.memoryPickKey;
      pick = oldLines.filter(function (x) { return (x.avatar + '|' + x.file) === pk; })[0] || null;
      if (!pick) {
        var unseen = oldLines.filter(function (x) { return ui.memorySeenKeys.indexOf(x.avatar + '|' + x.file) < 0; });
        if (!unseen.length) { ui.memorySeenKeys = []; unseen = oldLines; }
        pick = unseen[Math.floor(Math.random() * unseen.length)];
        ui.memoryPickKey = pick.avatar + '|' + pick.file;
        ui.memorySeenKeys.push(ui.memoryPickKey);
      }
    }
    var pickHtml = pick
      ? '<div class="tdaily-cover tdaily-cover-mem tdaily-clickable"' + charAttrs(pick.avatar, pick.charName) + '>' + posterImgs(pick.avatar, pick.charName) +
        '<div class="tdaily-cover-shade"></div><div class="tdaily-cover-txt"><div class="tdaily-cover-name">' + esc(pick.charName) + '</div>' +
        '<div class="tdaily-cover-sub">' + fmtDate(pick.firstTs || pick.createTs) + ' 开线 · 共 ' + (pick.totalFloors || 0) +
        ' 楼 · 最后聊 ' + fmtDate(pick.lastTs) + '</div></div></div>'
      : '<p class="tdaily-sub">还没有旧线可以重温，先去聊几条吧。</p>';
    // 纪念日
    var firstByChar = {}, longest = null, sleepiest = null;
    sums.forEach(function (x) {
      var f = x.firstTs || x.createTs;
      if (f && (!firstByChar[x.avatar] || f < firstByChar[x.avatar].ts)) firstByChar[x.avatar] = { ts: f, name: x.charName, avatar: x.avatar };
      if (!longest || (x.totalFloors || 0) > (longest.totalFloors || 0)) longest = x;
      if (x.lastTs && (!sleepiest || x.lastTs < sleepiest.lastTs)) sleepiest = x;
    });
    var anniv = Object.keys(firstByChar).map(function (k) { return firstByChar[k]; })
      .map(function (c) { c.days = Math.floor((now - c.ts) / 86400000); return c; })
      .filter(function (c) { return c.days >= 100; })
      .sort(function (a, b) { return b.days - a.days; }).slice(0, 5);
    function annivRow(avatar, name, sub, badge) {
      return '<div class="tdaily-anniv-row tdaily-clickable"' + charAttrs(avatar, name) + '>' +
        avatarImg(avatar, name, 'tdaily-anniv-ava', 'tdaily-anniv-ava-fb', false, true) +
        '<span class="tdaily-anniv-main"><span class="tdaily-anniv-name">' + esc(name) + '</span>' +
        '<span class="tdaily-anniv-sub">' + sub + '</span></span>' +
        (badge ? '<span class="tdaily-anniv-badge">' + badge + '</span>' : '') +
        '<span class="tdaily-anniv-chev">›</span></div>';
    }
    var annivHtml = (anniv.length ? anniv.map(function (c) {
        return annivRow(c.avatar, c.name, '第一次聊天 ' + fmtDate(c.ts),
          '认识 ' + c.days + ' 天' + (c.days >= 365 ? ' · 满一年' : c.days >= 100 ? ' · 满百天' : ''));
      }).join('') : '<p class="tdaily-sub">还没有满 100 天的角色，慢慢陪就有了。</p>') +
      (longest ? annivRow(longest.avatar, longest.charName, '陪伴最久的线', (longest.totalFloors || 0) + ' 楼') : '') +
      (sleepiest ? annivRow(sleepiest.avatar, sleepiest.charName,
        '沉睡最久的线 · 最后 ' + fmtDate(sleepiest.lastTs),
        Math.floor((now - sleepiest.lastTs) / 86400000) + ' 天没聊') : '');
    // 年度热力图：近 365 天 div 网格一次生成
    var daily = st.dailyMinutes || {};
    var cells = '', maxMin = 1;
    var days = [];
    for (var i = 364; i >= 0; i--) {
      var dk = dateKey(now - i * 86400000);
      var mins = daily[dk] || 0;
      days.push({ dk: dk, mins: mins });
      if (mins > maxMin) maxMin = mins;
    }
    cells = days.map(function (d) {
      var lv = d.mins <= 0 ? 0 : d.mins < maxMin * 0.25 ? 1 : d.mins < maxMin * 0.5 ? 2 : d.mins < maxMin * 0.75 ? 3 : 4;
      return '<button class="tdaily-heat tdaily-heat-' + lv + (ui.heatDay === d.dk ? ' on' : '') +
        '" data-tdaily-action="heat" data-tdaily-value="' + d.dk + '" title="' + d.dk + ' ' + Math.round(d.mins) + ' 分钟" aria-label="' + d.dk + '"></button>';
    }).join('');
    ui.heatDaily = daily;
    var heatSel = ui.heatDay ? '<p class="tdaily-sub" id="tdaily-heat-detail">' + esc(ui.heatDay) + ' 陪伴 ' +
      fmtDur(daily[ui.heatDay] || 0) + ((daily[ui.heatDay] || 0) > 0 ? '' : '，那天没来酒馆') + '</p>'
      : '<p class="tdaily-sub" id="tdaily-heat-detail">点一个格子看那天陪了多久。</p>';
    var nearMem = (!todayMem.length && !lastMonthMem.length) ? nearestMemory() : null;
    return (embedded ? '<div class="tdaily-section-title">那年今日</div>'
        : '<div class="tdaily-date">回忆</div><div class="tdaily-h1">那年今日</div><div class="tdaily-rule"></div>') +
      (todayMem.length ? memCards(todayMem, '')
        : nearMem ? '<p class="tdaily-sub">往年今天和上月今天都没聊过，先看看最近的回忆日 ' + esc(nearMem.dk) + '：</p>' + memCards(nearMem.list, '')
        : memCards(todayMem, '往年今天还没聊过，看看上月今日吧。')) +
      '<div class="tdaily-card"><div class="tdaily-card-lab">上月今日</div>' + memCards(lastMonthMem, '上月今天也没聊，回忆还在路上。') + '</div>' +
      '<div class="tdaily-card"><div class="tdaily-card-lab">随机重温一条旧线</div>' + pickHtml +
      '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="memory-random" style="margin-top:12px">再抽一条</button></div>' +
      '<div class="tdaily-card"><div class="tdaily-card-lab">纪念日</div><div class="tdaily-sleep-list">' + annivHtml + '</div></div>' +
      '<div class="tdaily-card"><div class="tdaily-card-lab">年度热力图 · 近 365 天</div>' +
      '<div class="tdaily-heatmap" id="tdaily-heatmap">' + cells + '</div>' + heatSel + '</div>';
  }
  function renderLines(st, embedded) {
    var L = rangeLabel();
    var chips = '<div class="tdaily-chips">' +
      '<span class="tdaily-chip"><i style="background:var(--tdaily-accent2)"></i>新开 ' + st.lineCounts.new + '</span>' +
      '<span class="tdaily-chip"><i style="background:var(--tdaily-accent)"></i>续聊 ' + st.lineCounts.continued + '</span>' +
      '<span class="tdaily-chip"><i style="background:var(--tdaily-gold)"></i>分支 ' + st.lineCounts.branch + '</span></div>';
    var tagInfo = {
      new: ['新开', 'var(--tdaily-accent2)'], continued: ['续聊', 'var(--tdaily-accent)'], branch: ['分支', 'var(--tdaily-gold)']
    };
    var cards = st.lines.slice(0, 30).map(function (ln, li) {
      var tag = tagInfo[ln.cls];
      var nodes = '';
      for (var k = 0; k < 6; k++) {
        var frac = k / 5;
        nodes += '<span class="tdaily-node" style="left:' + (frac * 100) + '%;background:' +
          (frac <= ln.progress ? tag[1] : 'var(--tdaily-track)') + '"></span>';
      }
      return '<div class="tdaily-line-card tdaily-clickable"' + charAttrs(ln.avatar, ln.charName) + '><div class="tdaily-line-top">' +
        avatarImg(ln.avatar, ln.charName, 'tdaily-line-ava', 'tdaily-line-fb', false, li < 6) +
        // v0.5.2 名字横排完整：名字独占一行、线名下一行，长文件名再长也不把名字挤成竖排
        '<div class="tdaily-line-main"><span class="tdaily-line-name">' + esc(ln.charName) + '</span>' +
        '<span class="tdaily-line-sub">' + esc(ln.name) + '</span></div>' +
        '<span class="tdaily-pill" style="background:' + tag[1] + '">' + tag[0] + '</span></div>' +
        '<div class="tdaily-thread"><div class="tdaily-thread-fill" style="width:' + Math.round(ln.progress * 100) + '%;background:' + tag[1] + '"></div>' + nodes + '</div>' +
        '<div class="tdaily-line-meta"><span>' + L + ' +' + ln.todayFloors + ' 楼 · 共 ' + ln.totalFloors + ' 楼</span>' +
        '<span>最后 ' + fmtClock(ln.lastTs) + '</span></div></div>';
    }).join('');
    if (!st.lines.length) cards = '<div class="tdaily-empty"><div class="tdaily-h1">这段时间没有推进的线</div><p>开一条新线聊聊吧。</p></div>';
    var sleepNote = st.lineCounts.sleeping
      ? '<p class="tdaily-sub" style="margin-top:16px">还有 ' + st.lineCounts.sleeping + ' 条线沉睡着，最久的一条 ' + st.sleepingMaxDays + ' 天没碰了。</p>' : '';
    return (embedded
        ? '<div class="tdaily-section-title">剧情线</div><div class="tdaily-section-sub">' + L + '推进了 ' + st.lines.length + ' 条线</div>'
        : '<div class="tdaily-date">剧情线</div><div class="tdaily-h1">' + L + '推进了 ' + st.lines.length + ' 条线</div><div class="tdaily-rule"></div>') +
      chips + cards + sleepNote;
  }
  function renderSleep(st) {
    var sl = st.sleep;
    var head = '<div class="tdaily-sleep-head"><div class="tdaily-h1" style="font-size:19px">作息</div></div>';
    if (!sl || !sl.nights.length) {
      return head + '<p class="tdaily-sub">这段时间晚上没有聊天记录，看不出作息。</p>';
    }
    var rows = sl.recent.map(function (n) {
      return '<div class="tdaily-sleep-row"><span>' + fmtNightDate(n.key) + '</span>' +
        '<span class="tdaily-sleep-time">' + fmtClock(n.lastTs) + '</span>' +
        '<span class="tdaily-sleep-char">' + esc(n.charName || '') + '</span></div>';
    }).join('');
    var wakeHtml = sl.avgWakeClock
      ? '<div class="tdaily-row"><span class="lab">平均起床估计（第一条消息）</span><span class="val">' + sl.avgWakeClock + '</span></div>' +
        (sl.earliestWake ? '<div class="tdaily-row"><span class="lab">起得最早的一天</span><span class="val" style="font-size:16px">' +
          fmtNightDate(sl.earliestWake.key).replace('晚', '') + ' ' + fmtClock(sl.earliestWake.wakeTs) + '</span></div>' : '') +
        (sl.avgGapMin ? '<div class="tdaily-row"><span class="lab">疑似睡眠时长（平均）</span><span class="val">' + fmtDur(sl.avgGapMin) + '</span></div>'
          : '<div class="tdaily-row"><span class="lab">疑似睡眠时长</span><span class="val" style="font-size:15px">样本太少先不算</span></div>')
      : '';
    return head +
      '<p class="tdaily-sub">只看最近 30 天（年档看该年）。每晚最后活动时间（18:00 到次日 06:00 算一夜）。最后一条消息之后没动静，只能推测你去睡了，也可能在刷别的，所以是「疑似入睡」的下限估计。</p>' +
      '<div class="tdaily-rows">' +
      '<div class="tdaily-row"><span class="lab">平均睡前最后活动</span><span class="val">' + sl.avgLastClock + '</span></div>' +
      '<div class="tdaily-row"><span class="lab">熬夜冠军</span><span class="val" style="font-size:16px">' + fmtNightDate(sl.latest.key) + ' ' + fmtClock(sl.latest.lastTs) +
      (sl.latest.charName ? ' · ' + esc(sl.latest.charName) : '') + '</span></div>' +
      '<div class="tdaily-row"><span class="lab">睡得最早的一晚</span><span class="val" style="font-size:16px">' + fmtNightDate(sl.earliest.key) + ' ' + fmtClock(sl.earliest.lastTs) + '</span></div>' +
      '<div class="tdaily-row"><span class="lab">连续过 0 点</span><span class="val">' + sl.past0.current + ' 晚' +
      (sl.past0.best > sl.past0.current ? '<span class="tdaily-sub">（最长 ' + sl.past0.best + ' 晚）</span>' : '') + '</span></div>' +
      '<div class="tdaily-row"><span class="lab">连续过 2 点</span><span class="val">' + sl.past2.current + ' 晚' +
      (sl.past2.best > sl.past2.current ? '<span class="tdaily-sub">（最长 ' + sl.past2.best + ' 晚）</span>' : '') + '</span></div>' +
      wakeHtml +
      '</div>' +
      '<div class="tdaily-card-lab" style="margin-top:16px">最近 ' + sl.recent.length + ' 晚</div>' +
      '<div class="tdaily-sleep-list">' + rows + '</div>';
  }
  function renderModels(st) {
    var mo = st.models;
    var head = '<div class="tdaily-h1" style="font-size:19px;margin-top:22px">最喜欢的模型</div>';
    if (!mo || !mo.totalAi) return head + '<p class="tdaily-sub">这段时间还没有 AI 回复记录。</p>';
    if (!mo.ranking.length) {
      return head + '<p class="tdaily-sub">这段时间的聊天没存模型信息（老聊天或导入的记录常见），看不出用的哪个模型。</p>';
    }
    var top = mo.ranking[0];
    var rows = mo.ranking.slice(0, 5).map(function (e, i) {
      var subs = (e.subList || []).map(function (sub) {
        return '<div class="tdaily-model-sub"><span>' + esc(sub.name) + '</span>' +
          '<span class="tdaily-model-pc">占该大类 ' + sub.pct + '% · ' + sub.n + ' 楼</span></div>';
      }).join('') + (e.otherSubs
        ? '<div class="tdaily-model-sub tdaily-model-other"><span>其他 ' + e.otherSubs.kinds + ' 种</span>' +
          '<span class="tdaily-model-pc">占该大类 ' + e.otherSubs.pct + '% · ' + e.otherSubs.n + ' 楼</span></div>'
        : '');
      return '<div class="tdaily-model-row"><span class="tdaily-model-name">' + esc(e.name) + '</span>' +
        '<span class="tdaily-model-track"><i style="width:' + Math.max(4, e.pct) + '%"></i></span>' +
        '<span class="tdaily-model-pc">' + e.pct + '% · ' + e.n + ' 楼</span></div>' +
        (subs ? '<details class="tdaily-model-details"><summary>细分类（站子+型号）</summary>' + subs + '</details>' : '');
    }).join('');
    var stageRows = mo.stages.filter(function (x) { return x.ai > 0; }).map(function (x) {
      return '<div class="tdaily-sleep-row"><span>' + esc(x.label) + '</span>' +
        '<span class="tdaily-sleep-time" style="font-size:15px">' + esc(x.top || '未知') + '</span>' +
        '<span class="tdaily-sleep-char">' + (x.top ? x.pct + '%' : '') + '</span></div>';
    }).join('');
    var stageTitle = ui.range === 'year' ? '每个月最常用' : ui.range === 'month' ? '每一周最常用' : ui.range === 'week' ? '每一天最常用' : '今天最常用';
    return head +
      '<p class="tdaily-sub">' + rangeLabel() + '最常用 <b>' + esc(top.name) + '</b>，占全部 AI 回复 ' + top.pct + '%（' + top.n + ' 楼）。大类 % 是占全部 AI 楼层；点开细分类看前 5，细分类 % 是占该大类。</p>' +
      '<div class="tdaily-model-list">' + rows + '</div>' +
      '<div class="tdaily-card-lab" style="margin-top:16px">' + stageTitle + '</div>' +
      '<div class="tdaily-sleep-list">' + stageRows + '</div>' +
      (mo.unknown ? '<p class="tdaily-sub" style="margin-top:8px">另有 ' + mo.unknownPct + '% 的回复没存模型信息（老聊天/导入记录），不算进占比。</p>' : '');
  }
  function renderHours(st, embedded) {
    var max = Math.max.apply(null, st.buckets.concat([1]));
    var bars = st.buckets.map(function (v, h) {
      var cls = (h === st.peakStart || h === (st.peakStart + 1) % 24) && v > 0 ? 'peak' : (v / max >= 0.45 ? 'mid' : '');
      return '<div class="tdaily-bar ' + cls + '" style="height:' + Math.max(3, Math.round(v / max * 100)) + '%" title="' + h + '点"></div>';
    }).join('');
    var peakPct = st.totalMinutes ? Math.round(st.peakMinutes / st.totalMinutes * 100) : 0;
    var segColors = ['var(--tdaily-accent)', 'var(--tdaily-accent2)', 'var(--tdaily-gold)'];
    var segs = st.segments.slice(0, 12).map(function (s, i) {
      return '<div class="tdaily-seg-item"><i style="background:' + segColors[i % 3] + '"></i>' +
        '<span class="tdaily-seg-time">' + fmtClock(s.start) + ' – ' + fmtClock(s.end) + '</span>' +
        '<span class="tdaily-seg-name">' + esc(s.charName) + '</span>' +
        '<div class="tdaily-seg-note">' + esc(s.label) + ' · ' + fmtDur(s.minutes) + ' · ' + s.floors + ' 楼</div></div>';
    }).join('');
    var badge = '';
    if (st.lastMsgTs) {
      var lh = new Date(st.lastMsgTs).getHours();
      if (lh >= 23 || lh < 2) badge = '<div class="tdaily-badge">夜猫子认证 · ' + fmtClock(st.lastMsgTs) + ' 还在说晚安</div>';
      else if (st.firstMsgTs && new Date(st.firstMsgTs).getHours() < 7) badge = '<div class="tdaily-badge">早起鸟认证 · ' + fmtClock(st.firstMsgTs) + ' 就来酒馆了</div>';
    }
    return (embedded
        ? '<div class="tdaily-section-title">你几点在酒馆</div><div class="tdaily-section-sub">' + rangeLabel() + '的 24 小时分布</div>'
        : '<div class="tdaily-date">时段分析</div><div class="tdaily-h1">你几点在酒馆</div><div class="tdaily-rule"></div>') +
      '<div class="tdaily-bars">' + bars + '</div>' +
      '<div class="tdaily-axis"><span>0点</span><span>6点</span><span>12点</span><span>18点</span><span>24点</span></div>' +
      '<div class="tdaily-peak"><div class="tdaily-card-lab">高峰时段</div>' +
      '<div class="tdaily-peak-val">' + st.peakStart + ':00 – ' + ((st.peakStart + 2) % 24) + ':00 · 占' + rangeLabel() + ' ' + peakPct + '%</div></div>' +
      '<div class="tdaily-h1" style="font-size:19px;margin-top:20px">' + rangeLabel() + '时间线</div>' +
      (segs ? '<div class="tdaily-seg">' + segs + '</div>' : '<p class="tdaily-sub">这段时间没有聊天段。</p>') + badge + renderSleep(st) + (embedded ? '' : howHtml());
  }
  function renderKwGenreHtml(st) {
    var kwColors = ['var(--tdaily-accent2)', 'var(--tdaily-accent)', 'var(--tdaily-accent3)', 'var(--tdaily-gold)', 'var(--tdaily-quote)', 'var(--tdaily-sub)'];
    var maxKw = st.keywords.length ? st.keywords[0].count : 1;
    var kw;
    if (settings.theme === 'bluetears' && st.keywords.length) {
      kw = '<div class="tdaily-kw-rows">' + st.keywords.map(function (k) {
        var pct = Math.round((k.score || k.count) / ((st.keywords[0].score || st.keywords[0].count) || 1) * 100);
        var ctx = (k.days > 1 ? k.days + '天' : '') + (k.topCard ? ' · ' + k.topCard : '');
        return '<div class="tdaily-kw-row"><span class="w">' + esc(k.word) + '</span>' +
          '<span class="ln"><i style="width:' + pct + '%"></i></span>' +
          '<span class="pc">' + pct + '%' + (ctx ? ' <span class="tdaily-kw-ctx">' + esc(ctx) + '</span>' : '') + '</span></div>';
      }).join('') + '</div>';
    } else kw = st.keywords.map(function (k, i) {
      var size = 15 + Math.round(((k.score || k.count) / (st.keywords[0].score || maxKw)) * 17);
      var ctx = (k.days > 1 ? k.days + '天' : '') + (k.ctx ? '「' + k.ctx + '」' : (k.topCard ? '· ' + k.topCard : ''));
      return '<span title="' + esc((k.ctx || '') + (k.topCard ? ' 最常出现在 ' + k.topCard : '') + (k.days ? ' · 出现 ' + k.days + ' 天' : '')) +
        '" style="font-size:' + size + 'px;color:' + kwColors[i % kwColors.length] + '">' + esc(k.word) +
        (ctx ? '<small class="tdaily-kw-ctx">' + esc(ctx) + '</small>' : '') + '</span>';
    }).join('');
    var genreColors = ['var(--tdaily-accent2)', 'var(--tdaily-accent)', 'var(--tdaily-accent3)', 'var(--tdaily-gold)', 'var(--tdaily-quote)', 'var(--tdaily-bar)', 'var(--tdaily-sub)', 'var(--tdaily-track)'];
    var genreBar = st.genres.map(function (g, i) {
      return '<div style="flex:' + Math.max(g.pct, 2) + ';background:' + genreColors[i % genreColors.length] + '"></div>';
    }).join('');
    var genreLab = st.genres.map(function (g, i) {
      return '<span class="tdaily-genre-chip"><i style="background:' + genreColors[i % genreColors.length] + '"></i>' + esc(g.name) + ' ' + g.pct + '%</span>';
    }).join('');
    return '<div class="tdaily-section-title">' + rangeLabel() + '关键词</div>' +
      (kw ? (settings.theme === 'bluetears' ? kw : '<div class="tdaily-kw">' + kw + '</div>') : '<p class="tdaily-sub">聊得再多一点，关键词就出来了。</p>') +
      '<div class="tdaily-section-title">题材占比</div>' +
      (st.genres.length ? '<div class="tdaily-genre">' + genreBar + '</div><div class="tdaily-genre-lab">' + genreLab + '</div>' +
        (st.genreSource ? '<p class="tdaily-sub" style="margin-top:6px">' + esc(st.genreSource) + '，按陪伴时长加权。</p>' : '') +
        (st.bigGenres && st.bigGenres.length ? '<p class="tdaily-sub" style="margin-top:4px">大类占比：' +
          st.bigGenres.map(function (g) { return esc(g.name) + ' ' + g.pct + '%'; }).join(' · ') + '</p>' : '')
        : '<p class="tdaily-sub">这段时间还没有题材数据。</p>') +
      renderModels(st);
  }
  function renderRank(st) {
    var L = rankPeriodLabel();
    var maxMin = st.ranking.length ? st.ranking[0].minutes : 1;
    var showN = Math.max(30, ui.rankShow || 30); // 长列表分批：先30名，加载更多再加30，不一次画上百行
    var rows = st.ranking.slice(0, showN).map(function (c, i) {
      var nameCls = 'tdaily-rank-name' + (String(c.name || '').length > 14 ? ' tdaily-rank-name-xlong' : String(c.name || '').length > 8 ? ' tdaily-rank-name-long' : '');
      return '<div class="tdaily-rank"><span class="tdaily-rank-no' + (i === 0 ? ' first' : '') + '">' + (i + 1) + '</span>' +
        avatarImg(c.avatar, c.name, 'tdaily-line-ava', 'tdaily-line-fb', false, i < 8) +
        '<div class="tdaily-rank-main"><span class="' + nameCls + '">' + esc(c.name) + '</span>' +
        '<span class="tdaily-rank-note">' + fmtDur(c.minutes) + ' · ' + c.floors + ' 楼</span>' +
        '<div class="tdaily-rank-track"><div class="tdaily-rank-fill' + (i === 0 ? ' first' : '') + '" style="background:' +
        ['var(--tdaily-accent2)','var(--tdaily-accent)','var(--tdaily-accent3)','var(--tdaily-gold)'][i % 4] +
        ';width:' +
        Math.max(4, Math.round(c.minutes / maxMin * 100)) + '%"></div></div></div>' +
        '<button class="tdaily-rank-go tdaily-clickable" aria-label="看' + esc(c.name) + '的陪伴详情"' + charAttrs(c.avatar, c.name) + '>看他 ›</button></div>';
    }).join('');
    var moreBtn = st.ranking.length > showN
      ? '<button class="tdaily-btn tdaily-rank-more" data-tdaily-action="rank-more">加载更多（已显示 ' + Math.min(showN, st.ranking.length) + ' / 共 ' + st.ranking.length + ' 位）</button>'
      : (st.ranking.length > 30 ? '<p class="tdaily-sub" style="margin-top:16px;text-align:center">共 ' + st.ranking.length + ' 位，都显示完了</p>' : '');
    return '<div class="tdaily-masthead">' +
      '<div class="tdaily-masthead-title">' + L + '角色排行</div>' +
      '<div class="tdaily-masthead-sub">' + L + '最常陪你的人，按陪伴时长排。1 楼 = 1 条实际消息（你和 AI 都算，开场白不算）。下面的周期只管这一页；关键词和题材在「回顾」页。</div>' +
      '<div class="tdaily-masthead-rule"><i></i><b></b><i></i></div></div>' +
      rankSegHtml() +
      (scanState.running
        ? '<p class="tdaily-sub" id="tdaily-rank-scanning" style="margin-top:10px">扫描中，数据还不全，排行先按已扫到的算，扫完会自动更新。</p>'
        : (st.pendingLines ? '<p class="tdaily-sub" style="margin-top:10px">还有 ' + st.pendingLines + ' 条线补全中，楼层和时长先按已读到的算，补完自动合并；关掉面板也会后台补。</p>' : (st.unreadableLines ? '<p class="tdaily-sub" style="margin-top:10px">' + st.unreadableLines + ' 条线读不到已跳过，累计按估算计。</p>' : ''))) +
      (rows ? rows + moreBtn : '<div class="tdaily-board-state">' + emptyArt() +
        '<div class="tdaily-board-state-title">' + L + '还没有排行</div>' +
        '<p>这段时间还没聊过，换个周期看看，或者去开一条新线。</p></div>');
  }
  function renderReview(st) {
    var L = reviewPeriodLabel();
    var head = '<div class="tdaily-masthead">' +
      '<div class="tdaily-masthead-title">' + (ui.reviewSub === 'memory' ? '回忆' : L + '回顾') + '</div>' +
      '<div class="tdaily-masthead-sub">' + (ui.reviewSub === 'memory'
        ? '那年今日、随机重温、纪念日和近 365 天热力图。回忆不分周期。'
        : '周 / 月 / 年的统计都在这里，下面的周期只管回顾页，不影响总览和角色页。') + '</div>' +
      '<div class="tdaily-masthead-rule"><i></i><b></b><i></i></div></div>' +
      reviewSubSegHtml();
    if (ui.reviewSub === 'memory') return head + renderMemory(st, true);
    var period = reviewSegHtml();
    if (ui.reviewSub === 'hours') return head + period + renderHours(st, true) + howHtml();
    var top = st.ranking[0];
    var stack = st.ranking.slice(0, 5).map(function (c) { return avatarImg(c.avatar, c.name, 'tdaily-ava', 'tdaily-ava-fb', false, true); }).join('');
    var summary;
    if (!st.floors) {
      summary = '<div class="tdaily-board-state">' + emptyArt() +
        '<div class="tdaily-board-state-title">' + L + '还没聊过</div>' +
        '<p>换个周期看看，或者去抽一张卡开聊。</p></div>' + titleCardHtml(st);
    } else {
      summary = coverHtml(st) +
        '<div class="tdaily-review-big"><div class="tdaily-big" id="tdaily-big-dur" data-minutes="' + Math.round(st.totalMinutes) + '">' +
        bigDurHtml(st.totalMinutes) + '</div></div>' +
        '<div class="tdaily-sub">' + L + '陪伴时长（按聊天记录估算）' + (ui.range === 'year'
          ? (st.pendingLines
            ? ' · 已扫实算 ' + fmtDur(st.rangeRealMinutes) + ' + 待补估算 ' + fmtDur(st.rangeEstMinutes) + '（' + st.pendingLines + ' 条线后台补全中，补完合并；累计 ' + fmtDur(st.allMinutes) + ' = 实算 ' + fmtDur(st.realMinutes) + ' + 估算 ' + fmtDur(st.estMinutes) + '）'
            : ' · 全部已扫实算')
          : (st.pendingLines ? ' · 还有 ' + st.pendingLines + ' 条线补全中，今日先按已读到的算，补完自动合并' : (st.unreadableLines ? ' · ' + st.unreadableLines + ' 条线读不到，今日先按已读到的算，累计已含估算' : ''))) + '</div>' +
        '<div class="tdaily-stack">' + stack + '<span class="tdaily-sub">' + st.ranking.length + ' 位角色陪你' +
        (top ? ' · ' + L + '最常陪你的是 ' + esc(top.name) : '') + '</span></div>' +
        '<div class="tdaily-rows">' +
        '<div class="tdaily-row"><span class="lab">对话楼层</span><span class="val">' + st.floors + ' 楼</span></div>' +
        '<div class="tdaily-row"><span class="lab">推进剧情线</span><span class="val">' + st.lines.length + ' 条</span></div>' +
        '<div class="tdaily-row"><span class="lab">你说的话</span><span class="val">' + fmtWords(st.userWords) + '</span></div>' +
        '<div class="tdaily-row"><span class="lab">他回的话</span><span class="val">' + fmtWords(st.charWords) + '</span></div>' +
        (st.reroll ? '<div class="tdaily-row"><span class="lab">重roll</span><span class="val">' + st.reroll + ' 次</span></div>' : '') +
        (st.genWaitMin ? '<div class="tdaily-row"><span class="lab">等他回话</span><span class="val">' + fmtDur(st.genWaitMin) + '</span></div>' : '') +
        '</div>' + titleCardHtml(st) +
        '<div class="tdaily-quote">“' + esc(summarySentence(st)) + '”</div>';
    }
    return head + period + summary + renderKwGenreHtml(st) + renderLines(st, true) + howHtml();
  }
  function renderSettings() {
    // 设置真单列一条条：分组小标题 + 白卡列表，每项一行（左标题说明、右开关/按钮），
    // 主题也是单列行，左侧三色色点
    function row(lab, desc, ctrl) {
      return '<div class="tdaily-set-row"><div class="tdaily-set-main"><div class="tdaily-set-lab">' + lab + '</div>' +
        (desc ? '<div class="tdaily-set-desc">' + desc + '</div>' : '') + '</div>' + (ctrl || '') + '</div>';
    }
    // 设置抽屉：默认只展开常用的数据与更新，其余折叠，页面不再拉老长；展开状态记住不闪
    ui.setOpen = ui.setOpen || { data: true };
    function group(id, title, sub, inner) {
      var open = !!ui.setOpen[id];
      return '<details class="tdaily-set-drawer" data-tdaily-drawer="' + id + '"' + (open ? ' open' : '') + '>' +
        '<summary class="tdaily-set-drawer-head"><span class="tdaily-set-group-title">' + title + '</span>' +
        (sub ? '<span class="tdaily-set-drawer-sub">' + esc(sub) + '</span>' : '') +
        '<span class="tdaily-set-drawer-chev">›</span></summary>' +
        '<div class="tdaily-set-list">' + inner + '</div></details>';
    }
    function segCtl(action, options, current) {
      return '<span class="tdaily-seg-ctl">' + options.map(function (o) {
        return '<button class="' + (String(current) === String(o[0]) ? 'on' : '') + '" data-tdaily-action="' + action + '" data-tdaily-value="' + o[0] + '">' + o[1] + '</button>';
      }).join('') + '</span>';
    }
    function switchBtn(action, on, label) {
      return '<button class="tdaily-switch' + (on ? ' on' : '') + '" data-tdaily-action="' + action + '" aria-label="' + label + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '"><i></i></button>';
    }
    function themeRowHtml(t) {
      var on = settings.theme === t.id;
      return '<button class="tdaily-theme-row' + (on ? ' on' : '') + '" data-tdaily-action="theme" data-tdaily-theme-id="' + t.id + '">' +
        '<span class="tdaily-theme-sw">' + t.sw.map(function (c) { return '<i style="background:' + c + '"></i>'; }).join('') + '</span>' +
        '<span class="tdaily-theme-row-main"><span class="tdaily-theme-name">' + t.name + '</span>' +
        '<span class="tdaily-theme-desc">' + t.desc + '</span></span>' +
        '<span class="tdaily-theme-check">' + (on ? '使用中 ✓' : '›') + '</span></button>';
    }
    var themeRows = ['新风格', '夜间主题', '经典主题'].map(function (g) {
      var rows = THEMES.filter(function (t) { return (t.group || '经典主题') === g; }).map(themeRowHtml).join('');
      return rows ? '<div class="tdaily-theme-group-lab">' + g + (g === '夜间主题' ? ' · 护眼不辣眼睛' : '') + '</div>' + rows : '';
    }).join('');
    var bp = backfillProgress();
    var bpPct = bp.pct; // 单一数据源
    return '<div class="tdaily-date">设置</div><div class="tdaily-h1" style="font-size:28px">设置</div>' +
      group('theme', '外观主题', (THEMES.filter(function (t) { return t.id === settings.theme; })[0] || {}).name || '', themeRows) +
      group('hd', '图片高清', settings.hdImages !== false ? '已打开' : '已关闭',
        row('酒馆图片高清', '把整个酒馆里糊的缩略图换成原图，聊天头像、角色大图、背景图都清楚，不用再装高清插件。小列表头像保持原样省内存；卡很多、手机吃紧可以关掉，关掉立即恢复',
          switchBtn('hd-toggle', settings.hdImages !== false, '酒馆图片高清开关'))) +
      group('scan', '统计与扫描', bp.pending ? '还差 ' + bp.pending + ' 条待补' : (bp.unreadable ? '已补全结束 · ' + bp.unreadable + ' 条读不到估算' : '已全部补全'),
        row('多久没聊算一段结束', '影响陪伴时长估算，默认 60 分钟',
          segCtl('gap', [[30, '30分'], [60, '60分'], [90, '90分']], settings.gapMin)) +
        row('沉睡线提醒', '多久没碰的线算沉睡',
          segCtl('sleep', [[3, '3天'], [7, '7天'], [14, '14天']], settings.sleepDays)) +
        row('动效', '数字滚动、柱子生长这些小动画，关掉就静止',
          switchBtn('motion-toggle', settings.motion, '动效开关')) +
        row('联动抽卡分类', '开着就用抽卡插件分好的题材；关掉用日报内部标签，不用装抽卡也能看',
          switchBtn('gacha-link-toggle', settings.gachaLink !== false, '联动抽卡分类开关')) +
        '<div class="tdaily-set-row tdaily-set-col"><div class="tdaily-set-main"><div class="tdaily-set-lab">聊天记录补全进度</div>' +
        '<div class="tdaily-set-desc" id="tdaily-backfill-text">' + esc(backfillText(bp)) + '</div>' +
        '<div class="tdaily-progress-track"><div class="tdaily-progress-fill" id="tdaily-backfill-bar" style="width:' + bpPct + '%"></div></div>' +
        '<div class="tdaily-set-desc"><span id="tdaily-backfill-pct">' + bpPct + '%</span> · 还差 <span id="tdaily-backfill-pending">' + bp.pending + '</span> 条' +
        (bp.stuck ? '（' + bp.stuck + ' 条读失败，约 ' + bp.retrySec + ' 秒后自动重试）' : '') + (bp.unreadable ? '（' + bp.unreadable + ' 条读不到已跳过估算）' : '') +
        ' <button class="tdaily-btn" data-tdaily-action="scan-retry" style="padding:2px 12px">继续补全</button></div>' +
        '<div class="tdaily-set-desc" id="tdaily-backfill-status">' + esc(backfillStatusText(bp)) + '</div>' +
        '<div class="tdaily-set-lab" style="margin-top:8px">最近补全记录</div>' +
        '<div class="tdaily-log" id="tdaily-backfill-log">' + esc(bfLogLines.slice(-8).join('\n') || '还没开始补，关掉面板也会自动补，记录会写在这里') + '</div>' +
        '</div></div>' +
        '<div class="tdaily-set-row tdaily-set-col"><div class="tdaily-set-main"><div class="tdaily-set-lab">重新计算所有时间</div>' +
        '<div class="tdaily-set-desc">时长变小/算得不对就点这个找回：先备份旧统计，再全量扫描全部角色全部线并补全待补线，用最新算法重算；新结果不到旧的一半会自动恢复旧统计，不会覆盖。算法：间隔不超过 ' + (settings.gapMin || 60) + ' 分钟算同一段，AI 长回复按生成等待+阅读字数保底，待补线按楼数×已扫每楼平均分钟估算，分支复制去重。</div>' +
        '<div class="tdaily-progress-track"><div class="tdaily-progress-fill" id="tdaily-recalc-bar" style="width:' +
        (recalcState.total ? Math.round(recalcState.done / recalcState.total * 100) : 0) + '%"></div></div>' +
        '<div class="tdaily-set-desc" id="tdaily-recalc-progress">' + esc(recalcState.message || '还没重新计算过') + '</div></div>' +
        (recalcState.running
          ? '<button class="tdaily-btn" disabled>重新计算中…</button> <button class="tdaily-btn" data-tdaily-action="recalc-stop">停止</button>'
          : '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="recalc-times">重新计算</button>') + '</div>' +
        row('重新扫描聊天记录', '全量核对全部角色全部线，旧结果保留',
          '<button class="tdaily-btn" data-tdaily-action="rescan">重新扫描</button>')) +
      group('board', '排行榜', pkJoined() ? '已加入 · ' + loadPk().name : '未加入',
        row('自动 PK 排行榜', '自愿参加。打开就是愿意公开昵称、陪伴时长和段位，不报你和谁聊、聊了什么；关掉会停止上报并删掉榜上你那行。改名不丢排名，换设备/清浏览器数据会当新人',
          switchBtn('pk-auto-toggle', pkJoined(), '自动PK开关')) +
        (settings.pkConsent === 'yes'
          ? row('退出时长 PK', '停止上报，并把榜上你的昵称、时长、段位删掉',
              '<button class="tdaily-btn" data-tdaily-action="pk-exit">退出并删行</button>')
          : '') +
        row('榜单同步与额度', '2 分钟同步一次（今日时长变化不到 2 分钟不报，没变化不报），榜单缓存 30 秒，手动刷新立刻拉最新榜。按约 20 人、每人每天同步约 30 次估算，每天约 600 次写入，免费额度每天 1000 次够用；超了榜单当天暂停更新、不收费，次日恢复。榜单只在打开「榜单」页时拉取。', '') +
        '<div class="tdaily-set-row tdaily-set-col"><div class="tdaily-set-main"><div class="tdaily-set-lab">排行榜服务器地址</div>' +
        '<div class="tdaily-set-desc">已预填官方榜地址。想自己开榜可换成自己的服务器地址，清空就是未启用</div>' +
        '<div class="tdaily-set-input-row"><input id="tdaily-pk-server" class="tdaily-pk-input" value="' + esc(settings.pkServer || '') + '" placeholder="https://tavern-pk.xxx.workers.dev">' +
        '<button class="tdaily-btn" data-tdaily-action="pk-server-save">保存</button></div></div></div>' +
        '<div class="tdaily-set-row tdaily-set-col"><div class="tdaily-set-main"><div class="tdaily-set-lab">上榜昵称</div>' +
        '<div class="tdaily-set-desc">排行榜和 PK 码上显示的名字，最多 20 个字；改名不丢排名，旧名字那行会自动清掉</div>' +
        '<div class="tdaily-set-input-row"><input id="tdaily-pk-name-settings" class="tdaily-pk-input" maxlength="24" value="' + esc(loadPk().name) + '" placeholder="自己起一个昵称">' +
        '<button class="tdaily-btn" data-tdaily-action="pk-name" data-tdaily-value="settings">保存昵称</button></div></div></div>') +
      group('data', '数据与更新', '当前 v' + VERSION + (ui.updateAvailable ? ' · 有新版 v' + ui.updateAvailable : ''),
        row('清除本地缓存', '下次打开重新全量扫描',
          '<button class="tdaily-btn" data-tdaily-action="clear-cache">清除</button>') +
        row('单独更新', '当前 v' + VERSION + (ui.updateAvailable ? '，有新版 v' + ui.updateAvailable + '：点右边按钮就在插件里更新，不用去扩展管理' : '。点按钮查新版，有新版直接在插件里更新（先自检冒烟，过了才直接切换，不用刷新）'),
          '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="update">' + (ui.updateAvailable ? '更新到 v' + ui.updateAvailable : '单独更新') + '</button>') +
        row('运行方式', esc(mainCacheInfo || '本体直跑 v' + VERSION), '') +
        row('一键清热更新缓存回本体', '单独更新的新版有问题时用：清掉缓存代码，刷新酒馆回本体版。聊天统计和设置不动',
          '<button class="tdaily-btn" data-tdaily-action="clear-main-cache">清缓存回本体</button>') +
        row('扫描诊断', esc(effectiveScanDiag().summary || '还没扫过，打开面板会自动扫'), '')) +
      group('diag', '诊断日志', '扫描/点击记录，出问题截图这块',
        row('最近点击诊断（最近8次）', clickDiagHtml(), '') +
        row('最近扫描时间', effectiveScanDiag().lastRun ? new Date(effectiveScanDiag().lastRun).toLocaleString() : '还没扫过', '') +
        row('发现线数', String(effectiveScanDiag().found || 0) + ' 条', '') +
        row('没变跳过', String(effectiveScanDiag().unchanged || 0) + ' 条（指纹相同=没变化，不用重读，不是漏扫）', '') +
        row('实际读取', String(effectiveScanDiag().readOk || 0) + ' 条', '') +
        row('失败/跳过', '读失败 ' + (effectiveScanDiag().readFail || 0) + ' 条 · 连续失败先跳过 ' + bp.stuck + ' 条 · 分支副本 ' + (effectiveScanDiag().branchDup || 0) + ' 条', '') +
        row('补全进度', '<span id="tdaily-backfill-diag">' + esc(backfillText(bp)) + '</span>', '') +
        '<div class="tdaily-set-row tdaily-set-col"><details><summary class="tdaily-set-lab">每步日志（最近 30 条，点开看）</summary>' +
        '<div class="tdaily-log" id="tdaily-log">' + esc(logLines.slice(-30).join('\n')) + '</div></details></div>') +
      group('about', '关于与算法', 'v' + VERSION,
        '<div class="tdaily-set-row tdaily-set-col"><div class="tdaily-set-main">' + howHtml() +
        '<p class="tdaily-sub" style="margin-top:10px">' + esc(CHANGELOG) + '</p>' +
        '<p class="tdaily-sub">全部数据只存在你自己的浏览器里，不上传。陪伴时长是按消息间隔估算的，在线时长从安装后开始真实记录。</p></div></div>');
  }

  function motionAllowed() {
    if (!settings.motion) return false;
    try {
      if (hostWin.matchMedia && hostWin.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
    } catch (e) {}
    return true;
  }
  function startCountUp() {
    return; // v0.2.10 流畅优先：大数字直接显示终值，不再逐帧 innerHTML 数字滚动
    var el = doc.getElementById('tdaily-big-dur');
    if (!el || !motionAllowed()) return;
    var target = Number(el.getAttribute('data-minutes')) || 0;
    if (!target) return;
    var t0 = null;
    function frame(ts) {
      countUpRaf = 0;
      if (!doc.getElementById('tdaily-big-dur') || !ui.open) return;
      if (!t0) t0 = ts;
      var p = Math.min(1, (ts - t0) / 700);
      var eased = 1 - Math.pow(1 - p, 4);
      el.innerHTML = bigDurHtml(target * eased);
      if (p < 1) countUpRaf = hostWin.requestAnimationFrame(frame);
      else el.innerHTML = bigDurHtml(target);
    }
    if (countUpRaf) hostWin.cancelAnimationFrame(countUpRaf);
    countUpRaf = hostWin.requestAnimationFrame(frame);
  }
  function positionIndicators(modal) {
    var pageBtn = modal.querySelector('[data-tdaily-page].on') || modal.querySelector('[data-tdaily-page]');
    var nind = doc.getElementById('tdaily-nav-ind');
    if (nind && pageBtn) {
      nind.style.width = pageBtn.offsetWidth + 'px';
      nind.style.transform = 'translateX(' + (pageBtn.offsetLeft - 14) + 'px)';
    }
  }
  // 重渲染保留同 src 的旧 img 节点：图片不重解码、不闪白
  function preserveImgs(body, fullHtml) {
    // v0.5.4 切页不闪：新页先在离屏节点里组好（旧图节点搬过去不重解码），
    // 再整块一次换上，中间不出现空白帧；换上前锁住旧高度防塌陷闪白
    var old = {};
    body.querySelectorAll('img').forEach(function (im) {
      if (im.dataset && im.dataset.tdailyImgBad) return; // 坏图不复用，重渲染给重试机会
      if (im.style && im.style.display === 'none') return;
      var k = im.getAttribute('src') + '|' + im.className;
      if (!old[k]) old[k] = im;
    });
    var staging = doc.createElement('div');
    staging.innerHTML = fullHtml;
    staging.querySelectorAll('img').forEach(function (im) {
      var k = im.getAttribute('src') + '|' + im.className;
      if (old[k] && old[k] !== im) { im.replaceWith(old[k]); delete old[k]; }
    });
    var oldH = body.offsetHeight;
    if (oldH) body.style.minHeight = oldH + 'px';
    body.replaceChildren.apply(body, Array.prototype.slice.call(staging.childNodes));
    if (oldH) {
      var clearH = function () { try { body.style.minHeight = ''; } catch (e) {} };
      if (hostWin.requestAnimationFrame) hostWin.requestAnimationFrame(clearH); else setTimeout(clearH, 16);
    }
  }
  // 扫描槽独立更新：形态变了才换槽内 HTML，进度数字走 updateScanUi 局部刷
  function updateScanSlot() {
    var slot = doc.getElementById('tdaily-scan-slot');
    if (!slot) return;
    var sig = [scanState.running ? 1 : 0, scanState.error ? 1 : 0, scanState.showCard ? 1 : 0,
      scanState.silent ? 1 : 0, Object.keys(cache.pending || {}).length ? 1 : 0,
      hasUsableData() ? 1 : 0, (scanState.found > 0 && scanProcessed() >= scanState.found) ? 1 : 0].join('|');
    if (slot._sig === sig) { updateScanUi(); return; }
    slot._sig = sig;
    slot.innerHTML = scanProgressHtml();
    updateScanUi(true);
  }
  // 笨而可靠：封面/人物卡整卡逐个直绑点击，不靠委托猜（真机封面点击曾没进委托）
  function bindCharDetailClicks(root) {
    try {
      (root || doc).querySelectorAll('[data-tdaily-action="char-detail"]').forEach(function (el) {
        if (el._tdDirectBound) return;
        el._tdDirectBound = true;
        var fire = function (e) {
          if (typeof suppressCharClickUntil !== 'undefined' && Date.now() < suppressCharClickUntil) return; // 滑动不误触
          try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
          recordClick('char-detail', '封面直绑点击已收到', describeTapTarget(e.target));
          openCharDetail(el.getAttribute('data-tdaily-avatar') || '', el.getAttribute('data-tdaily-name') || '');
        };
        el.addEventListener('click', fire);
        el.addEventListener('touchstart', function (e) {
          var t = e.touches && e.touches[0];
          el._tdTouchAt = { x: t ? t.clientX : 0, y: t ? t.clientY : 0, t: Date.now() };
        }, { passive: true });
        el.addEventListener('touchend', function (e) {
          var t = e.changedTouches && e.changedTouches[0];
          var d0 = el._tdTouchAt;
          if (d0 && t && (Math.abs(t.clientX - d0.x) > 8 || Math.abs(t.clientY - d0.y) > 8 ||
              Date.now() - d0.t > 600)) {
            suppressCharClickUntil = Date.now() + 400;
            return; // 滑动/长按松手不进详情
          }
          fire(e);
        }, { passive: false });
      });
    } catch (e) {}
  }
  // 详情返回/先不去直绑：不靠委托猜，滑动后点也不被吞，点一次只退一次
  function bindDetailCloseClicks() {
    try {
      doc.querySelectorAll('#tdaily-body [data-tdaily-sheet="back"],#tdaily-body [data-tdaily-sheet="close"]').forEach(function (el) {
        if (el._tdCloseBound) return;
        el._tdCloseBound = true;
        var firedAt = 0;
        var fire = function (e) {
          var nowF = Date.now();
          if (nowF - firedAt < 400) return; // pointerup/touchend/click 三发只认第一次
          firedAt = nowF;
          try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
          recordClick('sheet-back', '详情页返回（直绑）', describeTapTarget(e.target));
          closeCharDetail();
        };
        el.addEventListener('pointerup', fire);
        el.addEventListener('touchend', fire, { passive: false });
        el.addEventListener('click', fire);
      });
    } catch (e) {}
  }
  var scrollDeferTimer = 0;
  function panelScrolling() { return Date.now() < (ui._scrollingUntil || 0); }
  function renderBody() {
    // 滚动中不重渲染（用户点击的强制渲染除外）：后台更新等停稳180ms再一次画完，下滑不卡不跳
    if (ui.open && panelScrolling() && !ui._forceRender) {
      if (!scrollDeferTimer) {
        scrollDeferTimer = setTimeout(function () {
          scrollDeferTimer = 0;
          if (ui.open && !destroyed) renderBody();
        }, 200);
      }
      return;
    }
    var renderT0 = perfNow();
    var modal0 = doc.getElementById('tdaily-modal');
    var keepScroll = modal0 ? modal0.scrollTop : 0;
    var keepKey = [ui.page, ui.reviewRange, ui.reviewYear, ui.reviewSub, ui.rankRange, ui.detail ? ui.detail.key : ''].join('|');
    var bodyBefore = doc.getElementById('tdaily-body');
    var htmlBefore = bodyBefore ? bodyBefore._lastPageHtml : null;
    renderBodyInner();
    // v0.5.2 跳顶根治：innerHTML 重写会把 scrollTop 清零，无条件恢复原位置。
    // 切页/进详情/返回都在 renderBody 之后自己明确设 scrollTop，不受影响。
    var modalR = doc.getElementById('tdaily-modal');
    if (modalR && keepScroll && modalR.scrollTop !== keepScroll) modalR.scrollTop = keepScroll;
    if (keepScroll) {
      // 图片晚加载撑高时浏览器会把恢复值钳小：下一帧内容定高后再补一次，
      // 但用户已经自己滑走（scrollTop 变了且在滚动）就不抢
      var restoreAt = keepScroll;
      setTimeout(function () {
        try {
          var mLate = doc.getElementById('tdaily-modal');
          if (mLate && ui.open && !panelScrolling() && mLate.scrollTop < restoreAt - 4 &&
              mLate.scrollHeight - mLate.clientHeight >= restoreAt) mLate.scrollTop = restoreAt;
        } catch (e) {}
      }, 60);
    }
    var bodyAfter = doc.getElementById('tdaily-body');
    if (bodyAfter && bodyAfter._lastPageHtml === htmlBefore && htmlBefore != null) {
      bindDetailCloseClicks(); // 内容没变也确保详情返回键绑着
      renderBody._key = keepKey;
      var renderMs0 = perfNow() - renderT0;
      if (renderMs0 > perfState.maxRenderMs) perfState.maxRenderMs = renderMs0;
      return; // 内容没变不重复绑点击/查抽屉，滑动切页少做功
    }
    bindCharDetailClicks(doc.getElementById('tdaily-body') || doc);
    bindDetailCloseClicks();
    try {
      doc.querySelectorAll('.tdaily-set-drawer').forEach(function (d) {
        if (d._tdDrawerBound) return;
        d._tdDrawerBound = true;
        d.addEventListener('toggle', function () {
          ui.setOpen = ui.setOpen || { data: true };
          ui.setOpen[d.getAttribute('data-tdaily-drawer')] = d.open;
        });
        var headEl = d.querySelector('.tdaily-set-drawer-head');
        if (headEl) headEl.addEventListener('click', function () {
          var m0 = doc.getElementById('tdaily-modal');
          if (!m0 || !headEl.getBoundingClientRect) return;
          var topBefore = headEl.getBoundingClientRect().top;
          var scrollBefore = m0.scrollTop;
          setTimeout(function () {
            try {
              var delta = headEl.getBoundingClientRect().top - topBefore;
              if (delta) m0.scrollTop = scrollBefore + delta; // 抽屉展开标题不跳走
            } catch (e) {}
          }, 0);
        });
      });
    } catch (e) {}
    var modal1 = doc.getElementById('tdaily-modal');
    // 扫描/补全完成重渲染不打断滚动：恢复滚动位置（无条件，见上）
    if (modal1 && keepScroll && modal1.scrollTop !== keepScroll) modal1.scrollTop = keepScroll;
    renderBody._key = keepKey;
    var renderMs = perfNow() - renderT0;
    if (renderMs > perfState.maxRenderMs) perfState.maxRenderMs = renderMs;
  }
  function renderBodyInner() {
    var body = doc.getElementById('tdaily-body');
    if (!body) { if (ui.open) ensureEmergencyClose(); return; }
    ui.page = validPage(ui.page); // 旧版心潮 tab 自动回落总览
    try {
      if (ui.debugThrowRender) throw new Error('模拟渲染错误');
      var html;
      if (ui.detail) {
        // 详情页骨架 html 恒定：后台重渲染算出同一 html 就跳过重写，
        // 已填好的关键词/节选不被冲掉、不闪屏
        html = renderCharDetailPage();
      } else if (ui.page === 'settings') {
        html = renderSettings(); // 设置页不算统计，统计崩了也能进设置清缓存
      } else if (ui.page === 'board') {
        try { html = renderBoardPage(); } // 榜单页不算全量统计，只读 PK 数据，打开更快
        catch (pageErr) {
          log('这一页渲染出错：' + pageErr.message);
          html = '<div class="tdaily-empty"><div class="tdaily-h1">这一页没打开</div>' +
            '<p>其他页和右上角 ✕ 都正常。换一页看看，或去设置清缓存重扫。</p>' +
            '<button class="tdaily-btn" data-tdaily-action="goto-settings">去设置</button></div>';
        }
      } else {
        // 周期只管当前页：总览永远今天，回顾/角色各用自己的周期状态
        var curY = new Date().getFullYear();
        var st;
        if (ui.page === 'review' && ui.reviewSub !== 'memory') {
          if (ui.reviewRange === 'all') { setRenderRange('year', 'all'); st = computeStats('year', Date.now(), 'all'); }
          else if (ui.reviewRange === 'year') { setRenderRange('year', ui.reviewYear); st = computeStats('year', Date.now(), ui.reviewYear); }
          else { setRenderRange(ui.reviewRange, curY); st = computeStats(ui.reviewRange); }
        } else if (ui.page === 'rank') {
          if (ui.rankRange === 'all') { setRenderRange('year', 'all'); st = computeStats('year', Date.now(), 'all', true); }
          else if (ui.rankRange === 'year') { setRenderRange('year', curY); st = computeStats('year', Date.now(), curY, true); }
          else { setRenderRange(ui.rankRange, curY); st = computeStats(ui.rankRange, Date.now(), undefined, true); }
        } else {
          setRenderRange('day', curY); st = computeStats('day');
        }
        try {
          if (ui.page === 'review') html = renderReview(st);
          else if (ui.page === 'rank') html = renderRank(st);
          else html = renderOverview(st);
        } catch (pageErr) {
          log('这一页渲染出错：' + pageErr.message);
          html = '<div class="tdaily-empty"><div class="tdaily-h1">这一页没打开</div>' +
            '<p>其他页和右上角 ✕ 都正常。换一页看看，或去设置清缓存重扫。</p>' +
            '<button class="tdaily-btn" data-tdaily-action="goto-settings">去设置</button></div>';
        }
      }
      updateScanSlot();
      var fullHtml = '<div class="tdaily-page-anim">' + html + '</div>';
      // 页面内容没变（只是扫描进度在走）不重写 DOM：图片不重解码、不闪屏、滚动不抖
      var ae = doc.activeElement;
      var typing = ae && body.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA');
      if (html === body._lastPageHtml && !ui._forceRender) {
        updateScanUi(); syncNav(); return;
      }
      if (typing && !ui._forceRender) { syncNav(); return; }
      ui._forceRender = false;
      body._lastHtml = fullHtml;
      body._lastPageHtml = html;
      preserveImgs(body, fullHtml);
      // 切页叠影防残留：body 里只许一个页面节点，旧页节点多出来立刻清掉
      var pageNodes = body.querySelectorAll(':scope > .tdaily-page-anim');
      if (pageNodes.length > 1) {
        for (var pn = 0; pn < pageNodes.length - 1; pn++) pageNodes[pn].remove();
      }
      if (!ui.detail && ui.page === 'overview' && html.indexOf('tdaily-cover') >= 0) saveOpenSnapshot(html);
      startCountUp();
      if (!ui.detail && ui.page === 'board' && settings.pkAuto && pkServerBase() &&
          pkAutoState.boardRows === null && !pkAutoState.boardError && !pkAutoState.boardLoading) {
        loadPkBoardUi(); // 只在打开榜单页时拉榜，扫描中也能拉
      }
    } catch (e) {
      log('页面渲染出错：' + e.message);
      try {
        body.innerHTML = '<div class="tdaily-empty"><div class="tdaily-h1">这一页没打开</div>' +
          '<p>数据可能有点问题，点右上角 ✕ 能正常关掉。重新打开或去设置里清缓存再扫一次。日志在设置页里。</p>' +
          '<button class="tdaily-btn" data-tdaily-action="goto-settings">去设置看日志</button></div>';
      } catch (e2) {}
      showErrorBar(e.message);
    }
    ensureEmergencyClose();
    syncNav();
  }
  // 统一进度口径：只有一个百分比 = 已处理线 / 发现的线。没变的直接跳过也算处理完。
  function scanProcessed() {
    return (scanState.unchanged || 0) + (scanState.readOk || 0) + (scanState.readFail || 0) +
      (scanState.deferred || 0) + (scanState.branchDup || 0);
  }
  function scanPct() {
    if (scanState.phase === 'discovering' || !scanState.found) return -1; // 还没数清，不显示假百分比
    if (scanProcessed() >= scanState.found) return 100; // 全处理完就是100，不挂99
    var pct = Math.round(Math.min(scanProcessed(), scanState.found) / scanState.found * 100);
    return Math.min(99, pct);
  }
  function scanText() {
    if (scanState.error) return scanState.error;
    if (scanState.phase === 'discovering') return '正在找全部角色的聊天线…（共 ' + (scanState.totalCards || 0) + ' 个角色）';
    if (scanState.found > 0) {
      return '正在更新聊天记录：本次发现 ' + scanState.found + ' 条线（最近聊天口径）· 已处理 ' + Math.min(scanProcessed(), scanState.found) + '/' + scanState.found +
        '（没变的 ' + scanState.unchanged + ' 条指纹相同直接跳过，变了的全读）';
    }
    return '正在更新聊天记录…';
  }
  function scanCountText() {
    var pct = scanPct();
    if (pct < 0) return '正在找最近聊过的卡，找到就显示进度';
    return '本次扫描已处理 ' + Math.min(scanProcessed(), scanState.found) + '/' + scanState.found + ' 条线 · ' + pct + '%（补全总线数看设置页）';
  }
  // 顶部进度卡【只认 backfillProgress done/total】：本批scanPct每批/重开从0走是进度往回退根源，绝不再用
  function progressCardNote(bp) {
    if (bp.pending) {
      return '还差 ' + bp.pending + ' 条' + fmtEta(bp.etaSec) +
        (bp.stuck ? ' · ' + bp.stuck + ' 条读失败，约 ' + bp.retrySec + ' 秒后自动重试' : '') +
        (bp.newLines ? ' · 新发现 ' + bp.newLines + ' 条线' : '') +
        ' · 今日时长先按已读到的算，不等补完才显示';
    }
    if (scanState.running && !scanState.backfill) return '先看上次完整数据，当前聊天在后台更新，好了数字直接变准';
    return bp.unreadable
      ? '补全结束了，' + bp.unreadable + ' 条读不到已跳过并按估算计，其余全量合并'
      : '全部读完了，时长已按全量合并';
  }
  function topProgressHtml(bpOpt) {
    var bp = bpOpt || backfillProgress();
    if (!bp.total) return '';
    var title = bp.pending ? '补全 ' + bp.done + '/' + bp.total + ' 条线'
      : (scanState.running && !scanState.backfill ? '后台更新中 · 上次数据秒显'
        : '已全部补全 ' + bp.done + '/' + bp.total + ' 条线');
    return '<div class="tdaily-progress-card" id="tdaily-backfill-progress" aria-label="补全进度">' +
      '<div class="tdaily-progress-row"><b id="tdaily-backfill-title">' + esc(title) + '</b>' +
      '<span class="tdaily-progress-pct" id="tdaily-progress-pct">' + bp.pct + '%</span></div>' +
      '<div class="tdaily-top-progress" id="tdaily-top-progress"><div class="tdaily-top-progress-fill" id="tdaily-backfill-top-bar" style="width:' + bp.pct + '%"></div></div>' +
      '<div class="tdaily-progress-note" id="tdaily-progress-note">' + esc(progressCardNote(bp)) + '</div></div>';
  }
  var lastScanUiAt = 0;
  function updateScanUi(force) {
    if (!force && panelScrolling()) return; // 滚动中不刷进度DOM
    var nowUi = Date.now();
    if (!force && scanState.running && nowUi - lastScanUiAt < 1000) return; // 最多1秒刷一次
    lastScanUiAt = nowUi;
    perfState.scanUiUpdates = (perfState.scanUiUpdates || 0) + 1;
    var pct = Math.max(0, scanPct()); // 只给首次扫描大卡用；顶部条下面只认bp.pct
    var pctEl = doc.getElementById('tdaily-scan-pct');
    if (pctEl) pctEl.textContent = scanPct() >= 0 ? pct + '%' : '…';
    var txtEl = doc.getElementById('tdaily-scan-text');
    if (txtEl && scanState.running) txtEl.textContent = scanText();
    var barEl = doc.getElementById('tdaily-scan-bar');
    if (barEl) barEl.style.width = pct + '%';
    var countsEl = doc.getElementById('tdaily-scan-counts');
    if (countsEl) countsEl.textContent = '发现 ' + scanState.found + ' 条线 · 没变的跳过 ' + scanState.unchanged + ' 条 · 已读 ' + scanState.readOk + ' 条';
    var cntEl = doc.getElementById('tdaily-scan-count');
    if (cntEl) cntEl.textContent = scanCountText();
    var fg = doc.getElementById('tdaily-scan-ring');
    if (fg) fg.setAttribute('stroke-dashoffset', (2 * Math.PI * 26 * (1 - pct / 100)).toFixed(1));
    var bp = backfillProgress(); // 单一数据源：下面所有数字同源一次更新，绝不漏刷
    var bpPct = bp.pct;
    var bpBar = doc.getElementById('tdaily-backfill-bar');
    if (bpBar) bpBar.style.width = bpPct + '%';
    var bpTxt = doc.getElementById('tdaily-backfill-text');
    if (bpTxt) bpTxt.textContent = backfillText(bp);
    var bpPctEl = doc.getElementById('tdaily-backfill-pct');
    if (bpPctEl) bpPctEl.textContent = bpPct + '%';
    var bpPendEl = doc.getElementById('tdaily-backfill-pending');
    if (bpPendEl) bpPendEl.textContent = String(bp.pending);
    var bpStatusEl = doc.getElementById('tdaily-backfill-status');
    if (bpStatusEl) bpStatusEl.textContent = backfillStatusText(bp);
    var bpDiagEl = doc.getElementById('tdaily-backfill-diag');
    if (bpDiagEl) bpDiagEl.textContent = backfillText(bp);
    var bpLogEl = doc.getElementById('tdaily-backfill-log');
    if (bpLogEl && bfLogLines.length) bpLogEl.textContent = bfLogLines.slice(-8).join('\n');
    var bpTopBar = doc.getElementById('tdaily-backfill-top-bar');
    if (bpTopBar) bpTopBar.style.width = bpPct + '%'; // 只用width，不叠transform双重缩放
    var bpTitle = doc.getElementById('tdaily-backfill-title');
    if (bpTitle) bpTitle.textContent = bp.pending ? '补全 ' + bp.done + '/' + bp.total + ' 条线'
      : (scanState.running && !scanState.backfill ? '后台更新中 · 上次数据秒显' : '已全部补全 ' + bp.done + '/' + bp.total + ' 条线');
    var bpTopPct = doc.getElementById('tdaily-progress-pct');
    if (bpTopPct) bpTopPct.textContent = bpPct + '%';
    var bpNote = doc.getElementById('tdaily-progress-note');
    if (bpNote) bpNote.textContent = progressCardNote(bp);
  }
  function backfillText(bp) {
    return (bp.pending ? '补全 ' : '已全部补全 ') + bp.done + '/' + bp.total + ' 条线（' + bp.pct + '%）' +
      (bp.pending ? '，还差 ' + bp.pending + ' 条' + fmtEta(bp.etaSec) + '，开着面板也补、关掉面板也补；今日先按已读到的算，累计含估算' +
        (bp.stuck ? '；其中 ' + bp.stuck + ' 条读失败，约 ' + bp.retrySec + ' 秒后自动重试' : '')
        : (bp.unreadable ? '，其中 ' + bp.unreadable + ' 条读不到已跳过并按估算计，其余全量合并' : '，全部读完了，时长已按全量合并'));
  }
  function backfillStatusText(bp) {
    var t = '状态：' + bp.status;
    if (bp.pending && bp.ratePerMin) t += ' · 约 ' + bp.ratePerMin + ' 条/分钟' + fmtEta(bp.etaSec);
    else if (bp.pending && bp.running) t += ' · 速度统计中…';
    if (bp.lastAt) t += ' · 进度更新于 ' + new Date(bp.lastAt).toLocaleTimeString();
    return t;
  }
  function scanProgressHtml() {
    var bp = backfillProgress();
    var backfillLine = bp.pending
      ? '<div class="tdaily-sub">还有 ' + bp.pending + ' 条线补全中，先看已有数据就行。</div>'
      : '';
    if (scanState.error) {
      if (hasUsableData() || (scanState.silent && !scanState.showCard)) {
        return topProgressHtml(bp) + '<div class="tdaily-scan-mini" id="tdaily-scan-mini"><span id="tdaily-scan-text">' + esc(scanState.error) + '</span>' +
          '<button data-tdaily-action="scan-retry">重试</button></div>';
      }
      return '<div class="tdaily-scan-error" id="tdaily-scan-error"><div id="tdaily-scan-text">' + esc(scanState.error) + '</div>' +
        backfillLine + '<button class="tdaily-btn tdaily-btn-primary" data-tdaily-action="scan-retry" style="margin-top:8px">重试更新</button></div>';
    }
    if (!scanState.running) return topProgressHtml(bp); // 补全中/已结束都同一张小卡，数字条宽同源
    if (hasUsableData() || scanState.silent || !scanState.showCard ||
        (scanState.found > 0 && scanProcessed() >= scanState.found)) {
      return topProgressHtml(bp); // 增量扫描也只显补全小卡，不另走一套会倒退的本批进度
    }
    var pct = Math.max(0, scanPct());
    var circ = 2 * Math.PI * 26;
    var off = circ * (1 - pct / 100);
    return topProgressHtml(bp) + '<div class="tdaily-progress"><div class="tdaily-ring-wrap">' +
      '<span style="position:relative;width:64px;height:64px;flex:none">' +
      '<svg class="tdaily-ring" width="64" height="64" viewBox="0 0 64 64">' +
      '<circle class="tdaily-ring-bg" cx="32" cy="32" r="26"></circle>' +
      '<circle class="tdaily-ring-fg" id="tdaily-scan-ring" cx="32" cy="32" r="26" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"></circle></svg>' +
      '<span id="tdaily-scan-pct" style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:20px">' + (scanPct() >= 0 ? pct + '%' : '…') + '</span></span>' +
      '<span style="flex:1;min-width:0"><div id="tdaily-scan-text">' + esc(scanText()) + '</div>' +
      '<div class="tdaily-progress-track tdaily-scan-track' + (scanPct() >= 0 ? '' : ' tdaily-scan-indeterminate') + '"><div class="tdaily-progress-fill" id="tdaily-scan-bar" style="width:' + pct + '%"></div></div>' +
      '<div class="tdaily-sub" id="tdaily-scan-count">' + esc(scanCountText()) + '</div>' +
      '<div class="tdaily-sub" id="tdaily-scan-counts">发现 ' + scanState.found + ' 条线 · 没变的跳过 ' + scanState.unchanged + ' 条 · 已读 ' + scanState.readOk + ' 条</div>' +
      '<div class="tdaily-sub">扫过的都存好了，中途停下也没事；没扫完前页面先显示上次完整数据。' +
      (scanState.firstScan ? '第一次扫会慢一点，扫完存好以后秒开。' : '') + '</div>' +
      backfillLine +
      '<button class="tdaily-btn" data-tdaily-action="stop-scan" style="margin-top:8px">停止扫描</button></span></div></div>';
  }
  function syncNav() {
    var modal = doc.getElementById('tdaily-modal');
    if (!modal) return;
    modal.setAttribute('data-tdaily-theme', settings.theme);
    modal.classList.toggle('tdaily-motion', !!settings.motion);
    // 先设选中类再定位指示器（以前反了，下划线永远慢一步停在上一页）
    modal.querySelectorAll('[data-tdaily-page]').forEach(function (b) {
      b.className = b.getAttribute('data-tdaily-page') === ui.page ? 'on' : '';
    });
    positionIndicators(modal);
    if (hostWin.requestAnimationFrame && syncNav._page !== ui.page) {
      syncNav._page = ui.page;
      hostWin.requestAnimationFrame(function () {
        var m2 = doc.getElementById('tdaily-modal');
        if (m2 && ui.open) positionIndicators(m2);
      });
    }
    var dot = doc.getElementById('tdaily-update-dot');
    if (dot) dot.style.display = ui.updateAvailable ? 'block' : 'none';
    var ulab = doc.getElementById('tdaily-update-label');
    if (ulab && !ui._updating) ulab.textContent = ui.updateAvailable ? '有新版 v' + ui.updateAvailable + ' · 点更新' : '单独更新';
  }
  function noteBootFail() {
    try {
      var raw = hostWin.localStorage.getItem(BOOT_FAIL_KEY);
      var f = raw ? JSON.parse(raw) : null;
      var count = (f && f.version === VERSION) ? (f.count || 0) + 1 : 1;
      hostWin.localStorage.setItem(BOOT_FAIL_KEY, JSON.stringify({ version: VERSION, count: count, at: Date.now() }));
      return count;
    } catch (e) { return 0; }
  }
  function noteBootOk() {
    try {
      var raw = hostWin.localStorage.getItem(BOOT_FAIL_KEY);
      if (raw && JSON.parse(raw).version === VERSION) hostWin.localStorage.removeItem(BOOT_FAIL_KEY);
    } catch (e) {}
  }
  // v0.5.1 面板外壳根治（真机 0.5.0 面板卡顶部只露一条）：
  // 猜测逐个证伪后最像外部因素——别的插件（玻璃收纳盒捕获/状态栏层级/body 上的
  // transform·filter 让 fixed 的包含块变成小盒子）把百分比高度算塌或把面板压到聊天层下。
  // 对策不依赖任何百分比/视口单位：宽高用 innerWidth/innerHeight 的 px 内联 !important，
  // 挂 documentElement（逃出 body 的 transform/filter 包含块），data-no-capture 防捕获，
  // 打开后 rect 自检并把诊断写进标题旁，截图就能看出卡在哪。
  function shellPx() {
    var iw = hostWin.innerWidth || (doc.documentElement && doc.documentElement.clientWidth) || 0;
    var ih = hostWin.innerHeight || (doc.documentElement && doc.documentElement.clientHeight) || 0;
    return { iw: Math.round(iw), ih: Math.round(ih) }; // 整数像素，防分数像素文字发糊
  }
  function setPx(el, prop, val) {
    // 值没变绝不重设：重设宽高触发重排，滚动容器会被钳回顶部（v0.5.2 跳顶源之一）
    try { if (el.style.getPropertyValue(prop) !== val) el.style.setProperty(prop, val, 'important'); } catch (e) {}
  }
  function applyShellSize(ov, md) {
    var p = shellPx();
    if (!p.iw || !p.ih) return p;
    lastShellPx = p;
    if (ov) {
      setPx(ov, 'position', 'fixed');
      setPx(ov, 'top', '0px');
      setPx(ov, 'left', '0px');
      setPx(ov, 'width', p.iw + 'px');
      setPx(ov, 'height', p.ih + 'px');
      setPx(ov, 'min-height', p.ih + 'px');
      setPx(ov, 'max-height', 'none');
      setPx(ov, 'transform', 'none');
      setPx(ov, 'z-index', '2147483646');
      setPx(ov, 'display', 'flex');
      setPx(ov, 'align-items', 'stretch');
      setPx(ov, 'justify-content', 'center');
      setPx(ov, 'padding', '12px');
      setPx(ov, 'box-sizing', 'border-box');
      setPx(ov, 'margin', '0px');
    }
    if (md) {
      setPx(md, 'width', Math.min(520, Math.max(200, p.iw - 24)) + 'px');
      setPx(md, 'height', Math.max(200, p.ih - 24) + 'px');
      setPx(md, 'min-height', Math.max(200, p.ih - 24) + 'px');
      setPx(md, 'max-height', 'none');
      setPx(md, 'transform', 'none');
      setPx(md, 'overflow-y', 'auto');
      setPx(md, 'box-sizing', 'border-box');
    }
    return p;
  }
  var shellResizeBound = false;
  var lastShellPx = null;
  function bindShellResize() {
    if (shellResizeBound) return;
    shellResizeBound = true;
    try {
      hostWin.addEventListener('resize', function () {
        if (destroyed || !ui.open) return;
        var p = shellPx();
        // v0.5.2：安卓 WebView 滑动时地址栏收放会连发 resize、innerHeight 小幅跳动，
        // 跟着改面板高度会把滚动位置顶回去。同宽且高度差<140px 视为工具栏抖动，不动。
        if (lastShellPx && p.iw === lastShellPx.iw && Math.abs(p.ih - lastShellPx.ih) < 140) return;
        lastShellPx = p;
        var mdR = doc.getElementById('tdaily-modal');
        var keepR = mdR ? mdR.scrollTop : 0;
        applyShellSize(doc.getElementById('tdaily-overlay'), mdR);
        if (mdR && keepR && mdR.scrollTop !== keepR) mdR.scrollTop = keepR;
      });
    } catch (e) {}
  }
  function raisePanel() {
    // v0.5.2 跳顶真凶：旧版巡逻每 8 秒无条件 appendChild(overlay)——因为退出键排在
    // overlay 后面，overlay 永远不是 lastElementChild，于是每轮都把面板在 DOM 里搬一次，
    // 搬动滚动容器会把 scrollTop 清零，用户滑到哪都跳回最上面，每个界面都中招。
    // 新规矩：面板健康（在顶层、高度正常、没被大面积盖住）就什么都不动；
    // 真被抓走/塌陷/被盖才搬，搬的时候保存恢复 scrollTop。
    try {
      var ov = doc.getElementById('tdaily-overlay');
      if (!ov) return false;
      var md = doc.getElementById('tdaily-modal');
      var root = doc.documentElement || doc.body;
      var p = shellPx();
      var keepTop = md ? md.scrollTop : 0;
      function moveBack() {
        root.appendChild(ov);
        applyShellSize(ov, md);
        var em2 = doc.getElementById('tdaily-emergency-close');
        if (em2 && em2.parentNode !== root) root.appendChild(em2);
        var fe2 = doc.getElementById('tdaily-force-exit');
        if (fe2 && fe2.parentNode !== root) root.appendChild(fe2);
        if (md && keepTop && md.scrollTop !== keepTop) md.scrollTop = keepTop;
      }
      var diag = '';
      var captured = ov.parentNode !== root;
      if (captured) {
        moveBack();
        diag = '被抓走已搬回';
        log('面板被别的插件抓走，已搬回顶层（滚动位置已恢复）');
      } else {
        // 只补尺寸（值没变 setPx 不动手），绝不搬节点
        applyShellSize(ov, md);
        if (md && keepTop && md.scrollTop !== keepTop) md.scrollTop = keepTop;
      }
      try {
        var r = ov.getBoundingClientRect();
        var mr = md ? md.getBoundingClientRect() : r;
        var rectDiag = Math.round(mr.width) + 'x' + Math.round(mr.height) + '/' + p.iw + 'x' + p.ih;
        diag = diag ? rectDiag + ' ' + diag : ''; // v0.5.4 正常不露诊断数字，只异常时显示
        if (p.ih && mr.height < p.ih * 0.5) {
          moveBack();
          var r2 = md ? md.getBoundingClientRect() : ov.getBoundingClientRect();
          diag = rectDiag + '→' + Math.round(r2.width) + 'x' + Math.round(r2.height) + ' 已撑满';
          log('面板高度塌陷（' + diag + '），已搬回顶层并 px 强制撑满');
        } else {
          // 被盖只认大面积遮挡：小悬浮球/团子路过中心点不算，绝不因此搬面板
          var top = doc.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 200));
          if (top && top !== ov && !ov.contains(top) && top.id !== 'tdaily-emergency-close' && top.id !== 'tdaily-force-exit') {
            var tr = top.getBoundingClientRect ? top.getBoundingClientRect() : null;
            if (tr && p.iw && tr.width > p.iw * 0.5 && tr.height > p.ih * 0.5) {
              moveBack();
              diag = rectDiag + ' 被盖:' + (top.id || top.className || top.tagName);
              log('面板被别的插件大面积盖住（' + (top.id || top.className || top.tagName) + '），已提升到最上层');
            }
          }
        }
      } catch (e) {}
      try {
        var dg = doc.getElementById('tdaily-diag');
        if (dg) { if (dg.textContent !== diag) dg.textContent = diag; dg.style.display = diag ? 'inline' : 'none'; }
      } catch (e) {}
      return true;
    } catch (e) { return false; }
  }
  // 打开塌陷回退（防 v0.4.7 事故）：跑的是单独更新缓存版且面板高度塌成一条，
  // 清缓存刷新回本体；本体版塌陷只记失败计数不刷新（刷新也还是本体）。
  function checkPanelCollapse() {
    try {
      var md = doc.getElementById('tdaily-modal');
      if (!md) return false;
      var ih = hostWin.innerHeight || 0;
      var r = md.getBoundingClientRect();
      if (!ih || !r.height || r.height >= ih * 0.5) return false;
      noteBootFail();
      log('面板高度塌陷（' + Math.round(r.height) + '/' + ih + '）');
      if (hostWin.__tavernDailyCacheEval !== VERSION) return true;
      var guard = '';
      try { guard = hostWin.sessionStorage.getItem('tdaily_collapse_reload') || ''; } catch (e) {}
      if (guard === VERSION) return true; // 已回退过一次，绝不刷新循环
      try { hostWin.sessionStorage.setItem('tdaily_collapse_reload', VERSION); } catch (e) {}
      toast('新版面板塌了，已自动清缓存回本体版，正在刷新', 'error');
      hostWin.__tdailyReloadScheduled = 'collapse-' + VERSION;
      clearMainCacheSlots().then(function () {
        setTimeout(function () {
          if (hostWin.__tdailyNoReload) return;
          try { hostWin.location.reload(); } catch (e) {}
        }, 600);
      });
      return true;
    } catch (e) { return false; }
  }
  function openPanel() {
    // 旧副本入口被点：转交当前活着的新版，绝不让已销毁的闭包装死
    if (destroyed) {
      var live = hostWin.__tavernDaily;
      if (live && live.open && live._iid !== instanceId) { live.open(); return; }
      try { toast('日报刚更新完还没接上，刷新一下酒馆再点', 'warning'); } catch (e) {}
      return;
    }
    // 加载头正在异步切换到热更新新版：等它切完再开，绝不先开旧版面板
    try {
      var ptr = JSON.parse(hostWin.localStorage.getItem(MAIN_CACHE_KEY + '_ptr') || 'null');
      if (hostWin.__tdailySwitchPending && ptr && ptr.version && verCmp(ptr.version, VERSION) > 0 && !hostWin.__tdailyOpenWaited) {
        hostWin.__tdailyOpenWaited = true;
        var waitT0 = Date.now();
        var waitTimer = setInterval(function () {
          var live = hostWin.__tavernDaily;
          if ((live && verCmp(live.version, VERSION) > 0) || !hostWin.__tdailySwitchPending || Date.now() - waitT0 > 4000) {
            clearInterval(waitTimer); hostWin.__tdailyOpenWaited = false;
            if (live && live.open && live._iid !== instanceId) live.open(); else openPanel();
          }
        }, 100);
        return;
      }
    } catch (e) {}
    var openT0 = perfNow();
    try {
      openPanelInner();
    } catch (e1) {
      log('打开面板失败，自动清残留重开一次：' + (e1 && e1.message));
      try { forceClosePanel(); cleanupResidualLayers(); openPanelInner(); }
      catch (e2) {
        noteBootFail();
        try { forceClosePanel(); } catch (e3) {}
        try { ensureEmergencyClose(); } catch (e4) {}
        toast('日报打开失败：' + (e2 && e2.message ? e2.message : '未知错误') + '。刷新酒馆再试，还不行去扩展里更新酒馆日报', 'error');
        log('打开面板二次失败：' + (e2 && e2.message));
        return;
      }
    }
    var openMs = perfNow() - openT0;
    if (openMs > perfState.maxOpenMs) perfState.maxOpenMs = openMs;
    if (doc.getElementById('tdaily-overlay')) { noteBootOk(); raisePanel(); checkPanelCollapse(); setTimeout(function () { raisePanel(); checkPanelCollapse(); }, 350); }
    // 启动看门狗：点了入口3秒面板没出，自动清残留重开一次并提示
    setTimeout(function () {
      if (destroyed || !ui.open) return;
      if (doc.getElementById('tdaily-overlay')) { noteBootOk(); raisePanel(); return; }
      log('看门狗：入口点了3秒面板没出，自动清残留重开');
      toast('日报刚才没打开，正在自动重开一次', 'warning');
      try { forceClosePanel(); cleanupResidualLayers(); openPanelInner(); }
      catch (e) { noteBootFail(); toast('日报还是打不开，刷新酒馆再试', 'error'); }
      if (doc.getElementById('tdaily-overlay')) noteBootOk(); else noteBootFail();
    }, 3000);
  }
  function openPanelInner() {
    checkUpdate(false); // 打开就查新版，只提示
    ensureStyle();
    forceClosePanel();
    cleanupResidualLayers(); // 残留详情/遮罩先清掉，绝不盖新面板
    try { doc.querySelectorAll('#tdaily-overlay,#tdaily-modal,#tdaily-body').forEach(function (el) { el.remove(); }); } catch (e) {}
    ui.detail = null;
    ui.page = 'overview'; // 打开默认总览（只看今天），不用先选日还是周
    ensureEmergencyClose(); // 先放独立退出，再渲染/扫描
    if (prevBodyOverflow === null) {
      try { prevBodyOverflow = doc.body.style.overflow || ''; } catch (e) { prevBodyOverflow = ''; }
    }
    var overlay = doc.createElement('div');
    overlay.id = 'tdaily-overlay';
    overlay.setAttribute('data-no-capture', '1'); // 挂载前先打标记，防玻璃收纳盒捕获
    // 面板外壳全内联 px（详情是面板内页面，不再有详情浮层）；不靠百分比/视口单位
    var sp = shellPx();
    overlay.style.cssText = 'position:fixed!important;top:0px!important;left:0px!important;width:' + sp.iw + 'px!important;height:' + sp.ih + 'px!important;min-height:' + sp.ih + 'px!important;max-height:none!important;' +
      'z-index:2147483646!important;display:flex!important;align-items:stretch!important;justify-content:center!important;padding:12px!important;box-sizing:border-box!important;' +
      'margin:0!important;transform:none!important;background:rgba(60,48,40,.42)!important';
    overlay.innerHTML =
      '<div id="tdaily-modal" data-no-capture="1" data-tdaily-theme="' + esc(settings.theme) + '" style="width:' + Math.min(520, Math.max(200, sp.iw - 24)) + 'px!important;height:' + Math.max(200, sp.ih - 24) + 'px!important;min-height:' + Math.max(200, sp.ih - 24) + 'px!important;max-height:none!important;transform:none!important;overflow-y:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;overscroll-behavior:contain;border-radius:24px;box-sizing:border-box">' +
      '<div class="tdaily-head"><span class="tdaily-title">酒馆日报</span><span class="tdaily-ver">v' + VERSION + '</span><span class="tdaily-ver" id="tdaily-diag"></span>' +
      '<span class="tdaily-head-btn">' +
      '<button class="tdaily-btn" data-tdaily-action="update"><span id="tdaily-update-label">' + (ui.updateAvailable ? '有新版 v' + ui.updateAvailable + ' · 点更新' : '单独更新') + '</span><span class="tdaily-dot" id="tdaily-update-dot" style="display:' + (ui.updateAvailable ? 'block' : 'none') + '"></span></button></span></div>' +
      '<div id="tdaily-toast"></div>' +
      '<div class="tdaily-nav"><span class="tdaily-nav-ind" id="tdaily-nav-ind"></span>' +
      [['overview', '总览'], ['review', '回顾'], ['rank', '角色'], ['board', '榜单'], ['settings', '设置']].map(function (p) {
        return '<button data-tdaily-page="' + p[0] + '">' + p[1] + '</button>';
      }).join('') + '</div>' +
      '<div id="tdaily-scan-slot"></div><div class="tdaily-body" id="tdaily-body"></div></div>';
    (doc.documentElement || doc.body).appendChild(overlay); // 挂顶层，逃出 body 的 transform/filter 包含块
    bindShellResize();
    ui.open = true;
    try {
      var modalS = doc.getElementById('tdaily-modal');
      if (modalS) modalS.addEventListener('scroll', function () {
        ui._scrollingUntil = Date.now() + 400;
        if (!modalS.classList.contains('tdaily-scrolling')) modalS.classList.add('tdaily-scrolling');
        clearTimeout(modalS._tdScrollClsT);
        modalS._tdScrollClsT = setTimeout(function () { modalS.classList.remove('tdaily-scrolling'); }, 220);
      }, { passive: true });
    } catch (e) {}
    try { installTapGuard(); } catch (e) {}
    // 退出最先绑，渲染崩了也能关；面板内点击走 document 级双保险委托
    overlay.addEventListener('click', function (e) { if (e.target === overlay) forceClosePanel(); });
    overlay.addEventListener('dblclick', function (e) { if (e.target === overlay) forceClosePanel(); });
    try { hdStop(false); } catch (e) {} // 面板开着停高清观察，不和滚动点按抢主线程
    backfillPaused = false;
    // 秒开：先同步把面板画出来。IDB 缓存还没读完就先显上次完整总览快照，绝不白屏等加载
    ensureCacheShape();
    var bodyEl = doc.getElementById('tdaily-body');
    var snapHtml = !Object.keys(cache.chats).length ? loadOpenSnapshot() : '';
    if (!cacheReadySettled && !Object.keys(cache.chats).length) {
      // 缓存还在从 IndexedDB 读：先显上次完整总览快照，绝不用空数据渲染覆盖、
      // 绝不误判成第一次扫描出大卡。缓存读完再正式渲染。
      if (bodyEl) bodyEl.innerHTML = snapHtml
        ? '<div class="tdaily-page-anim">' + snapHtml + '</div>'
        : '<div class="tdaily-empty"><div class="tdaily-h1">正在打开你的日报…</div><p id="tdaily-open-loading">先显示上次数据，马上就好。</p></div>';
      bindCharDetailClicks(doc.getElementById('tdaily-body') || doc);
      updateScanSlot(); syncNav();
      cacheReady.then(function () {
        if (destroyed || !ui.open) return;
        includeCurrentChat(); // 当前聊天先纳入，今日数字打开就是准的
        renderBody(); syncNav();
        scheduleIdleBackfill(400);
        setTimeout(function () { if (!destroyed && ui.open) maybeScan({ open: true }); }, hasUsableData() ? 120 : 30);
      });
      setTimeout(function () { // 缓存读太久也绝不用空数据渲染归零，只更新等待文案
        if (destroyed || !ui.open || cacheReadySettled) return;
        var loadEl = doc.getElementById('tdaily-open-loading');
        if (loadEl) loadEl.textContent = '缓存读得有点慢，先别关，读完自动显示上次数据；右上角 × 随时能关。';
      }, 3100);
      return;
    }
    includeCurrentChat();
    renderBody();
    syncNav();
    scheduleIdleBackfill(400); // 开面板也继续补
    // 首屏先秒显，延迟120ms静默增量扫描（90秒节流在maybeScan），扫完finishScan只重渲染一次
    setTimeout(function () { if (!destroyed && ui.open) maybeScan({ open: true }); }, hasUsableData() ? 120 : 30);
  }
  function closePanel() { forceClosePanel(); }
  function maybeScan(opts) {
    opts = opts || {};
    var stale = hasStaleSummaries();
    if (stale) log('检测到旧版统计缓存，自动重扫纠正楼层（不用卸载/清缓存）');
    var anomaly = !!(lastFloorSanity && lastFloorSanity.anomaly);
    if (anomaly && !stale) {
      // 同楼数异常每天最多自动重扫一次，防真数据恰好相同来回扫
      var aKey = 'tavern_daily_floor_anomaly_' + VERSION + '_' + dateKey(Date.now());
      try {
        if (hostWin.localStorage.getItem(aKey)) anomaly = false;
        else { hostWin.localStorage.setItem(aKey, '1'); log('检测到多角色楼数异常相同（疑似旧指纹误杀），自动重扫纠正'); }
      } catch (e) {}
    }
    var needScan = opts.force || stale || anomaly || !cache.updatedAt || Date.now() - scanState.lastRun > (opts.open ? 90 * 1000 : 5 * 60 * 1000);
    if (!needScan || scanState.running) return;
    var hasCache = hasUsableData();
    var silent = hasCache;
    var lastRender = 0;
    scanAll(function () {
      if (!ui.open || !scanState.running) return; // 结束时finishScan统一重渲染一次
      var now = Date.now();
      if (doc.getElementById('tdaily-top-progress') || doc.getElementById('tdaily-scan-text')) { updateScanUi(); return; }
      if (now - lastRender < 1500) return;
      lastRender = now;
      renderBody();
    }, { silent: silent, showCard: !hasCache });
  }
  function onPanelClick(e, btnOverride) {
    ui._forceRender = true; // 用户操作引起的重渲染不受输入保护拦截
    var t = btnOverride || e.target;
    var reviewRangeBtn = t.closest ? t.closest('[data-tdaily-review-range]') : null;
    if (reviewRangeBtn) { ui.reviewRange = reviewRangeBtn.getAttribute('data-tdaily-review-range'); renderBody(); maybeBackfillPending(); return; }
    var reviewYearBtn = t.closest ? t.closest('[data-tdaily-review-year]') : null;
    if (reviewYearBtn) { ui.reviewYear = Number(reviewYearBtn.getAttribute('data-tdaily-review-year')); renderBody(); maybeBackfillPending(); return; }
    var reviewSubBtn = t.closest ? t.closest('[data-tdaily-review-sub]') : null;
    if (reviewSubBtn) { ui.reviewSub = reviewSubBtn.getAttribute('data-tdaily-review-sub'); renderBody(); return; }
    var rankRangeBtn = t.closest ? t.closest('[data-tdaily-rank-range]') : null;
    if (rankRangeBtn) { ui.rankRange = rankRangeBtn.getAttribute('data-tdaily-rank-range'); ui.rankShow = 30; renderBody(); maybeBackfillPending(); return; }
    var pageBtn = t.closest ? t.closest('[data-tdaily-page]') : null;
    if (pageBtn) {
      recordClick('page:' + pageBtn.getAttribute('data-tdaily-page'), '已收到，正在切页', String(pageBtn.textContent || '').trim().slice(0, 24));
      if (ui.detail) { recordClick('char-detail', '切页签清掉详情页', '页签'); ui.detail = null; }
      ui.page = validPage(pageBtn.getAttribute('data-tdaily-page'));
      syncNav(); // 选中态立刻变
      renderBody();
      var modalP = doc.getElementById('tdaily-modal');
      if (modalP) modalP.scrollTop = 0;
      if (ui.page === 'board') loadPkBoardUi();
      precomputeStatsSoon(); // 空闲预热相邻页统计，下次切页命中缓存
      return;
    }
    var btn = btnOverride && btnOverride.getAttribute && btnOverride.getAttribute('data-tdaily-action')
      ? btnOverride : (t.closest ? t.closest('[data-tdaily-action]') : null);
    if (!btn) { recordClick('', '没找到可点元素', describeTapTarget(e.target)); return; }
    var action = btn.getAttribute('data-tdaily-action');
    try { btn.classList.add('tdaily-pressed'); setTimeout(function () { try { btn.classList.remove('tdaily-pressed'); } catch (e2) {} }, 450); } catch (e3) {}
    try {
      if (action === 'rank-more') {
        ui.rankShow = (ui.rankShow || 30) + 30; renderBody();
      } else if (action === 'theme') {
        settings.theme = btn.getAttribute('data-tdaily-theme-id');
        saveSettings(); renderBody();
        toast('已换成「' + (THEMES.filter(function (x) { return x.id === settings.theme; })[0] || {}).name + '」');
      } else if (action === 'gap') {
        settings.gapMin = Number(btn.getAttribute('data-tdaily-value')); saveSettings(); renderBody();
      } else if (action === 'sleep') {
        settings.sleepDays = Number(btn.getAttribute('data-tdaily-value')); saveSettings(); renderBody();
      } else if (action === 'gacha-link-toggle') {
        settings.gachaLink = settings.gachaLink === false ? true : false;
        saveSettings(); renderBody();
        toast(settings.gachaLink ? '已联动抽卡分类' : '已关闭联动，用日报内部标签');
      } else if (action === 'hd-toggle') {
        settings.hdImages = settings.hdImages === false ? true : false;
        saveSettings(); hdSetEnabled(settings.hdImages); renderBody();
        toast(settings.hdImages ? '酒馆图片高清已打开，大图换原图' : '已关高清，图片恢复原样');
      } else if (action === 'motion-toggle') {
        settings.motion = !settings.motion; saveSettings(); renderBody();
        toast(settings.motion ? '动效已打开' : '动效已关，页面静止了');
      } else if (action === 'goto-settings') {
        ui.detail = null; ui.page = 'settings'; renderBody(); var mGs = doc.getElementById('tdaily-modal'); if (mGs) mGs.scrollTop = 0;
      } else if (action === 'goto-review') {
        ui.detail = null; ui.page = 'review'; renderBody(); var mGr = doc.getElementById('tdaily-modal'); if (mGr) mGr.scrollTop = 0;
      } else if (action === 'goto-board') {
        ui.detail = null; ui.page = 'board'; renderBody(); var mGb = doc.getElementById('tdaily-modal'); if (mGb) mGb.scrollTop = 0; loadPkBoardUi();
      } else if (action === 'rescan') {
        ensureCacheShape();
        cache.chars = {};
        Object.keys(cache.pending).forEach(function (k) {
          if (cache.pending[k].reason !== 'failed') delete cache.pending[k];
        });
        resetPendingFails();
        saveCache();
        toast('开始全量重新扫描全部角色，失败的会重新试');
        scanState.lastRun = 0;
        scanAll(function () { if (ui.open) updateScanUi(); }, { fullScan: true, silent: false, showCard: true })
          .then(function () { if (ui.open) renderBody(); });
      } else if (action === 'scan-retry') {
        scanState.error = ''; scanState.lastRun = 0; backfillPaused = false; resetPendingFails();
        log('手动继续补全：' + backfillText(backfillProgress()));
        maybeBackfillPending(); scheduleIdleBackfill(300);
        maybeScan({ force: true, silent: false, showCard: true });
      } else if (action === 'clear-main-cache') {
        clearMainCacheSlots().then(function () {
          mainCacheInfo = '旧热更新缓存已清，本体直跑 v' + VERSION;
          toast('旧缓存已清，刷新一下酒馆');
          renderBody();
        });
      } else if (action === 'clear-cache') {
        backupStatsCache('clear-cache').then(function (bk) {
          clearCacheStore();
          toast('已备份旧统计（' + fmtDur(bk.allMinutes || 0) + '），正在全量重新扫描');
          scanState.lastRun = 0;
          scanAll(function () { if (ui.open) updateScanUi(); }, { fullScan: true, silent: false, showCard: true })
            .then(function () {
              var stC = computeStatsInner('year', Date.now(), 'all');
              if (isStatsCollapse(bk.allMinutes || 0, stC.allMinutes || 0, bk.lines || 0, Object.keys(cache.chats || {}).length)) {
                restoreStatsBackup(bk).then(function () {
                  toast('全量扫描不全，已恢复旧统计，没覆盖', 'error');
                  if (ui.open) renderBody();
                });
              } else if (ui.open) renderBody();
            });
        });
      } else if (action === 'recalc-times') {
        if (btn) { btn.disabled = true; btn.textContent = '重新计算中…'; }
        recalcState.message = '已收到，马上开始重新计算…';
        var rpEl = doc.getElementById('tdaily-recalc-progress');
        if (rpEl) rpEl.textContent = recalcState.message;
        toast('开始重新计算所有时间，先补全再重算');
        recalculateAllTimes().then(function () { if (ui.open) renderBody(); })
          .catch(function (e) { toast('重新计算没成功：' + (e && e.message || e), 'error'); if (ui.open) renderBody(); });
        setTimeout(function () { if (ui.open) renderBody(); }, 60); // 立刻切忙碌状态+停止按钮
      } else if (action === 'recalc-stop') {
        recalcState.stop = true; scanState.stop = true; scanState.stopReason = 'user'; backfillPaused = true; cancelIdleBackfill(); if (recalcQueuedTimer) clearInterval(recalcQueuedTimer); recalcState.running = false; recalcState.message = '已停止重新计算，已算的都存好了'; setTimeout(function(){ if(ui.open) renderBody(); },60);
        toast('正在停止重新计算，已算的都存好了');
      } else if (action === 'stop-scan') {
        scanState.stop = true; scanState.stopReason = 'user'; recalcState.stop = true; backfillPaused = true; cancelIdleBackfill();
        toast('正在停止，已扫的都存好了');
      } else if (action === 'pk-name') {
        var nameEl = doc.getElementById(btn.getAttribute('data-tdaily-value') === 'settings' ? 'tdaily-pk-name-settings' : 'tdaily-pk-name');
        renamePk(nameEl ? nameEl.value : '');
      } else if (action === 'pk-alias-add') {
        var aliasEl = doc.getElementById('tdaily-pk-alias');
        addPkAlias(aliasEl ? aliasEl.value : '');
      } else if (action === 'pk-copy') {
        var codeEl = doc.getElementById('tdaily-pk-code');
        var codeText = codeEl ? codeEl.value : '';
        var doneCopy = function () { toast('PK 码已复制，发给朋友吧'); var n = doc.getElementById('tdaily-pk-copy-note'); if (n) n.textContent = '已复制，去发给朋友吧'; };
        if (hostWin.navigator && hostWin.navigator.clipboard && hostWin.navigator.clipboard.writeText) {
          hostWin.navigator.clipboard.writeText(codeText).then(doneCopy, function () {
            if (codeEl) { codeEl.select(); } toast('自动复制没成功，长按上面的码手动复制');
          });
        } else if (codeEl) { codeEl.select(); toast('已选中，长按复制'); }
      } else if (action === 'pk-import') {
        var impEl = doc.getElementById('tdaily-pk-import');
        var friend = decodePk(impEl ? impEl.value : '');
        if (!friend) { toast('这个 PK 码认不出来，检查一下有没有复制完整', 'error'); }
        else {
          var pk2 = loadPk();
          // 同一个人改名发新码：按指纹更新原来那行，不多出一行；旧码没指纹时按名字认
          var existIdx = -1;
          pk2.friends.forEach(function (f, i) {
            if (existIdx >= 0) return;
            if (friend.fp && f.fp && f.fp === friend.fp) existIdx = i;
            else if (!friend.fp && !f.fp && String(f.name).toLowerCase() === String(friend.name).toLowerCase()) existIdx = i;
          });
          if (existIdx >= 0) pk2.friends[existIdx] = friend; else pk2.friends.push(friend);
          savePk(pk2); renderBody();
          toast(existIdx >= 0 ? '已更新「' + friend.name + '」那行，不会重复' : '已导入「' + friend.name + '」，看小榜单');
        }
      } else if (action === 'pk-delete') {
        var pk3 = loadPk();
        pk3.friends.splice(Number(btn.getAttribute('data-tdaily-value')), 1);
        savePk(pk3); renderBody();
      } else if (action === 'pk-rename-focus') {
        var fold = doc.getElementById('tdaily-pk-settings-fold');
        if (fold) fold.open = true;
        var nameInput = doc.getElementById('tdaily-pk-name');
        if (nameInput) {
          var modal2 = doc.getElementById('tdaily-modal');
          if (modal2) modal2.scrollTop = Math.max(0, nameInput.offsetTop - 120);
          try { nameInput.focus(); nameInput.select(); } catch (e) {}
        }
      } else if (action === 'pk-consent-yes') {
        joinPk();
      } else if (action === 'pk-consent-no' || action === 'pk-exit') {
        exitPk();
      } else if (action === 'char-detail') {
        openCharDetail(btn.getAttribute('data-tdaily-avatar') || '', btn.getAttribute('data-tdaily-name') || '');
      } else if (action === 'pk-auto-toggle') {
        if (pkJoined()) exitPk(); else joinPk();
      } else if (action === 'pk-server-default') {
        settings.pkServer = DEFAULT_PK_SERVER; settings.pkServerCleared = false;
        saveSettings(); renderBody(); loadPkBoardUi();
        toast('已填回官方榜地址');
      } else if (action === 'pk-server-save') {
        var srvEl = doc.getElementById('tdaily-pk-server');
        settings.pkServer = srvEl ? srvEl.value.trim() : '';
        settings.pkServerCleared = !settings.pkServer;
        saveSettings(); resetPkAutoThrottle();
        renderBody(); toast(settings.pkServer ? '服务器地址已保存' : '已清空，未启用自动榜');
        loadPkBoardUi();
      } else if (action === 'pk-copy-invite') {
        var inviteText = '我装了个酒馆日报，能看每天在酒馆待多久、和哪张卡聊最多，还有排行榜比谁待得久。' +
          '在酒馆扩展里填这个地址安装：https://github.com/1066952783-coder/SillyTavern-Tavern-Daily' +
          '，装好打开酒馆日报，在榜单页打开自动 PK 就能上榜和我比了。';
        var doneInvite = function () { toast('邀请话术已复制，发给朋友吧'); };
        if (hostWin.navigator && hostWin.navigator.clipboard && hostWin.navigator.clipboard.writeText) {
          hostWin.navigator.clipboard.writeText(inviteText).then(doneInvite, function () {
            toast('自动复制没成功，手动把仓库地址发给朋友也行');
          });
        } else { toast('这个环境复制不了，手动把仓库地址发给朋友也行'); }
      } else if (action === 'pk-goto-me') {
        var meRowEl = doc.getElementById('tdaily-board-me-row');
        var modalEl = doc.getElementById('tdaily-modal');
        if (meRowEl && modalEl) {
          modalEl.scrollTop = Math.max(0, meRowEl.offsetTop - 90);
        }
      } else if (action === 'pk-board') {
        var bv = btn.getAttribute('data-tdaily-value'); pkAutoState.boardRange = bv === 'total' || bv === 'month' ? bv : 'today';
        // 切榜先显该榜缓存（没有才显拉取中），不先清空闪一下
        pkAutoState.boardRows = pkAutoState.boardCache[pkAutoState.boardRange] || null;
        pkAutoState.boardChampion = pkAutoState.boardChampionCache[pkAutoState.boardRange] || null;
        pkAutoState.boardError = '';
        renderBody(); loadPkBoardUi();
      } else if (action === 'pk-retry') {
        pkAutoState.boardError = '';
        pkAutoState.boardCache = {}; pkAutoState.boardFetchedAt = {}; pkAutoState.boardChampionCache = {};
        resetPkAutoThrottle();
        renderBody(); loadPkBoardUi();
      } else if (action === 'pk-refresh') {
        manualRefreshBoard(btn); // 立刻反馈+真拉榜+成功/失败都明说，不再静默
      } else if (action === 'memory-random') {
        ui.memorySeenKeys = ui.memorySeenKeys || [];
        if (ui.memoryPickKey && ui.memorySeenKeys.indexOf(ui.memoryPickKey) < 0) ui.memorySeenKeys.push(ui.memoryPickKey);
        ui.memoryPickKey = ''; renderBody(); // seen 列表保证不重复抽到同一条，抽完一轮才重置
      } else if (action === 'heat') {
        ui.heatDay = btn.getAttribute('data-tdaily-value');
        // 即时反馈：只更新选中格和详情，不整页重渲染，滚动位置不动
        var heatBox = doc.getElementById('tdaily-heatmap');
        if (heatBox) heatBox.querySelectorAll('.tdaily-heat').forEach(function (c) {
          c.classList.toggle('on', c.getAttribute('data-tdaily-value') === ui.heatDay);
        });
        var heatDetail = doc.getElementById('tdaily-heat-detail');
        var heatMins = (ui.heatDaily || {})[ui.heatDay] || 0;
        if (heatDetail) heatDetail.textContent = ui.heatDay + ' 陪伴 ' + fmtDur(heatMins) + (heatMins > 0 ? '' : '，那天没来酒馆');
        else renderBody();
      } else if (action === 'update') {
        doUpdate(btn, true); // 只有用户明确点更新按钮才下载，自动检查只提示
      }
      if (action !== 'char-detail') recordClick(action, '已执行', describeTapTarget(e.target));
    } catch (err) {
      recordClick(action, '出错：' + err.message, describeTapTarget(e.target));
      log('操作出错：' + err.message);
      toast('这一步没成功：' + err.message, 'error');
      if (action === 'char-detail') {
        // 报错也给可见反馈，不许点完没反应
        try { toast('详情没打开（' + err.message + '），去设置看最近点击诊断', 'error'); } catch (e2) {}
      }
    }
  }
  function describeTapTarget(t) {
    try {
      if (!t || !t.tagName) return '未知';
      var id = t.id ? '#' + t.id : '';
      var cls = t.className && typeof t.className === 'string' ? '.' + t.className.split(' ').slice(0, 2).join('.') : '';
      return t.tagName.toLowerCase() + id + cls;
    } catch (e) { return '未知'; }
  }
  // 真机点击双保险：document 级 capture 委托（pointerup/touchend/click），
  // 面板被别的插件挪走/透明层盖住/移动端 click 被吞时也能点。
  var tapDown = null, lastTapAt = 0, lastTapKey = '', lastTapSource = '', suppressCharClickUntil = 0;
  function tapPoint(e) {
    var t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]) || e;
    return { x: t.clientX || 0, y: t.clientY || 0 };
  }
  function findTapButton(e) {
    var t = e.target;
    var btn = t && t.closest ? t.closest('[data-tdaily-action],[data-tdaily-page],[data-tdaily-review-range],[data-tdaily-review-year],[data-tdaily-review-sub],[data-tdaily-rank-range],[data-tdaily-sheet]') : null;
    if (btn && btn.closest && btn.closest('#tdaily-overlay')) return btn;
    // v0.4.3 删坐标穿透代点：没真点在卡上绝不代点（滑动时莫名跳进详情的根源）
    return null;
  }
  function handlePanelTap(e, source) {
    if (destroyed) return false;
    if (!ui.open) return false;
    var btn = null;
    try { btn = findTapButton(e); } catch (err) { recordClick('', '找点击元素出错：' + err.message, describeTapTarget(e.target)); }
    if (!btn) return false;
    var action = btn.getAttribute('data-tdaily-action') || btn.getAttribute('data-tdaily-sheet') ||
      btn.getAttribute('data-tdaily-page') || 'nav';
    // 详情返回/先不去已直绑：委托放行不重复执行，返回只渲染一次不闪回
    if ((action === 'back' || action === 'close') && btn._tdCloseBound) return false;
    // 封面真点在卡上时放行给内联 onclick 处理：document capture 委托若 stopPropagation，
    // 内联/直绑永远收不到（真机直绑失效根因之一）；真点在卡上时委托放行给内联处理
    if (action === 'char-detail' && e.target && e.target.closest &&
        e.target.closest('[data-tdaily-action="char-detail"]') === btn) return false;
    var key = action + '|' + (btn.getAttribute('data-tdaily-avatar') || btn.getAttribute('data-tdaily-value') ||
      btn.getAttribute('data-tdaily-page') || btn.getAttribute('data-tdaily-review-sub') ||
      btn.getAttribute('data-tdaily-review-range') || btn.getAttribute('data-tdaily-theme-id') || '') + '|' + (btn.id || '');
    var now = Date.now();
    // v0.5.4 安卓一次点按连发 pointerup+touchend+click 三个事件，旧版只挡
    // 不同 source 的双发，pointerup/touchend 同名全放行=切页画两遍闪屏、关闭双发。
    // 同键 80ms 内只认第一次（同一次点按的事件连发在几十毫秒内；真连点/快速开关不受影响）
    if (key === lastTapKey && now - lastTapAt < (btn.getAttribute('data-tdaily-page') ? 400 : 80)) return true;
    lastTapKey = key; lastTapAt = now; lastTapSource = source || 'click';
    try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
    try {
      if (btn.getAttribute('data-tdaily-sheet')) {
        if (btn.getAttribute('data-tdaily-sheet') === 'go') { recordClick('sheet-go', '开始跳转聊天', describeTapTarget(e.target)); goChatWithChar(); }
        else { recordClick('sheet-back', '详情页返回', describeTapTarget(e.target)); closeCharDetail(); }
        return true;
      }
      onPanelClick(e, btn);
    } catch (err) {
      recordClick(action, '出错：' + err.message, describeTapTarget(e.target));
      toast('这一步没成功：' + err.message, 'error');
    }
    return true;
  }
  function installTapGuard() {
    if (hostWin.__tavernDailyTapGuard === VERSION) return;
    // 热更新后旧版委托还挂在 document 上会和新版双发（切页画两遍闪屏）：先摘旧的
    try {
      var oldH = hostWin.__tavernDailyTapHandlers;
      if (oldH) {
        doc.removeEventListener('pointerdown', oldH.downH, true);
        doc.removeEventListener('touchstart', oldH.downH, true);
        doc.removeEventListener('pointermove', oldH.moveH, true);
        doc.removeEventListener('touchmove', oldH.moveH, true);
        doc.removeEventListener('pointerup', oldH.upH, true);
        doc.removeEventListener('touchend', oldH.upH, true);
        doc.removeEventListener('click', oldH.clickH, true);
      }
    } catch (e) {}
    hostWin.__tavernDailyTapGuard = VERSION;
    var downH = function (e) {
      var dp = tapPoint(e);
      tapDown = { x: dp.x, y: dp.y, t: Date.now() };
      try {
        var btn = findTapButton(e);
        // 每一次面板内按下都记目标类名，哪怕没认出 action，下次截图一眼定位
        if (ui.open && e.target && e.target.closest && e.target.closest('#tdaily-overlay')) {
          recordClick('按下', btn
            ? '认出 ' + (btn.getAttribute('data-tdaily-action') || btn.getAttribute('data-tdaily-page') || btn.getAttribute('data-tdaily-sheet') || 'nav') + (btn.getAttribute('data-tdaily-name') ? '：' + btn.getAttribute('data-tdaily-name') : '')
            : '没认出可点元素', describeTapTarget(e.target));
        }
        if (btn && btn.getAttribute('data-tdaily-page')) {
          // 页签按下 60ms 就切（不等抬手）；期间滑走取消，滚动起手不误切
          btn.classList.add('tdaily-pressed');
          var pageEv = e, pageBtnEl = btn;
          clearTimeout(downH._pageT);
          downH._pageT = setTimeout(function () {
            try { pageBtnEl.classList.remove('tdaily-pressed'); } catch (err) {}
            if (tapDown && tapDown.moved) return;
            handlePanelTap(pageEv, 'pointerdown');
          }, 60);
          return;
        }
        if (btn && (btn.getAttribute('data-tdaily-action') || btn.getAttribute('data-tdaily-sheet'))) {
          btn.classList.add('tdaily-pressed'); // 所有按钮按下立刻可见反馈，不等松手/重渲染
          setTimeout(function () { try { btn.classList.remove('tdaily-pressed'); } catch (err) {} }, 450);
        }
      } catch (err) {}
    };
    var upH = function (e) {
      var p = tapPoint(e);
      var upBtn = null; try { upBtn = findTapButton(e); } catch (err) {}
      var longPress = tapDown && Date.now() - tapDown.t > 600;
      if (tapDown && (tapDown.moved || Math.abs(p.x - tapDown.x) > 8 || Math.abs(p.y - tapDown.y) > 8 ||
          (longPress && upBtn && upBtn.getAttribute('data-tdaily-action') === 'char-detail'))) {
        tapDown = null;
        suppressCharClickUntil = Date.now() + 400; // 滑动松手后浏览器补的 click 不许误触进详情
        if (upBtn) recordClick(upBtn.getAttribute('data-tdaily-action') || 'nav', '滑动/长按封面不算点，已忽略', describeTapTarget(e.target));
        return; // 滚动不算点；普通按钮长按松手照样算点（以前>600ms全吞=像没用）
      }
      tapDown = null;
      handlePanelTap(e, 'pointerup');
    };
    var clickH = function (e) {
      // v0.5.2：滑动松手后浏览器补的 click 全吞（不只封面）——误触页签/按钮会
      // 切页或重渲染并回顶，看起来就是滑动自动跳最上面
      var isCloseTap = e.target && e.target.closest &&
        e.target.closest('[data-tdaily-sheet="back"],[data-tdaily-sheet="close"],#tdaily-emergency-close,#tdaily-force-exit');
      if (!isCloseTap && Date.now() < suppressCharClickUntil && e.target && e.target.closest &&
          e.target.closest('#tdaily-overlay')) {
        try { e.preventDefault(); e.stopPropagation(); } catch (err) {}
        return;
      }
      handlePanelTap(e, 'click');
    };
    var moveH = function (e) {
      if (!tapDown || !ui.open) return;
      var p = tapPoint(e);
      if (Math.abs(p.x - tapDown.x) > 8 || Math.abs(p.y - tapDown.y) > 8) {
        tapDown.moved = true;
        clearTimeout(downH._pageT); // 滑走取消页签预切
        suppressCharClickUntil = Date.now() + 400; // 滑动全程续命，松手后 400ms 内 click 全吞
      }
    };
    doc.addEventListener('pointerdown', downH, true);
    doc.addEventListener('touchstart', downH, true); // 无pointer事件时touchend别被旧按下点误杀
    doc.addEventListener('pointermove', moveH, true);
    doc.addEventListener('touchmove', moveH, true);
    doc.addEventListener('pointerup', upH, true);
    doc.addEventListener('touchend', upH, true);
    doc.addEventListener('click', clickH, true);
    hostWin.__tavernDailyTapHandlers = { downH: downH, upH: upH, clickH: clickH, moveH: moveH };
  }

  // ---------- 单独更新（v0.5.3 恢复：自检+冒烟全过才存缓存切换，刷新生效） ----------
  function updateRoutes(file) {
    var bust = '?t=' + Date.now();
    file = file || 'main.js';
    return [
      'https://raw.githubusercontent.com/' + REPO + '/main/' + file + bust,
      'https://cdn.jsdelivr.net/gh/' + REPO + '@main/' + file + bust,
      'https://gh-proxy.com/https://raw.githubusercontent.com/' + REPO + '/main/' + file + bust,
      'https://api.github.com/repos/' + REPO + '/contents/' + file
    ];
  }
  function fetchWithTimeout(url, ms, outerSignal) {
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timedOut = false;
    var timer = ctrl ? setTimeout(function () { timedOut = true; ctrl.abort(); }, ms) : null;
    function onOuterAbort() { if (ctrl) ctrl.abort(); }
    if (outerSignal && ctrl) {
      if (outerSignal.aborted) ctrl.abort();
      else if (outerSignal.addEventListener) outerSignal.addEventListener('abort', onOuterAbort);
    }
    var opts = { cache: 'no-store' };
    if (ctrl) opts.signal = ctrl.signal;
    if (url.indexOf('api.github.com') >= 0) opts.headers = { Accept: 'application/vnd.github.raw' };
    function cleanup() {
      if (timer) clearTimeout(timer);
      if (outerSignal && outerSignal.removeEventListener) outerSignal.removeEventListener('abort', onOuterAbort);
    }
    // 无 AbortController 的旧 WebView：Promise.race 兜底超时，绝不无限卡
    var fetchP = hostWin.fetch(url, opts).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.text();
    });
    var raceP = ctrl ? fetchP : Promise.race([fetchP,
      new Promise(function (_, reject) { setTimeout(function () { reject(new Error('下载超时')); }, ms); })]);
    return raceP.then(function (t) { cleanup(); return t; }, function (e) {
      cleanup();
      if (outerSignal && outerSignal.aborted) { var ce = new Error('已取消更新'); ce.name = 'AbortError'; ce.cancelled = true; throw ce; }
      if (timedOut) throw new Error('下载超时');
      throw e;
    });
  }
  // 先查小清单 manifest.json 比版本（几百字节），已是最新绝不下载 400KB+ 代码
  function fetchRemoteVersion(signal) {
    var routes = updateRoutes('manifest.json'), i = 0;
    function tryNext() {
      if (signal && signal.aborted) { var ce = new Error('已取消更新'); ce.cancelled = true; return Promise.reject(ce); }
      if (i >= routes.length) return Promise.reject(new Error('所有更新源都没拉到'));
      var url = routes[i++];
      return fetchWithTimeout(url, 6000, signal).then(function (text) {
        var ver = '';
        try { ver = (JSON.parse(text) || {}).version || ''; } catch (e) {}
        if (!ver) { var m = String(text).match(/"version"\s*:\s*"([\d.]+)"/) || String(text).match(/VERSION\s*=\s*'([\d.]+)'/); if (m) ver = m[1]; }
        if (!ver) throw new Error('拉到的清单不对');
        return ver;
      }).catch(function (e) { if (e && e.cancelled) throw e; return tryNext(); });
    }
    return tryNext();
  }
  function fetchRemoteMain(signal) {
    var routes = updateRoutes('main.js'), i = 0;
    function tryNext() {
      if (signal && signal.aborted) { var ce = new Error('已取消更新'); ce.cancelled = true; return Promise.reject(ce); }
      if (i >= routes.length) return Promise.reject(new Error('所有更新源都没拉到'));
      var url = routes[i++];
      return fetchWithTimeout(url, 15000, signal).then(function (code) {
        var m = String(code).match(/VERSION\s*=\s*'([\d.]+)'/);
        if (!m) throw new Error('拉到的内容不对');
        return { version: m[1], code: code };
      }).catch(function (e) { if (e && e.cancelled) throw e; return tryNext(); });
    }
    return tryNext();
  }
  // 热更新持久化：代码 400KB+ 存 localStorage 可能超配额（存不下=刷新回退旧版的根源）。
  // 主存 IndexedDB，localStorage 全文镜像尽力而为（旧加载头靠它），指针单独小 key。
  var mainCacheInfo = '';
  function persistMainCache(version, code) {
    var payload = { version: version, code: code, at: Date.now() };
    var idbOk = false, lsOk = false, lsErr = '';
    // 双槽：覆盖前把当前版挪到 prev 槽（只存 IndexedDB，localStorage 不再存 prev 全文，
    // 两份 400KB+ 代码挤爆配额正是镜像存不上的元凶），新版坏了能自动回退上一版
    return loadMainCache().then(function (old) {
      if (!old || !old.code || old.version === version) return null;
      return idbPut('main_cache_prev', old).catch(function () {});
    }).catch(function () {}).then(function () {
    return idbPut('main_cache', payload).then(function () {
      return idbGet('main_cache');
    }).then(function (back) {
      idbOk = !!(back && back.version === version && back.code === code); // 回读验证真存上了
    }).catch(function () { idbOk = false; }).then(function () {
      // 本地镜像：先删 prev 镜像腾空间，写完回读逐字验证；失败重试一次并记下原因，绝不假装存上
      function tryMirror() {
        hostWin.localStorage.removeItem(MAIN_CACHE_PREV_KEY);
        hostWin.localStorage.setItem(MAIN_CACHE_KEY, JSON.stringify(payload));
        var back2 = JSON.parse(hostWin.localStorage.getItem(MAIN_CACHE_KEY) || 'null');
        return !!(back2 && back2.version === version && back2.code === code);
      }
      try { lsOk = tryMirror(); } catch (e) {
        lsErr = (e && e.name) || 'QuotaExceededError';
        try { lsOk = tryMirror(); } catch (e2) { lsOk = false; lsErr = (e2 && e2.name) || lsErr; }
      }
      try {
        hostWin.localStorage.setItem(MAIN_CACHE_KEY + '_ptr',
          JSON.stringify({ version: version, at: payload.at, store: idbOk ? 'idb' : (lsOk ? 'local' : 'none'), mirror: lsOk }));
      } catch (e) {}
      mainCacheInfo = lsOk
        ? '已存 v' + version + '（' + (idbOk ? 'IndexedDB+本地镜像' : '本地镜像') + '），下次启动也是新版'
        : (idbOk
          ? 'v' + version + ' 已存 IndexedDB，但本地镜像没存上（' + lsErr + '，浏览器空间不够）；下次启动自动切换'
          : 'v' + version + ' 没存下（IndexedDB 和本地镜像都失败），刷新切不过去');
      log('热更新缓存：' + mainCacheInfo);
      return { idbOk: idbOk, lsOk: lsOk, lsErr: lsErr, ok: idbOk || lsOk };
    });
    });
  }
  function loadMainCache() {
    // IDB 与本地镜像谁新用谁：旧 IDB 不许盖掉新镜像（刷新回退旧版的根源之一）
    var mirror = null;
    try {
      var raw = hostWin.localStorage.getItem(MAIN_CACHE_KEY);
      if (raw) { var c = JSON.parse(raw); if (c && c.version && c.code) mirror = c; }
    } catch (e) {}
    return idbGet('main_cache').then(function (v) {
      if (v && v.version && v.code) {
        if (mirror && verCmp(mirror.version, v.version) > 0) return mirror;
        return v;
      }
      return mirror;
    }).catch(function () { return mirror; });
  }
  function loadMainCachePrev() {
    return idbGet('main_cache_prev').then(function (v) {
      if (v && v.version && v.code) return v;
      throw new Error('idb prev empty');
    }).catch(function () {
      try {
        var raw = hostWin.localStorage.getItem(MAIN_CACHE_PREV_KEY);
        if (raw) { var c = JSON.parse(raw); if (c && c.version && c.code) return c; }
      } catch (e) {}
      return null;
    });
  }
  function clearMainCacheSlots() {
    try { hostWin.localStorage.removeItem(MAIN_CACHE_KEY); } catch (e) {}
    try { hostWin.localStorage.removeItem(MAIN_CACHE_PREV_KEY); } catch (e) {}
    try { hostWin.localStorage.removeItem(MAIN_CACHE_KEY + '_ptr'); } catch (e) {}
    try { hostWin.localStorage.removeItem(BOOT_FAIL_KEY); } catch (e) {}
    delete hostWin.__tavernDailyCacheEval;
    return idbDel('main_cache').catch(function () {}).then(function () {
      return idbDel('main_cache_prev').catch(function () {});
    });
  }
  // 更新前自检1：语法解析（只解析不执行）+ 版本号与代码一致 + 关键入口标记齐全
  function validateRemoteCode(code, version) {
    code = String(code || '');
    if (code.length < 50000) return { ok: false, err: '拉到的代码太短，像是没拉全' };
    var m = code.match(/VERSION\s*=\s*'([\d.]+)'/);
    if (!m) return { ok: false, err: '代码里找不到版本号' };
    if (version && m[1] !== version) return { ok: false, err: '版本号对不上（标称 v' + version + '，代码是 v' + m[1] + '）' };
    if (code.indexOf('__tavernDaily') < 0 || code.indexOf('openPanel') < 0 || code.indexOf('ensureEntry') < 0 ||
        code.indexOf('tdaily-emergency-close') < 0 || code.indexOf('tdaily-menu-entry') < 0 || code.indexOf('tdaily-modal') < 0) {
      return { ok: false, err: '代码缺打开面板的入口，像是拉错了文件' };
    }
    try { new Function(code); } catch (e) { return { ok: false, err: '语法自检没过：' + e.message }; }
    return { ok: true, version: m[1] };
  }
  // 更新前自检2：隔离冒烟——沙箱 iframe 里真跑一遍新代码并 open()，面板出得来才许切换。
  // 沙箱无同源权限，新代码碰不到酒馆数据；跑完立刻拆掉 iframe。
  function smokeTestRemote(code, version) {
    try { if (typeof hostWin.__tdailySmokeStub === 'function') return hostWin.__tdailySmokeStub(code, version); } catch (e) {}
    return new Promise(function (resolve) {
      var done = false, frame = null, timer = 0;
      function finish(ok, err) {
        if (done) return; done = true;
        clearTimeout(timer);
        try { hostWin.removeEventListener('message', onMsg); } catch (e) {}
        try { if (frame) frame.remove(); } catch (e) {}
        resolve({ ok: ok, err: err || '' });
      }
      function onMsg(ev) {
        if (!frame || ev.source !== frame.contentWindow) return;
        var d = ev.data;
        if (d && d.tdSmoke) finish(!!d.ok, d.err || '');
      }
      try {
        frame = doc.createElement('iframe');
        frame.setAttribute('sandbox', 'allow-scripts');
        frame.style.cssText = 'position:fixed;width:390px;height:700px;left:-9999px;top:0;opacity:0;pointer-events:none;border:0';
        hostWin.addEventListener('message', onMsg);
        timer = setTimeout(function () { finish(false, '冒烟测试超时，新版没在隔离环境里打开面板'); }, 6000);
        var check = ';try{var __td=window.__tavernDaily;' +
          'if(!__td||typeof __td.open!=="function")throw new Error("新版没注册打开入口");' +
          'if(__td.version!==' + JSON.stringify(version) + ')throw new Error("运行版本对不上："+__td.version);' +
          'if(!document.getElementById("tdaily-menu-entry"))throw new Error("冒烟入口没注入魔法面板");' +
          '__td.open();' +
          'var __ov=document.getElementById("tdaily-overlay"),__md=document.getElementById("tdaily-modal");' +
          'if(!__ov||!__md)throw new Error("新版open后没出面板");' +
          'var __r=__md.getBoundingClientRect();' +
          'if(window.innerHeight>0&&__r.height<window.innerHeight*0.5)throw new Error("冒烟面板高度塌陷："+Math.round(__r.height)+"/"+window.innerHeight);' +
          'var __cb=document.getElementById("tdaily-emergency-close");' +
          'if(!__cb)throw new Error("冒烟关闭键不存在");' +
          '__cb.click();' +
          'if(document.getElementById("tdaily-overlay"))throw new Error("冒烟关闭键关不掉面板");' +
          'parent.postMessage({tdSmoke:1,ok:true},"*");}' +
          'catch(e){parent.postMessage({tdSmoke:1,ok:false,err:String(e&&e.message||e)},"*");}';
        frame.srcdoc = '<!doctype html><html><body><div id="extensionsMenu"></div><script>' +
          String(code).replace(/<\/script/gi, '<\\/script') + check + '<\/script></body></html>';
        doc.body.appendChild(frame);
      } catch (e) { finish(false, '冒烟测试没跑起来：' + e.message); }
    });
  }
  // 切换到新代码并校验运行版本；失败自动回退上一槽，绝不留死入口
  function switchToRemoteCode(code, version) {
    try {
      hostWin.__tavernDailyCacheEval = version;
      hostWin.eval(code);
      var live = hostWin.__tavernDaily;
      if (!live || live.version !== version || typeof live.open !== 'function') {
        throw new Error('切换后运行版本对不上（现在是 ' + (live && live.version) + '）');
      }
      return true;
    } catch (e) {
      log('新版切换失败，自动回退上一版：' + e.message);
      delete hostWin.__tavernDailyCacheEval;
      return loadMainCachePrev().then(function (prev) {
        if (prev && prev.code && prev.version !== version) {
          try {
            hostWin.__tavernDailyCacheEval = prev.version;
            hostWin.eval(prev.code);
            toast('新版有问题，已自动回退到上一版 v' + prev.version, 'warning');
            return false;
          } catch (e2) {}
        }
        toast('新版切换失败，刷新酒馆会回上一版', 'error');
        return false;
      });
    }
  }
  // 启动自检（v0.5.3 恢复单独更新）：加载头已同步决定跑本体还是缓存新版。
  // 这里只清比当前版旧/同版的残留缓存；比当前新的是待刷新生效的新版，保留。
  function selfHealMainCache() {
    var fromCache = hostWin.__tavernDailyCacheEval === VERSION;
    var embedded = hostWin.__tdailyEmbeddedVersion || '';
    mainCacheInfo = fromCache
      ? '单独更新版 v' + VERSION + (embedded && embedded !== VERSION ? '（本体 v' + embedded + '）' : '')
      : '本体直跑 v' + VERSION;
    return loadMainCache().then(function (c) {
      if (c && c.version && verCmp(c.version, VERSION) > 0 && !fromCache) {
        mainCacheInfo = '本体 v' + VERSION + '，已存新版 v' + c.version + '（IndexedDB），刷新酒馆自动切换';
        return c;
      }
      if (c && c.version && verCmp(c.version, VERSION) < 0) {
        return clearMainCacheSlots().then(function () { return null; });
      }
      return c || null;
    }).catch(function () { return null; });
  }
  function checkUpdate(manual) {
    // 打开面板就查（只提示不自动更新）；10 分钟内不重复查，查失败下次打开再查
    if (!manual && ui.updateCheckedAt && Date.now() - ui.updateCheckedAt < 600000) return Promise.resolve();
    ui.updateChecked = true; ui.updateCheckedAt = Date.now();
    return fetchRemoteVersion().then(function (remoteVer) {
      if (verCmp(remoteVer, VERSION) > 0) {
        var first = ui.updateAvailable !== remoteVer;
        ui.updateAvailable = remoteVer;
        syncNav();
        log('发现新版 v' + remoteVer + '，点标题旁「有新版」或设置「单独更新」就能更新');
        if (first && ui.open) toast('酒馆日报有新版 v' + remoteVer + '，点标题旁「有新版」自己更新，不会自动更新', 'success');
      } else {
        ui.updateAvailable = '';
        log('已是最新版 v' + VERSION);
      }
    }).catch(function () {
      ui.updateCheckedAt = 0; // 没查到不算查过，下次打开再试
      log('这次没检查到更新（更新源还没准备好或网络不行），不影响使用');
    });
  }

  // 更新进度条（抽卡式）：面板顶部固定条，阶段+百分比，切换完成自动消失
  function showUpdateProgress(pct, text) {
    try {
      var bar = doc.getElementById('tdaily-update-progress');
      if (!bar) {
        bar = doc.createElement('div');
        bar.id = 'tdaily-update-progress';
        bar.setAttribute('data-no-capture', '1');
        bar.style.cssText = 'position:fixed;left:12px;right:12px;top:68px;z-index:2147483645;pointer-events:none;background:#fff8fb;color:#5b2438;border:1px solid #efc3d4;border-radius:14px;padding:12px 16px;font-size:14px;box-shadow:0 6px 24px rgba(0,0,0,.12)';
        bar.innerHTML = '<div style="display:flex;align-items:center;gap:10px"><div id="tdaily-update-progress-text" style="flex:1;min-width:0;font-size:17px;font-weight:800"></div><button id="tdaily-update-cancel" style="pointer-events:auto;flex:none;min-height:36px;padding:6px 14px;border-radius:999px;border:1px solid #d98aae;background:#fff;color:#8a2f52;font-size:13px">取消</button></div><div style="height:4px;border-radius:99px;background:#f3dce6;margin-top:10px;overflow:hidden"><div id="tdaily-update-progress-fill" style="height:100%;width:0%;border-radius:99px;background:linear-gradient(90deg,#c95d8d,#e58ab0);transition:width .3s"></div></div>';
        var cancelBtn = bar.querySelector('#tdaily-update-cancel');
        if (cancelBtn) cancelBtn.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); cancelUpdate(); });
        (doc.documentElement || doc.body).appendChild(bar);
      }
      var t = doc.getElementById('tdaily-update-progress-text');
      var f = doc.getElementById('tdaily-update-progress-fill');
      if (t) t.textContent = text + ' ' + pct + '%';
      if (f) f.style.width = pct + '%';
      ui._updateProgress = { pct: pct, text: text };
    } catch (e) {}
  }
  function hideUpdateProgress() {
    try { var b = doc.getElementById('tdaily-update-progress'); if (b) b.remove(); } catch (e) {}
    ui._updateProgress = null;
  }
  // 免刷新热切换：eval 新代码（它会销毁旧版），重开面板并校验；失败回滚 prev/旧版
  function hotSwitchToRemote(code, version) {
    var wasOpen = !!doc.getElementById('tdaily-overlay');
    try {
      hostWin.__tavernDailyCacheEval = version;
      hostWin.eval(code);
      var live = hostWin.__tavernDaily;
      if (!live || live.version !== version || typeof live.open !== 'function') throw new Error('切换后版本对不上');
      if (wasOpen) live.open();
      if (wasOpen && !doc.getElementById('tdaily-overlay')) throw new Error('新版面板没打开');
      return Promise.resolve(true);
    } catch (e) {
      log('免刷新切换失败，回滚旧版：' + e.message);
      return loadMainCachePrev().then(function (prev) {
        try {
          if (prev && prev.code) {
            hostWin.__tavernDailyCacheEval = prev.version;
            hostWin.eval(prev.code);
            var live2 = hostWin.__tavernDaily;
            if (live2 && wasOpen) live2.open();
            return false;
          }
        } catch (e2) {}
        return false;
      });
    }
  }
  function cancelUpdate() {
    if (!ui._updating) { hideUpdateProgress(); return; }
    ui._updateCancelled = true;
    try { if (ui._updateAbort) ui._updateAbort.abort(); } catch (e) {}
    hideUpdateProgress();
    toast('已取消更新，当前版 v' + VERSION + ' 照常能用');
    log('单独更新：用户取消');
  }
  function doUpdate(btn, explicit) {
    // 红线：没用户明确点更新按钮，绝不下载。无按钮/非明确调用只检查提示。
    if (!explicit && !btn) { checkUpdate(true); return Promise.resolve(false); }
    if (ui._updating) { toast('正在更新，别重复点'); return Promise.resolve(false); }
    ui._updating = true;
    ui._updateCancelled = false;
    ui._updateAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var signal = ui._updateAbort ? ui._updateAbort.signal : null;
    function setBtn(t) {
      if (btn) btn.textContent = t;
      var lab = doc.getElementById('tdaily-update-label');
      if (lab && (!btn || lab !== btn)) lab.textContent = t;
      log('单独更新：' + t);
    }
    function done(ok) {
      ui._updating = false;
      ui._updateAbort = null;
      if (!ok) { hideUpdateProgress(); setBtn(ui.updateAvailable ? '更新到 v' + ui.updateAvailable : '单独更新'); syncNav(); }
      return ok;
    }
    setBtn('检查中…'); showUpdateProgress(5, '正在检查新版…');
    return fetchRemoteVersion(signal).then(function (remoteVer) {
      if (ui._updateCancelled) return done(false);
      if (verCmp(remoteVer, VERSION) <= 0) {
        ui.updateAvailable = '';
        hideUpdateProgress();
        toast('已是最新版 v' + VERSION + '，不用更新');
        log('单独更新：已是最新版 v' + VERSION + '，不下载');
        ui._updating = false;
        ui._updateAbort = null;
        setBtn('已是最新');
        syncNav();
        return true;
      }
      setBtn('下载中…'); showUpdateProgress(10, '正在下载新版 v' + remoteVer + '…');
      return fetchRemoteMain(signal);
    }).then(function (remote) {
      if (!remote || remote === true) return remote;
      if (ui._updateCancelled) return done(false);
      if (verCmp(remote.version, VERSION) <= 0) {
        ui.updateAvailable = '';
        hideUpdateProgress();
        toast('已是最新版 v' + VERSION + '，不用更新');
        ui._updating = false;
        ui._updateAbort = null;
        setBtn('已是最新');
        syncNav();
        return true;
      }
      ui.updateAvailable = remote.version;
      syncNav();
      // 1) 语法/标记自检，坏版本当场拦截，绝不存缓存
      setBtn('自检中…'); showUpdateProgress(35, '正在自检新版…');
      var v = validateRemoteCode(remote.code, remote.version);
      if (!v.ok) {
        log('单独更新拦截坏版本 v' + remote.version + '：' + v.err);
        toast('新版 v' + remote.version + ' 自检没过（' + v.err + '），已拦截，当前版照常能用', 'error');
        return done(false);
      }
      // 2) 沙箱冒烟：真跑新代码 open，验入口/面板高度/关闭键
      setBtn('冒烟测试中…'); showUpdateProgress(60, '正在试打开新版…');
      return smokeTestRemote(remote.code, remote.version).then(function (sm) {
        if (ui._updateCancelled) return done(false);
        if (!sm.ok) {
          log('单独更新冒烟拦截 v' + remote.version + '：' + sm.err);
          toast('新版 v' + remote.version + ' 冒烟没过（' + sm.err + '），已拦截，当前版照常能用', 'error');
          return done(false);
        }
        // 3) 存缓存双槽：镜像存上刷新同步切换；镜像没存上但 IndexedDB 存上了，
        // 明说并靠加载头异步读 IndexedDB 切换（v0.5.4 事故：只存 IDB 却假装已存、刷新不切换）；
        // 两边都没存上才算失败。保存加超时，按钮绝不卡在「检查中…」装死。
        setBtn('保存中…'); showUpdateProgress(80, '正在保存新版…');
        var persistP = persistMainCache(remote.version, remote.code);
        var timeoutP = new Promise(function (resolve) {
          setTimeout(function () { resolve({ idbOk: false, lsOk: false, lsErr: '保存超时', ok: false, timeout: true }); }, 10000);
        });
        return Promise.race([persistP, timeoutP]).then(function (saved) {
          if (ui._updateCancelled) return done(false);
          if (!saved || !saved.ok) {
            return clearMainCacheSlots().then(function () {
              log('单独更新存缓存失败（' + ((saved && saved.lsErr) || '未知原因') + '），已清掉半成品');
              toast('新版存不下（' + ((saved && saved.timeout) ? '保存超时' : '浏览器空间不够') + '），去扩展管理里更新酒馆日报吧', 'error');
              return done(false);
            });
          }
          if (!saved.lsOk) {
            log('单独更新：本地镜像没存上（' + saved.lsErr + '），已存 IndexedDB，刷新后自动切换');
            toast('本地镜像没存上（空间不够），新版已存好，当前页直接切换到 v' + remote.version, 'warning');
          }
          try { hostWin.localStorage.removeItem(BOOT_FAIL_KEY); } catch (e) {}
          mainCacheInfo = saved.lsOk
            ? '已存新版 v' + remote.version + '，当前页切换'
            : '已存新版 v' + remote.version + '（IndexedDB，本地镜像没存上），当前页切换';
          log('单独更新成功：v' + VERSION + ' → v' + remote.version + '（自检+冒烟全过），免刷新切换');
          showUpdateProgress(95, '正在切换到新版…');
          setBtn('切换中…');
          return hotSwitchToRemote(remote.code, remote.version).then(function (switched) {
            ui._updating = false;
            if (switched) {
              showUpdateProgress(100, '已更新到 v' + remote.version);
              setTimeout(hideUpdateProgress, 1200);
              toast('已更新到 v' + remote.version + '，不用刷新');
            } else {
              hideUpdateProgress();
              toast('新版切换没成功，已回滚旧版，面板照常能用', 'error');
            }
            return switched;
          });
        });
      });
    }).catch(function (e) {
      if (ui._updateCancelled || (e && e.cancelled)) { hideUpdateProgress(); return done(false); }
      log('单独更新失败：' + (e && e.message));
      toast('没拉到新版（' + ((e && e.message) || '网络不行') + '），稍后再试，不影响使用', 'warning');
      return done(false);
    });
  }

  // ---------- 入口 ----------
  function ensureEntry() {
    if (destroyed) return;
    ensureStyle();
    var menu = doc.getElementById('extensionsMenu');
    if (menu) {
      var oldItem = doc.getElementById('tdaily-menu-entry');
      // 旧副本入口绑的是已销毁闭包，点了装死：版本对不上就拆掉重绑最新版
      if (oldItem && oldItem.getAttribute('data-tdaily-ver') !== VERSION) { oldItem.remove(); oldItem = null; }
      if (!oldItem) {
        var item = doc.createElement('div');
        item.id = 'tdaily-menu-entry';
        item.setAttribute('data-tdaily-ver', VERSION);
        item.setAttribute('data-no-capture', '1');
        item.setAttribute('data-tdaily-owner', 'tavern-daily');
        item.className = 'list-group-item flex-container flexGap5 interactable tavern-daily-menu-entry';
        item.innerHTML = '<i class="fa-solid fa-newspaper"></i><span>酒馆日报</span>';
        // 点击绝不冒泡：防串到别的插件（状态栏等）的全局点击监听把它的面板打开
        ['pointerdown', 'touchstart', 'mousedown'].forEach(function (t) {
          item.addEventListener(t, function (ev) { ev.stopPropagation(); }, true);
        });
        item.addEventListener('click', function (ev) {
          ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation();
          try { menu.style.display = 'none'; } catch (e) {}
          openPanel();
        }, true);
        menu.appendChild(item);
      }
    }
    var settingsBox = doc.getElementById('extensions_settings2') || doc.getElementById('extensions_settings');
    if (settingsBox) {
      var oldBox = doc.getElementById('tdaily-settings-entry');
      if (oldBox && oldBox.getAttribute('data-tdaily-ver') !== VERSION) { oldBox.remove(); oldBox = null; }
      if (!oldBox) {
        var box = doc.createElement('div');
        box.id = 'tdaily-settings-entry';
        box.setAttribute('data-tdaily-ver', VERSION);
        box.innerHTML = '<div class="inline-drawer"><div class="inline-drawer-header"><b>酒馆日报</b> ' +
          '<span style="opacity:.65">v' + VERSION + '</span></div>' +
          '<div class="inline-drawer-content"><p>看自己几点在聊、和哪张卡聊、推进了几条剧情线。</p>' +
          '<input class="menu_button" type="button" value="打开酒馆日报" id="tdaily-settings-open"></div></div>';
        settingsBox.appendChild(box);
        var openBtn = doc.getElementById('tdaily-settings-open');
        if (openBtn) openBtn.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); ev.stopImmediatePropagation(); openPanel(); }, true);
      }
    }
  }
  // ---------- 全酒馆图片高清 ----------
  // 酒馆缩略图只有小尺寸（avatar/persona 96x144、bg 160x90），显示大了必糊。
  // 把显示较大的 /thumbnail?type=avatar|persona|bg&file=X 换成原图路径；
  // 小列表头像（卡多时成百上千）保持缩略图，省内存不发热。关开关全部还原。
  var HD_DIRS = { avatar: '/characters/', persona: '/User%20Avatars/', bg: '/backgrounds/' };
  var hdObserver = null, hdQueue = [], hdQueued = (typeof WeakSet !== 'undefined') ? new WeakSet() : null;
  var hdScheduled = false, hdSwapped = 0;
  function hdOriginalUrl(src) {
    var m = String(src || '').match(/\/thumbnail\?([^#]*)/);
    if (!m) return '';
    var type = '', file = '';
    m[1].split('&').forEach(function (kv) {
      var p = kv.split('=');
      if (p[0] === 'type') type = decodeURIComponent(p[1] || '');
      if (p[0] === 'file') { try { file = decodeURIComponent(p.slice(1).join('=') || ''); } catch (e) { file = p.slice(1).join('='); } }
    });
    if (!HD_DIRS[type] || !file || file.indexOf('..') >= 0) return '';
    return HD_DIRS[type] + file.split('/').map(encodeURIComponent).join('/');
  }
  function hdDisplayWidth(img) {
    var w = 0;
    try { w = img.getBoundingClientRect ? img.getBoundingClientRect().width : 0; } catch (e) {}
    if (!w) w = img.clientWidth || img.width || parseInt(img.getAttribute && img.getAttribute('width'), 10) || 0;
    return w;
  }
  function hdShouldSwap(img) {
    if (!img || img.tagName !== 'IMG') return false;
    if (img.closest && img.closest('#tdaily-overlay,#tdaily-char-sheet,#tdaily-emergency-close')) return false; // 自家面板已用原图
    if (img.dataset && (img.dataset.tdailyHd || img.dataset.tdailyHdFailed)) return false;
    var src = img.getAttribute('src') || '';
    if (!hdOriginalUrl(src)) return false;
    var w = hdDisplayWidth(img);
    if (w > 110) return true; // 显示较大的图直接换原图
    // 中等图：显示宽明显超过缩略图自然宽（96/160）也会糊，换；小列表头像不换
    if (w >= 72 && img.naturalWidth && w > img.naturalWidth * 1.15) return true;
    return false;
  }
  function hdSwap(img) {
    var src = img.getAttribute('src') || '';
    var orig = hdOriginalUrl(src);
    if (!orig) return false;
    img.dataset.tdailyHd = '1';
    img.dataset.tdailyHdOrig = src;
    var srcset = img.getAttribute('srcset');
    if (srcset) { img.dataset.tdailyHdSrcset = srcset; img.removeAttribute('srcset'); }
    img.addEventListener('error', function hdErr() {
      // 原图读不到：回退原缩略图，不留破图，也不再重试这张
      if (img.dataset.tdailyHd && img.getAttribute('src') === orig) {
        img.dataset.tdailyHdFailed = '1'; img.dataset.tdailyHdFailedSrc = src;
        hdRestore(img);
      }
    }, { once: true });
    img.setAttribute('src', orig);
    hdSwapped++;
    return true;
  }
  function hdRestore(img) {
    if (!img.dataset || !img.dataset.tdailyHd) return;
    var orig = img.dataset.tdailyHdOrig;
    var srcset = img.dataset.tdailyHdSrcset;
    delete img.dataset.tdailyHd; delete img.dataset.tdailyHdOrig; delete img.dataset.tdailyHdSrcset;
    if (srcset) img.setAttribute('srcset', srcset);
    if (orig) img.setAttribute('src', orig);
  }
  function hdInOwnPanel(node) {
    try { return !!(node && node.closest && node.closest('#tdaily-overlay,#tdaily-char-sheet,#tdaily-emergency-close')); }
    catch (e) { return false; }
  }
  function hdProcessBatch() {
    if (ui.open && panelScrolling()) { hdScheduled = false; setTimeout(hdSchedule, 200); return; }
    hdScheduled = false;
    if (destroyed || settings.hdImages === false) { hdQueue = []; return; }
    if (ui.open) { setTimeout(hdSchedule, 800); return; } // 面板开着时酒馆在后面，先不换图抢主线程
    var batch = hdQueue.splice(0, 60); // 分批处理，聊天滚动不被拖住
    batch.forEach(function (img) {
      if (hdQueued) hdQueued.delete(img);
      try { if (hdShouldSwap(img)) hdSwap(img); } catch (e) {}
    });
    if (hdQueue.length) hdSchedule();
  }
  function hdSchedule() {
    if (hdScheduled) return;
    hdScheduled = true;
    if (hostWin.requestAnimationFrame) hostWin.requestAnimationFrame(function () { setTimeout(hdProcessBatch, 30); });
    else setTimeout(hdProcessBatch, 60);
  }
  function hdEnqueue(img) {
    if (!img || img.tagName !== 'IMG') return;
    if (hdQueued) { if (hdQueued.has(img)) return; hdQueued.add(img); }
    hdQueue.push(img);
    hdSchedule();
  }
  function hdScanRoot(root) {
    if (!root || hdInOwnPanel(root)) return; // 自家面板渲染不触发高清扫描
    if (root.tagName === 'IMG') hdEnqueue(root);
    if (root.querySelectorAll) {
      var imgs = root.querySelectorAll('img[src*="/thumbnail?"]');
      for (var i = 0; i < imgs.length; i++) hdEnqueue(imgs[i]);
    }
  }
  function hdStart() {
    if (destroyed || settings.hdImages === false || hdObserver) return;
    if (typeof hostWin.MutationObserver === 'undefined' || !doc.body) return;
    hdObserver = new hostWin.MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var mu = muts[i];
        if (hdInOwnPanel(mu.target)) continue; // 自家面板内的变化一概不管
        if (mu.type === 'attributes') {
          var img = mu.target;
          var src = img.getAttribute ? (img.getAttribute('src') || '') : '';
          if (img.dataset && img.dataset.tdailyHd && hdOriginalUrl(src) && src !== img.dataset.tdailyHdOrig) {
            // 别的插件把图换回缩略图：来回换超过2次就停手，免得互相打架闪屏
            var flips = (Number(img.dataset.tdailyHdFlips) || 0) + 1;
            img.dataset.tdailyHdFlips = String(flips);
            delete img.dataset.tdailyHd; delete img.dataset.tdailyHdOrig; delete img.dataset.tdailyHdSrcset;
            if (flips >= 2) { img.dataset.tdailyHdFailed = '1'; img.dataset.tdailyHdFailedSrc = src; }
            else hdEnqueue(img);
          } else if (img.dataset && img.dataset.tdailyHdFailed && src && src !== img.dataset.tdailyHdFailedSrc && hdOriginalUrl(src)) {
            delete img.dataset.tdailyHdFailed; delete img.dataset.tdailyHdFailedSrc;
            hdEnqueue(img);
          } else if (!(img.dataset && img.dataset.tdailyHd)) {
            hdEnqueue(img);
          }
        } else {
          for (var j = 0; j < mu.addedNodes.length; j++) {
            var n = mu.addedNodes[j];
            if (n.nodeType === 1) hdScanRoot(n);
          }
        }
      }
    });
    hdObserver.observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    hdScanRoot(doc.body);
  }
  function hdStop(restore) {
    if (hdObserver) { try { hdObserver.disconnect(); } catch (e) {} hdObserver = null; }
    hdQueue = [];
    if (restore) {
      var swapped = doc.querySelectorAll('img[data-tdaily-hd]');
      for (var i = 0; i < swapped.length; i++) hdRestore(swapped[i]);
    }
  }
  function hdSetEnabled(on) {
    if (on) hdStart(); else hdStop(true);
  }
  try { installTapGuard(); } catch (e) {}
  var patrol = setInterval(function () {
    if (destroyed) return;
    try {
      if (doc.visibilityState !== 'hidden') {
        ensureEntry();
        if (ui.open) raisePanel(); // 面板被捕获/被盖/塌陷巡逻自愈
      }
    } catch (e) {}
  }, 8000);
  timers.push(patrol);
  ensureEntry();
  try { restoreBoardCache(); } catch (e) {}
  try { restoreIdentity(); } catch (e) {} // 身份备份恢复，防榜单当新人 // 上次榜单先备好，拉不到也有排名看
  try { hdStart(); } catch (e) {} // 全酒馆图片高清默认开，设置里可关
  // 加载后自动后台补全：不用打开面板，酒馆开着就低并发慢慢补，进度存缓存
  var autoBackfillStarted = false;
  try {
    waitCacheReady().then(function () {
      ensureCacheShape();
      // 预热：空闲先算好日/周/月统计并预加载封面原图，点开秒显不现算不闪图
      setTimeout(function () {
        if (destroyed || scanState.running) return;
        try {
          precomputeStatsSoon(); // 分片预热，不同步现算抢帧
          setTimeout(function () {
            if (destroyed || !hostWin.Image) return;
            var top0 = null;
            Object.keys(statsMemo).forEach(function (k) {
              var v = statsMemo[k].value;
              if (!top0 && v && v.ranking && v.ranking[0]) top0 = v.ranking[0];
            });
            if (top0 && top0.avatar) {
              // 预加载首屏缩略图（小、快），原图等封面打开再渐进，不抢带宽
              var pre = new hostWin.Image();
              pre.src = '/thumbnail?type=avatar&file=' + encodeURIComponent(top0.avatar);
            }
          }, 1500);
        } catch (e) {}
      }, 1200);
      var pend = Object.keys(cache.pending || {}).length;
      if (pend && !destroyed) {
        autoBackfillStarted = true;
        log('后台自动补全已启动：待补 ' + pend + ' 条线，不用打开面板，关面板也继续补');
        scheduleIdleBackfill(1200);
      }
    }).catch(function () {});
  } catch (e) {}
  // 酒馆助手脚本按钮（如果有）
  try {
    if (typeof getButtonEvent === 'function' && typeof eventOn === 'function') {
      eventOn(getButtonEvent('酒馆日报'), function () { openPanel(); });
    }
  } catch (e) {}

  function destroy() {
    destroyed = true;
    try {
      var th = hostWin.__tavernDailyTapHandlers;
      if (th) {
        doc.removeEventListener('pointerdown', th.downH, true);
        if (th.moveH) { doc.removeEventListener('pointermove', th.moveH, true); doc.removeEventListener('touchmove', th.moveH, true); }
        doc.removeEventListener('touchstart', th.downH, true);
        doc.removeEventListener('pointerup', th.upH, true);
        doc.removeEventListener('touchend', th.upH, true);
        doc.removeEventListener('click', th.clickH, true);
        delete hostWin.__tavernDailyTapHandlers;
        if (hostWin.__tavernDailyTapGuard === VERSION) delete hostWin.__tavernDailyTapGuard;
      }
    } catch (e) {}
    try { hdStop(true); } catch (e) {}
    if (typeof precomputeTimer !== 'undefined' && precomputeTimer) clearTimeout(precomputeTimer);
    cancelIdleBackfill();
    stopScanWatchdog();
    timers.forEach(function (t) { clearInterval(t); });
    closePanel();
    ['tdaily-menu-entry', 'tdaily-settings-entry', STYLE_ID].forEach(function (id) {
      var el = doc.getElementById(id);
      if (el) el.remove();
    });
    if (hostWin.__tavernDaily && hostWin.__tavernDaily.version === VERSION) delete hostWin.__tavernDaily;
  }
  hostWin.__tavernDaily = {
    version: VERSION, open: openPanel, close: closePanel, destroy: destroy, _iid: instanceId,
    _test: {
      verCmp: verCmp, computeStats: computeStats, summarizeChat: summarizeChat, floorSanity: floorSanity, hasStaleSummaries: hasStaleSummaries,
      extractKeywords: extractKeywords, classifyLine: classifyLine,
      mergeSessions: mergeSessions, scanAll: scanAll, pickTitle: pickTitle, pickTitleInfo: pickTitleInfo,
      setCache: function (c) { cache = c; invalidateStats(); }, getCache: function () { return cache; },
      getSettings: function () { return settings; },
      setRenderError: function (v) { ui.debugThrowRender = !!v; },
      getScanState: function () { return scanState; },
      checkUpdate: checkUpdate, doUpdate: doUpdate, cancelUpdate: cancelUpdate, fetchRemoteVersion: fetchRemoteVersion, persistMainCache: persistMainCache, loadMainCache: loadMainCache, loadMainCachePrev: loadMainCachePrev, clearMainCacheSlots: clearMainCacheSlots, validateRemoteCode: validateRemoteCode, smokeTestRemote: smokeTestRemote, switchToRemoteCode: switchToRemoteCode, hotSwitchToRemote: hotSwitchToRemote, showUpdateProgress: showUpdateProgress, checkPanelCollapse: checkPanelCollapse, ensureEntry: ensureEntry, openPanel: openPanel, raisePanel: raisePanel, selfHealMainCache: selfHealMainCache, getMainCacheInfo: function () { return mainCacheInfo; }, cleanText: cleanText, stripStatusBlocks: stripStatusBlocks, renderSettings: renderSettings, getUi: function () { return ui; }, motionAllowed: motionAllowed, themeCss: themeCss,
      parseListResponse: parseListResponse, parseChatResponse: parseChatResponse, itemFileName: itemFileName,
      itemFingerprint: itemFingerprint, scanRecent: scanRecent, includeCurrentChat: includeCurrentChat,
      actionablePendingCount: actionablePendingCount, isPermanentReadError: isPermanentReadError, markUnreadable: markUnreadable, pendingRetryWaitMs: pendingRetryWaitMs, topProgressHtml: topProgressHtml, progressCardNote: progressCardNote, getLog: function () { return logLines.slice(); }, getBackfillLog: function () { return bfLogLines.slice(); }, summaryDone: summaryDone, pruneDonePending: pruneDonePending, dedupeCacheKeys: dedupeCacheKeys, canonicalChatKey: canonicalChatKey, deferJob: deferJob, backfillText: backfillText, backfillStatusText: backfillStatusText,
      estimateGenres: estimateGenres, gachaTagsFor: gachaTagsFor, gachaInfoFor: gachaInfoFor,
      normalizeModel: normalizeModel, extractModel: extractModel, extractModelDetail: extractModelDetail, cleanModelName: cleanModelName, computeSleep: computeSleep, computeModels: computeModels,
      parseListResponse2: parseListResponse, computeRankTier: computeRankTier, encodePk: encodePk, decodePk: decodePk, pkLeaderboard: pkLeaderboard, pkReportPayload: pkReportPayload, renderPkBoardRows: renderPkBoardRows, renderMemory: renderMemory, tierLadderHtml: tierLadderHtml, renderPk: renderPk, recalculateAllTimes: recalculateAllTimes, backupStatsCache: backupStatsCache, restoreStatsBackup: restoreStatsBackup, loadStatsBackup: loadStatsBackup, isStatsCollapse: isStatsCollapse, mergeCacheData: mergeCacheData, getRecalcState: function () { return recalcState; }, kwWeight: kwWeight, renamePk: renamePk, addPkAlias: addPkAlias, playerFp: playerFp, renderBoardPage: renderBoardPage, consentCardHtml: consentCardHtml, pkJoined: pkJoined, joinPk: joinPk, exitPk: exitPk, removePkRow: removePkRow, openCharDetail: openCharDetail, closeCharDetail: closeCharDetail, goChatWithChar: goChatWithChar, currentCharIdx: currentCharIdx, boardAvatar: boardAvatar, avatarImg: avatarImg, hdOriginalUrl: hdOriginalUrl, hdShouldSwap: hdShouldSwap, hdSwap: hdSwap, hdRestore: hdRestore, hdSetEnabled: hdSetEnabled, hdScanRoot: hdScanRoot, getHdState: function () { return { observing: !!hdObserver, swapped: hdSwapped, queued: hdQueue.length }; }, THEMES: THEMES, migrateTheme: migrateTheme, THEME_MIGRATE: THEME_MIGRATE, renderBoardEntry: renderBoardEntry, renderReview: renderReview, renderRank: renderRank, renderOverview: renderOverview, scanCountText: scanCountText, scanPct: scanPct, scanProcessed: scanProcessed, updateScanUi: updateScanUi, loadSnapshot: loadSnapshot, saveSnapshot: saveSnapshot, freezeStats: freezeStats, unfreezeStats: unfreezeStats, getFrozenStats: function () { return frozenStats; }, persistBoardCache: persistBoardCache, restoreBoardCache: restoreBoardCache, hdInOwnPanel: hdInOwnPanel, charKeywords: charKeywords, posterImgs: posterImgs, loadOpenSnapshot: loadOpenSnapshot, saveOpenSnapshot: saveOpenSnapshot, preserveImgs: preserveImgs, updateScanSlot: updateScanSlot, DEFAULT_PK_SERVER: DEFAULT_PK_SERVER, loadPk: loadPk, backupIdentity: backupIdentity, restoreIdentity: restoreIdentity, applyIdentity: applyIdentity, identitySnapshot: identitySnapshot, reportPkAuto: reportPkAuto, fetchPkBoard: fetchPkBoard, manualRefreshBoard: manualRefreshBoard, getPkAutoState: function () { return pkAutoState; }, resetPkAutoThrottle: resetPkAutoThrottle, shapeFingerprint: shapeFingerprint, availableYears: availableYears, rangeBounds: rangeBounds,
      readGachaSummaries: readGachaSummaries, nameFragments: nameFragments, isBadKeyword: isBadKeyword,
      gachaDiagText: gachaDiagText, getGachaDiag: function () { return gachaCache.diag; },
      cacheReady: cacheReady, getCacheStore: function () { return cacheStore; },
      saveCache: saveCache, clearCacheStore: clearCacheStore, forceClosePanel: forceClosePanel, ensureForceExit: ensureForceExit,
      getCacheWriteCount: function () { return cacheWriteCount; }, lastChatTs: lastChatTs, scanText: scanText, scanProgressHtml: scanProgressHtml, hasUsableData: hasUsableData, getLastClickDiag: function () { return lastClickDiag; }, getClickDiagList: function () { return clickDiagList.slice(); }, effectiveScanDiag: effectiveScanDiag, charAttrs: charAttrs, handlePanelTap: handlePanelTap, bindCharDetailClicks: bindCharDetailClicks, renderCharDetailPage: renderCharDetailPage, getDetailState: function () { return ui.detail; }, renderBody: renderBody, cleanupResidualLayers: cleanupResidualLayers, saveScanDiag: saveScanDiag, peekScanDiag: peekScanDiag, loadScanDiag: loadScanDiag, findTapButton: findTapButton, tierCardHtml: tierCardHtml, checkScanWatchdog: checkScanWatchdog, mapTierName: mapTierName,
      showErrorBar: showErrorBar, validPage: validPage, invalidateStats: invalidateStats,
      fpMatches: fpMatches, summaryNeedsUpgrade: summaryNeedsUpgrade, normalizeSummaryDefaults: normalizeSummaryDefaults,
      selectFetchJobs: selectFetchJobs, scanPendingBackfill: scanPendingBackfill, maybeBackfillPending: maybeBackfillPending, itemLastTs: itemLastTs,
      SCAN_FETCH_LIMIT: SCAN_FETCH_LIMIT, BACKFILL_BATCH: BACKFILL_BATCH, floorMinutes: floorMinutes, tupleFloor: tupleFloor, backfillProgress: backfillProgress, scheduleIdleBackfill: scheduleIdleBackfill, resetPendingFails: resetPendingFails, fmtEta: fmtEta, myPkData: myPkData, PK_REPORT_GAP: PK_REPORT_GAP, PK_BOARD_CACHE: PK_BOARD_CACHE, PK_MANUAL_REFRESH_GAP: PK_MANUAL_REFRESH_GAP, parseTs: parseTs,
      getPerfState: function () { return perfState; }, panelScrolling: panelScrolling, renderBody: renderBody, getAutoBackfillStarted: function () { return autoBackfillStarted; },
      resetPerfState: function () {
        perfState = { maxSliceMs: 0, maxRenderMs: 0, maxOpenMs: 0, maxComputeMs: 0, maxDetailMs: 0, yields: 0, deferredChunks: 0 };
      }
    }
  };
  try { selfHealMainCache(); } catch (e) {}
  log('酒馆日报 v' + VERSION + ' 已加载，入口在魔法面板');
})();

};
/* 酒馆日报加载头 v0.6.8：镜像同步切换 + IndexedDB 异步切换。
 * 防事故规矩：
 * - 本体入口先同步注入，绝不等 IndexedDB（v0.4.8 异步等 IDB 毒入口教训）。
 * - localStorage 镜像比本体新就同步跑镜像版；镜像没存上（配额）只存了 IndexedDB 时，
 *   本体先跑起来，再异步读 IndexedDB 新版切换重开（v0.5.4 只存 IDB 刷新不切换的修法）。
 * - 缓存版本严格比本体新才 eval；同版/旧版清掉跑本体（重装新本体自动压过旧缓存）。
 * - 缓存 eval 报错/没注册入口/版本对不上：清缓存+记失败，立刻回本体（入口不丢）。
 * - 同一缓存版打开失败计数>=2（塌陷/打不开）：清缓存回本体，绝不反复毒入口。 */
(function () {
  var EMBEDDED = '0.6.8';
  var hostWin = window;
  try { if (window.parent && window.parent !== window && window.parent.document) hostWin = window.parent; } catch (e) {}
  hostWin.__tdailyEmbeddedVersion = EMBEDDED;
  function verCmp(a, b) {
    var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (var i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); }
    return 0;
  }
  function clearCache() {
    ['tavern_daily_main_cache', 'tavern_daily_main_cache_prev',
     'tavern_daily_main_cache_ptr', 'tavern_daily_boot_fail'].forEach(function (k) {
      try { hostWin.localStorage.removeItem(k); } catch (e) {}
    });
    try { delete hostWin.__tavernDailyCacheEval; } catch (e) {}
    try {
      if (hostWin.indexedDB) {
        var req = hostWin.indexedDB.open('tavern-daily', 1);
        req.onsuccess = function () {
          try {
            var db = req.result;
            if (!db.objectStoreNames || db.objectStoreNames.contains('kv')) {
              var tx = db.transaction('kv', 'readwrite');
              tx.objectStore('kv').delete('main_cache');
              tx.objectStore('kv').delete('main_cache_prev');
              tx.oncomplete = function () { try { db.close(); } catch (e) {} };
            } else { try { db.close(); } catch (e) {} }
          } catch (e) {}
        };
      }
    } catch (e) {}
  }
  function rescueBar(msg) {
    try {
      var d = hostWin.document;
      if (!d || !d.body || d.getElementById('tdaily-boot-error')) return;
      var bar = d.createElement('div');
      bar.id = 'tdaily-boot-error';
      bar.setAttribute('data-no-capture', '1');
      bar.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483647;background:#fff8f0;color:#5b3a1e;border:1px solid #e8c9a0;border-radius:14px;padding:14px 16px;font-size:15px;line-height:1.6';
      bar.innerHTML = '<b>酒馆日报没打开</b><br>' + msg + '<br><button id="tdaily-boot-reload" style="margin-top:8px;padding:8px 18px;border-radius:999px;border:1px solid #d9a05b;background:#fff;color:#5b3a1e;font-size:15px">刷新酒馆</button> <button id="tdaily-boot-close" style="margin-top:8px;padding:8px 18px;border-radius:999px;border:1px solid #ccc;background:#fff;font-size:15px">先关掉</button>';
      d.body.appendChild(bar);
      d.getElementById('tdaily-boot-reload').addEventListener('click', function () { hostWin.location.reload(); });
      d.getElementById('tdaily-boot-close').addEventListener('click', function () { bar.remove(); });
    } catch (e) {}
  }
  function runEmbedded() {
    var fn = hostWin.__tdailyEmbeddedMain || window.__tdailyEmbeddedMain;
    if (!fn) throw new Error('本体代码没加载上');
    fn();
    var live = hostWin.__tavernDaily;
    if (!live || typeof live.open !== 'function') throw new Error('本体没注册打开入口');
  }
  var cache = null;
  try {
    var raw = hostWin.localStorage.getItem('tavern_daily_main_cache');
    if (raw) cache = JSON.parse(raw);
  } catch (e) { cache = null; }
  var ranCache = false;
  if (cache && cache.version && cache.code && verCmp(cache.version, EMBEDDED) > 0) {
    var failCount = 0;
    try {
      var bf = JSON.parse(hostWin.localStorage.getItem('tavern_daily_boot_fail') || 'null');
      if (bf && bf.version === cache.version) failCount = bf.count || 0;
    } catch (e) {}
    if (failCount >= 2) {
      clearCache();
    } else {
      try {
        hostWin.__tavernDailyCacheEval = cache.version;
        hostWin.eval(cache.code);
        var liveC = hostWin.__tavernDaily;
        if (!liveC || liveC.version !== cache.version || typeof liveC.open !== 'function') {
          throw new Error('缓存版没注册入口或版本对不上');
        }
        ranCache = true;
      } catch (e) {
        clearCache();
        try {
          hostWin.localStorage.setItem('tavern_daily_boot_fail',
            JSON.stringify({ version: cache.version, count: failCount + 1, at: Date.now() }));
        } catch (e2) {}
        try { if (hostWin.__tavernDaily && hostWin.__tavernDaily.version === cache.version) delete hostWin.__tavernDaily; } catch (e3) {}
      }
    }
  } else if (cache) {
    // 旧镜像只清镜像本身，绝不清 IndexedDB/指针——新版可能只存了 IDB，清了就刷新回退旧版
    try { hostWin.localStorage.removeItem('tavern_daily_main_cache'); } catch (e) {}
  }
  function bootFailCount(version) {
    try {
      var bf = JSON.parse(hostWin.localStorage.getItem('tavern_daily_boot_fail') || 'null');
      if (bf && bf.version === version) return bf.count || 0;
    } catch (e) {}
    return 0;
  }
  function markBootFail(version) {
    try {
      hostWin.localStorage.setItem('tavern_daily_boot_fail',
        JSON.stringify({ version: version, count: bootFailCount(version) + 1, at: Date.now() }));
    } catch (e) {}
  }
  // 异步读 IndexedDB 里的新版并切换：本体已先跑、入口已注入，这里绝不阻塞。
  // 4 秒内读不到就放弃（IDB 卡死不毒入口），迟到的结果不再切换免得打扰正在用的人。
  function switchFromIdb() {
    try {
      var ptr = null;
      try { ptr = JSON.parse(hostWin.localStorage.getItem('tavern_daily_main_cache_ptr') || 'null'); } catch (e) {}
      // 指针可能过期，照样读 IDB 以实际存的版本为准，新版优先
      hostWin.__tdailySwitchPending = true;
      setTimeout(function () { hostWin.__tdailySwitchPending = false; }, 4500);
      if (!hostWin.indexedDB) return;
      var settled = false;
      var timer = setTimeout(function () { settled = true; }, 4000);
      var req = hostWin.indexedDB.open('tavern-daily', 1);
      req.onupgradeneeded = function () { try { req.result.createObjectStore('kv'); } catch (e) {} };
      req.onerror = function () { settled = true; clearTimeout(timer); };
      req.onblocked = function () { settled = true; clearTimeout(timer); };
      req.onsuccess = function () {
        if (settled) { try { req.result.close(); } catch (e) {} return; }
        try {
          var db = req.result;
          if (!db.objectStoreNames || !db.objectStoreNames.contains('kv')) { settled = true; clearTimeout(timer); try { db.close(); } catch (e) {} return; }
          var getReq = db.transaction('kv', 'readonly').objectStore('kv').get('main_cache');
          getReq.onerror = function () { settled = true; clearTimeout(timer); try { db.close(); } catch (e) {} };
          getReq.onsuccess = function () {
            try { db.close(); } catch (e) {}
            if (settled) return;
            settled = true; clearTimeout(timer); hostWin.__tdailySwitchPending = false;
            var c = getReq.result;
            if (!c || !c.version || !c.code || verCmp(c.version, EMBEDDED) <= 0) return;
            var liveNow = hostWin.__tavernDaily;
            if (liveNow && verCmp(liveNow.version, c.version) >= 0) return;
            if (bootFailCount(c.version) >= 2) { clearCache(); return; }
            var wasOpen = false;
            try { wasOpen = !!hostWin.document.getElementById('tdaily-overlay'); } catch (e) {}
            try {
              hostWin.__tavernDailyCacheEval = c.version;
              hostWin.eval(c.code);
              var live2 = hostWin.__tavernDaily;
              if (!live2 || live2.version !== c.version || typeof live2.open !== 'function') {
                throw new Error('IndexedDB 新版没注册入口或版本对不上');
              }
              // 顺手补本地镜像（腾掉 prev 镜像），下次刷新同步切换；补不上也不影响这次
              try {
                hostWin.localStorage.removeItem('tavern_daily_main_cache_prev');
                hostWin.localStorage.setItem('tavern_daily_main_cache', JSON.stringify(c));
              } catch (e) {}
              if (wasOpen) { try { live2.open(); } catch (e) {} }
            } catch (e) {
              markBootFail(c.version);
              clearCache();
              try { if (hostWin.__tavernDaily && hostWin.__tavernDaily.version === c.version) delete hostWin.__tavernDaily; } catch (e2) {}
              try { runEmbedded(); } catch (e3) {
                rescueBar('新版 v' + c.version + ' 切换失败、本体也起不来。先刷新酒馆；还不行去扩展管理把酒馆日报禁用再启用，聊天数据不会丢。');
              }
            }
          };
        } catch (e) { settled = true; clearTimeout(timer); }
      };
    } catch (e) {}
  }
  if (ranCache) {
    switchFromIdb(); // 镜像已是新版时 IDB 可能还有更新的，继续比版本切最高的
  } else {
    try { runEmbedded(); switchFromIdb(); }
    catch (e) {
      rescueBar('本体 v' + EMBEDDED + ' 起不来（' + (e && e.message) + '）。先刷新酒馆；还不行去扩展管理把酒馆日报禁用再启用，聊天数据不会丢。');
    }
  }
})();

try { if (window.parent && window.parent !== window) window.parent.__tdailyEmbeddedMain = window.__tdailyEmbeddedMain; } catch (e) {}
