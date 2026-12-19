// Khối Tổng của màn Lên đơn (bản thử src/khung1812/LenDon.tsx): số tính trước trên máy bằng pricing.ts, số máy chủ trả
// là số cuối. Mã giảm giá kiểm bằng checkCoupon khi gõ xong (rời ô, Enter), không trừ lượt; mỗi đơn tối đa một mã.
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useId, type KeyboardEvent } from "react";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
} from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { checkCoupon, type CouponCheck } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Money, Section, formatCount, formatMoney } from "../../shared/khung";
import { couponReasonText } from "./orderRules";
import type { Totals } from "./pricing";

export const COUPON_TOPIC = "promotion.coupon";

export interface CouponQuery {
  /** Mã đã chốt (viết hoa); rỗng: không dùng mã. */
  code: string;
  /** Tạm tính sau giảm dòng và giảm tay cấp đơn; null khi chưa tính được. */
  base: number | null;
  customerId: string | null;
  phone: string | null;
}

/** Kết quả kiểm mã cho đơn đang soạn; undefined khi chưa có mã hay đang kiểm. */
export function useCouponCheck(q: CouponQuery): { check: CouponCheck | undefined; failed: boolean } {
  const r = useQuery({
    queryKey: queryKey(COUPON_TOPIC, "check", q),
    enabled: q.code !== "" && q.base !== null,
    queryFn: () =>
      unwrap(
        checkCoupon({
          query: {
            code: q.code,
            base: q.base ?? 0,
            channel: "manual",
            ...(q.customerId === null ? {} : { customerId: q.customerId }),
            ...(q.customerId === null && q.phone !== null ? { phone: q.phone } : {}),
          },
        }),
      ),
  });
  return { check: q.code === "" ? undefined : r.data, failed: r.isError };
}

function MoneyField(p: {
  label: string;
  value: string;
  onChange: (s: string) => void;
  invalid: boolean;
  onEnter: (e: KeyboardEvent<HTMLInputElement>) => void;
}) {
  const id = useId();
  return (
    <>
      <dt>
        <Label htmlFor={id} className="font-normal text-muted-foreground">
          {p.label}
        </Label>
      </dt>
      <dd>
        <InputGroup className="ml-auto h-ctl w-36">
          <InputGroupInput
            id={id}
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            className="text-right tabular-nums"
            aria-invalid={p.invalid}
            value={p.value}
            onChange={(e) => {
              p.onChange(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) p.onEnter(e);
            }}
          />
          <InputGroupAddon align="inline-end">
            <InputGroupText>₫</InputGroupText>
          </InputGroupAddon>
        </InputGroup>
      </dd>
    </>
  );
}

export interface TotalsBlockProps {
  /** null khi số nhập chưa tính được (lỗi hiện ở ô tương ứng). */
  totals: Totals | null;
  itemCount: number;
  orderDiscount: string;
  onOrderDiscount: (s: string) => void;
  orderDiscountInvalid: boolean;
  shippingFee: string;
  onShippingFee: (s: string) => void;
  shippingFeeInvalid: boolean;
  onEnter: (e: KeyboardEvent<HTMLInputElement>) => void;
  /** Câu lỗi tính tiền (giảm quá tiền hàng…). */
  error: string | null;
  couponText: string;
  onCouponText: (s: string) => void;
  onCouponCommit: () => void;
  onCouponClear: () => void;
  check: CouponCheck | undefined;
  checkFailed: boolean;
  /** Lý do máy chủ từ chối mã khi lưu (coupon_rejected), ưu tiên hơn kết quả kiểm trước; null: không có. */
  rejectedReason: string | undefined | null;
}

const minus = (v: number) => <Money value={v === 0 ? 0 : -v} />;

export function TotalsBlock(p: TotalsBlockProps) {
  const id = useId();
  const t = p.totals;
  const couponErr =
    p.rejectedReason !== null
      ? couponReasonText(p.rejectedReason)
      : p.check !== undefined && !p.check.ok
        ? couponReasonText(p.check.reason)
        : p.checkFailed
          ? "Chưa kiểm được mã. Thử lại sau ít giây"
          : null;
  const ok = couponErr === null && p.check?.ok === true ? p.check : null;
  const dash = <span>—</span>;
  return (
    <Section title="Tổng">
      <dl className="grid grid-cols-[1fr_auto] items-center gap-y-2 text-sm [&>dd]:pl-4">
        <dt className="text-muted-foreground">{`Tạm tính (${formatCount(p.itemCount)} món)`}</dt>
        <dd className="text-right">{t === null ? dash : <Money value={t.subtotal} />}</dd>
        <dt className="text-muted-foreground">Giảm theo món</dt>
        <dd className="text-right">{t === null ? dash : minus(t.lineDiscountTotal)}</dd>
        <MoneyField
          label="Giảm giá đơn"
          value={p.orderDiscount}
          onChange={p.onOrderDiscount}
          invalid={p.orderDiscountInvalid}
          onEnter={p.onEnter}
        />
        <dt>
          <Label htmlFor={`${id}-ma`} className="font-normal text-muted-foreground">
            Mã giảm giá
          </Label>
        </dt>
        <dd>
          <InputGroup className="ml-auto h-ctl w-36">
            <InputGroupInput
              id={`${id}-ma`}
              maxLength={32}
              autoComplete="off"
              placeholder="VD: ELIMAZ10"
              aria-invalid={couponErr !== null}
              aria-describedby={`${id}-ma-kq`}
              value={p.couponText}
              onChange={(e) => {
                p.onCouponText(e.target.value);
              }}
              onBlur={p.onCouponCommit}
              onKeyDown={(e) => {
                // Ctrl/⌘ + Enter là phím lưu của form: không chặn ở đây.
                if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) {
                  e.preventDefault();
                  p.onCouponCommit();
                }
              }}
            />
            {p.couponText !== "" && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton size="icon-xs" aria-label="Xóa mã giảm giá" onClick={p.onCouponClear}>
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
        </dd>
        <dd id={`${id}-ma-kq`} className="col-span-2 text-right text-xs empty:hidden">
          {couponErr !== null && <span className="text-destructive">{couponErr}</span>}
          {ok !== null && (
            <span className="text-muted-foreground">
              {ok.remainingUses === undefined
                ? `Áp được: giảm ${formatMoney(ok.discount)}`
                : `Áp được: giảm ${formatMoney(ok.discount)} · còn ${formatCount(ok.remainingUses)} lượt`}
            </span>
          )}
        </dd>
        <dt className="text-muted-foreground">Giảm theo mã</dt>
        <dd className="text-right">{t === null ? dash : minus(t.couponDiscount)}</dd>
        <MoneyField
          label="Phí ship khách trả"
          value={p.shippingFee}
          onChange={p.onShippingFee}
          invalid={p.shippingFeeInvalid}
          onEnter={p.onEnter}
        />
        <dt className="flex items-center self-stretch border-t pt-2 font-semibold">Thu hộ (COD)</dt>
        <dd className="self-stretch border-t pt-2 text-right text-lg font-semibold">
          {t === null ? dash : <Money value={t.grandTotal} />}
        </dd>
      </dl>
      {p.error !== null && <p className="mt-2 text-sm text-destructive">{p.error}</p>}
    </Section>
  );
}
