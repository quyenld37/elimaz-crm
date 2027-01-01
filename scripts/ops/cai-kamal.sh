#!/usr/bin/env bash
# Cài Kamal đã ghim ở docker/kamal/Gemfile.lock (bundler kiểm mã băm từng gói). Cần Ruby từ 3.2 và trình biên dịch C.
#   scripts/ops/cai-kamal.sh <thư mục>     rồi thêm <thư mục>/bin vào PATH
set -euo pipefail
goc=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$1/bin"
dich=$(cd "$1" && pwd)
export BUNDLE_GEMFILE="$goc/docker/kamal/Gemfile" BUNDLE_PATH="$dich/gems" BUNDLE_FROZEN=true BUNDLE_APP_CONFIG="$dich/bundle"
bundle install --quiet --jobs 4
cat >"$dich/bin/kamal" <<KAMAL
#!/bin/sh
export BUNDLE_GEMFILE="$BUNDLE_GEMFILE" BUNDLE_PATH="$BUNDLE_PATH" BUNDLE_FROZEN=true BUNDLE_APP_CONFIG="$BUNDLE_APP_CONFIG"
exec bundle exec kamal "\$@"
KAMAL
chmod +x "$dich/bin/kamal"
"$dich/bin/kamal" version
