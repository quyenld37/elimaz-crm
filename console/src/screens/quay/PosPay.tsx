// Màn Bán lẻ, khối phải: NV bán hàng, tổng tiền, chiết khấu, coupon, tổng thanh toán, khách thanh toán, tiền thừa, ghi
// chú, nút Lưu. Chỉ vẽ; số do PosScreen tính bằng posMoney.
import type { ReactNode } from "react";
import {
  Banknote,
  Check,
  ChevronDown,
  Landmark,
  Lock,
  RotateCw,
  Save,
  TicketPercent,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { LockedItem, Money, MoneyInput, PickField, formatCount, formatMoney, moneyInput } from "../../shared/khung";
import type { Bill } from "./bills";
import { FOCUS, DiscountInput } from "./PosItems";
import { payErrorText, type BillMoney, type Settlement } from "./posMoney";
import type { CreditUse } from "./returnMoney";

/** Kết quả kiểm mã giảm giá đang hiện dưới ô Coupon. */
export type CouponState =
  | { kind: "none" }
  | { kind: "typing" }
  | { kind: "checking" }
  | { kind: "ok"; discount: number }
  | { kind: "rejected"; text: string };

export const Row = ({
  label,
  children,
  strong = false,
}: {
  label: ReactNode;
  children: ReactNode;
  strong?: boolean;
}) => (
  <div className="flex items-baseline justify-between gap-3">
    <span className={cn("text-sm", strong ? "font-semibold" : "text-foreground-mid")}>{label}</span>
    {children}
  </div>
);

export function Method({
  icon,
  label,
  on,
  disabled,
  onToggle,
}: {
  icon: ReactNode;
  label: string;
  on: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      variant="outline"
      className={cn("h-10 justify-start max-md:h-11", on && "border-primary bg-primary-soft text-primary-strong")}
      aria-pressed={on}
      disabled={disabled}
      onClick={onToggle}
    >
      {on ? <Check /> : icon} {label}
    </Button>
  );
}

const LockedMethod = ({ label }: { label: string }) => (
  <Button variant="outline" className="h-10 justify-start max-md:h-11" disabled aria-label={`${label}, đang khóa`}>
    <Lock /> {label}
  </Button>
);

export function PayPanel({
  bill,
  money,
  pay,
  coupon,
  walkIn,
  credit,
  staff,
  sellerId,
  busy,
  locked,
  canDiscount,
  autoPrint,
  problem,
  retry,
  notice,
  onPatch,
  onCheckCoupon,
  onAutoPrint,
  onSave,
}: {
  bill: Bill;
  money: BillMoney;
  pay: Settlement;
  coupon: CouponState;
  /** Hóa đơn Khách lẻ: nút Kiểm tra chưa biết mã có giới hạn lượt mỗi khách hay không. */
  walkIn: boolean;
  /** Đổi hàng: tiền của phiếu trả trừ vào hóa đơn này; null là hóa đơn thường. */
  credit: (CreditUse & { code: string }) | null;
  staff: readonly { id: string; name: string }[];
  sellerId: string;
  /** Đang lưu: khóa mọi thao tác. */
  busy: boolean;
  /** Đã gửi, chưa rõ kết quả: khóa mọi ô, chỉ còn nút gửi lại. */
  locked: boolean;
  canDiscount: boolean;
  autoPrint: boolean;
  /** Lỗi của lần lưu vừa rồi. */
  problem: string | null;
  /** Lỗi chưa rõ kết quả (mất mạng): hiện nút Thử lại. */
  retry: boolean;
  /** Băng báo phía trên nút Lưu (chưa mở ca). */
  notice: ReactNode;
  onPatch: (patch: Partial<Bill>) => void;
  onCheckCoupon: () => void;
  onAutoPrint: (on: boolean) => void;
  onSave: () => void;
}) {
  const off = busy || locked;
  const discountBad = money.error === "discount" || money.error === "discount_exceeds";
  const bankShown = bill.bank ?? moneyInput(pay.bank);
  const due = credit?.due ?? money.total;
  return (
    <section aria-label="Thanh toán" className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <PickField
        label="NV Bán hàng"
        empty="Chọn nhân viên bán hàng"
        value={sellerId}
        options={staff}
        disabled={off || staff.length === 0}
        onChange={(v) => {
          onPatch({ sellerId: v });
        }}
      />

      <Row label={`Tổng tiền (${formatCount(money.qty)} món)`}>
        <Money value={money.goods} className="text-sm font-semibold" />
      </Row>

      <Field className="gap-1.5" data-invalid={discountBad}>
        <FieldLabel htmlFor={FOCUS.discount}>Chiết khấu (F6)</FieldLabel>
        <DiscountInput
          id={FOCUS.discount}
          label="Chiết khấu hóa đơn"
          value={canDiscount ? bill.discount : ""}
          kind={bill.discountKind}
          disabled={off || !canDiscount}
          invalid={discountBad}
          onChange={(discount, discountKind) => {
            onPatch({ discount, discountKind });
          }}
        />
        {money.error === "discount" && (
          <p className="text-sm text-destructive">Gõ số tiền, hoặc phần trăm từ 0 đến 100.</p>
        )}
        {money.error === "discount_exceeds" && (
          <p className="text-sm text-destructive">Chiết khấu lớn hơn Tổng tiền.</p>
        )}
        {money.discount > 0 && bill.discountKind === "percent" && (
          <p className="text-xs text-foreground-mid tabular-nums">Giảm {formatMoney(money.discount)}</p>
        )}
      </Field>

      <Field className="gap-1.5" data-invalid={coupon.kind === "rejected"}>
        <FieldLabel htmlFor="quay-coupon">Coupon</FieldLabel>
        <div className="flex gap-2">
          <Input
            id="quay-coupon"
            autoComplete="off"
            placeholder="Gõ mã giảm giá"
            maxLength={32}
            className="h-9 min-w-0 uppercase tabular-nums placeholder:normal-case max-md:h-11"
            disabled={off}
            aria-invalid={coupon.kind === "rejected"}
            value={bill.couponText}
            onChange={(e) => {
              onPatch({ couponText: e.target.value });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") onCheckCoupon();
            }}
          />
          <Button
            variant="outline"
            className="h-9 max-md:h-11"
            disabled={off || coupon.kind === "checking" || (bill.couponText.trim() === "" && bill.coupon === "")}
            onClick={onCheckCoupon}
          >
            {coupon.kind === "checking" ? <Spinner /> : <TicketPercent />} Kiểm tra
          </Button>
        </div>
        {coupon.kind === "typing" && <p className="text-xs text-foreground-mid">Bấm Kiểm tra để áp mã.</p>}
        {coupon.kind === "ok" && (
          <p className="text-sm font-medium text-st-green-fg tabular-nums">
            Mã {bill.coupon} giảm {formatMoney(coupon.discount)}
          </p>
        )}
        {coupon.kind === "ok" && walkIn && (
          <p className="text-xs text-foreground-mid">Mã giới hạn lượt mỗi khách thì cần SĐT khách mới lưu được.</p>
        )}
        {coupon.kind === "rejected" && (
          <p role="alert" className="text-sm text-destructive">
            {coupon.text}
          </p>
        )}
      </Field>

      <div className="flex items-baseline justify-between gap-3 border-t pt-3">
        <span className="text-base font-semibold">Tổng thanh toán</span>
        <Money value={money.total} className="text-big font-bold tracking-tight" />
      </div>

      {credit !== null && (
        <div className="flex flex-col gap-2 rounded-lg border border-st-sky-line bg-st-sky-bg p-3">
          <Row label={`Trừ tiền trả hàng ${credit.code}`} strong>
            <Money value={-credit.used} className="text-sm font-semibold" />
          </Row>
          {credit.back > 0 ? (
            <Row label="Trả lại khách phần thừa" strong>
              <Money value={credit.back} className="text-base font-semibold" />
            </Row>
          ) : (
            <Row label="Khách trả thêm" strong>
              <Money value={credit.due} className="text-base font-semibold" />
            </Row>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-small font-semibold text-foreground-mid">Khách thanh toán (F8)</span>
        <div className="grid grid-cols-2 gap-2">
          <Method
            icon={<Banknote />}
            label="Tiền mặt"
            on={bill.cashOn}
            disabled={off}
            onToggle={() => {
              onPatch({ cashOn: !bill.cashOn });
            }}
          />
          <Method
            icon={<Landmark />}
            label="Chuyển khoản"
            on={bill.bankOn}
            disabled={off}
            onToggle={() => {
              // Bật lại thì ô chuyển khoản tự bằng phần còn lại.
              onPatch({ bankOn: !bill.bankOn, bank: null });
            }}
          />
          <LockedMethod label="Quẹt thẻ" />
          <LockedMethod label="Khác" />
        </div>
        {bill.cashOn && (
          <Field className="gap-1.5" data-invalid={pay.error === "cash"}>
            <FieldLabel htmlFor={FOCUS.cash}>Tiền mặt khách đưa</FieldLabel>
            <MoneyInput
              id={FOCUS.cash}
              label="Tiền mặt khách đưa"
              placeholder={due > 0 ? formatCount(due) : "VD: 500.000"}
              value={bill.cash}
              disabled={off}
              invalid={pay.error === "cash"}
              onChange={(cash) => {
                onPatch({ cash });
              }}
            />
          </Field>
        )}
        {bill.bankOn && (
          <Field className="gap-1.5" data-invalid={pay.error === "bank" || pay.error === "bank_exceeds"}>
            <FieldLabel htmlFor="quay-chuyen-khoan">Chuyển khoản</FieldLabel>
            <MoneyInput
              id="quay-chuyen-khoan"
              label="Chuyển khoản"
              placeholder="VD: 500.000"
              value={bankShown}
              disabled={off}
              invalid={pay.error === "bank" || pay.error === "bank_exceeds"}
              onChange={(bank) => {
                onPatch({ bank });
              }}
            />
            {bill.bank === null && (
              <p className="text-xs text-foreground-mid">Tự bằng phần còn lại. Gõ số khác nếu khách chuyển khác.</p>
            )}
          </Field>
        )}
        {pay.error !== undefined && (
          <p role="alert" className="text-sm text-destructive">
            {payErrorText(pay.error)}
          </p>
        )}
      </div>

      {pay.error === undefined && pay.short > 0 && money.total > 0 ? (
        <Row label="Còn thiếu" strong>
          <Money value={pay.short} className="text-base font-semibold text-destructive" />
        </Row>
      ) : (
        <Row label="Tiền thừa" strong>
          <Money value={pay.change} className="text-base font-semibold" />
        </Row>
      )}

      <Field className="gap-1.5">
        <FieldLabel htmlFor="quay-ghi-chu">Ghi chú</FieldLabel>
        <Textarea
          id="quay-ghi-chu"
          rows={2}
          placeholder="Ghi chú của hóa đơn"
          maxLength={500}
          disabled={off}
          value={bill.note}
          onChange={(e) => {
            onPatch({ note: e.target.value });
          }}
        />
      </Field>

      {notice}

      {problem !== null && (
        <div role="alert" className="flex flex-col gap-2 rounded-lg border border-st-red-line bg-st-red-bg p-3">
          <p className="flex gap-2 text-sm font-medium text-st-red-fg">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {problem}
          </p>
          {retry && (
            <Button variant="outline" className="h-10 self-start max-md:h-11" disabled={busy} onClick={onSave}>
              <RotateCw /> Thử lại
            </Button>
          )}
        </div>
      )}

      <div className="flex gap-2">
        <Button size="lg" className="h-11 flex-1 text-base" disabled={busy} onClick={onSave}>
          {busy ? <Spinner /> : <Save />} {busy ? "Đang lưu…" : "Lưu (F9)"}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="lg" className="h-11 px-3" aria-label="Tùy chọn khi lưu" disabled={off}>
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-72">
            <DropdownMenuCheckboxItem
              checked={autoPrint}
              onCheckedChange={(on) => {
                onAutoPrint(on);
              }}
              onSelect={(e) => {
                e.preventDefault();
              }}
            >
              Tự động in sau khi lưu (F10)
            </DropdownMenuCheckboxItem>
            <LockedItem text="In hóa đơn quà tặng sau khi lưu" />
            <LockedItem text="In thẳng ra máy in, không qua hộp in" />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </section>
  );
}
