#!/usr/bin/env bash

set -euo pipefail

script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=./common.sh
source "$script_dir/common.sh"

# Secret scanning is a whole-repository concern: any single changed file
# triggers the linter, and run.sh scans the entire worktree (file mode).
# Binary extensions are excluded from triggering only; the scan itself
# skips non-text content on its own.
cat <<'EOF'
^(?!.*(?:^|/)\.git(?:/|$))(?!.*\.(?:7z|avif|bin|bz2|docx?|eot|exe|gif|gz|ico|jar|jpe?g|mp4|otf|p[bgnp]m|pdf|png|snap|svg|tar|tgz|tiff?|ttf|war|webp|wmv|woff2?|xlsx?|zip)$).+
EOF
