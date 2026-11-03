# FastAPI and PostGIS service

Copy `backend/.env.example` to `backend/.env` and set a unique database password, JWT secret (32+ random characters), and super admin password (12+ characters). Set the same database password in the root `.env` as `POSTGRES_PASSWORD`. Then run `docker compose up --build`; the API is at `http://localhost:8000` and its OpenAPI docs are at `/docs`.

The Compose database uses the PostGIS 3.4 image and persists its files in the `postgres_data` volume. Startup enables the PostGIS extension and creates the database tables. FPO and APU coordinates are stored as indexed EPSG:4326 PostGIS points derived from their latitude and longitude. Analytics use PostGIS distance calculations. CSV and Excel uploads are parsed with Pandas and coordinate validation uses GeoPandas.

For local UI testing only, set `ENABLE_TEST_LOGIN=true` and provide unique values for `TEST_ADMIN_PASSWORD` and `TEST_VIEWER_PASSWORD` in `backend/.env`. The login page's autofill buttons then use separate disposable test accounts; they never expose the super-admin password. Leave this setting disabled in production.

To add the deterministic synthetic registry used for dashboard, map, matching, KPI, filter, and detail-screen testing, run `python -m app.seed_demo` from `backend` while the API database is available. It upserts 84 FPO and 56 APU sample records with stable IDs, and covers unverified/inactive rows, missing optional values, duplicate and absent crops, zero/missing capacities, exact-coordinate pairs, and geographic edge locations. Every row is tagged `is_sample=true` and `record_source=synthetic`. Rerunning is safe; use `python -m app.seed_demo --remove` to remove only records created by this seed command.

For local Python development, install `requirements.txt` and run `python start.py` from this directory after PostgreSQL/PostGIS is running and the `DATABASE_URL` points at it. The Vite development server proxies `/api` to port 8000.
