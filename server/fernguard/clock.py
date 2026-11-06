"""時間來源。測試時可用 monkeypatch 替換 clock.now 以控制時間。"""
import time


def now() -> int:
    """目前 UTC epoch 秒。"""
    return int(time.time())
