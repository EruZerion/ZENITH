"""Web server untuk keep-alive + REST API bridge.

Dijalankan di background thread supaya TIDAK memblokir event loop
discord.py. Port 8080 karena itu port yang diproxy Discloud.

Tunnel publik (opsional): karena paket Discloud standar tidak menyediakan
subdomain, modul ini membuka URL HTTPS gratis secara otomatis, memantau
kesehatannya, dan otomatis menulis URL terbaru ke `.env` bot WhatsApp
(GMAROKEZ) supaya tidak perlu copy-paste manual tiap restart.

Alur:
    Flask (8080) ──> Tunnel (serveo / cloudflared / localtunnel)
       │                    │
       │                    ├─ monitor: cek /health tiap 60 detik
       │                    └─ 3x gagal -> tunnel dibuat ulang (fallback)
       │
       └─ saat URL baru didapat -> tulis ke .env GMAROKEZ (atomic write)
"""

import io
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import shutil
import urllib.request

from flask import Flask, jsonify

def _force_utf8_stdio():
    """Paksa stdout/stderr ke UTF-8 supaya karakter dekorasi & emoji aman.

    Tanpa ini, Windows memakai cp1252 dan PENGECETAKAN status bridge
    akan melempar UnicodeEncodeError - yang selanjutnya mematikan
    thread keep_alive, sehingga route bridge & tunnel tidak pernah jalan.

    errors="replace" adalah jaring pengaman: kalau ada karakter yang
    tetap tidak bisa dicetak, tampilkan "?" alih-alih crash.
    """
    for stream_name in ("stdout", "stderr"):
        stream = getattr(sys, stream_name, None)
        if stream is None:
            continue
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            # Python < 3.7 atau stream bukan TextIOWrapper.
            try:
                buf = getattr(stream, "buffer", None)
                if buf is not None:
                    setattr(
                        sys, stream_name,
                        io.TextIOWrapper(
                            buf,
                            encoding="utf-8",
                            errors="replace",
                            line_buffering=True,
                        ),
                    )
            except Exception:
                pass


_force_utf8_stdio()

from bridge_env import load_env_file

load_env_file()

PORT = int(os.environ.get("PORT", "8080"))
TUNNEL_MODE = os.environ.get("BRIDGE_TUNNEL", "auto").strip().lower()

# Auto-sync URL tunnel ke .env bot WhatsApp (dimatikan default demi keamanan:
# menulis file milik proses lain butuh izin tulis eksplisit).
SYNC_WA_ENV = str(os.environ.get("BRIDGE_SYNC_WA_ENV", "false")).lower() in (
    "1", "true", "yes", "on",
)
# Lokasi folder GMAROKEZ (relatif terhadap folder bot ini).
WA_ENV_PATH = os.environ.get(
    "WA_BOT_ENV_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)),
                 os.pardir, "GMAROKEZ Whatsapp-bot", ".env"),
)

# Parameter health monitor.
HEALTH_INTERVAL = 60          # detik antar pemeriksaan
HEALTH_TIMEOUT = 10           # detik timeout per request
HEALTH_FAIL_THRESHOLD = 3     # gagal N kali berturut -> restart tunnel
RETRY_DELAY = 5              # detik jeda sebelum mencoba tunnel lagi

app = Flask(__name__)

_URL_RE = re.compile(r"https://[a-zA-Z0-9.\-]+(?::\d+)?")
_STATE_LOCK = threading.Lock()
_current = {"url": None, "provider": None, "proc": None, "fails": 0}

# Riwayat URL (dipakai untuk sterilisasi anti-spoof saat sync).
_seen_hosts = set()


def register_bridge_routes():
    """Pasang route /api/v1/bridge/execute dari bridge_api.

    Kegagalan tidak boleh mematikan bot, jadi dibungkus try/except.
    """
    try:
        import bridge_api
        app.register_blueprint(bridge_api.bridge_bp)
        print("  ├─ 🌐 [BRIDGE] Route /api/v1/bridge/execute terpasang.")
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"  ├─ 🔴 [BRIDGE ERROR] Route bridge gagal dipasang: {exc}")
        return False


