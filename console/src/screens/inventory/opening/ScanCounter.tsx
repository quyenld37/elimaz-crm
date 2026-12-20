// Đếm bằng quét mã của phiên mở sổ (Task 273, HV03–HV05; Task 641; Task 729 làm lại trên khung). Hàng đợi quét nằm ở màn
// (useScanSession) để băng "Mất mạng" lên đầu trang; ScanPanel (ô quét, mã vừa quét, lỗi quét) và RecentScans (danh sách
// vừa quét) dùng chung một phiên quét. Mỗi lần quét gửi ngay một lần cộng +1 (useScanQueue: khóa riêng, mất mạng thì chờ
// và gửi lại cùng khóa); nút −1 sửa quét thừa; không có ô gõ số. Số to là số máy chủ trả sau lần cộng.
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { incrementStocktakeLine, searchVariants, type VariantSearchHit } from "../../../api";
import { unwrap } from "../../../app/errors";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Code, ErrorLine, OneLine, StatusBadge } from "../../../shared/khung";
import { matchHit } from "../stocktakeRules";
import { scanLabel } from "./openingRules";
import { useScanQueue, type ScanItem, type ScanQueue } from "./useScanQueue";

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

/** Băng đầu trang khi mất mạng: số lần quét chờ gửi. */
export function OfflineScans({ s }: { s: ScanSession }) {
  if (!s.q.offline) return null;
  return (
    <Alert role="status" className="border-st-amber-line bg-st-amber-bg">
      <AlertTitle>{`Mất mạng · ${String(s.q.waiting)} lần quét đang chờ gửi.`}</AlertTitle>
      <AlertDescription>
        Cứ quét tiếp. Có mạng lại máy tự gửi đúng các lần quét đó, không đếm trùng. Đừng đóng trang khi còn lần chờ gửi.
      </AlertDescription>
    </Alert>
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
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="mo-scan">Quét barcode hoặc gõ mã</Label>
        <Input
          id="mo-scan"
          className="h-12 text-lg"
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
        <section aria-label="Mã vừa quét" className="flex min-w-0 flex-col gap-2 rounded-lg border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <OneLine className="text-sm text-muted-foreground" text={`Vừa quét · ${last.code}`} />
            <span className="shrink-0 text-xs text-st-green-fg">Đã lưu</span>
          </div>
          {lastLabel !== null && (
            <div className="flex min-w-0 flex-col">
              <OneLine className="font-medium" text={lastLabel.name} />
              <OneLine className="text-sm" text={`${lastLabel.opt} · ${lastLabel.sku}`} />
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-3xl font-semibold tabular-nums" aria-label="Số đếm">
              {last.result.counted}
            </span>
            <span className="text-sm text-muted-foreground">Tổng của mọi người đếm.</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              size="lg"
              aria-label={`Bớt 1 ${lastName}`}
              onClick={() => {
                q.enqueue(last.code, -1);
              }}
            >
              −1
            </Button>
            <Button
              size="lg"
              aria-label={`Thêm 1 ${lastName}`}
              onClick={() => {
                q.enqueue(last.code, 1);
              }}
            >
              +1
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            Quét lại cùng mã để cộng 1; quét thừa thì bấm −1. Nhiều người đếm cùng mã thì số cộng dồn, không ghi đè
            nhau.
          </p>
        </section>
      )}
    </div>
  );
}

/** Danh sách "Vừa quét" (mới nhất trên đầu), mỗi dòng một trạng thái gửi. */
export function RecentScans({ s }: { s: ScanSession }) {
  if (s.q.items.length === 0) return null;
  return (
    <section aria-label="Vừa quét" className="flex min-w-0 flex-col gap-2">
      <h3 className="font-semibold">Vừa quét</h3>
      <ul className="flex min-w-0 flex-col divide-y">
        {s.q.items.slice(0, RECENT).map((i) => (
          <RecentRow key={i.id} item={i} hit={s.hits.get(i.code) ?? undefined} />
        ))}
      </ul>
    </section>
  );
}

function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="outline" onClick={onClick}>
      Đóng
    </Button>
  );
}

function ScanError(props: { item: ScanItem; onPick: (sku: string) => void; onClose: () => void }) {
  const { item, onPick, onClose } = props;
  if (item.errorCode === "unknown_code") {
    return (
      <ErrorLine
        text={`Không thấy mã ${item.code}.`}
        action={
          <>
            <p>Mã này không có trong danh mục. Kiểm lại tem, hoặc gõ SKU. Không cộng gì.</p>
            <CloseButton onClick={onClose} />
          </>
        }
      />
    );
  }
  if (item.errorCode === "ambiguous_code" && item.candidates !== null && item.candidates.length > 0) {
    return (
      <Alert>
        <AlertTitle>{`Mã ${item.code} có ở ${String(item.candidates.length)} người bán.`}</AlertTitle>
        <AlertDescription>
          <p>{`Chọn đúng món đang cầm để cộng ${String(Math.abs(item.by))}:`}</p>
          <ul className="flex w-full flex-col gap-2">
            {item.candidates.map((c) => (
              <li className="flex min-w-0 items-center justify-between gap-2" key={c.variantId}>
                <span className="flex min-w-0 flex-col">
                  <Code cut>{c.sku}</Code>
                  <span className="text-sm text-muted-foreground">{`Người bán …${c.sellerId.slice(-6)}`}</span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    onPick(c.sku);
                  }}
                >
                  {`${item.by < 0 ? "Bớt" : "Cộng"} ${String(Math.abs(item.by))}`}
                </Button>
              </li>
            ))}
          </ul>
          <CloseButton onClick={onClose} />
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <ErrorLine
      text={item.by < 0 ? "Không bớt được." : "Không cộng được."}
      action={
        <>
          {item.message !== null && <p>{item.message}</p>}
          <CloseButton onClick={onClose} />
        </>
      }
    />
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
    <li className="flex min-w-0 items-center gap-3 py-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <Code cut>{label?.sku ?? item.code}</Code>
        {label !== null && <OneLine className="text-sm" text={`${label.name} · ${label.opt}`} />}
      </span>
      {wait ? (
        <StatusBadge hue="amber">{state}</StatusBadge>
      ) : (
        <span className={item.status === "saved" ? "text-xs text-st-green-fg" : "text-xs text-destructive"}>
          {state}
        </span>
      )}
    </li>
  );
}
