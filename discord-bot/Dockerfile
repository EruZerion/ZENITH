FROM python:3.11-slim

# Pterodactyl / Botkeep / container umum
WORKDIR /home/container

# Copy entrypoint first
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

# Layer dependency di-cache supaya build ulang cepat.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

ENV PORT=8080
ENV PYTHONUNBUFFERED=1
ENV BRIDGE_TUNNEL=none

EXPOSE 8080

ENTRYPOINT ["/entrypoint.sh"]