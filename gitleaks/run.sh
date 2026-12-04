#!/usr/bin/env bash

set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=./common.sh
source "$script_dir/common.sh"

: "${RUNNER_TEMP:?RUNNER_TEMP is required}"
output_file="$RUNNER_TEMP/linter-output.txt"
temp_repo="$RUNNER_TEMP/gitleaks-repo"
files=("$@")

rm -rf "$temp_repo"
mkdir -p "$temp_repo"

# Scan exactly the selected files: the framework applies the repository's
# `.github/linter-service.yaml` excludes (global and gitleaks-specific)
# before invoking this script, so intentional fixtures stay out without any
# scanner-side ignore list. Files are copied to a scratch tree preserving
# relative paths so repo-local `.gitleaks.toml` path allowlists keep working.
existing_files=()
for target in "${files[@]}"; do
  if [ -f "$target" ]; then
    existing_files+=("$target")
  fi
done
linter_lib::copy_paths_to_root "$temp_repo" "${existing_files[@]}"
linter_lib::copy_first_existing_path "$temp_repo" \
  .gitleaks.toml \
  gitleaks.toml || true

run_gitleaks_scan() {
  # NOTE: the caller (run_and_emit_json) invokes this function with `set +e`,
  # and this function must never re-enable `set -e`: a nonzero `return`
  # while -e is armed would kill the whole shell instead of just failing.
  if [ "${#existing_files[@]}" -eq 0 ]; then
    return 0
  fi
  cd "$temp_repo" || exit 1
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
  scanner_output="$(
    gitleaks detect --no-git --source . \
      "${config_args[@]}" \
      --report-format json --report-path "$report" 2>&1
  )" || exit_code=$?
  local diagnostics
  local render_exit=0
  if [ -f "$report" ] && [ -s "$report" ]; then
    # Render `path:line: [rule] description` lines via node (never stubbed
    # in unit tests) so the shared SARIF renderer attaches file/line
    # locations to each diagnostic.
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