@app.route("/")
def home():
    return jsonify({
        "status": "Bot GMARBINI is Alive!",
        "service": "Zenith Genesis Society [ZGSX]",
        "tunnel": {
            "provider": _current["provider"],
            "public_url": _current["url"],
        },
    })


@app.route("/health")
def health():
    try:
        import bridge_api
        return jsonify({
            "status": "ok",
            "bot_ready": bool(bridge_api.bot),
            "bridge_secret_configured": bool(os.environ.get("BRIDGE_SECRET_KEY")),
            "tunnel": {
                "provider": _current["provider"],
                "public_url": _current["url"],
                "consecutive_failures": _current["fails"],
            },
        })
    except Exception:  # noqa: BLE001
        return jsonify({"status": "ok", "bot_ready": False})


# -------------------------------------------------------------
# TUNNEL PROVIDERS
# -------------------------------------------------------------
# Setiap provider mengembalikan (subprocess, matcher_host).
# Matcher host dipakai untuk menyaring URL yang dicetak provider, supaya
# tidak salah tangkap URL lain yang muncul di output (mis. ssh banner).

def _which(name):
    """Cari executable di PATH.

    Penting untuk Windows, di mana `ssh`/`npx` bisa hanya tersedia sebagai
    file .exe/.cmd dengan nama berbeda, atau tidak ada sama sekali.
    """
    return shutil.which(name)

