// Đếm bằng quét mã của phiên mở sổ (Task 273; mockup docs/mockups/m7/kiem-kho-mo-so.html, trạng thái B; HV03–HV05).
// Task 641: hàng đợi quét nằm ở màn (useScanSession) để băng "Mất mạng" lên đầu trang; ScanPanel (cột trái: ô quét, mã vừa
// quét, lỗi quét) và RecentScans (cột phải: danh sách vừa quét) dùng chung một phiên quét.
// Mỗi lần quét gửi ngay một lần cộng +1 (useScanQueue: khóa riêng, mất mạng thì chờ và gửi lại cùng khóa); nút −1 sửa
// quét thừa; không có ô gõ số. Số to là số máy chủ trả sau lần cộng (tổng của mọi người đếm).
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { incrementStocktakeLine, searchVariants, type VariantSearchHit } from "../../../api";
import { unwrap } from "../../../app/errors";
import { matchHit } from "../stocktakeRules";
import { scanLabel } from "./openingRules";
import { useScanQueue, type ScanItem, type ScanQueue } from "./useScanQueue";
import { Banner, Button, Input, Notice, StatusChip, Label } from "../../../ui";

/** Số dòng "Vừa quét" hiện. */
const RECENT = 20;

function variantLabel(h: VariantSearchHit | undefined): { sku: string; name: string; opt: string } | null {
  if (h === undefined) return null;
  return { sku: h.sku, name: h.productName, opt: [h.color, h.size].filter((x) => x !== "").join(" · ") };
}

export interface ScanSession {
  q: ScanQueue;
  hits: ReadonlyMap<string, VariantSearchHit | null>;
  lookup: (code: string) => void;
}

/** Hàng đợi quét của phiên và tên các mã đã quét (tra một lần mỗi mã). */
export function useScanSession(props: { stocktakeId: string; onSaved: () => void; onClosed: () => void }): ScanSession {
  const { stocktakeId, onSaved, onClosed } = props;
  const qc = useQueryClient();
  // Tên mã đã quét: mã → biến thể, null khi không có.
  const [hits, setHits] = useState<ReadonlyMap<string, VariantSearchHit | null>>(new Map());
  const asked = useRef(new Set<string>());

  const q = useScanQueue({
    stocktakeId,
    send: (key, body) =>
      unwrap(
        incrementStocktakeLine({
          path: { id: body.stocktakeId },
          body: { code: body.code, by: body.by },
          headers: { "Idempotency-Key": key },
        }),
      ),
    onSaved,
    onClosed,
  });

  const lookup = useCallback(
    (code: string) => {
      if (asked.current.has(code)) return;
      asked.current.add(code);
      void qc
        .query({
          queryKey: ["catalog.variant_search", code],
          queryFn: async () => matchHit(code, await unwrap(searchVariants({ query: { q: code, limit: 20 } }))),
          staleTime: 60_000,
        })
        .then(
          (h) => {
            setHits((m) => new Map(m).set(code, h));
          },
          () => {
            asked.current.delete(code);
          },
        );
    },
    [qc],
  );

  // Lần quét còn lại từ lần tải trước (khôi phục từ localStorage) cũng cần tên.
  useEffect(() => {
    for (const i of q.items) lookup(i.code);
  }, [q.items, lookup]);

  return { q, hits, lookup };
}

/** Băng đầu trang khi mất mạng: số lần quét chờ gửi (mockup: màu band, không lẫn vào thẻ). */
export function OfflineScans({ s }: { s: ScanSession }) {
  if (!s.q.offline) return null;
  return (
    <Banner>
      <b>{`Mất mạng · ${String(s.q.waiting)} lần quét đang chờ gửi.`}</b> Cứ quét tiếp. Có mạng lại máy tự gửi đúng các
      lần quét đó, không đếm trùng. Đừng đóng trang khi còn lần chờ gửi.
    </Banner>
  );
}

