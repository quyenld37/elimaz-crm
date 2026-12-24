#!/usr/bin/env python3
"""Ca kiểm bashguard.py. Chạy: python3 scripts/agent/bashguard_test.py. Thoát 0 khi mọi ca đúng."""
import json, os, subprocess, sys

GUARD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "bashguard.py")
BLOCK = [
    "git push", "git push origin main", "git -C x push", "cd a && git push", "FOO=1 git push", "bash -c 'git push'",
    "git commit --no-verify -m x", "git commit -n -m x", "git add a && git commit --no-verify -m x",
    "git config core.hooksPath /tmp/h", "git -c core.hooksPath=/tmp/h commit -m x",
    "pkill -f ci-task.sh", "killall node",
    # Dấu nháy lệch: lệnh sau dấu nối vẫn phải bị xét.
    "echo 'a; git push", "echo it's; git push origin main", "echo \"x\ngit commit --no-verify -m y",
    # Lệnh lồng trong bash -c: tách như lệnh ngoài, bỏ từ khóa shell.
    "bash -c 'if true; then git push; fi'", "sh -c \"echo 'a b'; git push\"", "bash -c '{ git push; }'",
    "bash -c \"bash -c 'git push'\"", "bash -c 'true && pkill -f x'", "if true; then git push; fi",
    # Xuống dòng là dấu nối lệnh; dấu # không nuốt phần sau.
    "echo ok\ngit push", "echo a#b; git push", "echo a #b\ngit push", "bash -c 'echo ok\ngit push'",
]
ALLOW = [
    "git status", "git add a b", "git add a && git commit -m x", "git commit -m 'nhắc tới push và --no-verify'",
    "git log --grep push", "echo 'git push sau' > /tmp/x", "kill 123", "kill $(lsof -tiTCP:5163 -sTCP:LISTEN)",
    "cat .claude/settings.json", "ls scripts/agent; git worktree list", "git rev-parse --git-dir",
    "python3 - <<'E'\nprint('it's ok')\nE", "go test ./... > /tmp/a.log 2>&1", "bash -c 'go build ./...'",
    "bash -c 'echo \"git push\"'", "for f in a b; do git add $f; done",
]
REVIEWER_ALLOW = [
    "ocr delegate preview --format json", "git --no-pager diff --cached -- a.go", "git diff main...HEAD --name-only",
    'git --no-pager diff main...HEAD --no-ext-diff --no-textconv --no-color -- "a b.go"', "git status --short 2>/dev/null",
    "grep -rn 'x#y' internal | head -5", "find internal -name '*.go'",
]
REVIEWER_BLOCK = [
    "ocr review", "git --no-pager commit -m x", "rm -rf internal", "cat 'a; rm -rf internal", "git status\nrm -rf internal",
    "find . -name x -exec rm {} +", "find . -delete", "rg --pre ./x a", "git diff --output=/tmp/x", "cat a > b",
    "cat $(rm -rf internal)", "go vet -vettool=./x ./...", "git diff --ext-diff",
]

def code(cmd, agent=""):
    d = {"tool_input": {"command": cmd}, "agent_type": agent}
    return subprocess.run([sys.executable, GUARD], input=json.dumps(d), capture_output=True, text=True).returncode

bad = [(c, 2) for c in BLOCK if code(c) != 2] + [(c, 0) for c in ALLOW if code(c) != 0]
bad += [(c, 0) for c in REVIEWER_ALLOW if code(c, "reviewer") != 0] + [(c, 2) for c in REVIEWER_BLOCK if code(c, "reviewer") != 2]
for c, want in bad:
    print(f"SAI: mong thoát {want}: {c!r}")
print("bashguard: mọi ca đúng" if not bad else f"bashguard: {len(bad)} ca sai")
sys.exit(1 if bad else 0)
