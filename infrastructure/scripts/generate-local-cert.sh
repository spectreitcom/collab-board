#!/usr/bin/env sh
# Generates a self-signed certificate for running the production stack locally (https://localhost).
# Never use it on a real server — mount certificates from your CA / ACME client instead.
set -eu

CERT_DIR="$(cd "$(dirname "$0")/../nginx" && pwd)/certs"
mkdir -p "$CERT_DIR"

openssl req -x509 -nodes -newkey rsa:2048 -days 30 \
  -keyout "$CERT_DIR/privkey.pem" \
  -out "$CERT_DIR/fullchain.pem" \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"

echo "Self-signed certificate written to $CERT_DIR"
