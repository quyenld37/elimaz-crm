// Gắn hay gỡ một nhãn của hội thoại (addConversationTag, removeConversationTag, có khóa chống trùng): dùng chung cho
// khung Nhãn ở tab Thông tin (TagPicker) và thanh nhãn nhanh dưới khung chat (TagBar).
import { addConversationTag, removeConversationTag } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";

export interface TagChange {
  tagId: string;
  on: boolean;
}

export function useTagWrite(conversationId: string) {
  return useWriteAction((key, c: TagChange) => {
    const opts = { path: { id: conversationId, tagId: c.tagId }, headers: { "Idempotency-Key": key } };
    return unwrap(c.on ? addConversationTag(opts) : removeConversationTag(opts));
  });
}
