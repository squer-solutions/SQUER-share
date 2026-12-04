#!/usr/bin/env bash
# Infrastructure of SQUER Share. Only "whatif" is free; "apply" changes Azure and needs the owner's
# yes for this exact what-if output (AGENTS.md). Never run from CI.
#
#   infra/deploy.sh whatif          show what main.bicep would change
#   infra/deploy.sh apply           apply main.bicep (asks for confirmation)
#   infra/deploy.sh whatif-cd       show what cd-identity.bicep would change
#   infra/deploy.sh apply-cd        apply cd-identity.bicep (rights change, asks for confirmation)
#   infra/deploy.sh whatif-extid    show what external-id.bicep would change
#   infra/deploy.sh apply-extid     apply external-id.bicep (creates a tenant, asks for confirmation)
set -euo pipefail

SUBSCRIPTION="70f47921-e885-489b-9253-a95ea072228d"
RESOURCE_GROUP="${SHARE_RESOURCE_GROUP:-SQUER_SHARE}"
HERE="$(cd "$(dirname "$0")" && pwd)"

current="$(az account show --query id -o tsv)"
if [[ "$current" != "$SUBSCRIPTION" ]]; then
  echo "Wrong subscription: $current (expected $SUBSCRIPTION). az account set --subscription $SUBSCRIPTION" >&2
  exit 1
fi

if ! az group show --name "$RESOURCE_GROUP" >/dev/null 2>&1; then
  echo "Resource group $RESOURCE_GROUP does not exist. Creating it is a separate step that needs the owner's yes:" >&2
  echo "  az group create --name $RESOURCE_GROUP --location westeurope --tags product=squer-share" >&2
  exit 1
fi

confirm() {
  read -r -p "Apply exactly the what-if above to $RESOURCE_GROUP? Type 'ja': " answer
  [[ "$answer" == "ja" ]] || { echo "Aborted."; exit 1; }
}

cd_params() {
  local fn swa
  fn="$(az functionapp list -g "$RESOURCE_GROUP" --query "[?starts_with(name,'func-share')].name | [0]" -o tsv)"
  swa="$(az staticwebapp list -g "$RESOURCE_GROUP" --query "[?name=='swa-share'].name | [0]" -o tsv)"
  [[ -n "$fn" && -n "$swa" ]] || { echo "Function App or Static Web App missing; apply main.bicep first." >&2; exit 1; }
  echo "functionAppName=$fn staticWebAppName=$swa"
}

case "${1:-}" in
  whatif)
    az deployment group what-if -g "$RESOURCE_GROUP" -f "$HERE/main.bicep" -p "$HERE/main.bicepparam" ;;
  apply)
    az deployment group what-if -g "$RESOURCE_GROUP" -f "$HERE/main.bicep" -p "$HERE/main.bicepparam"
    confirm
    az deployment group create -g "$RESOURCE_GROUP" -f "$HERE/main.bicep" -p "$HERE/main.bicepparam" \
      --query properties.outputs ;;
  whatif-cd)
    # shellcheck disable=SC2046
    az deployment group what-if -g "$RESOURCE_GROUP" -f "$HERE/cd-identity.bicep" -p $(cd_params) ;;
  apply-cd)
    # shellcheck disable=SC2046
    az deployment group what-if -g "$RESOURCE_GROUP" -f "$HERE/cd-identity.bicep" -p $(cd_params)
    confirm
    # shellcheck disable=SC2046
    az deployment group create -g "$RESOURCE_GROUP" -f "$HERE/cd-identity.bicep" -p $(cd_params) \
      --query properties.outputs ;;
  whatif-extid)
    az deployment group what-if -g "$RESOURCE_GROUP" -f "$HERE/external-id.bicep" ;;
  apply-extid)
    az deployment group what-if -g "$RESOURCE_GROUP" -f "$HERE/external-id.bicep"
    confirm
    az deployment group create -g "$RESOURCE_GROUP" -f "$HERE/external-id.bicep" \
      --query properties.outputs ;;
  *)
    sed -n '2,11p' "$0"; exit 2 ;;
esac
