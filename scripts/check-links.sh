#!/usr/bin/env bash
# Every SSOJet documentation link must return HTTP 200.
cd "$(dirname "$0")/.." || exit 1
fail=0
links=$(grep -rhoE 'https://(ssojet\.com|api-docs\.ssojet\.com)[A-Za-z0-9._~/#?=&%-]*' .cursor-plugin skills rules commands README.md | sed 's/[.]*$//' | sort -u)
[ -n "$links" ] || { echo "FAIL: no links found"; exit 1; }
for url in $links; do
  code=$(curl -sL -o /dev/null -m 20 -w '%{http_code}' "$url")
  if [ "$code" = 200 ]; then echo "ok:   $url"; else echo "FAIL: $code $url"; fail=1; fi
done
exit $fail
