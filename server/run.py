"""FernGuard Pro 後端進入點。

使用方式（先啟用專案根目錄的 .venv）：
    python server/run.py           # waitress（DEMO／正式執行）
    python server/run.py --dev     # Flask 開發伺服器（顯示詳細錯誤）
"""
from __future__ import annotations

import argparse
import socket
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from fernguard import create_app  # noqa: E402


def lan_ip() -> str:
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("8.8.8.8", 80))
            return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"


def main() -> None:
    parser = argparse.ArgumentParser(description="FernGuard Pro server")
    parser.add_argument("--dev", action="store_true", help="使用 Flask 開發伺服器")
    args = parser.parse_args()

    app = create_app()
    host, port = app.config["HOST"], app.config["PORT"]
    ip = lan_ip()
    print("=" * 60)
    print(f" FernGuard Pro  http://127.0.0.1:{port}")
    print(f" 區域網路       http://{ip}:{port}")
    print(f" ESP32 SERVER_BASE_URL = \"http://{ip}:{port}\"")
    print(f" SQLite         {app.config['SQLITE_PATH']}")
    if app.config["DEMO_GREENHOUSES"]:
        print(f" DEMO 溫室      {app.config['DEMO_GREENHOUSES']}（模擬節點由伺服器自動產生資料）")
    print("=" * 60)

    if args.dev:
        app.run(host=host, port=port, debug=True, use_reloader=False)
    else:
        from waitress import serve

        serve(app, host=host, port=port, threads=8)


if __name__ == "__main__":
    main()
