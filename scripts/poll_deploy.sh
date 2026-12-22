#!/bin/bash
# Poll GitHub Actions runs for a given commit sha until completion (public API, no token needed).
# Usage: bash poll_deploy.sh <sha> <max_seconds>
set -u
REPO="begzodbegzodjons-crypto/50gram"
SHA="${1:?sha required}"
MAX="${2:-1500}"
START=$(date +%s)

while true; do
  NOW=$(date +%s); ELAPSED=$((NOW-START))
  if [ "$ELAPSED" -gt "$MAX" ]; then echo "TIMEOUT after ${ELAPSED}s"; break; fi
  RESP=$(curl -s --max-time 30 "https://api.github.com/repos/$REPO/actions/runs?head_sha=$SHA&per_page=10")
  RUNS=$(echo "$RESP" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);for(const r of j.workflow_runs||[])console.log(r.name+'|'+r.status+'|'+r.conclusion)}catch(e){}})")
  if [ -z "$RUNS" ]; then echo "[${ELAPSED}s] run topilmadi (queued) — kutish"; sleep 20; continue; fi
  echo "[${ELAPSED}s] $RUNS"
  ALL_DONE=1; ANY_FAIL=0
  while IFS='|' read -r name status conclusion; do
    [ "$status" != "completed" ] && ALL_DONE=0
    [ "$conclusion" = "failure" ] || [ "$conclusion" = "cancelled" ] && ANY_FAIL=1
  done <<< "$RUNS"
  if [ "$ALL_DONE" = "1" ]; then
    if [ "$ANY_FAIL" = "1" ]; then echo "RESULT: FAILURE"; exit 1; else echo "RESULT: SUCCESS"; exit 0; fi
  fi
  sleep 25
done
