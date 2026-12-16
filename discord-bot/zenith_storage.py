import json
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path
from threading import RLock


DATABASE_PATH = Path(__file__).with_name("zenith_state.sqlite3")
_database_lock = RLock()


def _encode_value(value):
    if isinstance(value, datetime):
        return {"__zenith_datetime__": value.isoformat()}
    raise TypeError(f"Unsupported value for Zenith state persistence: {type(value).__name__}")


def _decode_value(value):
    if set(value) == {"__zenith_datetime__"}:
        return datetime.fromisoformat(value["__zenith_datetime__"])
    return value


def _connect():
    connection = sqlite3.connect(DATABASE_PATH, timeout=10)
    connection.execute("PRAGMA journal_mode = WAL")
    connection.execute("PRAGMA foreign_keys = ON")
    return connection


def initialize():
    DATABASE_PATH.parent.mkdir(parents=True, exist_ok=True)
    with _database_lock, closing(_connect()) as connection:
        with connection:
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS player_state (
                    user_id TEXT PRIMARY KEY,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )
            connection.execute(
                """
                CREATE TABLE IF NOT EXISTS world_state (
                    state_key TEXT PRIMARY KEY,
                    payload TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                )
                """
            )


def load_all():
    with _database_lock, closing(_connect()) as connection:
        player_rows = connection.execute(
            "SELECT user_id, payload FROM player_state"
        ).fetchall()
        world_rows = connection.execute(
            "SELECT state_key, payload FROM world_state"
        ).fetchall()

    players = {
        int(user_id) if user_id.isdigit() else user_id: json.loads(payload, object_hook=_decode_value)
        for user_id, payload in player_rows
    }
    world = {
        key: json.loads(payload, object_hook=_decode_value)
        for key, payload in world_rows
    }
    return players, world


def save_all(players, world):
    timestamp = datetime.now().isoformat()
    player_rows = [
        (
            str(user_id),
            json.dumps(payload, default=_encode_value, separators=(",", ":")),
            timestamp
        )
        for user_id, payload in players.items()
    ]
    world_rows = [
        (
            str(key),
            json.dumps(payload, default=_encode_value, separators=(",", ":")),
            timestamp
        )
        for key, payload in world.items()
    ]

    with _database_lock, closing(_connect()) as connection:
        with connection:
            connection.executemany(
                """
                INSERT INTO player_state(user_id, payload, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    payload = excluded.payload,
                    updated_at = excluded.updated_at
                """,
                player_rows
            )
            connection.executemany(
                """
                INSERT INTO world_state(state_key, payload, updated_at)
                VALUES (?, ?, ?)
                ON CONFLICT(state_key) DO UPDATE SET
                    payload = excluded.payload,
                    updated_at = excluded.updated_at
                """,
                world_rows
            )
