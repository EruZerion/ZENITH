# ==========================================
# GMAROKEZ Bot - Package Deployment
# ============================================================
# Usage (Pterodactyl / Botcheck / Discloud):
#   1) Copy contents below and save as 'Procfile'
#   2) Or create 'start.sh' with execute permission:
#        #!/usr/bin/env bash
#        npm ci --include=prod
#        npm run start
#   3) Set as Startup Command
# ============================================================

# --- Production start (sync lock file, no dev dep) ---
npm ci --include=prod

# --- Alternative (if lock sync fails): ---
# npm install --include=prod
