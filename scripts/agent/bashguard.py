#!/usr/bin/env python3
"""Hook PreToolUse/Bash: chặn vài lệnh agent không được tự chạy. Thoát 2 + thông báo ở stderr = chặn.
Chặn: git push, git commit --no-verify, đổi core.hooksPath, pkill/killall; agent reviewer chỉ chạy lệnh đọc.
Lưới chống lỡ tay, không phải hàng rào chống người cố lách."""
import json, re, shlex, sys

data = json.load(sys.stdin)
cmd = (data.get("tool_input") or {}).get("command") or ""
agent = data.get("agent_type") or ""

def block(msg):
    sys.stderr.write("Chặn: " + msg + "\n")
    sys.exit(2)

try:
    lex = shlex.shlex(cmd, posix=True, punctuation_chars=";&|()\n")
    lex.whitespace_split = True
    tokens = list(lex)
except ValueError:
    tokens = cmd.split()  # dấu nháy lệch (heredoc có dấu '): tách thô, không chặn
parts, cur = [], []
for t in tokens:
    if t and set(t) <= set(";&|()\n"):
        if cur: parts.append(cur); cur = []
    else:
        cur.append(t)
if cur: parts.append(cur)

GIT_OPTS_WITH_ARG = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"}

def check(argv):
    while argv and (re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", argv[0]) or argv[0] in ("env", "command", "builtin", "exec", "nohup", "time")):
        argv = argv[1:]
    if not argv: return
    prog = argv[0].rsplit("/", 1)[-1]
    # 19/11/2026: một phiên chạy `pkill -f ci-task.sh` làm dừng 4 phiên khác trên cùng máy.
    if prog in ("pkill", "killall"):
        block(f"{prog} dừng theo mẫu tên, trúng cả phiên khác. Dùng `kill <PID>` của chính tiến trình bạn mở.")
    if prog in ("bash", "sh", "zsh") and "-c" in argv:
        for inner in argv[argv.index("-c") + 1:][:1]:
            for p in re.split(r"[;&|\n]+", inner):
                check(p.split())
        return
    if prog != "git": return
    i, opts = 1, []
    while i < len(argv) and argv[i].startswith("-"):
        o = argv[i]; opts.append(o)
        if o in GIT_OPTS_WITH_ARG: i += 1; opts.append(argv[i] if i < len(argv) else "")
        i += 1
    sub, rest = (argv[i] if i < len(argv) else ""), argv[i + 1:]
    if any("hooksPath" in o for o in opts) or (sub == "config" and any("hooksPath" in r for r in rest)):
        block("không đổi core.hooksPath.")
    if sub == "push":
        block("push cần OK riêng của chủ shop trong chat.")
    if sub == "commit" and any(r in ("--no-verify", "-n") for r in rest):
        block("không dùng --no-verify; cổng commit (quét bí mật) phải chạy.")

for p in parts:
    check(p)

# Reviewer chỉ được chạy lệnh đọc.
if agent == "reviewer":
    READ_ONLY = re.compile(r"^(git (--no-pager )?(diff|log|show|status|ls-files|rev-parse|blame|merge-base)|ocr (delegate (preview|rule)|rules check)|cat|ls|grep|rg|head|tail|wc|find|go (list|doc|vet)|gopls)\b")
    for argv in parts:
        line = " ".join(argv)
        if not READ_ONLY.match(line):
            block(f"reviewer chỉ được chạy lệnh đọc (git diff/log/show/status, cat, grep, ls, go list/doc/vet). Lệnh bị chặn: {line[:80]}")
sys.exit(0)
