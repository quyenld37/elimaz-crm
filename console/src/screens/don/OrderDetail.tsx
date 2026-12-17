// Chi tiết đơn /don/:id (kế hoạch M2 Task M2-28; mockup docs/mockups/m2/don-chi-tiet.html trạng thái A–F; HV16–HV24).
// Nút hiện theo trạng thái đơn, editScope và quyền trong /api/v1/me; máy chủ vẫn chặn. Nút áp dụng nhưng đang bị chặn
// hiện mờ kèm lý do bằng chữ. Đổi trạng thái và sửa gửi version đã đọc; 409 version_conflict → câu báo và "Tải lại
// đơn", không tự ghi đè. Đơn, lịch sử, phiếu trả chỉ tải lại khi báo hiệu order.changed đúng đơn này.
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import {
  ActionMenu,
  Button,
  DataTable,
  Money,
  ProductThumb,
  Notice,
  PageState,
  Segmented,
  Select,
  TextField,
  type DataColumn,
  PageHeader,
  Stack,
  StatusChip,
  Steps,
  type ActionMenuItem,
  Card,
  Tip,
} from "../../ui";
import {
  addOrderNote,
  getOrderTimeline,
  getReturn,
  listStaff,
  type Order,
  type OrderItem,
  type Return,
  type TimelineItem,
} from "../../api";
import { sendAct, type Act } from "./orderActions";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { displayPhone } from "../len-don/orderRules";
import { manualDiscountBP } from "../len-don/pricing";
import { coverPicture, formatMoney } from "../products/productRules";
import { CancelDialog } from "./CancelDialog";
import { EditOrderDialog } from "./EditOrderDialog";
import { FIELD_TEXT, PENDING_REASON_TEXT, STATUS_TEXT, historyReasonText, rowChip } from "./labels";
import {
  ORDER_TOPIC,
  entityMeta,
  reloadOrder,
  timelineKey,
  useOrder,
  useOrderSettings,
  usePerms,
  useSources,
} from "./orderData";
import { nextStep } from "./orderStep";
import { ReturnDialog } from "./ReturnDialog";
import { ReturnsCard } from "./ReturnsCard";
import { DeliveryStatsBadge } from "../len-don/DeliveryStatsBadge";
import { usePhone } from "../inventory/m7Parts";
import { OrderRefundsCard } from "../payments/OrderRefundsCard";
import { PaymentsBox } from "../payments/PaymentsBox";
import { ShippingPanel } from "../shipping/ShippingPanel";
import { OrderShipmentCards } from "../shipping/Timeline";
import "../len-don/len-don.css";
import "./don.css";

export const TEXT_CONFLICT = "Đơn đã thay đổi, tải lại để xem bản mới.";

// Cột tên chiếm phần còn lại của bảng, cột tiền vừa đủ; điện thoại: thẻ tên + "đơn giá × SL" (trái) + thành tiền (phải).
// Cột "Giảm dòng" chỉ hiện khi có dòng được giảm.
function itemColumns(items: readonly OrderItem[]): DataColumn<OrderItem>[] {
  const hasLineDiscount = items.some((it) => (it.lineDiscount ?? 0) !== 0);
  return [
    {
      key: "sp",
      header: "Sản phẩm",
      width: "100%",
      phone: "title",
      // Ảnh món của dòng (Task 593, getOrder.items[].thumbnail); dòng không có ảnh hiện ô trống "chưa có ảnh".
      cell: (it) => {
        const pic = it.thumbnail === undefined ? undefined : coverPicture(it.thumbnail);
        return (
          <span className="o-line">
            <ProductThumb src={pic?.kind === "ready" ? pic.src : undefined} alt={`Ảnh ${it.sku}`} />
            {/* ux-0312 don-chi-tiet: tên một dòng cắt "…", mã SKU ở dòng phụ. */}
            <span className="o-line-txt">
              <Tip text={it.name}>
                <span className="o-line-nm">{it.name}</span>
              </Tip>
              <span className="small muted num">{it.sku}</span>
            </span>
          </span>
        );
      },
    },
    {
      key: "gia",
      header: "Đơn giá",
      kind: "money",
      phone: "meta",
      cell: (it) => (
        <>
          <Money amount={it.unitPrice} />
          <span className="o-ph-only">{` × ${String(it.qty)}`}</span>
        </>
      ),
    },
    { key: "sl", header: "SL", kind: "number", phone: "hide", cell: (it) => it.qty },
    ...(hasLineDiscount
      ? [
          {
            key: "giam",
            header: "Giảm dòng",
            kind: "money" as const,
            phone: "hide" as const,
            cell: (it: OrderItem) => <Money amount={it.lineDiscount ?? 0} />,
          },
        ]
      : []),
    {
      key: "tt",
      header: "Thành tiền",
      kind: "money",
      phone: "value",
      cell: (it) => <Money amount={it.netAmount + (it.allocatedOrderDiscount ?? 0)} />,
    },
  ];
}

