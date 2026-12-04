#!/usr/bin/env bash

set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=./common.sh
source "$script_dir/common.sh"

# bash is part of the base runner image; there is nothing to download.
# Fail loudly if it ever goes missing so the linter is never silently skipped.
if ! command -v bash >/dev/null 2>&1; then
  echo "bash is required for the bash-syntax linter" >&2
  exit 1
fi
