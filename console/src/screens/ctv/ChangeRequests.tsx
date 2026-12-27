// Đề nghị cần người thứ hai duyệt: gắn CTV cho đơn, cộng số dư (plan docs/plan/ctv.md việc 11). Dùng ở Cần xem và ở hồ
// sơ CTV. Duyệt, từ chối, hủy: người khác xử lý trước thì nói ai, lúc nào.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { BadgeCheck, Ban, Undo2 } from "lucide-react";
import { toast } from "sonner";
import {
  cancelAffiliateChangeRequest,
  decideAffiliateChangeRequest,
  getAffiliate,
  listAffiliateChangeRequests,
  type AffiliateChangeRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  failToast,
  formatCount,
  formatDateTime,
  formatMoney,
  orderSlots,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { Note } from "./AffiliateActions";
import { CtvLink, OrderLink } from "./ledgerLinks";
import { buyerText, decideProblem, longReasonError, requestTitle } from "./requestRules";

const MAX = 100;

/** Đề nghị đang chờ, của một CTV hay của cả shop. */
export function useOpenRequests(affiliateId?: string) {
  return useQuery({
    queryKey: queryKey("affiliate", "change-requests", affiliateId ?? ""),
    queryFn: () =>
      unwrap(
        listAffiliateChangeRequests({
          query: { status: "open", limit: MAX, ...(affiliateId === undefined ? {} : { affiliateId }) },
        }),
      ),
  });
}

/** Khối ở hồ sơ CTV; không có đề nghị nào thì ẩn. */
export function OwnRequests({ affiliateId }: { affiliateId: string }) {
  const q = useOpenRequests(affiliateId);
  const slots = orderSlots();
  if (q.data === undefined && q.isError)
    return (
      <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
        Chưa tải được đề nghị đang chờ.{" "}
        <Button
          variant="link"
          className="h-auto p-0 font-semibold text-st-amber-fg underline"
          onClick={() => void q.refetch()}
        >
          Thử lại
        </Button>
      </p>
    );
  if (q.data === undefined || q.data.items.length === 0) return null;
  const { items, total } = q.data;
  return (
    <Section title={`Đề nghị đang chờ duyệt (${formatCount(total)})`} className="p-0">
      <RequestRows items={items} total={total} own />
      {slots !== undefined && <slots.Peek ids={items.flatMap((r) => (r.orderId === undefined ? [] : [r.orderId]))} />}
    </Section>
  );
}

type Act = "approve" | "reject" | "cancel";

export function RequestRows({
  items,
  total,
  own = false,
}: {
  items: readonly AffiliateChangeRequest[];
  total: number;
  /** Trong hồ sơ CTV: không cần nhắc lại tên CTV. */
  own?: boolean;
}) {
  const { userId } = usePerms();
  const [picked, setPicked] = useState<{ item: AffiliateChangeRequest; act: Act } | null>(null);
  return (
    <>
      <ul className="@container divide-y">
        {items.map((r) => (
          <Row
            key={r.id}
            r={r}
            own={own}
            mine={r.requestedBy === userId}
            onAct={(act) => {
              setPicked({ item: r, act });
            }}
          />
        ))}
      </ul>
      {total > items.length && (
        <p className="border-t px-4 py-2 text-foreground-mid">
          Còn {formatCount(total - items.length)} đề nghị nữa. Xử lý bớt thì hiện tiếp.
        </p>
      )}
      {picked !== null && (
        <DecidePopup
          key={picked.item.id}
          {...picked}
          onClose={() => {
            setPicked(null);
          }}
        />
      )}
    </>
  );
}

/** Đơn đang tính cho ai. */
function currentText(r: AffiliateChangeRequest): string {
  if (r.currentAffiliateId === undefined) return "Đơn chưa gắn CTV nào";
  const code = r.currentAffiliateCode === undefined ? "" : ` (${r.currentAffiliateCode})`;
  return `Đang tính cho ${r.currentAffiliateName ?? "CTV khác"}${code}`;
}

function Row({
  r,
  own,
  mine,
  onAct,
}: {
  r: AffiliateChangeRequest;
  own: boolean;
  mine: boolean;
  onAct: (act: Act) => void;
}) {
  const button = "h-9 max-md:h-11 max-md:flex-1";
  return (
    <li className="flex flex-col gap-3 p-4 @3xl:flex-row @3xl:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="grid min-w-0 gap-x-4 gap-y-2 @3xl:grid-cols-[11rem_minmax(0,1fr)_minmax(0,1fr)]">
          <div>
            <div className="font-semibold">{requestTitle(r)}</div>
            <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(r.requestedAt)}</div>
          </div>
          {!own && <CtvLink id={r.affiliateId} name={r.affiliateName} code={r.affiliateCode ?? "Chưa có mã"} />}
          <div className="min-w-0">
            {r.kind === "adjustment" ? (
              <span className="font-semibold tabular-nums">
                +<Money value={r.amount ?? 0} />
              </span>
            ) : (
              <>
                {r.orderId !== undefined && <OrderLink id={r.orderId} code={r.orderCode ?? "Xem đơn"} />}
                <div className="text-xs break-words text-foreground-mid">{currentText(r)}</div>
              </>
            )}
          </div>
        </div>
        <p className="wrap-anywhere">
          <span className="text-foreground-mid">{r.requestedByName} đề nghị: </span>
          {r.reason}
        </p>
        {buyerText(r) !== undefined && (
          <p className={r.overThreshold === true ? "text-st-amber-fg" : "text-foreground-mid"}>{buyerText(r)}</p>
        )}
      </div>
      {r.canDecide ? (
        <div className="flex gap-2 @3xl:shrink-0">
          <Button
            variant="outline"
            className={button}
            onClick={() => {
              onAct("reject");
            }}
          >
            <Ban /> Từ chối
          </Button>
          <Button
            variant="outline"
            className={button}
            onClick={() => {
              onAct("approve");
            }}
          >
            <BadgeCheck /> Duyệt
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 @3xl:shrink-0 @3xl:justify-end">
          <span className="text-foreground-mid max-md:w-full">
            {mine ? "Chờ người khác duyệt" : "Chờ người có quyền duyệt"}
          </span>
          {mine && (
            <Button
              variant="outline"
              className={button}
              onClick={() => {
                onAct("cancel");
              }}
            >
              <Undo2 /> Hủy đề nghị
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

const TEXT: Readonly<Record<Act, { title: string; confirm: string; done: string; failed: string }>> = {
  approve: { title: "Duyệt đề nghị?", confirm: "Duyệt", done: "Đã duyệt đề nghị", failed: "Chưa duyệt được" },
  reject: { title: "Từ chối đề nghị?", confirm: "Từ chối", done: "Đã từ chối đề nghị", failed: "Chưa từ chối được" },
  cancel: { title: "Hủy đề nghị?", confirm: "Hủy đề nghị", done: "Đã hủy đề nghị", failed: "Chưa hủy được đề nghị" },
};
const ICON = { approve: BadgeCheck, reject: Ban, cancel: Undo2 } as const;

/** Bấm xong thì chuyện gì xảy ra. */
function effect(r: AffiliateChangeRequest, act: Act): string {
  if (act !== "approve")
    return r.kind === "adjustment"
      ? "Số dư của CTV giữ nguyên"
      : r.currentAffiliateId === undefined
        ? "Đơn vẫn không gắn CTV nào"
        : `Đơn vẫn tính cho ${r.currentAffiliateName ?? "CTV cũ"}`;
  return r.kind === "adjustment"
    ? `Cộng ngay ${formatMoney(r.amount ?? 0)} vào số dư được duyệt`
    : `Hoa hồng của đơn tính cho ${r.affiliateName}`;
}

function DecidePopup({ item, act, onClose }: { item: AffiliateChangeRequest; act: Act; onClose: () => void }) {
  const qc = useQueryClient();
  const [current, setCurrent] = useState(item);
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const [problem, setProblem] = useState<{ text: string; done: boolean } | null>(null);
  const leave = useLeaveGuard("Đề nghị");
  leave.setDirty(note !== "" && problem?.done !== true);
  const write = useWriteAction((key, b: { id: string; version: number; note: string; buyerTotal?: number }) =>
    unwrap(
      act === "cancel"
        ? cancelAffiliateChangeRequest({
            path: { id: b.id },
            body: { version: b.version },
            headers: { "Idempotency-Key": key },
          })
        : decideAffiliateChangeRequest({
            path: { id: b.id },
            body: {
              decision: act,
              version: b.version,
              ...(b.note === "" ? {} : { note: b.note }),
              ...(b.buyerTotal === undefined ? {} : { buyerTotal: b.buyerTotal }),
            },
            headers: { "Idempotency-Key": key },
          }),
    ),
  );
  // Xong rồi thì không nhận thêm: cú bấm thứ hai còn trúng nút sẽ gửi lại bằng khóa mới.
  const finished = useRef(false);
  const text = TEXT[act];
  const error = act === "reject" ? longReasonError(note) : undefined;

  const save = async () => {
    if (finished.current) return;
    setTried(true);
    if (error !== undefined) return;
    setProblem(null);
    const r = await write.run({
      id: current.id,
      version: current.version,
      note: act === "reject" ? note.trim() : "",
      ...(act === "approve" && current.buyerTotal !== undefined ? { buyerTotal: current.buyerTotal } : {}),
    });
    const refresh = () => qc.invalidateQueries({ queryKey: queryKey("affiliate") });
    if (r.ok) {
      finished.current = true;
      toast.success(text.done, { description: effect(current, act) });
      void refresh();
      onClose();
      return;
    }
    // Đọc lại để nói đúng vì sao: ai đã xử lý, CTV còn hoạt động không.
    const [list, ctv] = await Promise.all([
      unwrap(
        listAffiliateChangeRequests({
          query: {
            affiliateId: current.affiliateId,
            limit: MAX,
            ...(current.orderId === undefined ? {} : { orderId: current.orderId }),
          },
        }),
      ).catch(() => null),
      unwrap(getAffiliate({ path: { id: current.affiliateId } })).catch(() => null),
    ]);
    const latest = list?.items.find((x) => x.id === current.id) ?? null;
    const why = decideProblem(r.error, current, latest, ctv?.affiliate.status);
    if (latest?.status === "open") setCurrent(latest);
    if (why?.done === true) finished.current = true;
    setProblem(why ?? null);
    failToast(text.failed, why?.text ?? r.error);
    void refresh();
  };
  const close = () => {
    leave.guard(onClose);
  };
  const message = problem?.text ?? write.message;
  return (
    <>
      <Popup
        icon={ICON[act]}
        tone={act === "approve" ? "primary" : act === "reject" ? "danger" : "warning"}
        title={text.title}
        text={effect(current, act)}
        busy={write.pending}
        onClose={close}
      >
        <PopupBody className="gap-3">
          <div className="rounded-lg bg-muted px-3 py-2">
            <div className="font-semibold break-words tabular-nums">
              {requestTitle(current)}
              {current.kind === "adjustment"
                ? ` · +${formatMoney(current.amount ?? 0)}`
                : current.orderCode !== undefined && ` · ${current.orderCode}`}
            </div>
            <div className="break-words text-foreground-mid tabular-nums">
              {current.affiliateName} · {current.affiliateCode ?? "Chưa có mã"}
            </div>
            {current.kind === "attribution" && (
              <div className="break-words text-foreground-mid">{currentText(current)}</div>
            )}
            <div className="mt-1 wrap-anywhere text-foreground-mid">
              {current.requestedByName}: {current.reason}
            </div>
          </div>
          {act === "approve" &&
            buyerText(current) !== undefined &&
            (current.overThreshold === true ? (
              <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
                {buyerText(current)} Xem đơn và gọi người mua trước khi duyệt.
              </p>
            ) : (
              <p>{buyerText(current)}</p>
            ))}
          {act === "reject" && (
            <Note
              id="ctv-ly-do-tu-choi"
              label="Lý do *"
              placeholder="VD: Đã gọi khách, khách tự tìm shop"
              help="Ít nhất 10 chữ."
              max={500}
              disabled={write.pending || problem?.done === true}
              value={note}
              error={tried ? error : undefined}
              onChange={setNote}
            />
          )}
          {message !== null && <PopupError>{message}</PopupError>}
        </PopupBody>
        <PopupFooter
          cancel={act === "cancel" ? "Quay lại" : "Hủy"}
          confirm={text.confirm}
          icon={ICON[act]}
          danger={act === "reject"}
          busy={write.pending}
          disabled={problem?.done === true}
          onCancel={close}
          onConfirm={() => void save()}
        />
      </Popup>
      {leave.ask}
    </>
  );
}