/** Cột trái: ô quét to, mã vừa quét có nút −1 / +1, lỗi của lần quét. */
export function ScanPanel({ s }: { s: ScanSession }) {
  const { q, hits, lookup } = s;
  const [text, setText] = useState("");

  const submit = () => {
    const code = text.trim();
    if (code === "") return;
    setText("");
    lookup(code);
    q.enqueue(code, 1);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    submit();
  };

  const last = q.items.find((i) => i.status === "saved");
  const lastHit = last === undefined ? undefined : (hits.get(last.code) ?? undefined);
  const lastLabel = variantLabel(lastHit);
  const lastName = lastLabel?.sku ?? last?.code ?? "";
  const errors = q.items.filter((i) => i.status === "error");

  return (
    <div className="m7-stack">
      <div className="m7-scanbox">
        <Label htmlFor="mo-scan">Quét barcode hoặc gõ mã</Label>
        <Input
          id="mo-scan"
          className="stk-scan"
          placeholder="Quét hoặc gõ SKU rồi Enter"
          inputMode="text"
          autoComplete="off"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
          onKeyDown={onKey}
        />
      </div>

      {errors.map((e) => (
        <ScanError
          key={e.id}
          item={e}
          onPick={(sku) => {
            q.dismiss(e.id);
            lookup(sku);
            q.enqueue(sku, e.by);
          }}
          onClose={() => {
            q.dismiss(e.id);
          }}
        />
      ))}

      {last?.result !== undefined && last.result !== null && (
        <div className="stk-last">
          <div className="stk-between">
            <span className="small muted">{`Vừa quét · ${last.code}`}</span>
            <span className="xs ok-text">Đã lưu</span>
          </div>
          {lastLabel !== null && (
            <div>
              <span className="stk-nm bold">{lastLabel.name}</span>
              <br />
              <span className="small">{`${lastLabel.opt} · ${lastLabel.sku}`}</span>
            </div>
          )}
          <div className="stk-between">
            <span className="stk-big">{last.result.counted}</span>
            <span className="small muted">Tổng của mọi người đếm.</span>
          </div>
          <div className="big-acts">
            <Button
              variant="secondary"
              aria-label={`Bớt 1 ${lastName}`}
              onClick={() => {
                q.enqueue(last.code, -1);
              }}
            >
              −1
            </Button>
            <Button
              variant="primary"
              aria-label={`Thêm 1 ${lastName}`}
              onClick={() => {
                q.enqueue(last.code, 1);
              }}
            >
              +1
            </Button>
          </div>
          <p className="small muted">
            Quét lại cùng mã để cộng 1; quét thừa thì bấm −1. Nhiều người đếm cùng mã thì số cộng dồn, không ghi đè
            nhau.
          </p>
        </div>
      )}
    </div>
  );
}

/** Danh sách "Vừa quét" (mới nhất trên đầu), mỗi dòng một trạng thái gửi. */
export function RecentScans({ s }: { s: ScanSession }) {
  if (s.q.items.length === 0) return null;
  return (
    <div className="m7-stack">
      <h3>Vừa quét</h3>
      <div>
        {s.q.items.slice(0, RECENT).map((i) => (
          <RecentRow key={i.id} item={i} hit={s.hits.get(i.code) ?? undefined} />
        ))}
      </div>
    </div>
  );
}

function ScanError(props: { item: ScanItem; onPick: (sku: string) => void; onClose: () => void }) {
  const { item, onPick, onClose } = props;
  const close = { label: "Đóng", onClick: onClose };
  if (item.errorCode === "unknown_code") {
    return (
      <Notice tone="err" title={`Không thấy mã ${item.code}.`} action={close}>
        Mã này không có trong danh mục. Kiểm lại tem, hoặc gõ SKU. Không cộng gì.
      </Notice>
    );
  }
  if (item.errorCode === "ambiguous_code" && item.candidates !== null && item.candidates.length > 0) {
    return (
      <Notice tone="warn" title={`Mã ${item.code} có ở ${String(item.candidates.length)} người bán.`} action={close}>
        {`Chọn đúng món đang cầm để cộng ${String(Math.abs(item.by))}:`}
        <span className="m7-cands">
          {item.candidates.map((c) => (
            <span className="m7-cand" key={c.variantId}>
              <span>
                <b>{c.sku}</b>
                <br />
                <span className="small muted">{`Người bán …${c.sellerId.slice(-6)}`}</span>
              </span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  onPick(c.sku);
                }}
              >
                {`${item.by < 0 ? "Bớt" : "Cộng"} ${String(Math.abs(item.by))}`}
              </Button>
            </span>
          ))}
        </span>
      </Notice>
    );
  }
  return (
    <Notice tone="err" title={item.by < 0 ? "Không bớt được." : "Không cộng được."} action={close}>
      {item.message ?? ""}
    </Notice>
  );
}

function RecentRow({ item, hit }: { item: ScanItem; hit: VariantSearchHit | undefined }) {
  const label = variantLabel(hit);
  const state =
    item.status === "saved"
      ? `Đã lưu · ${String(item.result?.counted ?? "")}`
      : item.status === "sending"
        ? `Đang gửi · ${scanLabel(item.by)}`
        : item.status === "waiting"
          ? `Chờ gửi · ${scanLabel(item.by)}`
          : `Chưa cộng · ${scanLabel(item.by)}`;
  const wait = item.status === "waiting" || item.status === "sending";
  return (
    <div className={wait ? "m7-qrow is-wait" : "m7-qrow"}>
      <div className="m7-qmain">
        <span className="stk-sku">{label?.sku ?? item.code}</span>
        <span className="stk-nm">{label === null ? "" : `${label.name} · ${label.opt}`}</span>
      </div>
      {wait ? (
        <StatusChip tone="new">{state}</StatusChip>
      ) : (
        <span className={item.status === "saved" ? "xs ok-text" : "xs err-text"}>{state}</span>
      )}
    </div>
  );
}
