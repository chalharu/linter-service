#!/usr/bin/env bash

set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=./common.sh
source "$script_dir/common.sh"

: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
output_file="$RUNNER_TEMP/linter-output.txt"

run_bash_syntax() {
  local failed=0
  local target
  local errors
  for target in "$@"; do
    if [ ! -f "$target" ]; then
      continue
    fi
    if errors="$(bash -n "$target" 2>&1)"; then
      continue
    fi
    # Normalize `path: line N: message` to `path:N: message` so the shared
    # SARIF renderer attaches file/line locations to each diagnostic.
    printf '%s\n' "$errors" | sed -E 's/^([^:]+): line ([0-9]+): (.*)$/\1:\2: \3/'
    failed=1
  done
  return "$failed"
}

linter_lib::run_and_emit_json "$output_file" run_bash_syntax "$@"
