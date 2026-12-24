#!/usr/bin/env bash
# Hook PreToolUse (Bash): bashguard.py chặn push, commit --no-verify, đổi hooksPath, pkill; reviewer chỉ chạy lệnh đọc.
cd "${CLAUDE_PROJECT_DIR:-$(pwd)}" || exit 0
exec python3 scripts/agent/bashguard.py
