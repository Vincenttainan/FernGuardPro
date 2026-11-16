"""共用物件：SQLite 引擎、Session、Flask-Login。

只有 repositories/ 與 services/ 會透過 `db_session()` 存取資料庫。
"""
from __future__ import annotations

from contextlib import contextmanager
from pathlib import Path
from typing import Iterator

from flask_login import LoginManager
from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, scoped_session, sessionmaker


class Base(DeclarativeBase):
    pass


login_manager = LoginManager()

_engine: Engine | None = None
SessionLocal = scoped_session(sessionmaker(autoflush=False, expire_on_commit=False))


def _set_sqlite_pragmas(dbapi_connection, _record) -> None:
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA busy_timeout=5000")
    cursor.execute("PRAGMA foreign_keys=ON")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.close()


def init_engine(sqlite_path: str) -> Engine:
    """建立 SQLite 引擎並綁定 Session。重複呼叫會替換舊引擎（測試用）。"""
    global _engine
    if _engine is not None:
        SessionLocal.remove()
        _engine.dispose()
    path = Path(sqlite_path)
    path.parent.mkdir(parents=True, exist_ok=True)
    _engine = create_engine(
        f"sqlite:///{path.as_posix()}",
        connect_args={"check_same_thread": False, "timeout": 5},
        future=True,
    )
    event.listen(_engine, "connect", _set_sqlite_pragmas)
    SessionLocal.configure(bind=_engine)
    return _engine


def get_engine() -> Engine:
    if _engine is None:
        raise RuntimeError("Database engine is not initialised; call init_engine() first")
    return _engine


def create_all() -> None:
    from . import models  # noqa: F401  確保模型已註冊

    Base.metadata.create_all(get_engine())


def drop_all() -> None:
    from . import models  # noqa: F401

    Base.metadata.drop_all(get_engine())


def db() -> Session:
    """目前執行緒的 Session（Flask request 結束時會自動 remove）。"""
    return SessionLocal()


@contextmanager
def db_session() -> Iterator[Session]:
    """背景工作使用：獨立的 Session，結束時自動 commit／rollback 並關閉。"""
    factory = sessionmaker(bind=get_engine(), autoflush=False, expire_on_commit=False)
    session = factory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
