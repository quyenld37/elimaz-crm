// Chi tiết mã /ma-giam-gia/:id (kế hoạch M2 Task M2-30; mockup docs/mockups/m2/ma-giam-gia.html trạng thái D, E).
// Mã đã có lượt dùng (usedCount > 0, hoặc có lượt dù đã trả: máy chủ coi là đã dùng, Q-T71-4) chỉ đổi được tên, hạn
// cuối, tổng lượt (không dưới số đã dùng) và bật/tắt; ô khác khóa và chỉ gửi bốn trường đó (coupon_locked_after_use).
// API chưa cho bỏ trống một mức đã đặt (giảm tối đa, tổng lượt, lượt mỗi khách): ô đó không để trống được.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { updateCoupon, type Coupon, type UpdateCouponRequest } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { formatMoney } from "../products/productRules";
import {
  Button,
  DataTable,
  Dialog,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  SaveBar,
  Stack,
  StatTile,
  StatTiles,
  StatusChip,
  TextField,
  isVersionConflict,
  useConflict,
  type DataColumn,
  Card,
} from "../../ui";
import { RefusalBox } from "../staff/staffData";
import { copyCode } from "./copyCode";
import { headers, reloadCoupons, useCoupon, usePerms, useRedemptions } from "./couponData";
import { MAX_NAME, TEXT_NEED_NAME, discountRow, termFields } from "./CouponForm";
import {
  STATE_CHIP,
  changedTerms,
  remainingText,
  couponState,
  readTerms,
  termsOf,
  type Terms,
  type TermsDraft,
  type TermsErrors,
} from "./couponRules";
import "../don/don.css";
import "./ma-giam-gia.css";

const TEXT_CANT_CLEAR = "Mã đã đặt mức này, không bỏ trống được";

/** Ô "Còn" chỉ ghi thời gian còn lại; hết hạn, hết lượt, đã tắt đã nằm ở chip đầu trang. */
const hasTimeLeft = (s: ReturnType<typeof couponState>) => s === "active" || s === "upcoming";

type Errors = TermsErrors & { name?: string };

function usesLine(c: Coupon): string {
  if (c.maxUses === undefined) return `${String(c.usedCount)} lượt đã dùng · không giới hạn`;
  return `${String(c.usedCount)} / ${String(c.maxUses)} lượt · còn ${String(c.remainingUses ?? Math.max(c.maxUses - c.usedCount, 0))}`;
}

/** Ô đã có giá trị trên mã mà bị xóa trắng: API không có cách bỏ một mức đã đặt. */
function clearedErrors(c: Coupon, d: TermsDraft): Errors {
  const e: Errors = {};
  if (c.maxDiscount !== undefined && d.kind === "percent" && d.maxDiscount.trim() === "")
    e.maxDiscount = TEXT_CANT_CLEAR;
  if (c.maxUses !== undefined && d.maxUses.trim() === "") e.maxUses = TEXT_CANT_CLEAR;
  if (c.perCustomerLimit !== undefined && d.perCustomer.trim() === "") e.perCustomer = TEXT_CANT_CLEAR;
  return e;
}

interface EditCardProps {
  c: Coupon;
  locked: boolean;
  canManage: boolean;
  /** Version máy chủ trả sau lần lưu gần nhất; thẻ dựng lại theo version nên câu "Đã lưu." do màn cha nhớ. */
  savedVersion: number | null;
  onSaved: (version: number) => void;
  /** Cột phải (lượt dùng) cạnh thẻ; thanh Lưu nằm dưới cả hai cột để dính đáy trang. */
  side: ReactNode;
}