const timeText = (iso: string) => shortTime(iso).replace(" ", " · ");
const percent = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const bpText = (bp: number) => `${percent.format(bp / 100)}%`;
const minus = (v: number) => (v === 0 ? formatMoney(0) : `−${formatMoney(v)}`);
const FORM_SCOPE = ["lines", "discounts", "coupon", "address", "shipping", "carrierNote"] as const;

// Chữ của một khóa trong bảng; khóa lạ (chuỗi mở của máy chủ) → "".
const textOf = (m: Readonly<Record<string, string>>, k: string | undefined) =>
  k !== undefined && Object.hasOwn(m, k) ? (m[k] ?? "") : "";

function statusTitle(s: Readonly<Record<string, string>>): string {
  const to = textOf(STATUS_TEXT, s.to);
  const pending = textOf(PENDING_REASON_TEXT, s.toPending);
  if (s.from === undefined) return pending === "" ? `Tạo đơn → ${to}` : `Tạo đơn → ${to} · ${pending}`;
  if (s.from === s.to) return pending === "" ? "Bỏ lý do chờ" : `Chờ: ${pending}`;
  const from = textOf(STATUS_TEXT, s.from);
  return pending === "" ? `${from} → ${to}` : `${from} → ${to} · ${pending}`;
}

function TimelineRow({ t }: { t: TimelineItem }) {
  const s = t.summary ?? {};
  let title: string;
  let detail: string | null;
  if (t.kind === "status") {
    title = statusTitle(s);
    detail = historyReasonText(s.reason);
  } else if (t.kind === "edit") {
    title = "Sửa đơn";
    const fields = Object.keys(FIELD_TEXT).filter((k) => s[k] !== undefined);
    detail = fields.length === 0 ? null : fields.map((k) => `${FIELD_TEXT[k] ?? k}: đã đổi`).join(" · ");
  } else if (t.kind === "note") {
    title = "Ghi chú nội bộ";
    detail = t.note ?? null;
  } else {
    return null;
  }
  return (
    <li>
      <span className="at">{timeText(t.at)}</span>
      <div>
        <b>{title}</b>
        {t.actor !== undefined && (
          <>
            {" · "}
            <span className="who">{t.actor.name}</span>
          </>
        )}
        {detail !== null && (
          <>
            <br />
            <span className="small">{detail}</span>
          </>
        )}
      </div>
    </li>
  );
}

export function OrderDetail() {
  const { id = "" } = useParams();
  const order = useOrder(id);
  return (
    <PageState
      query={order}
      label="Đang tải đơn"
      what="tải đơn"
      notFound={{ title: "Không tìm thấy đơn", back: { label: "Về danh sách đơn", to: "/don" } }}
    >
      {(data) => <OrderView o={data} refetch={() => void order.refetch()} />}
    </PageState>
  );
}

/** Mọi phiếu trả của đơn; items null khi còn phiếu chưa đọc xong; error là lỗi đọc đầu tiên (nếu có). */
function useReturns(o: Order): { items: readonly Return[] | null; error: unknown } {
  return useQueries({
    queries: (o.returns ?? []).map((r) => ({
      queryKey: queryKey(ORDER_TOPIC, "return", r.id),
      meta: entityMeta(o.id),
      queryFn: () => unwrap(getReturn({ path: { returnId: r.id } })),
    })),
    // Chỉ có items khi đủ mọi phiếu (tiền hoàn dự kiến cần đủ phiếu đang mở); thiếu một phiếu → null.
    combine: (rs) => {
      const error = rs.find((r) => r.isError)?.error ?? null;
      const out: Return[] = [];
      for (const r of rs) {
        if (r.data === undefined) return { items: null, error };
        out.push(r.data);
      }
      return { items: out, error };
    },
  });
}