def _spawn_cloudflared():
    """Cloudflare Quick Tunnel: gratis, tanpa akun, URL stabil sementara."""
    print("  ├─ 🚇 [TUNNEL] mencoba Cloudflare Quick Tunnel...")
    exe = _which("cloudflared") or _which("cloudflared.exe")
    if not exe:
        raise FileNotFoundError("cloudflared tidak ditemukan di PATH")
    proc = subprocess.Popen(
        [exe, "tunnel", "--url", f"http://localhost:{PORT}"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    return proc, "trycloudflare.com"


def _spawn_localtunnel():
    """localtunnel via npx (butuh Node.js, tanpa tambah dependency)."""
    print("  ├─ 🚇 [TUNNEL] mencoba localtunnel...")
    # Di Windows npx biasanya berupa npx.ps1 yang tidak bisa dipanggil Popen.
    # Perlu cari versi .cmd yang executable.
    npx = _which("npx.cmd") or _which("npx")
    if not npx:
        raise FileNotFoundError("npx tidak ditemukan di PATH")
    proc = subprocess.Popen(
        [npx, "--yes", "localtunnel", "--port", str(PORT)],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        shell=(os.name == "nt"),
    )
    return proc, "loca.lt"


def _spawn_serveo():
    """Serveo lewat SSH system (tanpa install binary tambahan).

    CATATAN: sejak 2025 Serveo menolak klien anonim (auth publickey /
    keyboard-interactive). Provider ini sengaja TIDAK di urutan default.
    """
    print("  ├─ 🚇 [TUNNEL] mencoba serveo...")
    ssh = _which("ssh") or _which("ssh.exe")
    if not ssh:
        raise FileNotFoundError("ssh tidak ditemukan di PATH")
    proc = subprocess.Popen(
        [ssh, "-o", "StrictHostKeyChecking=no", "-o", "ServerAliveInterval=30",
         "-R", f"80:localhost:{PORT}", "serveo.net"],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
    )
    return proc, "serveo.net"


def _spawn_ngrok():
    """Tunnel ngrok via pyngrok (fallback untuk environment cloud).

    Berbeda dari provider lain: ngrok mengembalikan URL LANGSUNG saat tunnel
    dibuat, tanpa perlu membaca stdout. `restart_tunnel()` mengenali objek
    ini lewat atribut `public_url`.
    """
    from tunnel_ngrok import spawn_ngrok

    return spawn_ngrok(PORT)


def _providers():
    if TUNNEL_MODE == "cloudflared":
        return [_spawn_cloudflared]
    if TUNNEL_MODE == "ngrok":
        return [_spawn_ngrok]
    if TUNNEL_MODE == "localtunnel":
        return [_spawn_localtunnel]
    if TUNNEL_MODE == "serveo":
        return [_spawn_serveo]
    # Prioritas: cloudflared > ngrok > localtunnel > serveo.
    # ngrok diletakkan kedua karena butuh authtoken, tapi sering menjadi
    # satu-satunya yang berhasil di container cloud (Discloud/Render) yang
    # tidak punya binary `cloudflared` dan tidak bisa menjalankan `npx`.
    return [_spawn_cloudflared, _spawn_ngrok, _spawn_localtunnel, _spawn_serveo]


def _host_matches(host, suffix):
    """True hanya jika host benar-benar milik domain `suffix`.

    Menolak domain penipu yang hanya "mengandung" label provider, misalnya
    "evil-serveo.com" atau "serveo.evil.com" untuk suffix "serveo".
    Port tetap diizinkan (localhosttunnel menulis host:port).
    """
    bare = host.split(":")[0].lower().rstrip(".")
    suffix = suffix.lower().rstrip(".")
    if bare == suffix:
        return True
    return bare.endswith("." + suffix)

def _reader(stream, host_suffix, provider):
    """Baca output tunnel, tangkap URL publik yang sah, lalu simpan."""
    if stream is None:
        return
    try:
        for raw in stream:
            line = raw.decode("utf-8", "ignore") if isinstance(raw, bytes) else str(raw)
            match = _URL_RE.search(line)
            if not match:
                continue
            url = match.group(0).rstrip(".,")
            host = url.split("://", 1)[1].split("/", 1)[0]
            # Sterilisasi ketat: host WAJIB berakhiran dengan label provider.
            # Hanya endswith() masih rapuh: domain seperti "evil-serveo.com"
            # ikut lolos kalau needle-nya cuma "serveo". Karena itu wajib ada
            # titik pemisah + label utuh di akhir host.
            if not _host_matches(host, host_suffix):
                continue
            with _STATE_LOCK:
                _current["url"] = url
                _current["provider"] = provider
                _current["fails"] = 0
                _seen_hosts.add(host)
            _print_public_url(url, provider)
            sync_wa_env(url)
            return
    except Exception:  # noqa: BLE001
        pass


def _print_public_url(url, provider):
    print("\n" + "=" * 68)
    if provider == "ngrok.io":
        print("  [NGROK TUNNEL] AKTIF")
        print(f"       DISCORD_BRIDGE_URL={url}")
        print(f"  Provider: ngrok (pyngrok) | Port lokal: {PORT}")
    else:
        print(f"  TUNNEL AKTIF [{provider}]")
        print(f"       DISCORD_BRIDGE_URL={url}")
    print("=" * 68 + "\n", flush=True)


# -------------------------------------------------------------
# AUTO-SYNC URL KE .env BOT WHATSAPP
# -------------------------------------------------------------
_KEY = "DISCORD_BRIDGE_URL"


def sync_wa_env(url):
    """Tulis DISCORD_BRIDGE_URL ke .env GMAROKEZ (atomic, tidak menimpa file).

    - Menulis ke file sementara lalu os.replace -> tidak pernah menulis
      setengah jalan (penting karena WA bot bisa membaca file ini bersamaan).
    - Hanya baris kunci tsb yang diganti; key lain (termasuk BRIDGE_SECRET_KEY)
      tidak disentuh.
    """
    if not SYNC_WA_ENV:
        return False

    target = os.path.abspath(WA_ENV_PATH)
    folder = os.path.dirname(target)

    # Di cloud (Discloud/Render) folder bot WhatsApp tidak ada di server yang
    # sama, jadi auto-sync tidak mungkin. Cukup log URL supaya owner
    # menyalin manual dari dashboard.
    if not os.path.isdir(folder):
        print(f"  [BRIDGE SYNC] Mode cloud: folder WA tidak ditemukan ({folder}).")
        print(f"       Salin manual DISCORD_BRIDGE_URL={url} ke .env bot WA.")
        return False

    try:
        os.makedirs(folder, exist_ok=True)
        if os.path.exists(target):
            with open(target, "r", encoding="utf-8") as f:
                lines = f.read().splitlines()
        else:
            lines = []

        replaced = False
        new_lines = []
        for line in lines:
            stripped = line.strip()
            if stripped.startswith(_KEY + "=") or stripped.startswith(_KEY + " ="):
                new_lines.append(f"{_KEY}={url}")
                replaced = True
            else:
                new_lines.append(line)
        if not replaced:
            new_lines.append(f"{_KEY}={url}")

        tmp = target + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            f.write("\n".join(new_lines).rstrip() + "\n")
        os.replace(tmp, target)

        print(f"  ✅ [BRIDGE SYNC] {_KEY} di .env WhatsApp berhasil diperbarui!")
        print(f"       {target}")
        return True
    except Exception as exc:  # noqa: BLE001
        print(f"  🟡 [BRIDGE SYNC] Gagal update .env WhatsApp: {exc}")
        return False


# -------------------------------------------------------------
# HEALTH MONITOR + AUTO RECONNECT
# -------------------------------------------------------------
def _probe(url):
    """Cek apakah backend di balik tunnel hidup (menerima /health)."""
    try:
        req = urllib.request.Request(url.rstrip("/") + "/health",
                                     headers={"User-Agent": "zgsx-bridge-monitor"})
        with urllib.request.urlopen(req, timeout=HEALTH_TIMEOUT) as resp:
            return 200 <= resp.status < 400
    except urllib.error.HTTPError as e:
        # 4xx dari tunnel (mis. 502/503 dari proxy) = tunnel hidup tapi
        # backend bermasalah. Perlakukan sebagai GAGAL supaya di-restart.
        return False
    except Exception:
        return False


def _monitor_tunnel_health():
    """Loop latar: cek tunnel tiap HEALTH_INTERVAL detik.

    3x gagal berturut -> tunnel dibuat ulang dengan fallback ke provider lain.
    """
    while True:
        time.sleep(HEALTH_INTERVAL)
        with _STATE_LOCK:
            url = _current["url"]
            proc = _current["proc"]
            provider = _current["provider"]

        if not url:
            continue  # belum ada tunnel, start_tunnel yang mengurus

        ok = _probe(url)

        with _STATE_LOCK:
            if ok:
                _current["fails"] = 0
                continue
            _current["fails"] += 1
            fails = _current["fails"]

        print(f"  ⚠️ [TUNNEL] Health check gagal ({fails}/{HEALTH_FAIL_THRESHOLD}) "
              f"untuk {url}")

        if fails >= HEALTH_FAIL_THRESHOLD:
            print("  🔄 [TUNNEL] Koneksi terputus. Tunnel dibuat ulang...")
            _kill_proc(proc)
            with _STATE_LOCK:
                _current.update({"url": None, "proc": None, "fails": 0})
            restart_tunnel()


def _kill_proc(proc):
    if proc is None:
        return
    try:
        proc.terminate()
        proc.wait(timeout=3)
    except Exception:  # noqa: BLE001
        try:
            proc.kill()
        except Exception:
            pass


def _watchdog(proc, provider):
    """Pastikan provider benar-benar hidup.

    Kalau proses tunnel mati (exit != 0) tanpa sempat memberi URL dalam
    30 detik, provider dianggap tidak cocok untuk lingkungan ini dan
    `restart_tunnel()` dipanggil lagi agar pindah ke provider berikutnya.
    """
    deadline = time.monotonic() + 30
    while time.monotonic() < deadline:
        with _STATE_LOCK:
            if _current["url"]:
                return          # URL sudah didapat, provider sehat
            if _current["proc"] is not proc:
                return          # sudah diganti proses lain
        if proc.poll() is not None:
            code = proc.returncode
            print(f"  🟡 [TUNNEL] Provider '{provider}' proses berhenti "
                  f"(exit {code}). Mencoba provider berikutnya...")
            with _STATE_LOCK:
                _current.update({"url": None, "proc": None, "provider": None})
            restart_tunnel()
            return
        time.sleep(2)
    print(f"  🟡 [TUNNEL] Provider '{provider}' tidak memberi URL dalam 30 detik.")

def restart_tunnel():
    """Buat tunnel baru, coba tiap provider sampai ada yang berhasil."""
    time.sleep(RETRY_DELAY)
    for spawn in _providers():
        try:
            proc, suffix = spawn()
        except FileNotFoundError:
            continue
        except Exception as exc:  # noqa: BLE001
            print(f"  ├─ 🟡 [TUNNEL] {spawn.__name__} gagal: {exc}")
            continue

        # Nama provider diambil dari suffix domain (sumber kebenaran), bukan
        # dari nama fungsi, supaya log/health selalu akurat.
        provider = suffix
        with _STATE_LOCK:
            _current["proc"] = proc
            _current["provider"] = provider
            _current["url"] = None
            _current["fails"] = 0
        # watchdog: kalau proses tunnel mati tanpa pernah menghasilkan URL,

        # Provider berbasis pyngrok (ngrok) sudah tahu URL-nya sejak tunnel
        # dibuat, jadi tidak perlu thread reader/watchdog.
        instant_url = getattr(proc, "public_url", None)
        if instant_url:
            host = instant_url.split("://", 1)[1].split("/", 1)[0]
            if not _host_matches(host, suffix):
                print("  [TUNNEL] URL ngrok tidak cocok domain, diabaikan.")
                continue
            with _STATE_LOCK:
                _current["url"] = instant_url
            _print_public_url(instant_url, provider)
            sync_wa_env(instant_url)
            return True

        # Provider subprocess: baca stdout untuk menangkap URL.
        threading.Thread(
            target=_reader, args=(proc.stdout, suffix, provider), daemon=True
        ).start()
        # watchdog: kalau proses tunnel mati tanpa pernah menghasilkan URL,
        # langsung coba provider berikutnya (mis. ssh lama tidak didukung server).
        threading.Thread(
            target=_watchdog, args=(proc, suffix), daemon=True
        ).start()
        return True

    print("  ├─ 🟡 [TUNNEL] tidak ada provider yang tersedia.")
    return False


def start_tunnel():
    """Buka URL HTTPS publik sesuai BRIDGE_TUNNEL."""
    if TUNNEL_MODE in ("none", "off", "false", ""):
        print("  ├─ 🚇 [TUNNEL] dinonaktifkan (BRIDGE_TUNNEL=none).")
        return None
    return restart_tunnel()


def run():
    register_bridge_routes()
    threading.Thread(target=start_tunnel, daemon=True).start()
    threading.Thread(target=_monitor_tunnel_health, daemon=True).start()
    if not SYNC_WA_ENV:
        print("  ├─ 🔕 [BRIDGE SYNC] auto-update .env WhatsApp MATI.")
        print("       Set BRIDGE_SYNC_WA_ENV=true di .env untuk mengaktifkan.")
    else:
        print(f"  ├─ 🔄 [BRIDGE SYNC] auto-update .env WhatsApp AKTIF -> {WA_ENV_PATH}")
    app.run(host="0.0.0.0", port=PORT, threaded=True, use_reloader=False)


def keep_alive():
    time.sleep(1.0)
    threading.Thread(target=run, daemon=True).start()
