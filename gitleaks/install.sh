#!/usr/bin/env bash

set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=./common.sh
source "$script_dir/common.sh"

: "${RUNNER_TEMP:?RUNNER_TEMP is required}"

# renovate: datasource=github-releases depName=gitleaks/gitleaks
gitleaks_version="v8.30.1"
bare_version="${gitleaks_version#v}"
asset="gitleaks_${bare_version}_linux_x64.tar.gz"
checksums="gitleaks_${bare_version}_checksums.txt"
base_url="https://github.com/gitleaks/gitleaks/releases/download/${gitleaks_version}"
archive_path="$RUNNER_TEMP/$asset"
checksums_path="$RUNNER_TEMP/$checksums"
extract_dir="$RUNNER_TEMP/gitleaks-extract"
bin_dir="$RUNNER_TEMP/gitleaks/bin"

# Always install the pinned release (no early exit): a secret scanner must
# never silently run a stale version from a warm runner.
rm -rf "$extract_dir" "$bin_dir"
mkdir -p "$extract_dir" "$bin_dir"

curl -fsSL "$base_url/$asset" -o "$archive_path"
curl -fsSL "$base_url/$checksums" -o "$checksums_path"
# The checksums file covers every platform archive; verify exactly our asset.
(cd "$RUNNER_TEMP" && grep " ${asset}$" "$checksums" | sha256sum -c -)
tar -xzf "$archive_path" -C "$extract_dir"
cp "$extract_dir/gitleaks" "$bin_dir/gitleaks"
chmod +x "$bin_dir/gitleaks"
linter_lib::add_path "$bin_dir"
