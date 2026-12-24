#!/usr/bin/env python3
"""Hook PreToolUse/Bash: chặn vài lệnh agent không được tự chạy. Thoát 2 + thông báo ở stderr = chặn.
Chặn: git push đè lịch sử (--force), git commit --no-verify, đổi core.hooksPath, pkill/killall; agent reviewer chỉ chạy lệnh đọc.
Lưới chống lỡ tay, không phải hàng rào chống người cố lách."""
import json, re, shlex, sys

data = json.load(sys.stdin)
cmd = (data.get("tool_input") or {}).get("command") or ""
agent = data.get("agent_type") or ""

def block(msg):
    sys.stderr.write("Chặn: " + msg + "\n")
    sys.exit(2)

SEP = set(";&|()\n")

def split_parts(text):
    """Tách một dòng lệnh thành các lệnh đơn. Trả (các lệnh, phân tích được hay không)."""
    try:
        lex = shlex.shlex(text, posix=True, punctuation_chars=";&|()\n")
        lex.whitespace = " \t\r"  # xuống dòng là dấu nối lệnh, không phải khoảng trắng
        lex.commenters = ""  # dấu # không được nuốt phần lệnh phía sau
        lex.whitespace_split = True
        tokens = list(lex)
    except ValueError:
        # Dấu nháy lệch (thường do heredoc có dấu '): vẫn tách theo dấu nối lệnh để không lệnh nào bị bỏ sót.
        return [seg.split() for seg in re.split(r"[;&|()\n]+", text) if seg.strip()], False
    parts, cur = [], []
    for t in tokens:
        if t and set(t) <= SEP:
            if cur: parts.append(cur); cur = []
        else:
            cur.append(t)
    if cur: parts.append(cur)
    return parts, True

GIT_OPTS_WITH_ARG = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"}
SHELL_WORDS = {"{", "}", "!", "if", "then", "else", "elif", "fi", "do", "done", "while", "until", "for", "time"}
WRAPPERS = {"env", "command", "builtin", "exec", "nohup"}

def check(argv, depth=0):
    while argv and (re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", argv[0]) or argv[0] in WRAPPERS or argv[0] in SHELL_WORDS):
        argv = argv[1:]
    if not argv: return
    prog = argv[0].rsplit("/", 1)[-1]
    # 19/11/2026: một phiên chạy `pkill -f ci-task.sh` làm dừng 4 phiên khác trên cùng máy.
    if prog in ("pkill", "killall"):
        block(f"{prog} dừng theo mẫu tên, trúng cả phiên khác. Dùng `kill <PID>` của chính tiến trình bạn mở.")
    if prog in ("bash", "sh", "zsh") and "-c" in argv:
        inner = argv[argv.index("-c") + 1:][:1]
        if inner and depth < 3:
            for p in split_parts(inner[0])[0]:
                check(p, depth + 1)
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
    # Push thường được phép (chủ shop 24/12/2026); chặn push đè lịch sử và xóa nhánh trên máy chủ git,
    # kể cả cờ ngắn gộp (-uf), cờ dài viết tắt (--force-w) và refspec xóa (:nhánh).
    if sub == "push" and any(re.match(r"^-[nquv46]*[fd]", r) or r.startswith(("--for", "--m", "--de", "--pru", "+", ":")) for r in rest):
        block("không push đè lịch sử hoặc xóa nhánh từ xa (--force, --delete, +nhánh, :nhánh). Gộp nhánh gốc vào rồi push thường.")
    if sub == "commit" and any(r in ("--no-verify", "-n") for r in rest):
        block("không dùng --no-verify; cổng commit (quét bí mật) phải chạy.")

parts, parsed = split_parts(cmd)
for p in parts:
    check(p)

# Reviewer chỉ được chạy lệnh đọc; lệnh không phân tích được thì chặn.
if agent == "reviewer":
    if not parsed:
        block("reviewer: không phân tích được lệnh (dấu nháy lệch). Viết lại lệnh đơn giản hơn.")
    # Không chuyển hướng ra tệp, không thay thế lệnh, không tham số chạy lệnh hay ghi tệp (find -exec, rg --pre…).
    if re.search(r"[`<>]|\$\(", re.sub(r"\d*>&\d+|\d*>>?\s*/dev/null", " ", cmd)):
        block("reviewer: không dùng chuyển hướng hoặc thay thế lệnh.")
    BAD_ARG = re.compile(r"^(-exec|-execdir|-ok|-okdir|-delete|-fprint0?|-fprintf|-fls|--pre(=.*)?|--hostname-bin(=.*)?|--output(=.*)?|-o|--ext-diff|--?vettool(=.*)?|--?toolexec(=.*)?)$")
    for argv in parts:
        if any(BAD_ARG.match(a) for a in argv):
            block("reviewer: tham số có thể chạy lệnh hoặc ghi tệp.")
    READ_ONLY = re.compile(r"^(git (--no-pager )?(diff|log|show|status|ls-files|rev-parse|blame|merge-base)|ocr (delegate (preview|rule)|rules check)|cat|ls|grep|rg|head|tail|wc|find|go (list|doc|vet)|gopls)\b")
    for argv in parts:
        line = " ".join(argv)
        if not READ_ONLY.match(line):
            block(f"reviewer chỉ được chạy lệnh đọc (git diff/log/show/status, cat, grep, ls, go list/doc/vet). Lệnh bị chặn: {line[:80]}")
sys.exit(0)
