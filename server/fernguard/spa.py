"""提供 React 建置結果（web/dist）。

- /api/* 不會落到這裡（不存在的 API 回 JSON 404）
- 實際存在的檔案（assets、favicon）直接回傳
- 其他路徑一律回傳 index.html，讓 React Router 處理（重新整理 /devices/xxx 不會 404）
"""
from __future__ import annotations

from pathlib import Path

from flask import Blueprint, current_app, send_from_directory

from .api.common import fail

bp = Blueprint("spa", __name__)

NOT_BUILT_HTML = """<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
<title>FernGuard Pro</title>
<body style="font-family:system-ui,'Microsoft JhengHei',sans-serif;max-width:640px;margin:60px auto;line-height:1.7">
<h1>🌿 FernGuard Pro 後端已啟動</h1>
<p>前端尚未建置。請擇一：</p>
<ul>
<li>開發模式：<code>cd web &amp;&amp; npm run dev</code>，再開啟 <a href="http://localhost:5173">http://localhost:5173</a></li>
<li>DEMO 模式：<code>cd web &amp;&amp; npm run build</code>，然後重新整理本頁</li>
</ul></body></html>"""


def _dist() -> Path | None:
    raw = current_app.config.get("FRONTEND_DIST")
    if not raw:
        return None
    path = Path(raw)
    return path if (path / "index.html").is_file() else None


@bp.route("/", defaults={"path": ""})
@bp.route("/<path:path>")
def serve(path: str):
    if path == "api" or path.startswith("api/"):
        return fail(404, "NOT_FOUND", "API 不存在")
    dist = _dist()
    if dist is None:
        return NOT_BUILT_HTML, 200, {"Content-Type": "text/html; charset=utf-8"}
    candidate = (dist / path).resolve()
    if path and candidate.is_file() and dist.resolve() in candidate.parents:
        response = send_from_directory(dist, path)
        if path.startswith("assets/"):
            response.cache_control.max_age = 31536000  # 檔名含 hash，可長期快取
            response.cache_control.immutable = True
        return response
    response = send_from_directory(dist, "index.html")
    response.cache_control.no_cache = True
    return response
