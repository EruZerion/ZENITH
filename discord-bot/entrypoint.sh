#!/bin/sh
# Robust entrypoint for Pterodactyl/Botkeep
# Finds main.py regardless of zip structure

set -e

echo "[Entrypoint] Searching for main.py..."

# Find main.py (handles nested folder from zip extraction)
MAIN_PY=$(find /home/container -name "main.py" -type f 2>/dev/null | head -1)

if [ -z "$MAIN_PY" ]; then
    echo "[Entrypoint] ERROR: main.py not found in /home/container"
    echo "[Entrypoint] Contents of /home/container:"
    ls -la /home/container
    exit 1
fi

# Get the directory containing main.py
BOT_DIR=$(dirname "$MAIN_PY")
echo "[Entrypoint] Found main.py at: $MAIN_PY"
echo "[Entrypoint] Working directory: $BOT_DIR"

# Change to bot directory
cd "$BOT_DIR"

# Install dependencies if requirements.txt exists
if [ -f "requirements.txt" ]; then
    echo "[Entrypoint] Installing dependencies..."
    pip install --no-cache-dir -r requirements.txt
fi

# Run the bot
echo "[Entrypoint] Starting bot..."
exec python main.py