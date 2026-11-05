"""Create or remove deterministic synthetic FPO/APU records for feature testing.

Run from ``backend`` with ``python -m app.seed_demo``. Records are tagged as
sample data and use stable IDs, so rerunning this command is safe.
"""
import argparse
import asyncio

from sqlalchemy import delete

from app.core.database import AsyncSessionLocal
from app.models.apu import APU
from app.models.fpo import FPO


DISTRICTS = [
    ("Balod", 20.73, 81.20),
    ("Baloda Bazar", 21.66, 82.16),
    ("Balrampur", 23.12, 83.20),
    ("Bastar", 19.10, 81.95),
    ("Bemetara", 21.72, 81.53),
    ("Bijapur", 18.84, 80.82),
    ("Bilaspur", 22.08, 82.15),
    ("Dantewada", 18.90, 81.35),
    ("Dhamtari", 20.71, 81.55),
    ("Durg", 21.19, 81.28),
    ("Gariaband", 20.63, 82.06),
    ("Gaurela-Pendra-Marwahi", 22.75, 81.90),
    ("Janjgir-Champa", 22.01, 82.58),
    ("Jashpur", 22.89, 84.14),
    ("Kabirdham", 22.01, 81.23),
    ("Kanker", 20.27, 81.49),
    ("Kondagaon", 19.60, 81.67),
    ("Korba", 22.35, 82.68),
    ("Koriya", 23.27, 82.55),
    ("Mahasamund", 21.11, 82.10),
    ("Mungeli", 22.07, 81.69),
    ("Narayanpur", 19.72, 81.25),
    ("Raigarh", 21.90, 83.40),
    ("Raipur", 21.25, 81.63),
    ("Rajnandgaon", 21.10, 81.03),
    ("Sukma", 18.39, 81.66),
    ("Surajpur", 23.22, 82.85),
    ("Surguja", 22.95, 83.20),
]
NEIGHBOR_DISTRICTS = [
    ("Madhya Pradesh", "Dindori", 22.94, 81.08),
    ("Maharashtra", "Gondia", 21.46, 80.20),
    ("Odisha", "Sundargarh", 22.12, 84.04),
    ("Jharkhand", "Garhwa", 24.18, 83.80),
    ("Telangana", "Bhadradri Kothagudem", 17.67, 80.89),
    ("Uttar Pradesh", "Sonbhadra", 24.20, 83.03),
]
CROPS = ["Rice", "Maize", "Wheat", "Pulses", "Millets", "Soybean", "Chickpea", "Mustard", "Vegetables", "No shared crop"]
AGENCIES = ["NABARD", "SFAC", "NCDC", "State Agriculture Department"]


def fpo_records():
    rows = []
    for index in range(1, 91):
        if index <= 84:
            district, base_lat, base_lon = DISTRICTS[(index - 1) % len(DISTRICTS)]
            state = "Chhattisgarh"
        else:
            state, district, base_lat, base_lon = NEIGHBOR_DISTRICTS[index - 85]
        crop = CROPS[(index - 1) % len(CROPS)]
        crops = None if index % 17 == 0 else crop
        if index % 6 == 0:
            crops = "Rice; Maize"
        if index == 2:
            crops = "Rice; rice"  # repeated crop labels
        lat = round(base_lat + (((index * 7) % 19) - 9) * 0.006, 6)
        lon = round(base_lon + (((index * 11) % 21) - 10) * 0.006, 6)
        if index == 1:
            lat, lon = 21.25, 81.63  # overlaps the first APU exactly
        elif index == 83:
            lat, lon = 18.00, 80.20  # valid southwest edge of the state
        elif index == 84:
            lat, lon = 23.50, 84.40  # valid northeast edge; inactive row
        members = None if index % 13 == 0 else 120 + (index * 137) % 4200
        rows.append({
            "id": f"synthetic-fpo-{index:03d}",
            "fpo_name": f"Synthetic FPO {index:03d} - {district}",
            "district": district,
            "district_name": district,
            "block": f"Test Block {(index % 4) + 1}",
            "village": None if index % 11 == 0 else f"Demo Village {index:03d}",
            "state_name": state,
            "programme_name": "Synthetic Feature Test Dataset",
            "legal_form": "Farmer Producer Company",
            "registration_number": f"SYN-FPO-{index:04d}",
            "registration_date": f"{2012 + index % 13}-{(index % 12) + 1:02d}-15",
            "company_status": "Active" if index % 9 else "Under Review",
            "fpo_address": f"Demo Road, Test Block {(index % 4) + 1}, {district}",
            "pincode": None if index % 10 == 0 else f"49{(index * 37) % 9000 + 1000:04d}",
            "email_id": None if index % 8 == 0 else f"fpo{index:03d}@synthetic.example",
            "contact_details": None if index % 7 == 0 else f"+91-70000-{index:05d}",
            "ceo_name": None if index % 12 == 0 else f"Demo Contact {index:03d}",
            "promoting_agency": AGENCIES[(index - 1) % len(AGENCIES)],
            "members": members,
            "women_members": None if members is None else int(members * (0.25 + (index % 5) * 0.1)),
            "crop_name": crops,
            "major_crops": crops,
            "commodities": crops,
            "produce_quantity": "0 MT" if index % 19 == 0 else f"{(index * 23) % 2400 + 10} MT/year",
            "available_quantity_for_sale": None if index % 14 == 0 else f"{(index * 17) % 700 + 5} MT",
            "turnover_fy1": f"{index * 1.2:.1f} lakh",
            "turnover_fy2": f"{index * 1.5:.1f} lakh",
            "turnover_fy3": None if index % 16 == 0 else f"{index * 1.8:.1f} lakh",
            "turnover_growth_percent": "-12%" if index % 10 == 0 else f"{(index % 31) - 8}%",
            "has_processing_facility": "Yes" if index % 2 else "No",
            "willing_for_contract_farming": "Yes" if index % 3 else "No",
            "latitude": lat,
            "longitude": lon,
            "verified": index % 3 != 0,
            "health_score": None if index % 15 == 0 else float((index * 17) % 101),
            "lifecycle": ["Emerging", "Growing", "Established", "At Risk"][index % 4],
            "availability": ["Available", "Limited", "Seasonal"][index % 3],
            "is_sample": True,
            "record_source": "synthetic",
            "remarks": "Synthetic feature-test record; not a real organization.",
            "is_active": index != 84,
            "s_no": index,
            "created_by": "synthetic-seed",
        })
    return rows


