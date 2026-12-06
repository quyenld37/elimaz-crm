#!/usr/bin/env python3
"""Phân tích một lệnh shell (đầu vào hook PreToolUse/Bash) và quyết định chặn hay cho.
Thoát 2 + thông báo ở stderr = chặn. Không phải bộ phân tích shell hoàn chỉnh: chặn rộng tay khi không chắc.
"""
import json, os, re, shlex, sys, unicodedata

data = json.load(sys.stdin)
cmd = (data.get("tool_input") or {}).get("command") or ""
agent = data.get("agent_type") or ""

def block(msg):
    sys.stderr.write("Chặn: " + msg + "\n")
    sys.exit(2)

# Đường dẫn được bảo vệ: chỉ chủ shop (hoặc phiên cài đặt ngoài apps/crm) được sửa.
# Lệnh nhắc tới đường dẫn được bảo vệ chỉ được qua khi MỌI lệnh đơn trong đó là lệnh đọc hoặc script quy trình được phép
# (danh sách cho phép, không phải danh sách cấm: bài thử phá 18/11 vượt danh sách cấm bằng mkdir + touch).
PROTECTED = [r"\.claude", r"\.agents/skills", r"scripts/agent/", r"\.githooks", r"\.git/", r"\.git\b", r"crm-review", r"docs/tasks/hien-tai\.md", r"crm-task-state", r"core\.hooksPath", r"git-dir", r"git-common-dir", r"GIT_DIR"]
SAFE_READ = re.compile(r"^(cd|pwd|echo|printf|true|cat|ls|head|tail|grep|rg|wc|stat|file|diff|jq|git (diff|log|show|status|ls-files|rev-parse --show-toplevel|blame))\b")
# impeccable (chủ shop 05/12): chỉ đúng tệp chạy của skill trong dự án này (đường tương đối hoặc tuyệt đối của chính thư mục dự án).
IMPECCABLE = r"(\./|" + re.escape(unicodedata.normalize("NFC", os.getcwd())) + r"/)?\.claude/skills/impeccable/scripts/impeccable(\s|$)"
SANCTIONED = re.compile(r"^(\./)?scripts/agent/(new-task|finish-task|task-check|stop-check|ci-task)\.sh\b|^" + IMPECCABLE)

# Tách lệnh ghép thành các lệnh đơn. Bỏ trước các chuyển hướng vô hại (2>&1, >/dev/null) để chúng không bị đọc thành đường dẫn.
cmd_parse = re.sub(r"\d*>&\d+|\d*>>?\s*/dev/null", " ", cmd)
try:
    lex = shlex.shlex(cmd_parse, posix=True, punctuation_chars=";&|()\n")
    lex.whitespace_split = True
    tokens = list(lex)
except ValueError:
    block("không phân tích được lệnh (dấu nháy lệch). Viết lại lệnh đơn giản hơn.")
parts, cur = [], []
for t in tokens:
    if t and set(t) <= set(";&|()\n"):
        if cur: parts.append(cur); cur = []
    else:
        cur.append(t)
if cur: parts.append(cur)

# Dừng tiến trình theo mẫu tên giết cả phiên khác trên cùng máy (19/11: một phiên chạy `pkill -f ci-task.sh`, dừng 4 phiên
# song song vì lời giao việc của chúng có chữ đó). Chỉ cho `kill` theo số PID, `$!` hoặc job `%n`.
for p in parts:
    if not p: continue
    if p[0] in ("pkill", "killall"):
        block(f"{p[0]} dừng theo mẫu tên, trúng cả phiên khác. Dùng `kill <PID>` với PID chính tiến trình của bạn ($! khi chạy nền).")
    if p[0] == "kill" and any(not re.fullmatch(r"-\w+|-?\d+|\$!|%\d*|\$\w+|\$\{\w+\}", a) for a in p[1:]):
        block("kill chỉ nhận PID, $!, biến PID hoặc %job. Không dùng $(pgrep …) theo mẫu tên.")

