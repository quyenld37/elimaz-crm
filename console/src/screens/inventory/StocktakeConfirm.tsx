// Hộp hỏi lại của Bù trừ và Hủy phiếu kiểm. Bấm xác nhận thì đọc lại phiếu trước: ai đó vừa đếm thêm thì hiện số mới
// cho xem lại, không bù trừ ngầm theo số mới. Kèm hộp các đơn bị thiếu hàng sau khi bù trừ.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeftRight, PackageX, Trash2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import {
  applyStocktake,
  cancelStocktake,
  getStocktake,
  type ApplyStocktakeResult,
  type Stocktake,
  type StocktakeLine,
  type StocktakeShortage,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { outcomeUnknown, useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import {
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  formatCount,
  isConflict,
} from "../../shared/khung";
import { STOCKTAKE_STATUS, diffTabs, signed } from "./stocktakeRules";

const read = (id: string) => unwrap(getStocktake({ path: { id } }));
const headers = (key: string) => ({ "Idempotency-Key": key });

export function StocktakeConfirm({
  id,
  kind,
  onClose,
  onDone,
}: {
  id: string;
  kind: "apply" | "cancel";
  onClose: () => void;
  onDone: (stocktake: Stocktake, shortages: StocktakeShortage[]) => void;
}) {
  const qc = useQueryClient();
  // Không nằm dưới chủ đề realtime: số trong hộp không được tự đổi sau lưng người đọc.
  const first = useQuery({
    queryKey: ["stocktake.confirm", id],
    queryFn: () => read(id),
    gcTime: 0,
    staleTime: Infinity,
    refetchOnMount: "always",
  });
  const [shown, setShown] = useState<Stocktake>();
  if (shown === undefined && first.isFetchedAfterMount && first.data !== undefined) setShown(first.data);
  const [changed, setChanged] = useState(false);
  const [checking, setChecking] = useState(false);
  const [readError, setReadError] = useState<unknown>(null);
  const apply = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(applyStocktake({ path: { id: b.id }, body: { version: b.version }, headers: headers(key) })),
  );
  const cancel = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(cancelStocktake({ path: { id: b.id }, body: { version: b.version }, headers: headers(key) })),
  );
  const write = kind === "apply" ? apply : cancel;
  const busy = checking || write.pending;
  const closed = shown !== undefined && shown.status !== "open";

  /** Đọc lại; khác với số đang hiện thì hiện số mới và trả true. */
  const reread = async (before: number) => {
    const fresh = await read(id);
    if (fresh.version === before && fresh.status === "open") return false;
    setShown(fresh);
    setChanged(true);
    void qc.invalidateQueries({ queryKey: queryKey(TOPICS.balance, "stocktake", id) });
    return true;
  };

  const submit = async () => {
    if (shown === undefined) return;
    const body = { id, version: shown.version };
    setReadError(null);
    // Lần trước chưa rõ đã làm chưa: gửi lại y như cũ (cùng khóa), máy chủ trả kết quả đã lưu.
    if (!outcomeUnknown(write.error)) {
      setChecking(true);
      try {
        if (await reread(shown.version)) return;
      } catch (e) {
        setReadError(e);
        return;
      } finally {
        setChecking(false);
      }
    }
    let done: { stocktake: Stocktake; shortages: StocktakeShortage[] };
    if (kind === "apply") {
      const r = await apply.run(body);
      if (!r.ok) return failed(r.error, shown.version);
      const result: ApplyStocktakeResult = r.data;
      done = result;
      toast.success(`Đã bù trừ phiếu ${result.stocktake.code}: ${formatCount(result.adjusted)} mã đổi tồn`);
    } else {
      const r = await cancel.run(body);
      if (!r.ok) return failed(r.error, shown.version);
      done = { stocktake: r.data, shortages: [] };
      toast.success(`Đã hủy phiếu ${r.data.code}`);
    }
    onDone(done.stocktake, done.shortages);
  };
  const failed = async (error: unknown, before: number) => {
    failToast(kind === "apply" ? "Chưa bù trừ được" : "Chưa hủy được phiếu", error);
    if (!isConflict(error)) return;
    write.reset();
    try {
      await reread(before);
    } catch (e) {
      setReadError(e);
    }
  };

  const d = shown === undefined ? undefined : diffTabs(shown.lines);
  const short = shown?.lines.filter((l) => l.delta !== 0 && l.availableAfter < 0).length ?? 0;
  return (
    <Popup
      icon={kind === "apply" ? ArrowLeftRight : Trash2}
      tone={kind === "apply" ? "warning" : "danger"}
      title={kind === "apply" ? "Bù trừ kiểm kho" : "Hủy phiếu kiểm"}
      text={shown === undefined ? "Đang đọc số mới nhất" : `Phiếu ${shown.code}`}
      busy={busy}
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        {shown === undefined || d === undefined ? (
          first.isError ? (
            <>
              <PopupError>{errorMessage(first.error)}</PopupError>
              <Button variant="outline" className="self-start max-md:h-11" onClick={() => void first.refetch()}>
                Tải lại
              </Button>
            </>
          ) : (
            <LoadingLines n={4} />
          )
        ) : (
          <>
            {changed && (
              <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
                {closed
                  ? `Phiếu đã ở trạng thái "${STOCKTAKE_STATUS[shown.status].text}", không làm gì thêm được.`
                  : "Phiếu vừa đổi từ lúc hộp này mở (có người đếm thêm). Dưới đây là số mới, xem lại rồi bấm lần nữa."}
              </p>
            )}
            <p>
              {kind === "apply"
                ? `Chỉ đổi tồn của ${formatCount(shown.lines.length)} sản phẩm có trong phiếu; sản phẩm khác giữ nguyên.`
                : "Tồn không đổi. Phiếu đã hủy thì không đếm tiếp được."}
            </p>
            <dl className="grid grid-cols-2 gap-2">
              <Total label="Thừa" units={signed(d.over)} n={d.tabs.over.length} className="text-st-green-fg" />
              <Total label="Thiếu" units={signed(0 - d.under)} n={d.tabs.under.length} className="text-destructive" />
            </dl>
            {kind === "apply" && short > 0 && (
              <p className="rounded-lg bg-st-orange-bg px-3 py-2 text-st-orange-fg">
                {formatCount(short)} mã sẽ không đủ hàng cho đơn đang giữ. Bù trừ xong sẽ hiện danh sách đơn.
              </p>
            )}
            <p className="font-semibold">Không quay lại được.</p>
          </>
        )}
        {readError !== null && <PopupError>{errorMessage(readError)}</PopupError>}
        {write.message !== null && <PopupError>{write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        cancel="Quay lại"
        confirm={kind === "apply" ? "Bù trừ" : "Hủy phiếu"}
        danger
        busy={busy}
        disabled={shown === undefined || closed}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}

function Total({ label, units, n, className }: { label: string; units: string; n: number; className: string }) {
  return (
    <div className="rounded-lg bg-muted px-3 py-2">
      <dt className="text-small font-semibold text-foreground-mid">{label}</dt>
      <dd>
        <span className={cn("text-base font-semibold tabular-nums", className)}>{units} cái</span>
        <span className="block text-xs text-foreground-mid tabular-nums">{formatCount(n)} mã</span>
      </dd>
    </div>
  );
}

export function ShortageDialog({
  shortages,
  names,
  canOrder,
  onClose,
}: {
  shortages: readonly StocktakeShortage[];
  names: ReadonlyMap<string, StocktakeLine>;
  canOrder: boolean;
  onClose: () => void;
}) {
  return (
    <Popup
      icon={PackageX}
      tone="warning"
      title="Đơn bị thiếu hàng"
      text="Đã bù trừ. Các mã dưới đây không đủ cho đơn đang giữ; đơn chưa bị đổi gì."
      onClose={onClose}
    >
      <PopupBody className="gap-3">
        <ul className="divide-y">
          {shortages.map((s) => {
            const v = names.get(s.variantId);
            return (
              <li key={s.variantId} className="py-2">
                <div className="line-clamp-2 font-semibold [overflow-wrap:anywhere]">{v?.productName ?? "—"}</div>
                <div className="text-xs [overflow-wrap:anywhere] text-foreground-mid">
                  {[v?.color, v?.size, v?.sku].filter(Boolean).join(" · ")}
                </div>
                <div className="text-destructive tabular-nums">Thiếu {formatCount(-s.available)} cái</div>
                {/* Máy chủ bỏ đơn ngoài giới hạn xem của người gọi khỏi danh sách. */}
                {s.orders.length === 0 && (
                  <div className="text-foreground-mid">Đơn đang giữ nằm ngoài phần bạn được xem</div>
                )}
                <ul className="flex flex-wrap gap-x-3">
                  {s.orders.map((o) => (
                    <li key={o.orderId} className="tabular-nums">
                      {canOrder ? (
                        <Link
                          className="text-primary-strong hover:underline"
                          to={`/don?ky=all&don=${encodeURIComponent(o.orderId)}`}
                        >
                          {o.orderCode}
                        </Link>
                      ) : (
                        o.orderCode
                      )}{" "}
                      <span className="text-foreground-mid">giữ {formatCount(o.quantity)}</span>
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </PopupBody>
      <PopupFooter cancel="Đóng" onCancel={onClose} />
    </Popup>
  );
}
