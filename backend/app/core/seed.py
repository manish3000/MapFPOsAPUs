"""Seed default super-admin user on first startup."""
from passlib.context import CryptContext
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.user import User
from sqlalchemy import select

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


async def seed_super_admin():
    async with AsyncSessionLocal() as db:
        existing = (await db.execute(
            select(User).where(User.username == settings.SUPER_ADMIN_USERNAME)
        )).scalar_one_or_none()

        if existing is None:
            admin = User(
                username=settings.SUPER_ADMIN_USERNAME,
                full_name="Super Administrator",
                email=settings.SUPER_ADMIN_EMAIL,
                hashed_password=hash_password(settings.SUPER_ADMIN_PASSWORD),
                role="super_admin",
                is_active=True,
                force_password_change=False,
            )
            db.add(admin)
            await db.commit()
            print(f"[SEED] Super admin '{settings.SUPER_ADMIN_USERNAME}' created.")
        else:
            print(f"[SEED] Super admin '{settings.SUPER_ADMIN_USERNAME}' already exists.")

    # Optional disposable accounts for local UI testing. Their credentials are
    # never the real super-admin credentials and are only exposed by the
    # explicitly enabled testing endpoint.
    async with AsyncSessionLocal() as db:
        test_users = [
            (settings.TEST_ADMIN_USERNAME, "Test Administrator", "test-admin@localhost", settings.TEST_ADMIN_PASSWORD, "admin"),
            (settings.TEST_VIEWER_USERNAME, "Test Viewer", "test-viewer@localhost", settings.TEST_VIEWER_PASSWORD, "viewer"),
        ]
        if settings.ENABLE_TEST_LOGIN:
            for username, full_name, email, password, role in test_users:
                if not password:
                    raise ValueError(f"Set a unique {username} test password before enabling test login")
                user = (await db.execute(select(User).where(User.username == username))).scalar_one_or_none()
                if user is None:
                    user = User(username=username, full_name=full_name, email=email, role=role, is_active=True)
                    db.add(user)
                user.hashed_password = hash_password(password)
                user.role = role
                user.is_active = True
                user.force_password_change = False
            await db.commit()
        else:
            for username, *_ in test_users:
                user = (await db.execute(select(User).where(User.username == username))).scalar_one_or_none()
                if user:
                    user.is_active = False
            await db.commit()

