#!/usr/bin/env python3
# Hook UserPromptSubmit + PostToolUse (chủ shop 05/12/2026): nhắc khi ngữ cảnh của phiên vượt 150 nghìn token.
# Đọc usage của lượt trả lời gần nhất trong transcript; nhắc một lần ở mỗi mốc 150k, 200k, 250k… để không làm ồn.
import json, os, sys, tempfile

NGUONG, BUOC = 150_000, 50_000

def main():
    try:
        ev = json.load(sys.stdin)
        path = ev.get("transcript_path") or ""
        size = os.path.getsize(path)
        with open(path, "rb") as f:
            f.seek(max(0, size - 400_000))
            lines = f.read().decode("utf-8", "ignore").splitlines()
    except Exception:
        return
    used = 0
    for line in reversed(lines):
        try:
            o = json.loads(line)
        except Exception:
            continue
        u = (o.get("message") or {}).get("usage") if o.get("type") == "assistant" else None
        if u:
            used = u.get("input_tokens", 0) + u.get("cache_creation_input_tokens", 0) + u.get("cache_read_input_tokens", 0)
            break
    state = os.path.join(tempfile.gettempdir(), f"crm-ctx-{ev.get('session_id', 'x')}")
    if used < NGUONG:
        if os.path.exists(state):
            os.remove(state)  # phiên vừa nén ngữ cảnh: lần vượt ngưỡng sau phải nhắc lại từ mốc 150k
        return
    moc = NGUONG + (used - NGUONG) // BUOC * BUOC
    try:
        if int(open(state).read() or 0) >= moc:
            return
    except Exception:
        pass
    open(state, "w").write(str(moc))
    msg = (f"[context-guard] Ngữ cảnh phiên này khoảng {used // 1000} nghìn token (ngưỡng 150 nghìn, CLAUDE.md mục "
           "'Phiên làm việc'). Làm xong bước đang dở, ghi trạng thái vào tệp task (đã xong, đang dở, lệnh kế tiếp, tệp "
           "liên quan), rồi báo chủ shop mở phiên mới. Không nhận thêm việc trong phiên này.")
    print(json.dumps({"hookSpecificOutput": {"hookEventName": ev.get("hook_event_name", "PostToolUse"),
                                             "additionalContext": msg}}, ensure_ascii=False))

main()
