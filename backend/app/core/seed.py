"""Seed default super-admin user and abnormality thresholds on first startup."""
from passlib.context import CryptContext
from app.core.config import settings
from app.core.database import AsyncSessionLocal
from app.models.user import User
from app.models.rbac import AbnormalityThreshold
from sqlalchemy import select, func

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
                role="admin",
                account_status="approved",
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



    # ── Seed default abnormality thresholds ──────────────────────────────
    async with AsyncSessionLocal() as db:
        count = (await db.execute(select(func.count(AbnormalityThreshold.id)))).scalar_one()
        if count == 0:
            defaults = [
                ("produce_quantity", "Production Quantity"),
                ("procurement_quantity", "Procurement Quantity"),
                ("processing_capacity", "Processing Capacity"),
                ("turnover_fy1", "Turnover FY1"),
                ("turnover_fy2", "Turnover FY2"),
                ("turnover_fy3", "Turnover FY3"),
                ("members", "Total Members"),
                ("women_members", "Women Members"),
                ("available_quantity_for_sale", "Available Qty for Sale"),
                ("total_land_coverage", "Total Land Coverage"),
            ]
            for field_name, display_name in defaults:
                db.add(AbnormalityThreshold(
                    field_name=field_name,
                    display_name=display_name,
            low_warn_pct=20.0,
                    medium_warn_pct=50.0,
                    high_warn_pct=100.0,
                    critical_pct=200.0,
                ))
            await db.commit()
            print(f"[SEED] {len(defaults)} abnormality thresholds created.")
