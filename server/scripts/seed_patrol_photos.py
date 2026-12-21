"""產生示意用的巡檢照片（不需要手機），讓照片頁有內容可看。

用法（先啟用 .venv，在專案根目錄執行）：
    python server/scripts/seed_patrol_photos.py            # 寫入 uploads/（或 UPLOAD_DIR）
    python server/scripts/seed_patrol_photos.py --clean    # 先刪掉舊的示意照片再產生
    python server/scripts/seed_patrol_photos.py --car      # 另外在 uploads/car/ 產生「自走車實拍」，預覽頂端 Demo 區塊

已存在的檔案不會覆蓋。植物與區域的對應請看 server/plant_map.json。
"""
from __future__ import annotations

import argparse
import math
import os
import random
import shutil
import sys
import time
from datetime import datetime
from pathlib import Path

SERVER_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(SERVER_DIR))

from PIL import Image, ImageDraw  # noqa: E402

from fernguard.config import PROJECT_DIR  # noqa: E402

# 植物編號 → [(幾分鐘前拍的, 發黃的葉片數)]；植物 3 最近一次是兩天前，用來展示「太久沒更新」
SPEC = {
    "1": [(5, 0), (185, 0), (1500, 0), (1690, 0), (2900, 0)],
    "2": [(6, 1), (186, 0), (1501, 0), (1691, 1)],
    "3": [(2890, 4), (4330, 2), (5770, 0)],
}


# --car：模擬「手機上傳」的照片（植物編號 → 幾分鐘前、發黃葉片數）
# 只改 CAR_SPEC 與 if args.car: 那段（其餘不變）
CAR_SPEC = [(2, 0), (15, 0)]



def draw_plant(seed: int, yellow: int, size=(800, 600)) -> Image.Image:
    rnd = random.Random(seed)
    image = Image.new("RGB", size, (220, 229, 216))
    draw = ImageDraw.Draw(image)
    w, h = size
    draw.rectangle([0, int(h * 0.76), w, h], fill=(184, 165, 139))
    base = (w // 2, int(h * 0.72))
    for i in range(9):
        angle = math.radians(-75 + i * 18.7 + rnd.uniform(-4, 4))
        length = h * rnd.uniform(0.26, 0.38)
        tip = (base[0] + math.sin(angle) * length, base[1] - math.cos(angle) * length)
        width = w * 0.035
        left = (base[0] + math.sin(angle) * length * 0.5 - math.cos(angle) * width,
                base[1] - math.cos(angle) * length * 0.5 - math.sin(angle) * width)
        right = (base[0] + math.sin(angle) * length * 0.5 + math.cos(angle) * width,
                 base[1] - math.cos(angle) * length * 0.5 + math.sin(angle) * width)
        sick = (i * 5) % 9 < yellow
        color = (222, 190, 50) if sick else (rnd.randint(40, 70), rnd.randint(110, 150), rnd.randint(50, 80))
        draw.polygon([base, left, tip, right], fill=color)
    pot = int(w * 0.1)
    draw.polygon([(w // 2 - pot, int(h * 0.68)), (w // 2 + pot, int(h * 0.68)),
                  (w // 2 + int(pot * 0.7), int(h * 0.88)), (w // 2 - int(pot * 0.7), int(h * 0.88))],
                 fill=(180, 87, 58))
    return image


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--clean", action="store_true", help="先刪除 uploads/ 裡的 plant_*、car 資料夾與縮圖快取")
    parser.add_argument("--car", action="store_true", help="另外在 uploads/car/ 產生自走車實拍示意照片")
    args = parser.parse_args()

    root = Path(os.environ.get("UPLOAD_DIR") or PROJECT_DIR / "uploads")
    if args.clean:
        for folder in [*root.glob("plant_*"), root / "car", root / ".thumbs"]:
            shutil.rmtree(folder, ignore_errors=True)
    now = time.time()
    created = 0
    for plant, shots in SPEC.items():
        folder = root / f"plant_{plant}"
        folder.mkdir(parents=True, exist_ok=True)
        for index, (minutes, yellow) in enumerate(shots):
            stamp = datetime.fromtimestamp(now - minutes * 60).strftime("%Y%m%d_%H%M%S")
            path = folder / f"plant_{plant}_{stamp}.jpg"
            if not path.exists():
                draw_plant(int(plant) * 100 + index, yellow).save(path, "JPEG", quality=88)
                created += 1
    if args.car:
        car_dir = root / "car"
        car_dir.mkdir(parents=True, exist_ok=True)
        for index, (minutes, yellow) in enumerate(CAR_SPEC):
            stamp = datetime.fromtimestamp(now - minutes * 60).strftime("%Y%m%d_%H%M%S")
            path = car_dir / f"car_{stamp}.jpg"
            if not path.exists():
                draw_plant(900 + index, yellow).save(path, "JPEG", quality=88)
                created += 1
    print(f"已建立 {created} 張示意照片：{root}")


if __name__ == "__main__":
    main()