def apu_records():
    rows = []
    for index in range(1, 63):
        if index <= 56:
            district, base_lat, base_lon = DISTRICTS[(index * 3 - 1) % len(DISTRICTS)]
            state = "Chhattisgarh"
        else:
            state, district, base_lat, base_lon = NEIGHBOR_DISTRICTS[index - 57]
        crop = CROPS[(index * 2 - 1) % len(CROPS)]
        crops = None if index % 13 == 0 else crop
        if index % 5 == 0:
            crops = "Rice; Maize"
        lat = round(base_lat + (((index * 5) % 17) - 8) * 0.007, 6)
        lon = round(base_lon + (((index * 13) % 19) - 9) * 0.007, 6)
        if index == 1:
            lat, lon = 21.25, 81.63  # zero-distance pair with first FPO
            district = "Raipur"
            crops = "Rice; Maize"
        elif index == 56:
            lat, lon = 23.45, 84.35  # northeast edge; inactive row
        capacity = "0 MT/year" if index % 17 == 0 else (None if index % 12 == 0 else f"{(index * 85) % 10000 + 100} MT/year")
        rows.append({
            "id": f"synthetic-apu-{index:03d}",
            "apu_name": f"Synthetic APU {index:03d} - {district}",
            "district": district,
            "state": state,
            "address": f"Demo Industrial Estate, {district}",
            "pincode": None if index % 9 == 0 else f"49{(index * 41) % 9000 + 1000:04d}",
            "contact_details": None if index % 8 == 0 else f"+91-71000-{index:05d}",
            "email_address": None if index % 10 == 0 else f"apu{index:03d}@synthetic.example",
            "industry_type": ["Rice Mill", "Oil Processing", "Cold Storage", "Pulse Mill"][index % 4],
            "activity_or_product_focus": "Synthetic processing capacity for dashboard testing",
            "major_crops": crops,
            "commodities": crops,
            "raw_material_requirements": crops,
            "processing_capacity": capacity,
            "procurement_quantity": None if index % 11 == 0 else f"{(index * 63) % 8000 + 20} MT/season",
            "total_land_coverage": None if index % 14 == 0 else f"{(index % 30) + 1} acres",
            "turnover": None if index % 15 == 0 else f"{index * 3.4:.1f} lakh",
            "company_status": "Active" if index % 7 else "Under Review",
            "registered_address": f"Synthetic Industrial Estate, {district}",
            "ceo_name": None if index % 12 == 0 else f"Demo Processor {index:03d}",
            "members": None if index % 16 == 0 else 8 + index % 160,
            "women_members": index % 25,
            "latitude": lat,
            "longitude": lon,
            "verified": index % 4 != 0,
            "health_score": None if index % 14 == 0 else float((index * 19) % 101),
            "lifecycle": ["Emerging", "Growing", "Established", "At Risk"][index % 4],
            "availability": ["Available", "Limited", "Seasonal"][index % 3],
            "is_sample": True,
            "record_source": "synthetic",
            "remarks": "Synthetic feature-test record; not a real organization.",
            "is_active": index != 56,
            "created_by": "synthetic-seed",
        })
    return rows


async def seed():
    async with AsyncSessionLocal() as db:
        for model, rows in ((FPO, fpo_records()), (APU, apu_records())):
            for values in rows:
                record = await db.get(model, values["id"])
                if record is None:
                    db.add(model(**values))
                else:
                    for key, value in values.items():
                        setattr(record, key, value)
        await db.commit()
    print(f"Seeded {len(fpo_records())} synthetic FPOs and {len(apu_records())} synthetic APUs.")


async def remove():
    async with AsyncSessionLocal() as db:
        fpos = await db.execute(delete(FPO).where(FPO.record_source == "synthetic", FPO.id.like("synthetic-fpo-%")))
        apus = await db.execute(delete(APU).where(APU.record_source == "synthetic", APU.id.like("synthetic-apu-%")))
        await db.commit()
    print(f"Removed {fpos.rowcount or 0} synthetic FPOs and {apus.rowcount or 0} synthetic APUs.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--remove", action="store_true", help="Remove synthetic records instead of seeding them")
    args = parser.parse_args()
    asyncio.run(remove() if args.remove else seed())


if __name__ == "__main__":
    main()
