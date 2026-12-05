# ============================================================
#  QUTI 3/3 — MediaGrid TURN/STUN relay (coturn)
#  Ephemeral mandatlar HMAC-SHA1 (use-auth-secret) bilan.
# ============================================================
FROM alpine:3.20
RUN apk add --no-cache coturn curl bash
COPY turnserver.conf.template /etc/turnserver.conf.template
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 3478/udp 3478/tcp 5349/tcp 5349/udp 49160-49200/udp
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD turnutils_uclient -T localhost 2>/dev/null || exit 1
ENTRYPOINT ["/entrypoint.sh"]
