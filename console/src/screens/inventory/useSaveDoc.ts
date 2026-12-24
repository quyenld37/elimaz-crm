// Một nút Lưu cho ba lệnh của phiếu kho: tạo phiếu, ghi dòng, ghi sổ. Dừng giữa chừng thì phiếu còn dở, chưa đụng tồn;
// bấm Lưu lại đi tiếp đúng phiếu đó.
import { useRef, useState } from "react";
import {
  cancelStockDocument,
  createStockDocument,
  getStockDocument,
  postStockDocument,
  replaceStockDocumentLines,
  type StockDocument,
  type StockDocumentLine,
} from "../../api";
import { unwrap } from "../../app/errors";
import { outcomeUnknown, useWriteAction } from "../../app/idempotency";
import { linesChanged, nextStep, type DocProgress, type DocStep } from "../../shared/stockDocSteps";
import type { NewDocument, PostDocument } from "./pendingApi";

export type SaveDocResult =
  /** late: phiếu đã vào tồn từ lần lưu trước, dòng sửa sau đó không được ghi. */
  { ok: true; doc: StockDocument; late: boolean } | { ok: false; step: DocStep; error: unknown };

const hdr = (key: string) => ({ "Idempotency-Key": key });
const read = (id: string) => unwrap(getStockDocument({ path: { id } }));

export function useSaveDoc() {
  const [progress, setProgress] = useState<DocProgress>({});
  const done = useRef<DocProgress>({});
  const version = useRef(0);
  const written = useRef("");
  /** Lần trước lỗi sau khi đã có phiếu: hỏi lại máy chủ phiếu đang ra sao. */
  const stale = useRef(false);
  const [headUnsure, setHeadUnsure] = useState(false);
  const [pending, setPending] = useState(false);
  const running = useRef(false);

  const create = useWriteAction((k, body: NewDocument) => unwrap(createStockDocument({ body, headers: hdr(k) })));
  const write = useWriteAction((k, b: { id: string; version: number; lines: StockDocumentLine[] }) =>
    unwrap(
      replaceStockDocumentLines({ path: { id: b.id }, body: { version: b.version, lines: b.lines }, headers: hdr(k) }),
    ),
  );
  const post = useWriteAction((k, { id, ...body }: PostDocument & { id: string }) =>
    unwrap(postStockDocument({ path: { id }, body, headers: hdr(k) })),
  );
  // Đọc lại rồi mới hủy: không biết chắc version, và phiếu có thể đã vào tồn.
  const cancel = useWriteAction(async (k, id: string) => {
    const d = await read(id);
    if (d.status === "draft")
      await unwrap(cancelStockDocument({ path: { id }, body: { version: d.version }, headers: hdr(k) }));
  });

  const mark = (p: DocProgress) => {
    done.current = p;
    setProgress(p);
  };

  const run = async (head: NewDocument, lines: StockDocumentLine[]): Promise<SaveDocResult> => {
    const body = JSON.stringify(lines);
    const fail = (error: unknown): SaveDocResult => {
      const step = nextStep(done.current);
      if (step === "document") setHeadUnsure(outcomeUnknown(error));
      else stale.current = true;
      return { ok: false, step, error };
    };

    const open = done.current.documentId;
    if (stale.current && open !== undefined) {
      let d: StockDocument;
      try {
        d = await read(open);
      } catch (error) {
        return fail(error);
      }
      stale.current = false;
      version.current = d.version;
      if (d.status === "posted") {
        mark({ ...done.current, posted: true });
        return { ok: true, doc: d, late: written.current !== body };
      }
      mark(d.status === "cancelled" ? {} : linesChanged(done.current));
    }
    if (done.current.linesSaved === true && written.current !== body) mark(linesChanged(done.current));

    for (;;) {
      const step = nextStep(done.current);
      const id = done.current.documentId ?? "";
      if (step === "document") {
        const r = await create.run(head);
        if (!r.ok) return fail(r.error);
        version.current = r.data.version;
        setHeadUnsure(false);
        mark({ documentId: r.data.id });
      } else if (step === "lines") {
        const r = await write.run({ id, version: version.current, lines });
        if (!r.ok) return fail(r.error);
        version.current = r.data.version;
        written.current = body;
        mark({ ...done.current, linesSaved: true });
      } else {
        // "done" chỉ tới được khi bấm Lưu sau khi đã xong: đọc lại phiếu để trả về.
        if (step === "done") return { ok: true, doc: await read(id), late: false };
        const r = await post.run({ id, version: version.current });
        if (!r.ok) return fail(r.error);
        mark({ ...done.current, posted: true });
        return { ok: true, doc: r.data, late: false };
      }
    }
  };

  const save = async (head: NewDocument, lines: StockDocumentLine[]): Promise<SaveDocResult> => {
    if (running.current) return { ok: false, step: nextStep(done.current), error: null };
    running.current = true;
    setPending(true);
    try {
      return await run(head, lines);
    } finally {
      running.current = false;
      setPending(false);
    }
  };

  /** Người dùng bỏ form: phiếu còn dở thì hủy. Form đóng ngay sau đó, lệnh đã gửi đi rồi. */
  const abandon = () => {
    const { documentId, posted } = done.current;
    if (documentId !== undefined && posted !== true) void cancel.run(documentId);
  };

  return {
    save,
    abandon,
    pending,
    /** Đã có phiếu, hay chưa rõ máy chủ đã lập chưa: không đổi kho, loại, ghi chú được nữa. */
    headLocked: progress.documentId !== undefined || headUnsure,
    documentCreated: progress.documentId !== undefined,
  };
}
