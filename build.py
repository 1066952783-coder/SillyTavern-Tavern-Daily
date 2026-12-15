#!/usr/bin/env python3
"""酒馆日报打包：index.js = 热更新缓存加载头 + main.js；生成脚本 JSON / zip / 备份。"""
import json, os, shutil, zipfile

ROOT = os.path.dirname(os.path.abspath(__file__))
VERSION = "0.3.7"

main = open(os.path.join(ROOT, "main.js"), encoding="utf-8").read()
assert f"VERSION = '{VERSION}'" in main, "main.js 版本号与 build.py 不一致"

loader = """/* 酒馆日报加载头：优先用「单独更新」缓存下来的更新版本，
 * 缓存比本体旧就丢弃；本体代码在下面，缓存版更新时本体会自停让位。 */
(function () {
  var EMBEDDED = '%s';
  function verCmp(a, b) {
    var x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
    for (var i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); }
    return 0;
  }
  var hostWin = window;
  try { if (window.parent && window.parent !== window && window.parent.document) hostWin = window.parent; } catch (e) {}
  try {
    var raw = hostWin.localStorage.getItem('tavern_daily_main_cache');
    if (raw) {
      var cache = JSON.parse(raw);
      if (cache && cache.code && cache.version && verCmp(cache.version, EMBEDDED) > 0) {
        if (hostWin.__tavernDailyCacheEval !== cache.version) {
          hostWin.__tavernDailyCacheEval = cache.version;
          hostWin.eval(cache.code);
        }
      } else {
        hostWin.localStorage.removeItem('tavern_daily_main_cache');
      }
    }
  } catch (e) {}
})();
""" % VERSION

index_js = loader + "\n" + main
open(os.path.join(ROOT, "index.js"), "w", encoding="utf-8").write(index_js)

manifest = {
    "display_name": "酒馆日报",
    "loading_order": 100,
    "requires": [],
    "optional": [],
    "js": "index.js",
    "author": "ff",
    "version": VERSION,
    "homePage": "https://github.com/1066952783-coder/SillyTavern-Tavern-Daily",
    "auto_update": True,
}
open(os.path.join(ROOT, "manifest.json"), "w", encoding="utf-8").write(
    json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")

script = {
    "type": "script",
    "enabled": True,
    "name": f"酒馆日报 v{VERSION}",
    "id": "tavern-daily-report",
    "content": index_js,
    "info": "像年度总结一样看自己在酒馆的日子：几点在聊、和哪张卡聊、聊了多久、推进了几条剧情线、关键词和称号。"
            "入口在魔法面板「酒馆日报」，也有脚本按钮。注意：插件版和脚本版二选一，不要双开，双开会打架。",
    "button": {"enabled": True, "buttons": [{"name": "酒馆日报", "visible": True}]},
    "data": {},
}
script_name = f"酒馆助手脚本-酒馆日报v{VERSION}.json"
open(os.path.join(ROOT, script_name), "w", encoding="utf-8").write(
    json.dumps(script, ensure_ascii=False, indent=2))

zip_name = f"酒馆日报插件v{VERSION}.zip"
with zipfile.ZipFile(os.path.join(ROOT, zip_name), "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2) + "\n")
    z.writestr("index.js", index_js)
    z.writestr("main.js", main)
    for extra in ["pk-server/worker.js", "pk-server/部署说明.md"]:
        z.write(os.path.join(ROOT, extra), extra)

backup = os.path.join(ROOT, "backups", f"v{VERSION}")
os.makedirs(backup, exist_ok=True)
for name in ["main.js", "index.js", "manifest.json", "README.md", script_name, zip_name,
             "pk-server/worker.js", "pk-server/部署说明.md"]:
    src = os.path.join(ROOT, name)
    if os.path.exists(src):
        dst = os.path.join(backup, name)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)

print("built", VERSION, "index.js", len(index_js), "bytes")
