// Nhãn của hội thoại (Task 176; mockup khung-ben-phai.html trạng thái A "nhan"; CH07 phía màn hình): nhãn đang gắn (màu
// theo tagClass của Inbox) có nút gỡ "×" (removeConversationTag); "+ Thêm" mở danh sách nhãn chưa gắn, chọn → gắn
// (addConversationTag). Gắn, gỡ cần conversation.reply trên Page (máy chủ kiểm); người chỉ xem thấy nhãn, không có nút.
import { XIcon } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listConversationTags, type ConversationTag } from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useTagWrite, type TagChange } from "../tagWrite";
import { tagClass } from "../inboxRules";
import { detailKey, tagsKey } from "./sidePanelData";
import { Button, ShadButton, SuggestList, SuggestOption } from "../../../ui";

export interface TagPickerProps {
  conversationId: string;
  tags: readonly ConversationTag[];
  canEdit: boolean;
}

export function TagPicker({ conversationId, tags, canEdit }: TagPickerProps) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const all = useQuery({
    queryKey: tagsKey(),
    enabled: canEdit && open,
    queryFn: () => unwrap(listConversationTags()),
  });
  const write = useTagWrite(conversationId);
  const change = async (c: TagChange) => {
    const r = await write.run(c);
    if (!r.ok) return;
    setOpen(false);
    void qc.invalidateQueries({ queryKey: detailKey(conversationId) });
  };
  const has = new Set(tags.map((t) => t.id));
  const free = (all.data?.items ?? []).filter((t) => !has.has(t.id)).sort((a, b) => a.sort - b.sort);

  return (
    <section className="sec" aria-label="Nhãn">
      <div className="sec-h">
        <h3>Nhãn</h3>
        {canEdit && (
          <Button
            variant="text"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
            }}
          >
            + Thêm
          </Button>
        )}
      </div>
      {tags.length === 0 ? (
        <p className="small muted">Chưa gắn nhãn.</p>
      ) : (
        <div className="lbs">
          {tags.map((t) => (
            <span key={t.id} className={canEdit ? `${tagClass(t.color)} lb-x` : tagClass(t.color)}>
              {t.name}
              {canEdit && (
                <ShadButton
                  variant="outline"
                  size="icon"
                  type="button"
                  className="ibtn size-tap rounded-lg border-rule bg-paper"
                  aria-label={`Gỡ nhãn ${t.name}`}
                  disabled={write.pending}
                  onClick={() => {
                    void change({ tagId: t.id, on: false });
                  }}
                >
                  <XIcon aria-hidden="true" />
                </ShadButton>
              )}
            </span>
          ))}
        </div>
      )}
      {open && (
        <>
          {all.isError && (
            <p className="err-text" role="alert">
              {errorMessage(all.error)}
            </p>
          )}
          {all.isSuccess && free.length === 0 && <p className="small muted">Đã gắn mọi nhãn của shop.</p>}
          {free.length > 0 && (
            <SuggestList className="pick" label="Chọn nhãn">
              {free.map((t) => (
                <SuggestOption
                  key={t.id}
                  selected={false}
                  label={t.name}
                  className={`w-auto ${tagClass(t.color)}`}
                  tabIndex={0}
                  onClick={() => {
                    if (!write.pending) void change({ tagId: t.id, on: true });
                  }}
                  onKeyDown={(e) => {
                    if ((e.key === "Enter" || e.key === " ") && !write.pending) {
                      e.preventDefault();
                      void change({ tagId: t.id, on: true });
                    }
                  }}
                >
                  {t.name}
                </SuggestOption>
              ))}
            </SuggestList>
          )}
        </>
      )}
      {write.message !== null && (
        <p className="err-text" role="alert">
          {write.message}
        </p>
      )}
    </section>
  );
}