function EditCard({ c, locked, canManage, savedVersion, onSaved, side }: EditCardProps) {
  const qc = useQueryClient();
  const [name, setName] = useState(c.name);
  const [draft, setDraft] = useState<TermsDraft>(() => termsOf(c));
  const [errors, setErrors] = useState<Errors>({});
  const [edited, setEdited] = useState(false);
  const saved = !edited && savedVersion === c.version;
  const [askOff, setAskOff] = useState(false);
  const save = useWriteAction((key, body: UpdateCouponRequest) =>
    unwrap(updateCoupon({ path: { couponId: c.id }, body, headers: headers(key) })),
  );
  const toggle = useWriteAction((key, body: UpdateCouponRequest) =>
    unwrap(updateCoupon({ path: { couponId: c.id }, body, headers: headers(key) })),
  );
  const conflictBox = useConflict();
  const readOnly = !canManage;
  const f = termFields({
    draft,
    set: (p) => {
      setDraft((d) => ({ ...d, ...p }));
      setEdited(true);
    },
    errors,
    locked,
    readOnly,
  });

  const onSave = async () => {
    const r = readTerms(draft);
    const e: Errors = { ...r.errors, ...clearedErrors(c, draft) };
    if (name.trim() === "") e.name = TEXT_NEED_NAME;
    if (r.terms?.maxUses !== undefined && r.terms.maxUses < c.usedCount)
      e.maxUses = `Tổng lượt không được thấp hơn số đã dùng (${String(c.usedCount)}).`;
    setErrors(e);
    if (r.terms === null || Object.keys(e).length > 0) return;
    // Chỉ gửi trường người dùng đã đổi. Mã đã có lượt dùng: máy chủ chỉ nhận tên, hạn cuối, tổng lượt.
    const diff = changedTerms(c, r.terms);
    const allowed: Partial<Terms> = locked
      ? {
          ...(diff.validTo === undefined ? {} : { validTo: diff.validTo }),
          ...(diff.maxUses === undefined ? {} : { maxUses: diff.maxUses }),
        }
      : diff;
    const body: UpdateCouponRequest = {
      version: c.version,
      ...(name.trim() === c.name ? {} : { name: name.trim() }),
      ...allowed,
    };
    const res = await save.run(body);
    if (!res.ok) {
      void onConflict(res.error);
      return;
    }
    setEdited(false);
    onSaved(res.data.version);
    reloadCoupons(qc);
  };

  /** W13: 409 version_conflict thành hộp conflict; chữ đang gõ giữ nguyên tới khi chọn "Tải bản mới rồi sửa lại". */
  const onConflict = (err: unknown) =>
    conflictBox.handle(err, {
      what: "mã này",
      onReload: () => {
        reloadCoupons(qc);
      },
    });

  const setStatus = async (status: "active" | "disabled") => {
    const res = await toggle.run({ version: c.version, status });
    setAskOff(false);
    if (res.ok) reloadCoupons(qc);
    else void onConflict(res.error);
  };
  const failed = save.error ?? toggle.error;
  const failedMsg = save.error !== null ? save.message : toggle.message;

  const nameField = (
    <TextField
      label="Tên"
      placeholder="Ví dụ: Mùa thu cho khách quay lại"
      error={errors.name}
      maxLength={MAX_NAME}
      disabled={readOnly}
      value={name}
      onChange={(v) => {
        setName(v);
        setEdited(true);
      }}
    />
  );

  return (
    <>
      <div className="cols">
        <Card className="c-form">
          {locked && (
            <Notice tone="info">
              {`Mã đã có lượt dùng: chỉ đổi được tên, ngày hết hạn, tổng lượt (không dưới ${String(c.usedCount)}) và tắt mã. Muốn đổi mức giảm thì tạo mã mới.`}
            </Notice>
          )}
          {locked ? (
            <>
              <div className="c-row c-row-3">
                {nameField}
                {f.to}
                {f.maxUses("Tổng lượt", "Để trống: không giới hạn")}
              </div>
              <div className="c-row c-row-3">
                {f.kind}
                {f.value}
                {f.maxDiscount}
                {f.minSubtotal}
                {f.from}
                {f.perCustomer}
              </div>
            </>
          ) : (
            <>
              {nameField}
              {discountRow(f)}
              <div className="c-row">
                {f.from}
                {f.to}
                {f.maxUses("Tổng lượt", "Để trống: không giới hạn")}
                {f.perCustomer}
              </div>
            </>
          )}
          <div className="c-sec">
            {f.channels}
            {f.release}
          </div>
          {canManage && (
            <div className="row">
              {c.status === "active" ? (
                <Button
                  variant="danger-line"
                  disabled={toggle.pending || save.pending}
                  onClick={() => {
                    setAskOff(true);
                  }}
                >
                  Tắt mã
                </Button>
              ) : (
                <Button
                  loading={toggle.pending}
                  disabled={save.pending}
                  loadingLabel="Đang bật…"
                  onClick={() => {
                    void setStatus("active");
                  }}
                >
                  Bật lại
                </Button>
              )}
            </div>
          )}
          {saved && <p className="small muted">Đã lưu.</p>}
          {failed !== null && !isVersionConflict(failed) && <RefusalBox error={failed} message={failedMsg} />}
        </Card>
        {side}
      </div>
      {canManage && (
        <SaveBar
          dirty={edited}
          saving={save.pending}
          {...(toggle.pending ? { blockedReason: "Đang đổi trạng thái mã" } : {})}
          onSave={() => {
            void onSave();
          }}
        />
      )}
      {askOff && (
        <Dialog
          open
          tone="danger"
          busy={toggle.pending}
          title={`Tắt mã ${c.code}?`}
          onClose={() => {
            setAskOff(false);
          }}
          footer={
            <>
              <Button
                disabled={toggle.pending}
                onClick={() => {
                  setAskOff(false);
                }}
              >
                Quay lại
              </Button>
              <Button
                variant="danger"
                loading={toggle.pending}
                loadingLabel="Đang tắt…"
                onClick={() => {
                  void setStatus("disabled");
                }}
              >
                Tắt mã
              </Button>
            </>
          }
        >
          <p>{`Đơn mới không dùng được mã này nữa. ${String(c.usedCount)} đơn đã dùng giữ nguyên phần giảm. Bật lại được bất cứ lúc nào.`}</p>
        </Dialog>
      )}
    </>
  );
}

type Redemption = NonNullable<ReturnType<typeof useRedemptions>["data"]>["pages"][number]["items"][number];

