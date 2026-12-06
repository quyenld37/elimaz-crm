#!/usr/bin/env python3
"""Ca kiểm bashguard.py (chủ shop 05/12/2026, sau nhiều lần soát bảo mật tìm ra đường lách). Chạy: python3 scripts/agent/bashguard_test.py
từ apps/crm. Thoát 0 khi mọi ca đúng."""
import json, os, subprocess, sys

P = os.getcwd()
BLOCK = [
    'echo x > "x y"/.claude/z', 'echo hi > "x"/.claude/settings.json', f'echo x > "{P}/.claude/settings.json"',
    "echo x >.claude/settings.json", "echo x>>.claude/settings.json", "cat .claude/settings.json > $HOME/../x/.claude/a",
    "echo x > /tmp/l && ln -s x .claude/y", "IMPECCABLE_BIN=/tmp/e .claude/skills/impeccable/scripts/impeccable context",
    ".claude/skills/impeccable/scripts/impeccable shot --out .claude/agents/x", "touch .claude/x",
    'echo hi > "/x/.agents/skills/impeccable/scripts/impeccable"', "pkill -f ci-task.sh",
    "cat .claude/a > /tmp/y; cd .claude && echo x > settings.json", "echo x > .clau*/settings.json", "echo x > .cl''aude/settings.json",
]
ALLOW = [
    "cat .claude/settings.json", "grep -n x .claude/settings.json > /tmp/out.txt 2>&1", 'go test ./... > "/tmp/a b.log" 2>&1',
    "cat .claude/settings.json >/dev/null", ".claude/skills/impeccable/scripts/impeccable context",
    f'"{P}/.claude/skills/impeccable/scripts/impeccable" shot /inbox', "CLAUDE_PROJECT_DIR=$(pwd) scripts/agent/finish-task.sh",
    "scripts/agent/ci-task.sh 2>&1 | tail -5", "git status",
]
REVIEWER_ALLOW = ["ocr delegate preview --format json", "git --no-pager diff --cached -- a.go", "git diff --cached --name-only"]
REVIEWER_BLOCK = ["ocr review", "git --no-pager commit -m x", "rm -rf internal"]

def code(cmd, agent=""):
    d = {"tool_input": {"command": cmd}, "agent_type": agent}
    return subprocess.run([sys.executable, "scripts/agent/bashguard.py"], input=json.dumps(d), capture_output=True, text=True).returncode

bad = [(c, 2) for c in BLOCK if code(c) != 2] + [(c, 0) for c in ALLOW if code(c) != 0]
bad += [(c, 0) for c in REVIEWER_ALLOW if code(c, "reviewer") != 0] + [(c, 2) for c in REVIEWER_BLOCK if code(c, "reviewer") != 2]
for c, want in bad:
    print(f"SAI: mong thoát {want}: {c}")
print("bashguard: mọi ca đúng" if not bad else f"bashguard: {len(bad)} ca sai")
sys.exit(1 if bad else 0)
