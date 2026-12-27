// Tab Cần xem (plan docs/plan/ctv.md việc 4, 11): bốn nhóm việc, nhóm trống thì ẩn. Đơn máy giữ: Cho tính (hỏi lại) hoặc
// Không tính (bắt nhập lý do); người khác xử lý trước thì nói ai, lúc nào, lý do rồi tải lại.
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Ban, BadgeCheck, ChevronDown, CircleCheckBig, Scale } from "lucide-react";
import { toast } from "sonner";
import {
  getAffiliateOrderAttribution,
  reviewAffiliateAttribution,
  type Attribution,
  type ReviewAttributionRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  failToast,
  formatDateTime,
  isConflict,
  orderSlots,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { BuyerOrders } from "./BuyerOrders";
import { RequestRows } from "./ChangeRequests";
import { handledText, reasonError, reasonText } from "./commissionRules";
import { CtvLink, OrderLink } from "./ledgerLinks";
import { newErrorText } from "./requestRules";
import type { Review } from "./useReview";

interface Picked {
  item: Attribution;
  release: boolean;
}

export function ReviewList({ review, onTop }: { review: Review; onTop: boolean }) {
  const { held, missing, requests, reconcile, heldRows, missingRows, mismatch, locked } = review;
  const { can } = usePerms();
  const manage = can("affiliate.attribution.manage");
  const release = can("affiliate.attribution.release");
  const [shown, setShown] = useState<string | null>(null);
  const [picked, setPicked] = useState<Picked | null>(null);
  const slots = orderSlots();
  const loading =
    (held.data === undefined && !held.isError) ||
    (missing.data === undefined && !missing.isError) ||
    (requests.data === undefined && !requests.isError) ||
    (reconcile.data === undefined && !reconcile.isError);
  const failed = held.isError || missing.isError || requests.isError || reconcile.isError;
  const nothing =
    !loading &&
    !failed &&
    heldRows.length === 0 &&
    missingRows.length === 0 &&
    requests.data.items.length === 0 &&
    mismatch === null;

  return (
    <>
      {nothing ? (
        <Card className="py-0">
          <EmptyBlock icon={CircleCheckBig} title="Không có gì cần xem" />
        </Card>
      ) : loading ? (
        <Card className="p-4" role="status" aria-label="Đang tải">
          <LoadingLines n={6} />
        </Card>
      ) : (
        <div className="flex flex-col gap-4 md:gap-6">
          {requests.data === undefined ? (
            <Card className="py-0">
              <ErrorBlock error={requests.error} what="đề nghị chờ duyệt" onRetry={() => void requests.refetch()} />
            </Card>
          ) : (
            requests.data.items.length > 0 && (
              <Section title="Chờ người thứ hai duyệt" className="p-0">
                <RequestRows items={requests.data.items} total={requests.data.total} />
              </Section>
            )
          )}
          {held.data === undefined ? (
            <Card className="py-0">
              <ErrorBlock error={held.error} what="đơn máy giữ" onRetry={() => void held.refetch()} />
            </Card>
          ) : (
            heldRows.length > 0 && (
              <Group
                title="Đơn máy giữ"
                more={held.hasNextPage}
                busy={held.isFetchingNextPage}
                onMore={() => void held.fetchNextPage()}
              >
                {heldRows.map((a) => (
                  <li key={a.id} className="flex flex-col gap-3 p-4">
                    <div className="flex flex-col gap-3 @3xl:flex-row @3xl:items-center">
                      <div className="grid min-w-0 flex-1 gap-x-4 gap-y-2 @3xl:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_8rem]">
                        <div>
                          <OrderLink id={a.orderId} code={a.orderCode} />
                          <div className="text-xs text-foreground-mid tabular-nums">
                            {formatDateTime(a.attributedAt)}
                          </div>
                        </div>
                        <CtvLink id={a.affiliateId} name={a.affiliateName} code={a.affiliateCode} />
                        <div className="font-semibold text-st-amber-fg">{reasonText(a.reviewReason)}</div>
                        <div className="@3xl:text-right">
                          <span className="text-xs text-foreground-mid @3xl:block">Giá trị đơn </span>
                          {a.grandTotal === undefined ? "—" : <Money value={a.grandTotal} className="font-semibold" />}
                        </div>
                      </div>
                      {(manage || release) && (
                        <div className="flex gap-2 @3xl:shrink-0">
                          {manage && (
                            <Button
                              variant="outline"
                              className="h-9 max-md:h-11 max-md:flex-1"
                              onClick={() => {
                                setPicked({ item: a, release: false });
                              }}
                            >
                              <Ban /> Không tính
                            </Button>
                          )}
                          {release && (
                            <Button
                              variant="outline"
                              className="h-9 max-md:h-11 max-md:flex-1"
                              onClick={() => {
                                setPicked({ item: a, release: true });
                              }}
                            >
                              <BadgeCheck /> Cho tính
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                    <Button
                      variant="link"
                      className="h-auto self-start p-0 max-md:min-h-9"
                      aria-expanded={shown === a.id}
                      onClick={() => {
                        setShown(shown === a.id ? null : a.id);
                      }}
                    >
                      <ChevronDown className={shown === a.id ? "rotate-180" : ""} />
                      {shown === a.id ? "Ẩn các đơn cùng người nhận" : "Xem các đơn cùng người nhận"}
                    </Button>
                    {shown === a.id && <BuyerOrders id={a.id} />}
                  </li>
                ))}
              </Group>
            )
          )}
          {missing.data === undefined ? (
            <Card className="py-0">
              <ErrorBlock
                error={missing.error}
                what="hoa hồng chưa có quy tắc"
                onRetry={() => void missing.refetch()}
              />
            </Card>
          ) : (
            missingRows.length > 0 && (
              <Group
                title="Hoa hồng chưa có quy tắc"
                text="Khoản này chưa có số tiền. Xử lý bằng điều chỉnh số dư có lý do trong hồ sơ CTV."
                aside={
                  <Button asChild variant="outline" className="h-9">
                    <Link to="/ctv/cai-dat?tab=quy-tac">
                      <Scale /> Mở quy tắc
                    </Link>
                  </Button>
                }
                more={missing.hasNextPage}
                busy={missing.isFetchingNextPage}
                onMore={() => void missing.fetchNextPage()}
              >
                {missingRows.map((c) => (
                  <li key={c.id} className="grid gap-2 p-4 @3xl:grid-cols-[9rem_minmax(0,1fr)_minmax(0,2fr)_10rem]">
                    <div>
                      <OrderLink id={c.orderId} code={c.orderCode} />
                      <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(c.createdAt)}</div>
                    </div>
                    <CtvLink id={c.affiliateId} name={c.affiliateName} code={c.affiliateCode} />
                    <div className="min-w-0">
                      <div className="line-clamp-2">{c.productName}</div>
                      <div className="text-xs text-foreground-mid tabular-nums">SL {c.quantity}</div>
                    </div>
                    <div className="@3xl:text-right">
                      <span className="text-xs text-foreground-mid @3xl:block">Tiền tính hoa hồng </span>
                      <Money value={c.eligibleAmount} className="font-semibold" />
                    </div>
                  </li>
                ))}
              </Group>
            )
          )}
          {reconcile.data === undefined ? (
            <Card className="py-0">
              <ErrorBlock error={reconcile.error} what="kết quả đối soát" onRetry={() => void reconcile.refetch()} />
            </Card>
          ) : (
            mismatch !== null && (
              <Group
                title="Sổ lệch"
                text={`Đối soát lúc ${formatDateTime(mismatch.ranAt)} thấy lệch.${locked ? " Kỳ chi đang bị khóa." : ""}`}
                aside={
                  <Button asChild variant="outline" className="h-9">
                    <Link to="/ctv/cai-dat?tab=doi-soat">Sang đối soát</Link>
                  </Button>
                }
              >
                {mismatch.findings.map((f, i) => (
                  <li key={f.refId} className="flex flex-wrap items-baseline gap-x-6 gap-y-1 p-4">
                    <span className="font-semibold">Chỗ lệch {i + 1}</span>
                    <span>
                      Đang là <Money value={f.got} className="font-semibold" />
                    </span>
                    <span>
                      Phải là <Money value={f.want} className="font-semibold" />
                    </span>
                  </li>
                ))}
              </Group>
            )
          )}
        </div>
      )}
      {picked !== null && (
        <ReviewPopup
          {...picked}
          onClose={() => {
            setPicked(null);
          }}
        />
      )}
      {onTop && slots !== undefined && (
        <slots.Peek
          ids={[
            ...heldRows.map((a) => a.orderId),
            ...(requests.data?.items ?? []).flatMap((r) => (r.orderId === undefined ? [] : [r.orderId])),
          ]}
        />
      )}
    </>
  );
}

function Group({
  title,
  text,
  aside,
  more = false,
  busy = false,
  onMore,
  children,
}: {
  title: string;
  text?: string;
  aside?: ReactNode;
  more?: boolean;
  busy?: boolean;
  onMore?: () => void;
  children: ReactNode;
}) {
  return (
    <Section title={title} {...(aside === undefined ? {} : { aside })} className="p-0">
      {text !== undefined && <p className="border-b px-4 py-2 text-foreground-mid">{text}</p>}
      {/* Xếp cột theo bề rộng khối: máy tính bảng còn thanh menu bên trái nên khối hẹp hơn màn. */}
      <ul className="@container divide-y">{children}</ul>
      {more && (
        <div className="border-t p-3 text-center">
          <Button variant="outline" disabled={busy} onClick={onMore}>
            Xem thêm
          </Button>
        </div>
      )}
    </Section>
  );
}

function ReviewPopup({ item, release, onClose }: Picked & { onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [handled, setHandled] = useState<string | null>(null);
  const [current, setCurrent] = useState(item);
  const qc = useQueryClient();
  const leave = useLeaveGuard("Cần xem");
  leave.setDirty(reason !== "" && handled === null);
  const write = useWriteAction((key, body: ReviewAttributionRequest & { id: string }) => {
    const { id, ...data } = body;
    return unwrap(reviewAffiliateAttribution({ path: { id }, body: data, headers: { "Idempotency-Key": key } }));
  });
  const busy = write.pending;
  // Xong rồi thì không nhận thêm: cú bấm thứ hai còn trúng nút sẽ gửi lại bằng khóa mới.
  const done = useRef(false);
  const error = release ? undefined : reasonError(reason);
  const title = release ? "Cho tính đơn này?" : "Không tính đơn này?";
  const [problem, setProblem] = useState<string | null>(null);

  const save = async () => {
    if (done.current) return;
    setTried(true);
    if (error !== undefined) return;
    setProblem(null);
    const note = reason.trim();
    const r = await write.run({
      id: current.id,
      version: current.version,
      release,
      ...(release || note === "" ? {} : { reason: note }),
    });
    const refresh = () => qc.invalidateQueries({ queryKey: queryKey("affiliate") });
    if (r.ok) {
      done.current = true;
      toast.success(release ? "Đã cho tính" : "Đã ghi không tính");
      void refresh();
      onClose();
      return;
    }
    const stale = isConflict(r.error) || (r.error instanceof ApiError && r.error.code === "invalid_transition");
    if (!stale) {
      failToast("Chưa xử lý được đơn", newErrorText(r.error) ?? r.error);
      return;
    }
    // Đơn đã đổi ở máy chủ: đọc lại để nói ai đã xử lý.
    const latest = await unwrap(getAffiliateOrderAttribution({ path: { orderId: current.orderId } })).catch(() => null);
    void refresh();
    if (latest !== null && latest.reviewStatus !== "held") {
      done.current = true;
      setHandled(handledText(latest));
      return;
    }
    if (latest !== null) setCurrent(latest);
    setProblem(
      isConflict(r.error)
        ? "Đơn vừa đổi, đã tải bản mới. Xem lại rồi bấm lần nữa."
        : "Chưa xử lý được từ đơn này. Đơn đổi hàng thì xử lý ở đơn gốc; CTV đã xóa thì chỉ còn Không tính.",
    );
  };

  const message = problem ?? newErrorText(write.error) ?? write.message;
  const close = () => {
    leave.guard(onClose);
  };
  return (
    <>
      <Popup
        icon={release ? BadgeCheck : Ban}
        tone={release ? "primary" : "danger"}
        title={title}
        text={release ? "Đơn được tính hoa hồng cho CTV này" : "CTV không được hoa hồng của đơn này"}
        busy={busy}
        onClose={close}
      >
        <PopupBody className="gap-3">
          <div className="rounded-lg bg-muted px-3 py-2">
            <div className="font-semibold tabular-nums">
              {current.orderCode} · {current.affiliateName}
            </div>
            <div className="text-foreground-mid">{reasonText(item.reviewReason)}</div>
          </div>
          {!release && (
            <Field className="gap-1.5" data-invalid={tried && error !== undefined}>
              <FieldLabel htmlFor="ctv-ly-do-khong-tinh">Lý do *</FieldLabel>
              <Textarea
                id="ctv-ly-do-khong-tinh"
                rows={3}
                maxLength={500}
                placeholder="VD: Đã gọi khách, đơn do CTV tự đặt"
                aria-invalid={tried && error !== undefined}
                disabled={busy || handled !== null}
                value={reason}
                onChange={(e) => {
                  setReason(e.target.value);
                }}
              />
              {tried && error !== undefined && <FieldError>{error}</FieldError>}
            </Field>
          )}
          {handled !== null ? (
            <PopupError>{handled}</PopupError>
          ) : (
            message !== null && <PopupError>{message}</PopupError>
          )}
        </PopupBody>
        <PopupFooter
          confirm={release ? "Cho tính" : "Không tính"}
          icon={release ? BadgeCheck : Ban}
          danger={!release}
          busy={busy}
          disabled={handled !== null}
          onCancel={close}
          onConfirm={() => void save()}
        />
      </Popup>
      {leave.ask}
    </>
  );
}
