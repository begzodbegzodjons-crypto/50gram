#!/bin/bash
# Production maxfiylik skaneri: barcha client chunk'larni yuklab,
# infratuzilma nomlari borligini tekshiradi.
BASE="https://www.50gram.uz"
OUT=/tmp/secrecy
rm -rf $OUT && mkdir -p $OUT
# 1) asosiy sahifalar HTML
for p in "/" "/kirish" "/suhbatlar" "/qongiroqlar" "/jonli" "/kontaktlar"; do
  curl -s --max-time 20 "$BASE$p" -o "$OUT/page$(echo $p | tr '/' '_').html"
done
# 2) HTML'dagi barcha chunk URL'larini yig'ish
grep -ohE '/_next/static/[^"]*\.js' $OUT/*.html | sort -u > $OUT/chunks.txt
# 3) admin panel ham
curl -s --max-time 20 "https://admin.50gram.uz/login" -o "$OUT/admin.html"
grep -ohE '/_next/static/[^"]*\.js' "$OUT/admin.html" | sed 's|^|https://admin.50gram.uz|' >> $OUT/chunks.txt 2>/dev/null
sort -u $OUT/chunks.txt -o $OUT/chunks.txt
N=$(wc -l < $OUT/chunks.txt)
echo "topilgan chunklar: $N"
i=0
while read -r url; do
  i=$((i+1))
  case "$url" in
    /*) FULL="$BASE$url" ;;
    *) FULL="$url" ;;
  esac
  curl -s --max-time 25 "$FULL" -o "$OUT/chunk$i.js"
done < $OUT/chunks.txt
echo "--- SANSOR NATIJASI:"
grep -oiE "cloudflare|tidb|github|wrangler|opennext|open-next|workers\.dev|drizzle|prisma" $OUT/*.js $OUT/*.html 2>/dev/null | sort | uniq -c | head -20
echo "--- TUGADI (bo'sh = toza)"
