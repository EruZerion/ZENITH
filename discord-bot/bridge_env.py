"""Pemuat file .env tanpa dependency tambahan.

Bot Discord ini sengaja TIDAK memakai python-dotenv supaya requirements.txt
tetap ringan (Flask saja) dan RAM usage di Discloud tetap kecil.

Aturan:
- Variabel yang sudah ada di os.environ TIDAK ditimpa (environment Discloud
  selalu menang atas isi file).
- Nilai bertanda kutip tunggal/ganjol dilepas.
- Baris komentar dan baris kosong dilewati.
"""

import os
from pathlib import Path

ENV_PATH = Path(__file__).with_name(".env")


def _strip_quotes(value: str) -> str:
    if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
        return value[1:-1]
    return value


def load_env_file(path=None) -> int:
    """Isi os.environ dari file .env. Mengembalikan jumlah var yang dimuat."""
    target = Path(path) if path else ENV_PATH
    if not target.is_file():
        return 0

    try:
        raw = target.read_text(encoding="utf-8-sig")
    except OSError:
        return 0

    loaded = 0
    for raw_line in raw.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.lower().startswith("export "):
            line = line[7:].strip()
        if "=" not in line:
            continue

        key, _, value = line.partition("=")
        key = key.strip()
        if not key or key in os.environ:
            continue

        os.environ[key] = _strip_quotes(value.strip())
        loaded += 1

    return loaded