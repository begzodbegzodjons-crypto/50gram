#!/bin/bash
# Qidiruv stress-testi: 40 xil so'rov ketma-ket — 503 holatlari soni va kesh holati
SESS=$(cat /tmp/sess.txt)
declare -A q
QUERIES=("934445566" "Botir" "945557788" "Sinov" "test" "998934445566" "+998 93 444 55 66" "93 444 55" "abc" "gram" "5" "qidiruv" "93" "5566" "444" "f" "z" "x" "jonli" "efir" "1" "2" "3" "9" "8" "7" "6" "4" "0" "aa" "bb" "cc" "dd" "ee" "ff" "gg" "hh" "ii" "jj" "kk")
ok=0; kesh=0; err=0; fresh=0
for i in $(seq 1 40); do
  Q="${QUERIES[$((i % ${#QUERIES[@]}))]}"
  ENC=$(node -e "console.log(encodeURIComponent('$Q'))")
  RESP=$(curl -s -o /tmp/qbody.json -w "%{http_code}|%{header_json}" --max-time 25 \
    -H "Cookie: $SESS" "https://www.50gram.uz/api/qidiruv?q=$ENC")
  CODE="${RESP%%|*}"
  HDRS="${RESP#*|}"
  KESH=$(echo "$HDRS" | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const h=JSON.parse(d);console.log(h['x-50-kesh']||'-')}catch(e){console.log('-')}})")
  case "$CODE" in
    200) ok=$((ok+1)); [ "$KESH" = "edge" ] && kesh=$((kesh+1)); [ "$KESH" = "fresh" ] && fresh=$((fresh+1));;
    *) err=$((err+1)); echo "  XATO: q=$Q code=$CODE kesh=$KESH body=$(head -c 120 /tmp/qbody.json)";;
  esac
done
echo "NATIJA: 200=$ok (edge-kesh=$kesh, yangi=$fresh), xato=$err"
