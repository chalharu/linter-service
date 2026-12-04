#!/usr/bin/env bash

set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=./common.sh
source "$script_dir/common.sh"

: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
output_file="$RUNNER_TEMP/linter-output.txt"

run_gitleaks_scan() {
  # Whole-worktree file scan (--no-git): secrets are a repository-wide
  # property, and the checked-out ref may be shallow. The repository's own
  # `.gitleaks.toml` (or `gitleaks.toml`) is honored when present, including
  # its custom rules and allowlists; `.gitleaksignore` is respected by the
  # scanner itself. Selected files only decide THAT the linter runs.
  local report="$RUNNER_TEMP/gitleaks-report.json"
  local config_args=()
  local candidate
  for candidate in .gitleaks.toml gitleaks.toml; do
    if [ -f "$candidate" ]; then
      config_args=(--config "$candidate")
      break
    fi
  done

  local scanner_output
  local exit_code=0
  rm -f "$report"
  # NOTE: the caller (run_and_emit_json) invokes this function with `set +e`,
  # and this function must never re-enable `set -e`: a nonzero `return`
  # while -e is armed would kill the whole shell instead of just failing.
  scanner_output="$(
    gitleaks detect --no-git --source . \
      "${config_args[@]}" \
      --report-format json --report-path "$report" 2>&1
  )" || exit_code=$?

  local diagnostics
  local render_exit=0
  if [ -f "$report" ] && [ -s "$report" ]; then
    # Leaks found (or clean with an empty report): render `path:line:`
    # diagnostics via node so the shared SARIF renderer attaches file/line
    # locations. node (unlike python3) is never stubbed in unit tests.
    diagnostics="$(node "$script_dir/gitleaks-result.js" "$report")" || render_exit=$?
    if [ "$render_exit" -ne 0 ]; then
      printf '%s\n' "$diagnostics"
      return 1
    fi
  fi

  if [ "$exit_code" -ne 0 ]; then
    # Hard scanner error (no usable report): surface the tool output.
    printf '%s\n' "$scanner_output"
    return "$exit_code"
  fi
  return 0
}

linter_lib::run_and_emit_json "$output_file" run_gitleaks_scan
