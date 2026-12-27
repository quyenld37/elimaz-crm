// Gắn một đơn cho CTV (plan docs/plan/ctv.md việc 11): chọn đơn, ghi lý do rồi Gửi duyệt; Chủ shop gắn được ngay. Máy chủ
// chỉ nhận đơn website.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link2, X } from "lucide-react";
import {
  createAffiliateChangeRequest,
  getAffiliateOrderAttribution,
  listOrders,
  type Attribution,
  type CreateAffiliateChangeRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { INPUT, Money, Suggest, formatDate, useDebounced, usePerms } from "../../shared/khung";
import { ActPopup, Note, useAct, type PopupProps } from "./AffiliateActions";
import { reasonText } from "./commissionRules";
import { longReasonError } from "./requestRules";

/** Đơn đang tính cho ai; `block`: vì sao không gắn được từ đây. */
function stateOf(a: Attribution | null, affiliateId: string, owner: boolean): { text: string; block: boolean } {
  if (a === null) return { text: "Đơn này chưa gắn CTV nào.", block: false };
  if (a.reviewStatus === "held") return { text: "Đơn này đang được giữ. Xử lý ở Cần xem trước.", block: true };
  if (a.reviewStatus === "rejected")
    return { text: `Đơn này đang không được tính: ${reasonText(a.reviewReason)}.`, block: false };
  if (a.affiliateId === affiliateId) return { text: "Đơn này đã tính cho CTV này rồi.", block: true };
  return {
    text: `Đơn này đang tính cho ${a.affiliateName} (${a.affiliateCode}). ${owner ? "Gắn xong" : "Duyệt xong"} thì chuyển sang CTV này.`,
    block: false,
  };
}

export function AttachPopup(p: PopupProps) {
  const affiliateId = p.detail.affiliate.id;
  const { owner } = usePerms();
  const [text, setText] = useState("");
  const [order, setOrder] = useState<{ id: string; code: string } | null>(null);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const q = useDebounced(text.trim());
  const hits = useQuery({
    queryKey: queryKey("order", "list", { q, channel: ["web"], limit: 10 }),
    enabled: q.length >= 3,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listOrders({ query: { q, channel: ["web"], limit: 10 } })),
  });
  const orderId = order?.id ?? "";
  const now = useQuery({
    queryKey: queryKey("affiliate", "attributions", "by-order", orderId),
    enabled: order !== null,
    queryFn: () =>
      unwrap(getAffiliateOrderAttribution({ path: { orderId } })).catch((e: unknown) => {
        // 404: đơn chưa gắn CTV nào.
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }),
  });
  const act = useAct(
    (key, body: CreateAffiliateChangeRequest) =>
      unwrap(createAffiliateChangeRequest({ body, headers: { "Idempotency-Key": key } })),
    (r) => (r.status === "approved" ? "Đã gắn đơn cho CTV" : "Đã gửi duyệt. Người khác duyệt xong mới tính cho CTV"),
    owner ? "Chưa gắn được đơn" : "Chưa gửi duyệt được",
    p.onClose,
  );
  const state = now.data === undefined ? null : stateOf(now.data, affiliateId, owner);
  const reasonError = longReasonError(reason);
  const orderError = tried && order === null ? "Chọn một đơn trong danh sách" : undefined;
  return (
    <ActPopup
      {...p}
      icon={Link2}
      title="Gắn vào đơn"
      text={owner ? "Hoa hồng của đơn tính cho CTV này" : "Cần người khác duyệt mới có hiệu lực"}
      dirty={order !== null || text !== "" || reason !== ""}
      busy={act.busy}
      error={act.message}
      confirm={owner ? "Gắn CTV" : "Gửi duyệt"}
      disabled={order !== null && (state === null || state.block || now.isFetching)}
      onConfirm={() => {
        setTried(true);
        if (order === null || state === null || state.block || reasonError !== undefined) return;
        void act.run({
          kind: "attribution",
          affiliateId,
          orderId: order.id,
          ...(now.data === null || now.data === undefined ? {} : { attributionVersion: now.data.version }),
          reason: reason.trim(),
        });
      }}
    >
      <Field className="gap-1.5" data-invalid={orderError !== undefined}>
        <FieldLabel htmlFor="ctv-don">Đơn website *</FieldLabel>
        {order === null ? (
          <Suggest
            id="ctv-don"
            look="search"
            className={INPUT}
            placeholder="Tìm mã đơn, SĐT hoặc tên khách"
            aria-invalid={orderError !== undefined}
            disabled={act.busy}
            value={text}
            onValue={setText}
            items={q.length < 3 || hits.isError ? undefined : hits.data?.items}
            loading={q.length >= 3 && hits.isFetching}
            empty="Không có đơn website nào khớp"
            itemKey={(o) => o.id}
            render={(o) => (
              <span className="flex w-full min-w-0 items-baseline justify-between gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold tabular-nums">{o.code}</span>
                  <span className="block truncate text-xs text-foreground-mid">
                    {o.customerName} · {formatDate(o.createdAt)}
                  </span>
                </span>
                <Money value={o.grandTotal} />
              </span>
            )}
            onPick={(o) => {
              setOrder({ id: o.id, code: o.code });
              setText("");
            }}
          />
        ) : (
          <div className="flex min-h-9 items-center gap-2 rounded-lg border border-input bg-muted py-1 pr-1 pl-3 max-md:min-h-11">
            <span className="min-w-0 flex-1 font-semibold tabular-nums">{order.code}</span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Chọn đơn khác"
              disabled={act.busy}
              onClick={() => {
                setOrder(null);
              }}
            >
              <X />
            </Button>
          </div>
        )}
        {hits.isError && order === null && <FieldError>Chưa tìm được đơn. Gõ lại để thử.</FieldError>}
        {orderError !== undefined && <FieldError>{orderError}</FieldError>}
        {order !== null &&
          (now.isError ? (
            <FieldError>
              Chưa đọc được đơn đang tính cho ai.{" "}
              <Button variant="link" className="h-auto p-0" onClick={() => void now.refetch()}>
                Thử lại
              </Button>
            </FieldError>
          ) : (
            <p className={state?.block === true ? "text-st-red-fg" : "text-foreground-mid"} aria-live="polite">
              {state?.text ?? "Đang xem đơn này tính cho ai…"}
            </p>
          ))}
      </Field>
      <Note
        id="ctv-ly-do-gan"
        label="Lý do *"
        placeholder="VD: Khách quên nhập mã, CTV gửi ảnh chat"
        help="Ít nhất 10 chữ."
        max={500}
        disabled={act.busy}
        value={reason}
        error={tried ? reasonError : undefined}
        onChange={setReason}
      />
    </ActPopup>
  );
}
