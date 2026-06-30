import sqlite3
import json
import os
from datetime import datetime
from contextlib import contextmanager

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "forecast_engine.db")


def init_db():
    """Create the database file and table if they don't already exist."""
    with get_conn() as conn:
        conn.execute("""
            CREATE TABLE IF NOT EXISTS forecast_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                filename TEXT NOT NULL,
                uploaded_at TEXT NOT NULL,
                periods INTEGER NOT NULL,
                mape REAL,
                risk_score INTEGER,
                avg_cost REAL,
                total_months INTEGER,
                regions TEXT,
                result_json TEXT NOT NULL
            )
        """)
        conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_uploaded_at ON forecast_runs(uploaded_at)
        """)
        conn.commit()


@contextmanager
def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


def save_run(filename, periods, result):
    """Persist a completed forecast run. Returns the new row id."""
    metrics = result.get("metrics", {})
    with get_conn() as conn:
        cur = conn.execute(
            """INSERT INTO forecast_runs
               (filename, uploaded_at, periods, mape, risk_score, avg_cost, total_months, regions, result_json)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                filename,
                datetime.utcnow().isoformat(),
                periods,
                metrics.get("mape"),
                metrics.get("risk_score"),
                metrics.get("avg_cost"),
                metrics.get("total_months"),
                json.dumps(result.get("regions", [])),
                json.dumps(result),
            ),
        )
        conn.commit()
        return cur.lastrowid


def list_runs(limit=50):
    """Lightweight history list (no full result payload) for a history sidebar/table."""
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT id, filename, uploaded_at, periods, mape, risk_score, avg_cost, total_months, regions
               FROM forecast_runs ORDER BY id DESC LIMIT ?""",
            (limit,),
        ).fetchall()
        out = []
        for r in rows:
            d = dict(r)
            d["regions"] = json.loads(d["regions"]) if d["regions"] else []
            out.append(d)
        return out


def get_run(run_id):
    """Full stored result (identical shape to the original /api/upload response) for a given run id."""
    with get_conn() as conn:
        row = conn.execute(
            "SELECT result_json FROM forecast_runs WHERE id = ?", (run_id,)
        ).fetchone()
        if row is None:
            return None
        return json.loads(row["result_json"])


def delete_run(run_id):
    with get_conn() as conn:
        cur = conn.execute("DELETE FROM forecast_runs WHERE id = ?", (run_id,))
        conn.commit()
        return cur.rowcount > 0