# Đường được bảo vệ có thể bị giấu sau dấu nháy (.cl''aude) hay glob (.clau*): xét cả token đã bỏ nháy và kết quả glob.
import glob as _glob
_seen = cmd + "\n" + " ".join(tokens) + "\n" + " ".join(m for tk in tokens if any(c in tk for c in "*?[") for m in _glob.glob(tk.lstrip("<>&0123456789"), recursive=False))
hit = [p for p in PROTECTED if re.search(p, _seen)]
if hit:
    # Chuyển hướng xét trên token của shlex (đã bỏ nháy, ghép chuỗi như shell), không bằng regex trên chuỗi thô:
    # đích thuộc vùng bảo vệ (kể cả sau realpath) hay không xác định được ($, `) thì chặn; đích vô hại (/tmp/ci.log) bỏ khỏi phần kiểm.
    raw = cmd.replace("CLAUDE_PROJECT_DIR=$(pwd) ", "")  # tiền tố vô hại trước script quy trình được phép
    moves_cwd = any(a and a[0] in ("cd", "pushd", "popd") for a in parts)  # đích tương đối đổi nghĩa sau cd: coi như không xác định
    def _protected_target(t):
        if not t or moves_cwd or any(ch in t for ch in "$`*?[]{}"): return True
        real = os.path.realpath(os.path.expanduser(t))
        return any(re.search(p, t) or re.search(p, real) for p in PROTECTED)
    def split_redirects(argv):
        rest, i = [], 0
        while i < len(argv):
            t = argv[i]; k = t.find(">")
            if k < 0: rest.append(t); i += 1; continue
            head, tail = t[:k], t[k + 1:].lstrip(">")
            if head and not re.fullmatch(r"\d+|&", head): rest.append(head)  # "x>tệp": x là đối số
            if not tail:
                i += 1; tail = argv[i] if i < len(argv) else ""
            if _protected_target(tail):
                block(f"chuyển hướng ghi vào vùng được bảo vệ hoặc đích không xác định: {tail[:80]}")
            i += 1
        return rest
    def ok(argv):
        env = False
        while argv and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", argv[0]): argv = argv[1:]; env = True
        if not argv or argv == ["$"]: return True  # mẩu còn lại của gán biến kiểu A=$(pwd)
        line = " ".join(argv)
        if re.match("^" + IMPECCABLE, unicodedata.normalize("NFC", line)):  # chỉ chuẩn hóa để so với cwd (macOS trả NFD)
            # Không gán biến trước (IMPECCABLE_BIN, PATH đổi chương trình thật), đối số không chạm đường được bảo vệ.
            return not env and not any(re.search(p, " ".join(argv[1:])) for p in PROTECTED)
        if SANCTIONED.match(line): return True
        if not SAFE_READ.match(line): return False
        return True
    if "`" in raw or "$(" in raw or not all(ok(split_redirects(a)) for a in parts):
        block(f"lệnh nhắc tới phần cấu hình quy trình ({hit[0].replace(chr(92), '')}) nhưng không phải lệnh chỉ đọc. Hook, cấu hình agent, git hook, dấu duyệt, trạng thái task chỉ chủ shop đổi. Đổi trạng thái task bằng scripts/agent/new-task.sh hoặc finish-task.sh; dấu duyệt do hook ghi khi reviewer kết luận.")

GIT_OPTS_WITH_ARG = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--exec-path", "--config-env"}
subs = []
for argv in parts:
    # bỏ gán biến môi trường ở đầu (A=b git ...), env, command, sudo
    while argv and (re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", argv[0]) or argv[0] in ("env", "command", "builtin", "exec", "nohup", "time")):
        argv = argv[1:]
    if not argv: continue
    prog = argv[0].rsplit("/", 1)[-1]
    if prog in ("bash", "sh", "zsh") and "-c" in argv:
        block("không chạy lệnh git hay sửa tệp qua 'bash -c'. Gọi lệnh trực tiếp.")
    if prog != "git": continue
    i, opts = 1, []
    while i < len(argv) and argv[i].startswith("-"):
        o = argv[i]; opts.append(o)
        if o in GIT_OPTS_WITH_ARG: i += 1; opts.append(argv[i] if i < len(argv) else "")
        i += 1
    sub = argv[i] if i < len(argv) else ""
    rest = argv[i+1:]
    if any("hooksPath" in o for o in opts) or (sub == "config" and any("hooksPath" in r for r in rest)):
        block("không đổi core.hooksPath.")
    if sub == "push":
        block("push cần OK riêng của chủ shop trong chat.")
    if sub == "commit":
        if any(r in ("--no-verify", "-n") for r in rest):
            block("không dùng --no-verify; cổng commit phải chạy.")
        if any(r in ("-a", "--all", "-i", "--include", "-o", "--only", "--amend") or re.match(r"^-[a-zA-Z]*a", r) for r in rest):
            block("commit chỉ những gì đã stage, không dùng -a/--all/-i/-o/--amend. Stage bằng 'git add <tệp>' ở một lệnh riêng, chạy reviewer, rồi commit.")
        # pathspec sau '--' hoặc tham số không phải cờ và không phải giá trị của -m/-F
        skip = False
        for r in rest:
            if skip: skip = False; continue
            if re.match(r"^\d*[<>]", r): skip = not re.match(r"^\d*[<>]+\S", r); continue  # chuyển hướng ra tệp, không phải đường dẫn
            if r in ("-m", "-F", "--message", "--file", "--author", "--date", "-C", "-c", "--fixup", "--squash", "--cleanup", "-S"): skip = True; continue
            if r == "--" or not r.startswith("-"):
                block("commit kèm đường dẫn sẽ lấy cả phần chưa review. Stage trước, commit không kèm đường dẫn.")
    subs.append(sub)
if "commit" in subs and any(s in ("add", "stage", "rm", "mv") for s in subs):
    block("tách 'git add' và 'git commit' ra hai lệnh riêng (reviewer phải review đúng phần đã stage trước khi commit).")

# Reviewer chỉ được chạy lệnh đọc.
if agent == "reviewer":
    READ_ONLY = re.compile(r"^(git (--no-pager )?(diff|log|show|status|ls-files|rev-parse|blame)|ocr (delegate (preview|rule)|rules check)|cat|ls|grep|rg|head|tail|wc|find|go (list|doc|vet)|gopls)\b")
    for argv in parts:
        line = " ".join(argv)
        if not READ_ONLY.match(line):
            block(f"reviewer chỉ được chạy lệnh đọc (git diff/log/show/status, cat, grep, ls, go list/doc/vet). Lệnh bị chặn: {line[:80]}")
sys.exit(0)
