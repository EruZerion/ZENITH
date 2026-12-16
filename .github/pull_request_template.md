<!-- Terima kasih sudah berkontribusi! -->

## Ringkasan

<!-- Apa yang diubah dan mengapa, 1-2 kalimat. -->

## Bot yang terdampak

- [ ] `discord-bot/` (Python)
- [ ] `whatsapp-bot/` (Node.js)
- [ ] Dokumentasi / CI saja

## Jenis perubahan

- [ ] `feat` — fitur baru
- [ ] `fix` — perbaikan bug
- [ ] `docs` / `test` / `refactor` / `chore`

## Terkait issue

<!-- Closes #12 -->

## Cara menguji

<!-- Perintah / langkah verifikasi. -->

```bash
# Discord
cd discord-bot && python -m compileall -q . -x "(\.venv|__pycache__)"
# WhatsApp
cd whatsapp-bot && npm test
```

## Checklist

- [ ] Sudah dites di lingkungan lokal
- [ ] Tidak ada `.env`, sesi `auth/`, database, atau API key yang ikut ter-commit
- [ ] Dokumentasi/`.env.example` diperbarui bila perlu
- [ ] Skrip uji yang relevan lulus
