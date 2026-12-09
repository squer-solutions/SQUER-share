#!/usr/bin/env bash
# Checks the security boundary of the Function App after every deployment (read-only):
# every API route must answer 401 without the Static Web App, the content route must answer 404
# for an unknown ticket (reachable, but nothing delivered), the MCP route 401 without a token, the upload route 403 for an unknown upload. Usage: check-direct-access.sh <host>
set -euo pipefail
host="${1:?host name of the Function App}"

status() { curl -s -o /dev/null -w '%{http_code}' -X "$1" "https://$host$2"; }

fail=0
for route in "GET /api/manage/artifacts" "GET /api/me/artifacts" "POST /api/roles"; do
  read -r method path <<<"$route"
  code="$(status "$method" "$path")"
  if [[ "$code" != "401" ]]; then echo "::error::$method $path answered $code, expected 401"; fail=1; fi
done
code="$(status GET "/api/content/$(printf 'x%.0s' {1..43})")"
if [[ "$code" != "404" ]]; then echo "::error::content route answered $code, expected 404"; fail=1; fi
# MCP endpoint: 401 without an Entra token (404 while switched off), never 200.
code="$(status POST "/api/mcp")"
if [[ "$code" != "401" && "$code" != "404" ]]; then echo "::error::MCP route answered $code, expected 401 or 404"; fail=1; fi
# Upload link of the connector (S-84): an unknown upload without token is refused (403; 404 while switched off).
code="$(status PUT "/api/mcp/uploads/00000000-0000-4000-8000-000000000000")"
if [[ "$code" != "403" && "$code" != "404" ]]; then echo "::error::upload route answered $code, expected 403 or 404"; fail=1; fi
exit "$fail"
