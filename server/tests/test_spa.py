"""前端靜態檔提供與路由 fallback。"""


def build_dist(app):
    from pathlib import Path

    dist = Path(app.config["FRONTEND_DIST"])
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<div id=root></div>", encoding="utf-8")
    (dist / "assets" / "app-123.js").write_text("console.log(1)", encoding="utf-8")


def test_not_built_page(client):
    r = client.get("/")
    assert r.status_code == 200 and "前端尚未建置" in r.get_data(as_text=True)


def test_spa_fallback(app, client):
    build_dist(app)
    for path in ("/", "/overview", "/devices/gh-a-01", "/settings/devices"):
        r = client.get(path)
        assert r.status_code == 200 and "root" in r.get_data(as_text=True), path


def test_assets_served_with_cache(app, client):
    build_dist(app)
    r = client.get("/assets/app-123.js")
    assert r.status_code == 200 and "immutable" in r.headers["Cache-Control"]


def test_unknown_api_returns_json_404(app, client):
    build_dist(app)
    r = client.get("/api/v1/does-not-exist")
    assert r.status_code == 404
    assert r.get_json()["error"]["code"] == "NOT_FOUND"


def test_path_traversal_blocked(app, client):
    build_dist(app)
    r = client.get("/../config.py")
    assert "root" in r.get_data(as_text=True) or r.status_code == 404
