// Lưu cả danh sách một lần (banner, bộ phối). Người khác vừa lưu thì đọc bản mới, gộp vào bản đang sửa rồi chờ người
// dùng kiểm và bấm Lưu lần nữa, không tự ghi đè.
import { useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { TEXT_CONFLICT_NOT_LOADED, failToast, isConflict } from "../../shared/khung";
import type { ListDraft } from "./useListDraft";

interface Saved {
  revision: number;
  updatedByName?: string;
}

export function useListSave<T, R extends Saved>({
  what,
  draft,
  send,
  key,
  reload,
  itemsOf,
}: {
  /** "banner", "bộ phối". */
  what: string;
  draft: ListDraft<T>;
  send: (revision: number) => Promise<{ ok: true; data: R } | { ok: false; error: unknown }>;
  key: QueryKey;
  reload: () => Promise<R | undefined>;
  itemsOf: (r: R) => T[];
}) {
  const qc = useQueryClient();
  // Cả lúc đọc lại bản mới để gộp cũng khóa: sửa lúc đó sẽ bị bản gộp đè mất.
  const [saving, setSaving] = useState(false);
  const run = async () => {
    const r = await send(draft.revision);
    if (r.ok) {
      qc.setQueryData(key, r.data);
      draft.reset();
      toast.success(`Đã lưu ${what}`);
      return;
    }
    if (!isConflict(r.error)) {
      failToast(`Chưa lưu được ${what}`, r.error);
      return;
    }
    const fresh = await reload();
    if (fresh === undefined || fresh.revision === draft.revision) failToast("Chưa lưu", TEXT_CONFLICT_NOT_LOADED);
    else if (draft.merge({ revision: fresh.revision, items: itemsOf(fresh) }))
      toast.info(`${fresh.updatedByName ?? "Người khác"} vừa lưu ${what}`, {
        description: "Đã gộp với phần bạn đang sửa. Kiểm lại rồi bấm Lưu.",
        duration: 10_000,
      });
  };
  return {
    saving,
    submit: () => {
      setSaving(true);
      void run().finally(() => {
        setSaving(false);
      });
    },
  };
}
