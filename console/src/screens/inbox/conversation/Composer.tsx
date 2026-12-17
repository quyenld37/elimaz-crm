// Ô gõ của hội thoại (Task 175; mockup hoi-thoai.html trạng thái A, D; CH03, CH04, CH07, CH09; HV15–HV18, HV17 sửa).
// - Theo chính sách gửi của getConversation: khóa ô gõ (không ẩn) kèm câu lý do khi không được gửi; đồng hồ "Còn … để
//   trả lời" khi có hạn; Page có thẻ Human Agent sau 24 giờ: nút "Trả lời (nhân viên)", gửi kèm humanAgent, đồng hồ đỏ.
// - Gõ "/" mở menu mẫu (TemplateMenu); chọn → renderReplyTemplate điền biến → chữ vào ô để sửa, không gửi luôn.
// - "Ảnh": tải lên kho tệp (mục đích chat_outgoing) qua useUploads của M1, chờ ready, mỗi ảnh một tin attachmentFileId.
// - Tab "Ghi chú nội bộ": addConversationNote, không bao giờ gửi cho khách; viết được cả khi ô trả lời khóa.
// - Máy tính: Enter gửi, Shift + Enter xuống dòng; điện thoại (con trỏ thô): Enter xuống dòng, gửi bằng nút (HV17 sửa).
// - Task 621 (mockup ux-2911/hop-chat.html): ô soạn dính đáy khung hội thoại; hàng đầu là hai tab và đồng hồ; ô gõ nằm trong
//   một khung bo góc (nút ảnh, "/" mẫu, chữ, Gửi). Hội thoại comment: bấm "Trả lời công khai" / "Nhắn riêng" dưới comment
//   thì ô soạn hiện dòng "↳ … cho comment …" (✕ để bỏ) và gửi bằng replyToComment / sendPrivateReply (C4).
// Mọi yêu cầu ghi qua useWriteAction (khóa sinh khi bấm, giữ khi tự gửi lại).
import { XIcon } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  addConversationNote,
  replyToComment,
  sendPrivateReply,
  type ConversationDetail,
  type ReplyTemplate,
} from "../../../api";
import { unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { IMAGE_ACCEPT } from "../../products/imageRules";
import { useUploads, type UploadOptions } from "../../products/useUpload";
import { composerPolicy, OA_MANAGER_URL, TEXT_NO_REPLY, zaloWindow } from "./conversationRules";
import { idem, sendErrorText, useRenderTemplate, useSendMessage } from "./messageWrites";
import type { ReplyTarget } from "./MessageBubble";
import { slashQuery, TemplateMenu, useTemplates } from "./TemplateMenu";
import { Button, ShadButton, Textarea } from "../../../ui";

/** Mục đích tệp của ảnh nhân viên gửi khách (máy chủ: conversation.OutgoingImagePurpose, Task 156). */
export const CHAT_IMAGE_PURPOSE = "chat_outgoing";

const TEXT_MAX = 2000;
const NOTE_MAX = 4000;

/** Thiết bị con trỏ thô (điện thoại, máy tính bảng): Enter xuống dòng. */
function coarsePointer(): boolean {
  try {
    return typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  } catch {
    return false;
  }
}

export interface ComposerProps {
  detail: ConversationDetail;
  canReply: boolean;
  nowMs: number;
  /** Đang gõ chữ (nhịp tim typing) hay thôi. */
  onTyping: (typing: boolean) => void;
  /** Sau một lần ghi xong (tải lại hội thoại). */
  onSent: () => void;
  uploadOptions?: UploadOptions;
  /** Comment đang trả lời (C4); null khi chưa chọn. */
  target: ReplyTarget | null;
  onClearTarget: () => void;
}

const SNIPPET_MAX = 40;
const snippet = (t: string) => {
  const one = t.replace(/\s+/g, " ").trim();
  return one.length > SNIPPET_MAX ? `${one.slice(0, SNIPPET_MAX)}…` : one;
};

export function Composer({
  detail,
  canReply,
  nowMs,
  onTyping,
  onSent,
  uploadOptions,
  target,
  onClearTarget,
}: ComposerProps) {
  const conversationId = detail.conversation.id;
  const pageId = detail.page.id;
  // Hội thoại comment: máy chủ chỉ nhận sendMessage ở hộp thư (Task 156); trả lời bằng chữ "Trả lời công khai" / "Nhắn
  // riêng" dưới từng comment (chọn đích), chưa chọn thì ô soạn chỉ còn ghi chú nội bộ.
  const commentConv = detail.conversation.kind === "comment";
  const readOnly = detail.page.sendMode === "read_only";
  const [picked, setPicked] = useState<"reply" | "note" | null>(null);
  // Đổi đích thì bỏ lựa chọn tab tay (đích mới → về tab trả lời).
  const targetKey = target === null ? "" : `${target.m.id}:${target.mode}`;
  const [seenTarget, setSeenTarget] = useState(targetKey);
  if (seenTarget !== targetKey) {
    setSeenTarget(targetKey);
    setPicked(null);
  }
  const tab: "reply" | "note" = picked ?? (commentConv && target === null ? "note" : "reply");
  const setTab = setPicked;
  const toComment = commentConv && target !== null && tab === "reply";
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [active, setActive] = useState(0);
  const [menuClosed, setMenuClosed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const policy = composerPolicy(detail, canReply, nowMs);
  const send = useSendMessage();
  const sendImage = useSendMessage();
  const render = useRenderTemplate();
  const addNote = useWriteAction((key, b: { conversationId: string; text: string }) =>
    unwrap(addConversationNote({ path: { id: b.conversationId }, body: { text: b.text }, headers: idem(key) })),
  );
  const uploads = useUploads({ ...uploadOptions, purpose: CHAT_IMAGE_PURPOSE });
  const pub = useWriteAction((key, b: { id: string; commentId: string; text: string }) =>
    unwrap(
      replyToComment({
        path: { id: b.id },
        body: { commentMessageId: b.commentId, text: b.text },
        headers: idem(key),
      }),
    ),
  );
  const priv = useWriteAction((key, b: { id: string; commentId: string; text: string }) =>
    unwrap(
      sendPrivateReply({
        path: { id: b.id },
        body: { commentMessageId: b.commentId, text: b.text },
        headers: idem(key),
      }),
    ),
  );
  const writeTarget = target?.mode === "private" ? priv : pub;
  const targetLocked = !canReply || readOnly;

  const q = policy.locked || menuClosed || toComment ? null : slashQuery(text);
  const templates = useTemplates(q, pageId);
  const items = templates.data?.items ?? [];
  const menuOpen = q !== null;

  const onSentRef = useRef(onSent);
  useEffect(() => {
    onSentRef.current = onSent;
  });

  // Ảnh đã xử lý xong: gửi lần lượt, mỗi ảnh một tin (mỗi dòng một lần, kể cả khi effect chạy lại).
  const humanAgent = !policy.locked && policy.humanAgent;
  const { items: ups, update, dismiss } = uploads;
  const ready = ups.find((u) => u.phase === "ready");
  const handled = useRef(new Set<string>());
  useEffect(() => {
    const fileId = ready?.fileId;
    if (ready === undefined || fileId === undefined || sendImage.pending) return;
    const { key } = ready;
    if (handled.current.has(key)) return;
    handled.current.add(key);
    update(key, { phase: "attaching" });
    void sendImage
      .run({ conversationId, req: { attachmentFileId: fileId, ...(humanAgent ? { humanAgent: true } : {}) } })
      .then((r) => {
        if (r.ok) {
          dismiss(key);
          onSentRef.current();
        } else update(key, { phase: "failed", message: sendErrorText(r.error) });
      });
  }, [ready, sendImage, update, dismiss, conversationId, humanAgent]);

  const submitComment = async () => {
    const t = text.trim();
    if (target === null || targetLocked || t === "" || writeTarget.pending) return;
    pub.reset();
    priv.reset();
    const r = await writeTarget.run({ id: conversationId, commentId: target.m.id, text: t });
    if (r.ok) {
      setText("");
      onClearTarget();
      onTyping(false);
      onSentRef.current();
    }
  };
  const submit = async () => {
    if (toComment) {
      await submitComment();
      return;
    }
    const t = text.trim();
    if (policy.locked || t === "" || send.pending) return;
    const r = await send.run({ conversationId, req: { text: t, ...(humanAgent ? { humanAgent: true } : {}) } });
    if (r.ok) {
      setText("");
      onTyping(false);
    }
    // Lỗi chính sách (409 send_not_allowed, channel_read_only): tải lại để ô gõ hiện đúng lý do mới.
    onSentRef.current();
  };
  const saveNote = async () => {
    const t = note.trim();
    if (t === "" || addNote.pending) return;
    if ((await addNote.run({ conversationId, text: t })).ok) {
      setNote("");
      onSentRef.current();
    }
  };
  const pick = async (tpl: ReplyTemplate) => {
    setMenuClosed(true);
    const r = await render.run({ templateId: tpl.id, conversationId });
    if (r.ok) setText(r.data.text.slice(0, TEXT_MAX));
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menuOpen) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = items.length;
        if (n > 0) setActive((active + (e.key === "ArrowDown" ? 1 : n - 1)) % n);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMenuClosed(true);
        return;
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const t = items[Math.min(active, items.length - 1)];
        if (t !== undefined) void pick(t);
        return;
      }
    }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !coarsePointer()) {
      e.preventDefault();
      void submit();
    }
  };

  const sendLabel = toComment
    ? target.mode === "public"
      ? "Gửi trả lời"
      : "Gửi tin riêng"
    : humanAgent
      ? "Trả lời (nhân viên)"
      : "Gửi";
  const err = toComment ? writeTarget.error : (send.error ?? render.error);
  const replyLocked = toComment ? targetLocked : policy.locked;
  const sending = toComment ? writeTarget.pending : send.pending;
  const zalo = toComment ? null : zaloWindow(detail, nowMs);
  // Zalo quá 7 ngày (mockup zalo-0412 mục 6): ô soạn thay bằng câu báo và lối sang OA Manager.
  const oaManager = !toComment && policy.locked && policy.oaManager === true;
  const clock =
    zalo !== null
      ? ""
      : !toComment && !policy.locked && policy.clock !== null
        ? policy.humanAgent
          ? `Còn ${policy.clock}`
          : `Còn ${policy.clock} để trả lời`
        : "";

  return (
    <div className={tab === "note" ? "cmp is-note" : "cmp"}>
      <div className="cmp-tabs" role="tablist">
        {(!commentConv || target !== null) && (
          <ShadButton
            variant="ghost"
            type="button"
            className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent tab"
            role="tab"
            aria-selected={tab === "reply"}
            onClick={() => {
              setTab("reply");
            }}
          >
            Trả lời
          </ShadButton>
        )}
        <ShadButton
          variant="ghost"
          type="button"
          className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent tab"
          role="tab"
          aria-selected={tab === "note"}
          onClick={() => {
            setTab("note");
          }}
        >
          Ghi chú nội bộ
        </ShadButton>
        {tab === "reply" && (
          <span className={!policy.locked && policy.humanAgent && !toComment ? "win clock is-low" : "win clock"}>
            {clock}
          </span>
        )}
      </div>

      {toComment && (
        <div className="target">
          <span className="ellip">
            {`↳ ${target.mode === "public" ? "Trả lời công khai" : "Nhắn riêng"} cho comment “${snippet(target.m.body ?? "")}”`}
          </span>
          <ShadButton
            variant="link"
            type="button"
            className="lnk h-auto min-h-tap px-2 text-ink"
            aria-label="Bỏ trả lời comment này"
            onClick={onClearTarget}
          >
            <XIcon aria-hidden="true" />
          </ShadButton>
        </div>
      )}

      {tab === "note" ? (
        <>
          <div className="cbox">
            <Textarea
              className="input"
              aria-label="Nội dung ghi chú"
              placeholder="Ghi chú chỉ nhân viên thấy, không gửi cho khách"
              maxLength={NOTE_MAX}
              rows={2}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
            <Button
              variant="primary"
              disabled={!canReply || addNote.pending || note.trim() === ""}
              onClick={() => void saveNote()}
            >
              Lưu ghi chú
            </Button>
          </div>
          <p className="xs muted">
            {commentConv
              ? 'Chỉ nhân viên thấy. Trả lời khách bằng "Trả lời công khai" hoặc "Nhắn riêng" dưới từng comment.'
              : "Chỉ nhân viên thấy, không bao giờ gửi cho khách."}
          </p>
          {addNote.message !== null && (
            <p className="small err-text" role="alert">
              {addNote.message}
            </p>
          )}
        </>
      ) : (
        <>
          {zalo !== null && <p className={zalo.paid ? "zwin is-paid small" : "zwin small"}>{zalo.text}</p>}
          {menuOpen && (
            <TemplateMenu
              items={items}
              active={Math.min(active, Math.max(items.length - 1, 0))}
              pending={templates.isPending}
              error={templates.error}
              pageName={detail.page.name}
              onPick={(t) => void pick(t)}
            />
          )}
          {oaManager && (
            <div className="zclosed small">
              <span>{policy.title}</span>
              <div className="box-act">
                <Button size="sm" href={OA_MANAGER_URL} target="_blank">
                  Trả lời trong OA Manager
                </Button>
              </div>
            </div>
          )}
          {replyLocked && !oaManager && (
            <div className={`box ${toComment ? "box-info" : policy.locked ? policy.box : "box-info"} small`}>
              {toComment ? (
                <b>{!canReply ? TEXT_NO_REPLY : "Chỉ xem: CRM không gửi gì ra Facebook."}</b>
              ) : (
                policy.locked && (
                  <>
                    <b>{policy.title}</b>
                    {policy.more !== undefined && ` ${policy.more}`}
                  </>
                )
              )}
            </div>
          )}
          {humanAgent && !toComment && (
            <p className="small">
              Đã quá 24 giờ. Page được Meta cấp thẻ <b>Human Agent</b>: nhân viên tự trả lời được trong 7 ngày từ tin
              cuối của khách. Không dùng cho tin tự động, mẫu nhắc lại.
            </p>
          )}
          {ups.length > 0 && (
            <ul className="ups" aria-label="Ảnh đang gửi">
              {ups.map((u) => (
                <li key={u.key} className={u.phase === "failed" ? "up is-err" : "up"}>
                  <span className="grow ellip">{u.name}</span>
                  {u.phase === "failed" ? (
                    <>
                      <span className="small err-text">{u.message}</span>
                      <Button
                        onClick={() => {
                          dismiss(u.key);
                        }}
                      >
                        Bỏ
                      </Button>
                    </>
                  ) : (
                    <span className="small st-wait">{u.phase === "attaching" ? "Đang gửi…" : "Đang tải ảnh lên…"}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!oaManager && (
            <div className="cbox">
              {!toComment && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={IMAGE_ACCEPT}
                    multiple
                    hidden
                    aria-label="Chọn ảnh gửi khách"
                    onChange={(e) => {
                      const files = Array.from(e.target.files ?? []);
                      if (files.length > 0) uploads.add(files);
                      e.target.value = "";
                    }}
                  />
                  <Button variant="text" disabled={policy.locked} onClick={() => fileRef.current?.click()}>
                    Ảnh
                  </Button>
                  <Button
                    variant="text"
                    disabled={policy.locked}
                    aria-label="Mẫu /"
                    onClick={() => {
                      setText("/");
                      setMenuClosed(false);
                      setActive(0);
                    }}
                  >
                    /
                  </Button>
                </>
              )}
              <Textarea
                className="input"
                aria-label={
                  toComment ? (target.mode === "public" ? "Trả lời công khai" : "Nhắn riêng") : "Nội dung trả lời"
                }
                placeholder={
                  toComment
                    ? target.mode === "public"
                      ? "Trả lời hiện dưới comment trên Page…"
                      : "Tin riêng tới hộp thư của khách…"
                    : policy.locked
                      ? "Nhắn cho khách…"
                      : "Gõ trả lời… gõ / để chọn mẫu"
                }
                disabled={replyLocked}
                maxLength={toComment ? (target.mode === "public" ? 8000 : 2000) : TEXT_MAX}
                rows={1}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  setMenuClosed(false);
                  setActive(0);
                  onTyping(e.target.value !== "");
                }}
                onKeyDown={onKey}
              />
              <Button
                variant="primary"
                disabled={replyLocked || sending || text.trim() === ""}
                onClick={() => void submit()}
              >
                {sendLabel}
              </Button>
            </div>
          )}
          {err !== null && (
            <p className="small err-text" role="alert">
              {sendErrorText(err)}
            </p>
          )}
        </>
      )}
    </div>
  );
}
