# Database integration

SQLite (file: `backend/forecast_engine.db`, auto-created on first run, gitignore it).

## Why SQLite and not Postgres/MySQL
This app has one writer process, no concurrent multi-user write load, and the
"database" requirement here is really "remember past runs," not "serve a
production multi-tenant SaaS." SQLite gives you that with zero infra, zero
extra dependency, zero config. If you later need concurrent writers, hosted
access from multiple services, or horizontal scaling, migrate then — don't
pay that complexity tax now for a tool that processes one CSV at a time.

## What changed
- `db.py` — new module, all SQLite logic (init, save, list, get, delete).
- `app.py`:
  - `db.init_db()` runs on startup.
  - `/api/upload` now also writes the full result JSON to the
    `forecast_runs` table after a successful forecast, and includes `run_id`
    in the response. If the DB write fails, the forecast response still
    succeeds (DB failure must never break the core feature).
  - New endpoints (frontend doesn't use these yet — GUI was left untouched
    as requested):
    - `GET /api/history?limit=50` — lightweight list of past runs
    - `GET /api/history/<id>` — full stored result for one run
    - `DELETE /api/history/<id>` — remove a run
  - `/api/health` now also reports `database: true/false`.

## What did NOT change
- No frontend/GUI changes at all.
- No change to forecasting logic, CSV parsing, or response shape for
  `/api/upload` beyond the added `run_id` field.

## Honest limitations
- No auth on the history endpoints — anyone hitting your API can read/delete
  any run. Fine for local/dev use, not fine if you expose this publicly.
- Raw uploaded CSVs are still on disk in `backend/uploads/`, unmanaged
  (no cleanup). The DB only stores computed results, not raw files.
- If you actually need the multi-platform AWS/Azure/GCP/Oracle support
  you mentioned working on separately, that's a real schema change
  (a `cloud_provider` column, filtering logic, etc.) — this delivers
  persistence only, not that feature.