function OrderView({ o, refetch }: { o: Order; refetch: () => void }) {
  const qc = useQueryClient();
  const perms = usePerms();
  const { can } = perms;
  const sources = useSources();
  const settings = useOrderSettings();
  const timeline = useQuery({
    queryKey: timelineKey(o.id),
    meta: entityMeta(o.id),
    queryFn: () => unwrap(getOrderTimeline({ path: { id: o.id } })),
  });
  const { items: returns, error: returnsError } = useReturns(o);
  const canStaff = can("identity.users.manage");
  const staff = useQuery({
    queryKey: queryKey("identity.staff"),
    enabled: canStaff,
    queryFn: () => unwrap(listStaff()),
  });
  const [dialog, setDialog] = useState<"edit" | "cancel" | "return" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [feed, setFeed] = useState<"all" | "notes">("all");
  const [changing, setChanging] = useState<"care" | "source" | null>(null);

  const act = useWriteAction(sendAct);
  const phone = usePhone();
  const note = useWriteAction((key, b: { id: string; body: string }) =>
    unwrap(addOrderNote({ path: { id: b.id }, body: { body: b.body }, headers: { "Idempotency-Key": key } })),
  );
  const run = async (a: Act) => {
    setNotice(null);
    const r = await act.run(a);
    if (r.ok) reloadOrder(qc, o.id);
  };
  const version = o.version ?? 0;

  const st = o.status;
  const pr = o.pendingReason;
  const scope = o.editScope;
  const label = o.label ?? "new";
  const open = st === "draft" || st === "new";
  const waitsApproval = pr === "discount_approval";

  const canEdit = can("order.update") && scope !== undefined && FORM_SCOPE.some((k) => scope[k]);
  // Một nút chính theo bước đang tới; việc ít dùng (Chờ khách, Hủy đơn) vào menu "Thêm" (HV16); nút không dùng được thì
  // không hiện trên thanh, lý do hiện cạnh mục khóa khi mở "Thêm".
  let primary: ReactNode = null;
  const more: ActionMenuItem[] = [];
  const step = nextStep(o, can);
  if (step !== null && step.kind !== "blocked") {
    primary = (
      <Button variant="primary" disabled={act.pending} onClick={() => void run({ kind: step.kind, id: o.id, version })}>
        {step.text}
      </Button>
    );
  } else if (step !== null) {
    more.push({ label: step.text, disabledReason: step.why, onSelect: () => undefined });
  } else if (st === "delivered" && can("order.return")) {
    primary = (
      <Button
        variant="primary"
        disabled={returns === null}
        disabledReason={
          returns !== null ? undefined : returnsError === null ? "Đang tải phiếu trả" : "Chưa đọc được phiếu trả"
        }
        onClick={() => {
          setDialog("return");
        }}
      >
        Tạo phiếu trả/đổi
      </Button>
    );
  }
  if (st === "new" && can("order.confirm")) {
    const waiting = pr === "awaiting_customer" || pr === "out_of_stock";
    more.push({
      label: waiting ? "Bỏ chờ" : "Chờ khách",
      ...(waitsApproval ? { disabledReason: "Đơn đang chờ duyệt giảm giá" } : {}),
      onSelect: () => {
        void run(
          waiting
            ? { kind: "pending", id: o.id, version }
            : { kind: "pending", id: o.id, version, reason: "awaiting_customer" },
        );
      },
    });
  }
  if ((open || st === "confirmed") && can("order.cancel")) {
    more.push({
      label: "Hủy đơn",
      danger: true,
      onSelect: () => {
        setDialog("cancel");
      },
    });
  }
  // H3 (chủ shop duyệt 03/12): trên điện thoại nút phụ "Sửa đơn" vào menu "…".
  const editInMenu = canEdit && phone;
  if (editInMenu) {
    more.unshift({
      label: "Sửa đơn",
      onSelect: () => {
        setDialog("edit");
      },
    });
  }
  const hasActions = primary !== null || canEdit || more.length > 0;

  const conflict = act.error instanceof ApiError && act.error.code === "version_conflict";
  const t = { subtotal: o.subtotal, lineDiscountTotal: o.lineDiscountTotal ?? 0, orderDiscount: o.orderDiscount ?? 0 };
  const bp = manualDiscountBP(t);
  const notes = (timeline.data?.items ?? []).filter((x) => x.kind === "note");
  const items = o.items;
  const qtyTotal = items.reduce((s, i) => s + i.qty, 0);
  const a = o.shipAddress;
  const where =
    a === undefined ? "" : [a.line, a.wardName, a.provinceName].filter((x) => x !== undefined && x !== "").join(", ");
  const stats = o.customer?.stats;
  const canCare = can("order.update") && scope?.careBy === true;
  const canSource = can("order.update") && scope?.trafficSource === true;
  const careOptions = [
    ...(o.careBy === undefined ? [] : [{ id: o.careBy.id, name: o.careBy.name }]),
    ...(perms.userId !== "" && perms.userId !== o.careBy?.id
      ? [{ id: perms.userId, name: "Tôi (người đang xem)" }]
      : []),
    ...(staff.data ?? [])
      .filter((u) => u.status === "active" && u.id !== o.careBy?.id && u.id !== perms.userId)
      .map((u) => ({ id: u.id, name: u.displayName })),
  ];
  const sourceOptions = sources.items.filter((s) => s.active || s.id === o.trafficSourceId);
  const chip = rowChip({ ...o, label });
  const steps = orderSteps(st, label, waitsApproval);
  const channel = o.channel === "manual" ? "Nhập tay" : (o.channel ?? "");
  const sub = [
    `Tạo ${timeText(o.createdAt)}${o.createdBy === undefined ? "" : ` bởi ${o.createdBy.name}`}`,
    o.trafficSourceId === undefined ? "" : `Nguồn ${sources.nameOf(o.trafficSourceId)}`,
    channel,
  ].filter((x) => x !== "" && x !== "Nguồn ");

  const hasNotices =
    (perms.loaded && !hasActions) ||
    (waitsApproval && perms.loaded && !can("order.discount.approve")) ||
    conflict ||
    act.message !== null ||
    notice !== null;

  return (
    <div className="o-detail">
      <Stack gap="lg">
        <Stack gap="md">
          <PageHeader
            title={o.code}
            crumbs={[{ label: "Đơn hàng", to: "/don" }, { label: o.code }]}
            status={
              <>
                <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
                {o.duplicateSuspect === true && (
                  <Link className="ui-chip ui-chip-danger o-chip-link" to="/don/trung">
                    Nghi trùng
                  </Link>
                )}
              </>
            }
            meta={<span className="o-sub">{sub.join(" · ")}</span>}
            actions={
              <div
                role="group"
                aria-label="Thao tác đơn"
                data-ready={perms.loaded ? "true" : "false"}
                className="o-acts"
              >
                {canEdit && !editInMenu && (
                  <Button
                    onClick={() => {
                      setDialog("edit");
                    }}
                  >
                    Sửa đơn
                  </Button>
                )}
                {primary}
                {more.length > 0 && <ActionMenu label="Thêm" items={more} disabled={act.pending} />}
              </div>
            }
          />
          {steps !== null && <Steps label="Tiến trình đơn" steps={steps.names} current={steps.current} />}
        </Stack>
        {hasNotices && (
          <Stack gap="sm">
            {perms.loaded && !hasActions && (
              <p className="muted">Không còn thao tác nào cho đơn ở trạng thái này với quyền của bạn.</p>
            )}
            {waitsApproval && perms.loaded && !can("order.discount.approve") && (
              <Notice tone="warn">Đang chờ Chủ hoặc Quản lý duyệt giảm giá</Notice>
            )}
            {conflict ? (
              <Notice
                tone="err"
                title={TEXT_CONFLICT}
                action={{
                  label: "Tải lại đơn",
                  onClick: () => {
                    act.reset();
                    refetch();
                  },
                }}
              >
                Thao tác chưa được lưu.
              </Notice>
            ) : (
              act.message !== null && <Notice tone="err">{act.message}</Notice>
            )}
            {notice !== null && <Notice tone="ok">{notice}</Notice>}
          </Stack>
        )}

        <div className="cols">
          <div className="stack">
            <Card as="section" aria-label="Sản phẩm">
              <div className="row-between">
                <h2>Sản phẩm</h2>
                <span className="small muted">{`${String(items.length)} dòng · ${String(qtyTotal)} món`}</span>
              </div>
              <div className="o-items">
                <DataTable<OrderItem>
                  caption="Dòng sản phẩm"
                  columns={itemColumns(items)}
                  rows={items}
                  rowKey={(it) => it.id}
                />
              </div>
            </Card>
            {/* Thanh toán là thẻ riêng (ux-0312 don-chi-tiet.html), không gộp vào cuối thẻ Sản phẩm. */}
            <Card as="section" aria-label="Thanh toán">
              <h2>Thanh toán</h2>
              <div className="sum o-pay">
                <div className="sum-r">
                  <span>Tạm tính</span>
                  <span className="money">{formatMoney(o.subtotal)}</span>
                </div>
                {(o.lineDiscountTotal ?? 0) !== 0 && (
                  <div className="sum-r">
                    <span>Giảm theo món</span>
                    <span className="money">{minus(o.lineDiscountTotal ?? 0)}</span>
                  </div>
                )}
                {(o.orderDiscount ?? 0) !== 0 && (
                  <div className="sum-r">
                    <span>Giảm giá đơn</span>
                    <span className="money">{minus(o.orderDiscount ?? 0)}</span>
                  </div>
                )}
                {o.couponCode !== undefined && o.couponCode !== "" && (
                  <div className="sum-r">
                    <span className="o-pay-l">
                      <span>Mã giảm giá</span>
                      <span className="small muted num">{o.couponCode}</span>
                    </span>
                    <span className="money">{minus(o.couponDiscount ?? 0)}</span>
                  </div>
                )}
                <div className="sum-r">
                  <span>Phí ship khách trả</span>
                  <span className="money">{formatMoney(o.shippingFee)}</span>
                </div>
                <div className="sum-r is-total">
                  <span>Tổng</span>
                  <span className="money">{formatMoney(o.grandTotal)}</span>
                </div>
                {(o.prepaidTotal ?? 0) !== 0 && (
                  <div className="sum-r">
                    <span>Đã trả trước</span>
                    <span className="money">{formatMoney(o.prepaidTotal ?? 0)}</span>
                  </div>
                )}
                <div className="sum-r">
                  <span>Thu hộ (COD)</span>
                  <span className="money">{formatMoney(o.codAmount)}</span>
                </div>
              </div>
              {waitsApproval && settings.data !== undefined && (
                <Tip text={"Mỗi dòng giữ giá lúc đặt kể cả khi giá sản phẩm đổi sau."}>
                  <p className="small muted">
                    {`Giảm tay ${bpText(bp)} · vượt mức ${bpText(settings.data.discountApprovalThresholdBp)} của shop (${formatMoney(t.lineDiscountTotal + t.orderDiscount)})`}
                  </p>
                </Tip>
              )}
            </Card>

            {(st === "delivered" || (o.returns ?? []).length > 0) && (
              <ReturnsCard order={o} returns={returns} error={returnsError} can={can} />
            )}
            <OrderShipmentCards order={o} />
            <Card as="section" aria-label="Hoạt động">
              <div className="row-between">
                <h2>Hoạt động</h2>
                <Segmented
                  label="Lọc hoạt động"
                  value={feed}
                  onChange={(v) => {
                    setFeed(v === "notes" ? "notes" : "all");
                  }}
                  options={[
                    { value: "all", label: "Tất cả" },
                    { value: "notes", label: `Ghi chú ${String(notes.length)}` },
                  ]}
                />
              </div>
              {can("order.update") && (
                <div className="stack-sm">
                  <TextField
                    label="Thêm ghi chú"
                    maxLength={2000}
                    placeholder="Thêm ghi chú nội bộ (không gửi hãng)…"
                    value={noteText}
                    onChange={setNoteText}
                  />
                  {note.message !== null && <Notice tone="err">{note.message}</Notice>}
                  {noteText.trim() !== "" && (
                    <div className="row o-end">
                      <Button
                        disabled={note.pending}
                        onClick={() => {
                          void note.run({ id: o.id, body: noteText.trim() }).then((r) => {
                            if (!r.ok) return;
                            setNoteText("");
                            void qc.invalidateQueries({ queryKey: timelineKey(o.id) });
                          });
                        }}
                      >
                        Thêm ghi chú
                      </Button>
                    </div>
                  )}
                </div>
              )}
              {timeline.isError ? (
                <Notice tone="err">{errorMessage(timeline.error)}</Notice>
              ) : (
                <ul className="tl" aria-label="Lịch sử thao tác">
                  {(timeline.data?.items ?? [])
                    .filter((x) => feed === "all" || x.kind === "note")
                    .map((x) => (
                      <TimelineRow key={`${x.kind}-${x.refId}`} t={x} />
                    ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="stack">
            <Card as="section">
              <div className="row-between">
                <h2>Khách</h2>
                {o.customer !== undefined && (
                  <Button variant="text" size="sm" to={`/khach/${o.customer.rootId}`}>
                    Hồ sơ
                  </Button>
                )}
              </div>
              <Stack gap="ms">
                <Stack gap="xs">
                  <p className="bold clamp2">{o.customer?.fullName ?? ""}</p>
                  <div className="o-cus-id">
                    <span className="small muted num">{o.customer?.code ?? ""}</span>
                    {/* Có số đơn của khách thì chỉ còn nhãn "Hay hoàn"/"Có hoàn"; số nhận/hoàn ở hàng ba số bên dưới. */}
                    <DeliveryStatsBadge customerId={o.customerId} chipOnly={stats !== undefined} />
                  </div>
                </Stack>
                {stats !== undefined && (
                  <>
                    {/* Một hàng ba số nhỏ (ux-0312 don-chi-tiet.html `.mini`): Đơn · Hoàn · Tỷ lệ hoàn. */}
                    <div className="o-mini">
                      <div>
                        <span className="label">Đơn</span>
                        <b className="num">{stats.orderCount}</b>
                      </div>
                      <div>
                        <span className="label">Hoàn</span>
                        <b className="num">{stats.returnedCount}</b>
                      </div>
                      <div>
                        <span className="label">Tỷ lệ hoàn</span>
                        <b className="num">{bpText(stats.returnRateBp)}</b>
                      </div>
                    </div>
                    <p className="small muted">
                      Đã chi <span className="money">{formatMoney(stats.totalSpent)}</span>
                      {stats.lastOrderAt === undefined
                        ? ""
                        : ` · mua gần nhất ${shortTime(stats.lastOrderAt).split(" ")[1] ?? ""}`}
                    </p>
                  </>
                )}
              </Stack>
            </Card>
            <Card as="section" aria-label="Giao tới">
              <div className="row-between">
                <h2>Giao tới</h2>
                {canEdit && (
                  <Button
                    variant="text"
                    size="sm"
                    onClick={() => {
                      setDialog("edit");
                    }}
                  >
                    Sửa
                  </Button>
                )}
              </div>
              <Stack gap="ms">
                {a === undefined ? (
                  <p className="small muted">Chưa có địa chỉ giao.</p>
                ) : (
                  <Stack gap="xs">
                    <p>
                      <b>{a.name}</b> · <span className="num">{displayPhone(a.phone)}</span>
                    </p>
                    <p className="small">{where}</p>
                  </Stack>
                )}
                {o.carrierNote !== undefined && o.carrierNote !== "" && (
                  <Stack gap="xs">
                    <p className="label">Ghi chú cho hãng</p>
                    <p className="small">{o.carrierNote}</p>
                  </Stack>
                )}
              </Stack>
            </Card>
            <ShippingPanel
              order={o}
              {...(canEdit
                ? {
                    onEdit: () => {
                      setDialog("edit");
                    },
                  }
                : {})}
            />
            {can("cash.payments.record") && <PaymentsBox order={o} />}
            {can("cash.cod.read") && <OrderRefundsCard order={o} />}
            <Card as="section" aria-label="Phụ trách, nguồn">
              <h2>Phụ trách, nguồn</h2>
              <div className="stack-sm">
                <div className="row-between">
                  <p>
                    <span className="small muted">Phụ trách </span>
                    <b>{o.careBy?.name ?? "Chưa giao ai"}</b>
                  </p>
                  {canCare && changing !== "care" && (
                    <Button
                      variant="text"
                      size="sm"
                      aria-label="Đổi người phụ trách"
                      disabled={act.pending}
                      onClick={() => {
                        setChanging("care");
                      }}
                    >
                      Đổi
                    </Button>
                  )}
                </div>
                {changing === "care" && (
                  <Select
                    label="Người phụ trách"
                    disabled={!canCare || act.pending}
                    value={o.careBy?.id ?? ""}
                    placeholder={o.careBy === undefined ? "Chưa giao ai" : undefined}
                    onChange={(v) => {
                      setChanging(null);
                      if (v !== "") void run({ kind: "update", id: o.id, req: { version, careBy: v } });
                    }}
                    options={careOptions.map((u) => ({ value: u.id, label: u.name }))}
                  />
                )}
                <div className="row-between">
                  <p>
                    <span className="small muted">Nguồn </span>
                    <b>{o.trafficSourceId === undefined ? "Chưa có" : sources.nameOf(o.trafficSourceId)}</b>
                  </p>
                  {canSource && changing !== "source" && (
                    <Button
                      variant="text"
                      size="sm"
                      aria-label="Đổi nguồn đơn"
                      disabled={act.pending}
                      onClick={() => {
                        setChanging("source");
                      }}
                    >
                      Đổi
                    </Button>
                  )}
                </div>
                {changing === "source" && (
                  <Select
                    label="Nguồn đơn"
                    disabled={!canSource || act.pending}
                    value={o.trafficSourceId ?? ""}
                    placeholder={o.trafficSourceId === undefined ? "Chưa có" : undefined}
                    onChange={(v) => {
                      setChanging(null);
                      if (v !== "") void run({ kind: "update", id: o.id, req: { version, trafficSourceId: v } });
                    }}
                    options={sourceOptions.map((x) => ({ value: x.id, label: x.name }))}
                  />
                )}
                {!canStaff && canCare && (
                  <p className="hint">Chỉ người quản lý nhân viên thấy đủ danh sách; bạn có thể nhận đơn về mình.</p>
                )}
              </div>
            </Card>
          </div>
        </div>
      </Stack>

      {dialog === "edit" && (
        <EditOrderDialog
          order={o}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      {dialog === "cancel" && (
        <CancelDialog
          order={o}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      {dialog === "return" && returns !== null && (
        <ReturnDialog
          order={o}
          returns={returns}
          timeline={timeline.data?.items ?? []}
          canReadStock={can("inventory.read")}
          canExchange={can("order.create")}
          onClose={() => {
            setDialog(null);
          }}
          onCreated={(r) => {
            setNotice(`Đã tạo phiếu ${r.code}, hoàn dự kiến ${formatMoney(r.refundAmount)}.`);
          }}
        />
      )}
    </div>
  );
}

const AFTER_CONFIRM: ReadonlySet<string> = new Set(["awaiting_pickup", "shipping", "delivery_failed", "returning"]);

/** Các bước của đơn (mockup man-chinh mục 4); đơn hủy, đã hoàn không vẽ bước. current = bước đang tới. */
export function orderSteps(
  status: string,
  label: string,
  waitsApproval: boolean,
): { names: string[]; current: number } | null {
  if (status === "cancelled" || status === "cancel_requested" || status === "returned") return null;
  const names = ["Tạo đơn", ...(waitsApproval ? ["Duyệt giảm giá"] : []), "Xác nhận", "Gửi hãng", "Giao xong"];
  const confirmAt = names.indexOf("Xác nhận");
  if (status === "delivered") return { names, current: names.length };
  if (status === "draft" || status === "new") return { names, current: waitsApproval ? 1 : confirmAt };
  if (AFTER_CONFIRM.has(label) || label === "sending") return { names, current: names.indexOf("Giao xong") };
  return { names, current: names.indexOf("Gửi hãng") };
}
