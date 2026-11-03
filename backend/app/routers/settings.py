from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.deps import require_admin
from app.models.setting import DashboardSetting
from app.models.user import User

router = APIRouter()
DEFAULTS = {
    "dashboardTitle": "CG FPO & APU Mapping Dashboard",
    "defaultMapCenter": {"lat": 21.2, "lng": 81.8},
    "defaultZoom": 7,
    "enableBorderDistricts": True,
    "maxUploadRows": 5000,
    "requireVerification": True,
    "autoBackup": True,
    "maintenanceMode": False,
}


class SettingsUpdate(BaseModel):
    value: dict


@router.get("")
async def get_settings(db: AsyncSession = Depends(get_db), _user: User = Depends(require_admin)):
    row = (await db.execute(select(DashboardSetting).where(DashboardSetting.key == "dashboard"))).scalar_one_or_none()
    return {"value": row.value if row else DEFAULTS}


@router.put("")
async def update_settings(data: SettingsUpdate, db: AsyncSession = Depends(get_db), _user: User = Depends(require_admin)):
    current = (await db.execute(select(DashboardSetting).where(DashboardSetting.key == "dashboard"))).scalar_one_or_none()
    if current:
        current.value = {**DEFAULTS, **data.value}
    else:
        current = DashboardSetting(key="dashboard", value={**DEFAULTS, **data.value})
        db.add(current)
    await db.commit()
    return {"value": current.value}
