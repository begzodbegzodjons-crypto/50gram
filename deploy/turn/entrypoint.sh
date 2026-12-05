#!/bin/bash
set -euo pipefail
envsubst < /etc/turnserver.conf.template > /etc/turnserver.conf
if [ ! -f /etc/turn/cert.pem ]; then
  mkdir -p /etc/turn
  openssl req -x509 -newkey rsa:2048 -keyout /etc/turn/key.pem -out /etc/turn/cert.pem \
    -days 365 -nodes -subj "/CN=${TURN_REALM}" 2>/dev/null || true
fi
exec turnserver -c /etc/turnserver.conf
