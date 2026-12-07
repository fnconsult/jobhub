#!/usr/bin/env bash
#
# Human step for #1305 (Fantastic.jobs, locations_normalized).
#
# What it checks on the Fantastic.jobs Beta, with a real key: that the `location`
# values the worker sends (apps/worker/src/job-discovery/fantastic-jobs/location.ts)
# return offers from those places, and that a real `active-ats` answer carries
# `locations_normalized`. See docs/research/issue-1305.md, « À vérifier sur la Beta ».
#
# Cost: 5 calls with limit=1, each 1 Jobs credit and 1 API Request credit.
# The key is read from FANTASTIC_JOBS_BETA_KEY, or typed at the prompt (not echoed).
# It is never written to a file, never committed, and never sent anywhere but the API.
#
# Usage: scripts/setup/issue-1305.sh
#
# Hand-written (the /wizard skill is not available in this session); it follows the
# shape of the other scripts/setup/issue-*.sh wizards.

set -euo pipefail

API="https://data.fantastic.jobs/v1/active-ats"
TITLE="${TITLE:-Comptable}"

step() { printf '\n== %s\n' "$1"; }

step "Clé de la Beta Fantastic.jobs"
if [[ -z "${FANTASTIC_JOBS_BETA_KEY:-}" ]]; then
  read -rsp "Collez la clé de la Beta (saisie masquée) : " FANTASTIC_JOBS_BETA_KEY
  echo
fi
if [[ -z "$FANTASTIC_JOBS_BETA_KEY" ]]; then
  echo "Aucune clé : arrêt." >&2
  exit 1
fi

step "Appels limit=1 (5 crédits Jobs, 5 API Request)"
for location in \
  "Lyon, Auvergne-Rhône-Alpes, France" \
  "Paris, Île-de-France, France" \
  "Rhône, Auvergne-Rhône-Alpes, France" \
  "Brittany, France" \
  "Bretagne, France"; do
  printf '\n-- location = %s\n' "$location"
  body=$(curl --silent --show-error --fail-with-body --get "$API" \
    --header "Authorization: Bearer ${FANTASTIC_JOBS_BETA_KEY}" \
    --data-urlencode "title=${TITLE}" \
    --data-urlencode "location=${location}" \
    --data-urlencode "limit=1" || true)
  # Print the answer's shape and places only, never the whole payload.
  printf '%s\n' "$body" | head -c 600 | sed -E 's/"(url|ai_[a-z_]*)":"[^"]*"/"\1":"…"/g'
  echo
done

step "Forme réelle de locations_normalized (à reporter dans docs/research/issue-1305.md)"
curl --silent --show-error --get "$API" \
  --header "Authorization: Bearer ${FANTASTIC_JOBS_BETA_KEY}" \
  --data-urlencode "title=${TITLE}" \
  --data-urlencode "location=Lyon, Auvergne-Rhône-Alpes, France" \
  --data-urlencode "limit=1" \
  | grep -o '"locations_normalized[_a-z]*":[^]]*]\?' | head -c 800 || true
echo

unset FANTASTIC_JOBS_BETA_KEY
echo
echo "Terminé. Reporter dans docs/research/issue-1305.md : pour chaque lieu, le nombre d'offres"
echo "et si elles sont bien de ce lieu ; la forme exacte de locations_normalized_structured."
