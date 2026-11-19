from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from sqlalchemy import text, event
from app.core.config import settings

engine = create_async_engine(
    settings.DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False} if "sqlite" in settings.DATABASE_URL else {},
)


def configure_sqlite_transactions(target):
    """Ensure savepoints stay inside a real outer transaction on SQLite."""
    if target.dialect.name != "sqlite":
        return
    @event.listens_for(target.sync_engine, "connect")
    def disable_deferred_begin(connection, _):
        connection.isolation_level = None
    @event.listens_for(target.sync_engine, "begin")
    def explicit_begin(connection):
        connection.exec_driver_sql("BEGIN")


configure_sqlite_transactions(engine)

AsyncSessionLocal = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with AsyncSessionLocal() as session:
        yield session


async def enable_postgis():
    if engine.dialect.name == "postgresql":
        async with engine.begin() as conn:
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS postgis"))

