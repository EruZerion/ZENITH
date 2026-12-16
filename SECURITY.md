# Kebijakan Keamanan

## Melaporkan Celah

**Jangan** buka issue publik untuk masalah keamanan. Laporkan secara privat ke pengelola repo (kontak di profil GitHub) dengan:
- deskripsi dan dampak,
- langkah reproduksi / PoC,
- versi bot dan lingkungan (Node/Python, OS).

## Area Sensitif

- `whatsapp-bot/auth/` — kredensial sesi WhatsApp (setara login penuh akun!)
- `.env` kedua bot — token Discord, API key AI, `BRIDGE_SECRET_KEY`
- `bridge_api.py` / endpoint REST bridge — validasi header `x-bridge-token`
- Perintah admin/owner dan RBAC pada kedua bot
- Penerimaan input dari chat (perintah, media, webhook Saweria)

## Praktik Aman

- Rotasi token/secret bila pernah tidak sengaja ikut ter-commit.
- Jangan bagikan folder `auth/` atau file `.env`.
- Batasi `OWNER_NUMBER` dan pemegang hak admin.
- Jalankan di mesin/host terpercaya; bot memakai akun WhatsApp pribadi.