const REDEMPTION_COLUMNS: readonly DataColumn<Redemption>[] = [
  {
    key: "order",
    header: "Đơn",
    cell: (x) => (
      <Link className="num" to={`/don/${x.orderId}`}>
        {x.orderCode}
      </Link>
    ),
  },
  {
    key: "discount",
    header: "Giảm",
    align: "right",
    cell: (x) => <span className="money">{formatMoney(x.discount)}</span>,
  },
  {
    key: "status",
    header: "Trạng thái",
    cell: (x) =>
      x.status === "active" ? (
        <StatusChip tone="success">Đang tính</StatusChip>
      ) : (
        <StatusChip tone="off">Đã trả lượt (đơn hủy)</StatusChip>
      ),
  },
];

function Redemptions({ id }: { id: string }) {
  const r = useRedemptions(id);
  const rows = r.data?.pages.flatMap((p) => p.items);
  return (
    <Card className="c-card">
      <h2>Lượt dùng</h2>
      <DataTable
        caption="Lượt dùng của mã"
        columns={REDEMPTION_COLUMNS}
        rows={rows}
        rowKey={(x) => x.id}
        loading={r.isPending}
        error={r.isError ? r.error : undefined}
        onRetry={() => void r.refetch()}
        empty={{ title: "Chưa có đơn nào dùng mã này." }}
        more={
          rows === undefined
            ? undefined
            : {
                shown: rows.length,
                hasMore: r.hasNextPage,
                noun: "lượt",
                onMore: () => void r.fetchNextPage(),
                loading: r.isFetchingNextPage,
              }
        }
      />
    </Card>
  );
}

/** Chi tiết một mã: trang riêng (/ma-giam-gia/:id, giữ cho liên kết cũ) hoặc trong khung bên phải của danh sách (`inPanel`). */
export function CouponDetail({ id: idProp, inPanel = false }: { id?: string; inPanel?: boolean } = {}) {
  const routeId = useParams().id ?? "";
  const id = idProp ?? routeId;
  const perms = usePerms();
  const coupon = useCoupon(id);
  const red = useRedemptions(id);
  const [now] = useState(() => Date.now());
  const [savedVersion, setSavedVersion] = useState<number | null>(null);
  const c = coupon.data;
  const hasRedemption = (red.data?.pages[0]?.items.length ?? 0) > 0;
  const releasedCount = red.data?.pages.flatMap((p) => p.items).filter((x) => x.status !== "active").length ?? 0;
  const chip = c === undefined ? undefined : STATE_CHIP[couponState(c, now)];

  return (
    <Stack gap="lg">
      {c === undefined && !inPanel && (
        <p>
          <Button variant="text" size="sm" to="/ma-giam-gia">
            ← Mã giảm giá
          </Button>
        </p>
      )}
      <LoadingState active={coupon.isPending} label="Đang tải mã giảm giá" kind="lines" />
      {coupon.isError && (
        <ErrorState
          error={coupon.error}
          title="Không tải được mã giảm giá"
          onRetry={() => void coupon.refetch()}
          retrying={coupon.isFetching}
        />
      )}
      {c !== undefined && chip !== undefined && (
        <>
          <PageHeader
            title={c.code}
            {...(inPanel
              ? {}
              : { crumbs: [{ label: "Khuyến mãi" }, { label: "Mã giảm giá", to: "/ma-giam-gia" }, { label: c.code }] })}
            status={<StatusChip tone={chip.tone}>{chip.label}</StatusChip>}
            meta={usesLine(c)}
            actions={
              <Button
                onClick={() => {
                  copyCode(c.code);
                }}
                aria-label={`Chép mã ${c.code}`}
              >
                Chép mã
              </Button>
            }
          />
          <StatTiles label="Tóm tắt mã">
            <StatTile
              label="Lượt đã dùng"
              value={c.maxUses === undefined ? String(c.usedCount) : `${String(c.usedCount)} / ${String(c.maxUses)}`}
            />
            <StatTile
              label="Doanh số mang về"
              value={c.revenue === undefined ? "—" : <span className="c-stat-money">{formatMoney(c.revenue)}</span>}
            />
            <StatTile
              label="Còn"
              value={hasTimeLeft(couponState(c, now)) ? remainingText(c, now) : "—"}
              alert={couponState(c, now) === "active" && Date.parse(c.validTo) - now < 3_600_000}
            />
            <StatTile
              label="Đã trả lượt (đơn hủy)"
              value={red.data === undefined ? "…" : String(releasedCount)}
              sub={red.hasNextPage ? "trong các lượt đã tải" : undefined}
            />
          </StatTiles>
          {(red.isSuccess || red.isError || c.usedCount > 0) && perms.loaded ? (
            <EditCard
              key={c.version}
              c={c}
              locked={c.usedCount > 0 || hasRedemption}
              canManage={perms.can("promotion.manage")}
              savedVersion={savedVersion}
              onSaved={setSavedVersion}
              side={<Redemptions id={id} />}
            />
          ) : (
            <div className="cols">
              <LoadingState active label="Đang tải điều khoản mã" kind="lines" />
              <Redemptions id={id} />
            </div>
          )}
        </>
      )}
    </Stack>
  );
}
