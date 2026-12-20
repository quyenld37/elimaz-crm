// Form Lên đơn trong khung phải của màn Đơn hàng (?mo=moi; bố cục bản thử src/khung1812/LenDon.tsx: máy tính form trái,
// tổng tiền dính phải; điện thoại một cột, thanh "Thu hộ · Lưu và xác nhận" dính đáy). Gửi bằng useWriteAction: khóa
// Idempotency-Key sinh khi bấm lưu, giữ nguyên qua các lần tự gửi lại và khi bấm "Gửi lại" cùng nội dung; tạo xong thì
// form trống để lên đơn tiếp (HV02), đơn sau là thao tác mới (khóa mới). Tiền hiện trước bằng pricing.ts.
import { useQuery } from "@tanstack/react-query";
import { MoreHorizontal } from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  checkOrderDuplicates,
  createOrder,
  getCustomer,
  listCustomers,
  type CreateOrderRequest,
  type Order,
  type VariantSearchHit,
} from "../../api";
import { ApiError, ERROR_MESSAGES, NetworkError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { LoadingLines, Money, NEW_ID, Saving, Section, formatMoney } from "../../shared/khung";
import { ORDER_TOPIC, useOrderSettings, usePerms, useSources } from "../don/orderData";
import { parseMoney } from "../products/editRules";
import { AddressBlock, asInput } from "./AddressBlock";
import { CUSTOMER_TOPIC, CustomerBlock, useCustomer, type CustomerChoice } from "./CustomerBlock";
import {
  EMPTY_ADDRESS,
  PENDING_TEXT,
  addressState,
  buildRequest,
  cleanPhone,
  hasPhoneIdentity,
  saveBlock,
  sameAddressInput,
  warningText,
  type FormState,
  type Intent,
} from "./orderRules";
import { PricingError, compute, manualDiscountBP, type Totals } from "./pricing";
import { MAX_QTY, ProductsBlock, optionText, type LineDraft } from "./ProductsBlock";
import { TotalsBlock, useCouponCheck } from "./TotalsBlock";

export const TEXT_BAD_MONEY = "Có ô tiền hoặc số lượng chưa đúng: sửa ô được đánh dấu.";
const MAX_BUSY_SHOWN = 3;

const parseQty = (s: string): number | null => {
  const t = s.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 && n <= MAX_QTY ? n : null;
};
const parseOptMoney = (s: string): number | null => (s.trim() === "" ? 0 : parseMoney(s));

const PRICING_TEXT: Readonly<Record<string, string>> = {
  line_discount_exceeds: ERROR_MESSAGES.line_discount_exceeds ?? "",
  order_discount_exceeds: ERROR_MESSAGES.order_discount_exceeds ?? "",
  overflow: ERROR_MESSAGES.total_overflow ?? "",
  negative: ERROR_MESSAGES.invalid_input ?? "",
};

function tryCompute(...args: Parameters<typeof compute>): { totals: Totals | null; error: string | null } {
  try {
    return { totals: compute(...args), error: null };
  } catch (e) {
    if (e instanceof PricingError) return { totals: null, error: PRICING_TEXT[e.code] ?? null };
    throw e;
  }
}

// Lỗi mà máy chủ có thể đã làm hay chưa: nút "Gửi lại" gửi đúng đơn cũ cùng khóa.
const outcomeUnknown = (e: unknown) =>
  e instanceof NetworkError ||
  (e instanceof ApiError && (e.status >= 500 || (e.status === 409 && e.code === "request_in_progress")));

const percent = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 2 });
const bpText = (bp: number) => `${percent.format(bp / 100)}%`;

const STATUS_TEXT: Readonly<Record<string, string>> = {
  confirmed: "Đơn đã xác nhận, hàng đã giữ.",
  new: "Đơn mới, hàng đã giữ; xác nhận sau.",
  draft: "Đơn nháp, hàng đã giữ tới khi hết hạn.",
};

export interface NewOrderProps {
  /** Khách chọn sẵn (?khach= từ hồ sơ khách). */
  initialCustomer?: { id: string; code: string; fullName: string };
  /** Form đang có phần đã gõ (ListDetail hỏi trước khi bỏ). */
  onDirty: (dirty: boolean) => void;
  /** Mở đơn vừa tạo ở khung phải. */
  onOpenOrder: (id: string) => void;
  /** Lên đơn trong khung chat (Task 725): máy chủ gắn đơn vào hội thoại, Page, người bán của Page. */
  conversationId?: string;
  /** Nguồn đơn chọn sẵn (bối cảnh lên đơn của hội thoại). */
  initialTrafficSourceId?: string;
  /** Sau khi máy chủ tạo đơn (khung chat gợi ý gắn nhãn "Đã lên đơn"). */
  onCreated?: (o: Order) => void;
}

export function NewOrder({
  initialCustomer,
  onDirty,
  onOpenOrder,
  conversationId,
  initialTrafficSourceId,
  onCreated,
}: NewOrderProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);
  const productRef = useRef<HTMLInputElement>(null);
  // Giữ một đối tượng qua các lần vẽ: so `customer !== initial` để biết form đã đổi khách chưa.
  const [initial] = useState<CustomerChoice | null>(() =>
    initialCustomer === undefined ? null : { kind: "existing", ...initialCustomer },
  );

  const [customer, setCustomer] = useState<CustomerChoice | null>(initial);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [address, setAddress] = useState(EMPTY_ADDRESS);
  const [phoneIsCustomers, setPhoneIsCustomers] = useState(true);
  const [orderDiscount, setOrderDiscount] = useState("");
  const [ship, setShip] = useState("");
  const [couponText, setCouponText] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [sourceId, setSourceId] = useState<string | null>(initialTrafficSourceId ?? null);
  const [carrierNote, setCarrierNote] = useState("");
  const [created, setCreated] = useState<Order | null>(null);
  const [lastBody, setLastBody] = useState<CreateOrderRequest | null>(null);
  const [pendingIntent, setPendingIntent] = useState<Intent | null>(null);
  const [attempt, setAttempt] = useState(0);
  const attemptRef = useRef(0);

  const write = useWriteAction((key, body: CreateOrderRequest) => {
    attemptRef.current += 1;
    setAttempt(attemptRef.current);
    return unwrap(createOrder({ body, headers: { "Idempotency-Key": key } }));
  });

  const perms = usePerms();
  const canApprove = perms.can("order.discount.approve");
  const canReadStock = perms.can("inventory.read");
  const settings = useOrderSettings();
  const sources = useSources();
  const activeSources = sources.items.filter((s) => s.active).sort((a, b) => a.position - b.position);
  const defaultSource = activeSources.find((s) => s.key === "manual") ?? activeSources[0];
  const trafficSourceId = sourceId ?? defaultSource?.id ?? "";

  // Số nhập → số tiền; null là ô sai.
  const qtys = lines.map((l) => parseQty(l.qty));
  const lineDiscounts = lines.map((l) => parseOptMoney(l.discount));
  const orderDiscountN = parseOptMoney(orderDiscount);
  const shipN = parseOptMoney(ship);
  const inputsOk =
    qtys.every((q) => q !== null) &&
    lineDiscounts.every((d) => d !== null) &&
    orderDiscountN !== null &&
    shipN !== null;
  const pricingLines = lines.map((l, i) => ({
    key: i,
    qty: qtys[i] ?? 0,
    unitPrice: l.unitPrice,
    lineDiscount: lineDiscounts[i] ?? 0,
  }));
  const before = tryCompute({
    lines: pricingLines,
    orderDiscount: orderDiscountN ?? 0,
    couponDiscount: 0,
    shippingFee: shipN ?? 0,
  });
  const base = before.totals === null ? null : before.totals.subtotal - before.totals.discountTotal;

  const customerId = customer?.kind === "existing" ? customer.id : null;
  const phone = cleanPhone(address.phone);
  const phoneOrNull = phone.replace(/\D/g, "").length >= 8 ? phone : null;
  const coupon = useCouponCheck({ code: couponCode, base, customerId, phone: phoneOrNull });
  const couponDiscount = coupon.check?.ok === true ? coupon.check.discount : 0;
  const after =
    before.totals === null
      ? before
      : tryCompute({
          lines: pricingLines,
          orderDiscount: orderDiscountN ?? 0,
          couponDiscount,
          shippingFee: shipN ?? 0,
        });
  const totals = after.totals;
  const itemCount = qtys.reduce<number>((s, q) => s + (q ?? 0), 0);

  const pickedDetail = useCustomer(customerId ?? "");
  const form: FormState = {
    customer:
      customer === null
        ? null
        : customer.kind === "new"
          ? { kind: "new" }
          : {
              kind: "existing",
              id: customer.id,
              ...(pickedDetail.data === undefined ? {} : { hasPhone: hasPhoneIdentity(pickedDetail.data) }),
            },
    lines: lines.map((l, i) => ({ variantId: l.variantId, qty: qtys[i] ?? 0, lineDiscount: lineDiscounts[i] ?? 0 })),
    address,
    phoneIsCustomers,
    orderDiscount: orderDiscountN ?? 0,
    // Gửi mã đang hiện trong ô (lưu bằng phím khi chưa rời ô vẫn đúng mã người dùng thấy); máy chủ kiểm lại.
    couponCode: couponText,
    shippingFee: shipN ?? 0,
    trafficSourceId,
    carrierNote,
  };
  const extraBlock = !inputsOk ? TEXT_BAD_MONEY : after.error;
  const block = (intent: Intent) => saveBlock(form, intent) ?? extraBlock;

  const dirty =
    (customer !== null && customer !== initial) ||
    lines.length > 0 ||
    // Địa chỉ đã lưu do form tự điền (khách chọn sẵn từ hồ sơ) chưa phải người dùng gõ.
    (addressState(address) !== "empty" &&
      !(pickedDetail.data?.addresses ?? []).some((s) => sameAddressInput(asInput(s.address), address))) ||
    orderDiscount !== "" ||
    ship !== "" ||
    couponText !== "" ||
    carrierNote !== "";
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);

  const variantIds = [...new Set(lines.map((l) => l.variantId))].sort();
  const dupKey = customerId ?? (customer?.kind === "new" ? phoneOrNull : null);
  const duplicates = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "duplicate-check", { customerId, phone: phoneOrNull, variantIds }),
    enabled: dupKey !== null && variantIds.length > 0,
    queryFn: () =>
      unwrap(
        checkOrderDuplicates({
          query: {
            variantIds,
            ...(customerId === null ? {} : { customerId }),
            ...(customerId === null && phoneOrNull !== null ? { phone: phoneOrNull } : {}),
          },
        }),
      ),
  });
  const dupItems = dupKey !== null && variantIds.length > 0 ? (duplicates.data?.items ?? []) : [];

  const manualBP = totals === null ? 0 : manualDiscountBP(totals);
  const thresholdBP = settings.data?.discountApprovalThresholdBp;
  const overThreshold = perms.loaded && !canApprove && thresholdBP !== undefined && manualBP > thresholdBP;

  const err = write.error;
  const outOfStock = err instanceof ApiError && err.code === "out_of_stock" ? err : null;
  const errVariant = typeof outOfStock?.details.variantId === "string" ? outOfStock.details.variantId : null;
  // Lỗi coupon_rejected của lần lưu cuối chỉ hiện dưới ô mã tới khi người dùng đổi hay bỏ mã.
  const [dismissedErr, setDismissedErr] = useState<unknown>(null);
  const couponRejected = err instanceof ApiError && err.code === "coupon_rejected" ? err : null;
  const rejectedReason =
    couponRejected === null || dismissedErr === couponRejected
      ? null
      : typeof couponRejected.details.reason === "string"
        ? couponRejected.details.reason
        : undefined;

  const resetForm = () => {
    setCustomer(initial);
    setLines([]);
    setAddress(EMPTY_ADDRESS);
    setPhoneIsCustomers(true);
    setOrderDiscount("");
    setShip("");
    setCouponText("");
    setCouponCode("");
    setSourceId(null);
    setCarrierNote("");
  };

  const send = async (body: CreateOrderRequest, intent: Intent) => {
    attemptRef.current = 0;
    setAttempt(0);
    setPendingIntent(intent);
    setCreated(null);
    setLastBody(body);
    const r = await write.run(body);
    setPendingIntent(null);
    if (!r.ok) return;
    setCreated(r.data);
    setLastBody(null);
    resetForm();
    onCreated?.(r.data);
  };

  const save = (intent: Intent) => {
    if (write.pending || block(intent) !== null) return;
    const body = buildRequest(form, intent);
    void send(conversationId === undefined ? body : { ...body, conversationId }, intent);
  };

  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === "F2") {
        e.preventDefault();
        customerRef.current?.focus();
      } else if (e.key === "F3") {
        e.preventDefault();
        productRef.current?.focus();
      } else if (mod && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        saveRef.current("new");
      } else if (mod && e.key === "Enter") {
        e.preventDefault();
        saveRef.current("confirmed");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  // Enter trong ô số chỉ sang ô kế tiếp, không gửi đơn (HV03).
  const focusNext = (e: KeyboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const root = rootRef.current;
    if (root === null) return;
    const els = Array.from(
      root.querySelectorAll<HTMLElement>('input:not([disabled]):not([type="checkbox"]), textarea'),
    );
    els[els.indexOf(e.currentTarget) + 1]?.focus();
  };
  const onNumberKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) focusNext(e);
  };

  const pickCustomer = (v: CustomerChoice | null, text: string) => {
    setCustomer(v);
    if (v?.kind !== "new" || text === "") return;
    // Khách mới: chữ đã gõ điền sẵn vào người nhận (số → SĐT, chữ → tên) khi ô đó còn trống.
    if (/^[\d\s.+-]+$/.test(text)) {
      if (address.phone === "") setAddress({ ...address, phone: text });
    } else if (address.name === "") setAddress({ ...address, name: text });
  };

  const addLine = (h: VariantSearchHit, available: number | null) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.variantId === h.variantId);
      if (i >= 0) return ls.map((l, j) => (j === i ? { ...l, qty: String((parseQty(l.qty) ?? 0) + 1) } : l));
      return [
        ...ls,
        {
          variantId: h.variantId,
          sku: h.sku,
          name: h.productName,
          option: optionText(h),
          unitPrice: h.price,
          available,
          qty: "1",
          discount: "",
        },
      ];
    });
  };

  const busy = write.pending;
  const blockDraft = block("draft");
  const blockNew = block("new");
  const blockConfirm = block("confirmed");
  const btnText = (intent: Intent, label: string) => {
    if (pendingIntent !== intent || !busy) return label;
    const retry = attempt - 1;
    if (retry <= 0) return "Đang lưu…";
    return retry <= MAX_BUSY_SHOWN
      ? `Đang lưu… (gửi lại lần ${String(retry)}/${String(MAX_BUSY_SHOWN)})`
      : `Đang lưu… (gửi lại lần ${String(retry)})`;
  };

  let alert: ReactNode = null;
  if (!busy && err !== null) {
    let title: string;
    let text: ReactNode = null;
    if (outOfStock !== null) {
      const l = lines.find((x) => x.variantId === errVariant);
      const n = outOfStock.details.available;
      title = "Chưa lưu đơn: không đủ hàng.";
      text = `${l !== undefined && typeof n === "number" ? `${l.sku} chỉ còn ${String(n)} có thể bán (người khác vừa lấy). ` : ""}Giảm số lượng hoặc bỏ dòng rồi lưu lại; các dòng khác chưa bị giữ.`;
    } else if (couponRejected !== null) {
      title = "Chưa lưu đơn: bỏ mã hoặc đổi mã giảm giá rồi lưu lại.";
    } else if (err instanceof ApiError && err.status === 403 && err.code === "forbidden") {
      // Task 411: lên đơn bị chặn khi kho giữ hàng ngoài phạm vi order.create của người gọi.
      title = "Chưa lưu đơn: bạn chưa được giao kho giữ hàng của đơn.";
      text = "Nhờ chủ shop gán quyền lên đơn ở kho này hoặc toàn shop.";
    } else if (outcomeUnknown(err) && lastBody !== null) {
      const body = lastBody;
      title = `${write.message ?? ""}.`.replace(/\.\.$/, ".");
      text = (
        <span className="flex flex-col items-start gap-2">
          <span>
            Đơn chưa chắc đã lưu. Bấm "Gửi lại" sẽ gửi đúng đơn cũ: nếu máy chủ đã lưu thì nhận lại đơn đó, không tạo
            đơn mới.
          </span>
          <Button
            size="sm"
            onClick={() => {
              void send(body, body.intent ?? "confirmed");
            }}
          >
            Gửi lại
          </Button>
        </span>
      );
    } else {
      title = write.message ?? errorMessage(err);
    }
    alert = (
      <Alert variant="destructive" role="alert">
        <AlertTitle className="wrap-anywhere">{title}</AlertTitle>
        {text !== null && <AlertDescription className="wrap-anywhere">{text}</AlertDescription>}
      </Alert>
    );
  }

  const reason =
    busy && attempt > 1
      ? "Mạng chập chờn. Đang gửi lại đúng đơn này; dù bấm lại cũng không tạo đơn thứ hai."
      : (blockDraft ?? blockConfirm);
  const draftHint = `Lưu và xác nhận: giữ hàng, đơn "Đã xác nhận". Lưu, xác nhận sau: giữ hàng, đơn mới. Lưu nháp: giữ hàng ${
    settings.data === undefined ? "tới khi hết hạn nháp" : `${percent.format(settings.data.draftTtlMinutes / 60)} giờ`
  } khi còn thiếu địa chỉ; quá hạn tự hủy và nhả hàng.`;
  const otherSaves = (
    <>
      <DropdownMenuItem
        disabled={blockDraft !== null}
        onSelect={() => {
          save("draft");
        }}
      >
        {btnText("draft", "Lưu nháp")}
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={blockNew !== null}
        onSelect={() => {
          save("new");
        }}
      >
        {btnText("new", "Lưu, xác nhận sau")}
      </DropdownMenuItem>
    </>
  );

  return (
    <div ref={rootRef} className="@container flex min-w-0 flex-col gap-4 p-3 md:p-5">
      {/* Tiêu đề như khung chi tiết đơn (h2): PageHeader ẩn tên trên điện thoại vì thanh trên của app có tên màn, mà khung
          phải phủ kín thanh đó. */}
      <div className="flex min-w-0 flex-col gap-1">
        <h2 className="text-lg font-semibold">Lên đơn</h2>
        <p className="text-sm text-muted-foreground">Đơn nhập tay: khách gọi điện, nhắn Zalo, Messenger.</p>
      </div>
      {created !== null && (
        <Alert role="status">
          <AlertTitle className="wrap-anywhere">{`Đã tạo đơn ${created.code}.`}</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            <span className="wrap-anywhere">
              {created.pendingReason === undefined
                ? (STATUS_TEXT[created.status] ?? "")
                : PENDING_TEXT[created.pendingReason]}{" "}
              {(created.warnings ?? [])
                .map((w) => warningText(w))
                .filter((t) => t !== null)
                .join(" ")}
            </span>
            <span className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onOpenOrder(created.id);
                }}
              >
                Mở đơn
              </Button>
              {(created.warnings ?? []).some((w) => w.code === "possible_duplicate") && (
                <Button size="sm" variant="ghost" asChild>
                  <Link to="/don/trung">Xem đơn trùng</Link>
                </Button>
              )}
            </span>
          </AlertDescription>
        </Alert>
      )}
      {/* Hai cột theo bề ngang của form, không theo màn: trong tấm Lên đơn của Hộp chat (768px) ở màn 1280 trở lên, cột
          chính chỉ còn ~390px, khối Khách và Sản phẩm bị bóp (do-vo 50636379675). */}
      <div className="flex min-w-0 flex-col gap-4 @3xl:flex-row @3xl:items-start">
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <CustomerBlock value={customer} onChange={pickCustomer} inputRef={customerRef} />
          <AddressBlock
            value={address}
            onChange={setAddress}
            customer={customer}
            phoneIsCustomers={phoneIsCustomers}
            onPhoneIsCustomers={setPhoneIsCustomers}
            onUseCustomer={(c) => {
              setCustomer({ kind: "existing", ...c });
            }}
          />
          <ProductsBlock
            lines={lines}
            qtys={qtys}
            discounts={lineDiscounts}
            lineTotals={totals?.lines}
            itemCount={itemCount}
            errVariant={errVariant}
            errText={errorMessage(err)}
            onAdd={addLine}
            onLine={(i, patch) => {
              setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
            }}
            onRemove={(i) => {
              setLines((ls) => ls.filter((_, j) => j !== i));
            }}
            onNumberKey={onNumberKey}
            inputRef={productRef}
            canReadStock={canReadStock}
          />
          <Section title="Ghi chú giao hàng">
            <Label htmlFor="ghi-chu-giao" className="sr-only">
              Ghi chú cho hãng vận chuyển
            </Label>
            <Textarea
              id="ghi-chu-giao"
              rows={3}
              maxLength={500}
              placeholder="VD: Cho khách xem hàng, gọi trước khi giao"
              value={carrierNote}
              onChange={(e) => {
                setCarrierNote(e.target.value);
              }}
            />
            <p className="mt-1.5 text-xs text-muted-foreground">
              In lên phiếu gửi hãng. Ghi chú nội bộ viết ở trang đơn sau khi lưu.
            </p>
          </Section>
        </div>
        <aside className="flex min-w-0 flex-col gap-4 @3xl:sticky @3xl:top-12 @3xl:w-80 @3xl:shrink-0 @5xl:w-96">
          <TotalsBlock
            totals={totals}
            itemCount={itemCount}
            orderDiscount={orderDiscount}
            onOrderDiscount={setOrderDiscount}
            orderDiscountInvalid={orderDiscountN === null}
            shippingFee={ship}
            onShippingFee={setShip}
            shippingFeeInvalid={shipN === null}
            onEnter={focusNext}
            error={inputsOk ? after.error : null}
            couponText={couponText}
            onCouponText={(s) => {
              setCouponText(s);
              setDismissedErr(couponRejected);
            }}
            onCouponCommit={() => {
              setCouponCode(couponText.trim().toUpperCase());
            }}
            onCouponClear={() => {
              setCouponText("");
              setCouponCode("");
              setDismissedErr(couponRejected);
            }}
            check={coupon.check}
            checkFailed={coupon.failed}
            rejectedReason={rejectedReason}
          />
          <Section title="Nguồn đơn">
            <Select value={trafficSourceId} onValueChange={setSourceId}>
              <SelectTrigger className="w-full" aria-label="Nguồn đơn">
                <SelectValue placeholder="Chọn nguồn đơn" />
              </SelectTrigger>
              <SelectContent>
                {activeSources.map((s) => (
                  // Tên nguồn dài (nhập tay) xuống dòng trong danh sách, không tràn ô.
                  <SelectItem key={s.id} value={s.id} className="wrap-anywhere">
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Section>
          {dupItems.length > 0 && (
            <Alert>
              <AlertTitle>Có thể trùng đơn.</AlertTitle>
              <AlertDescription className="wrap-anywhere">
                <span>
                  {`${customerId === null ? "SĐT này" : "Khách này"} có ${String(dupItems.length)} đơn ${
                    settings.data === undefined
                      ? "gần đây"
                      : `trong ${percent.format(settings.data.duplicateWindowMinutes / 60)} giờ qua`
                  } có cùng sản phẩm: `}
                  {dupItems.map((o, i) => (
                    <span key={o.id}>
                      {i > 0 && ", "}
                      {/* Tab mới: phần đang gõ của form ở lại. */}
                      <Link
                        to={`/don?mo=${o.id}&nhom=all`}
                        target="_blank"
                        rel="noopener"
                        className="font-medium underline"
                      >
                        {o.code}
                      </Link>{" "}
                      ({shortTime(o.createdAt)}, {formatMoney(o.grandTotal)})
                    </span>
                  ))}
                  . Vẫn lưu được; đơn sẽ có dấu "Nghi trùng".
                </span>
              </AlertDescription>
            </Alert>
          )}
          {overThreshold && (
            <Alert>
              <AlertTitle>{`Giảm tay ${bpText(manualBP)} tạm tính, vượt mức ${bpText(thresholdBP)}.`}</AlertTitle>
              <AlertDescription>
                Lưu được, nhưng đơn sẽ "Chờ duyệt giảm giá" và chưa xác nhận cho tới khi Chủ hoặc Quản lý duyệt. Mã giảm
                giá không tính vào mức này.
              </AlertDescription>
            </Alert>
          )}
          {alert}
          <div className="hidden flex-col gap-2 lg:flex">
            <Button
              size="lg"
              disabled={busy || blockConfirm !== null}
              onClick={() => {
                save("confirmed");
              }}
            >
              {btnText("confirmed", "Lưu và xác nhận")}
            </Button>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                className="flex-1"
                disabled={busy || blockDraft !== null}
                onClick={() => {
                  save("draft");
                }}
              >
                {btnText("draft", "Lưu nháp")}
              </Button>
              <Button
                variant="outline"
                className="flex-1"
                disabled={busy || blockNew !== null}
                onClick={() => {
                  save("new");
                }}
              >
                {btnText("new", "Lưu, xác nhận sau")}
              </Button>
            </div>
            {busy && <Saving />}
            {reason !== null && <p className="text-sm text-muted-foreground">{reason}</p>}
            <p className="text-xs text-muted-foreground">
              {draftHint} Ctrl + Enter: lưu và xác nhận; Ctrl + S: lưu, xác nhận sau.
            </p>
          </div>
          <p className="text-sm text-muted-foreground lg:hidden">{reason}</p>
        </aside>
      </div>
      {/* Dính đáy vùng cuộn của khung phải (điện thoại, máy tính bảng): luôn thấy số thu hộ và nút lưu. */}
      <div className="sticky bottom-0 z-10 -mx-3 -mb-3 flex items-center gap-2 border-t bg-background px-3 py-2 md:-mx-5 md:-mb-5 md:px-5 lg:hidden">
        <div className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="text-xs text-muted-foreground">Thu hộ (COD)</span>
          {totals === null ? <span>—</span> : <Money value={totals.grandTotal} className="font-semibold" />}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="icon" aria-label="Cách lưu khác" disabled={busy}>
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">{otherSaves}</DropdownMenuContent>
        </DropdownMenu>
        <Button
          disabled={busy || blockConfirm !== null}
          onClick={() => {
            save("confirmed");
          }}
        >
          {btnText("confirmed", "Lưu và xác nhận")}
        </Button>
      </div>
    </div>
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** Khách chọn sẵn từ ?khach= (mã hoặc id); hồ sơ đã gộp thì lên đơn cho hồ sơ gốc (rootId). */
function usePresetCustomer(param: string) {
  return useQuery({
    queryKey: queryKey(CUSTOMER_TOPIC, "preset", param),
    enabled: param !== "",
    retry: false,
    queryFn: async () => {
      if (UUID.test(param)) {
        const c = await unwrap(getCustomer({ path: { id: param } }));
        return { id: c.rootId, code: c.code, fullName: c.fullName };
      }
      const found = await unwrap(listCustomers({ query: { q: param, limit: 5 } }));
      const c = found.items.find((x) => x.code.toLowerCase() === param.toLowerCase());
      return c === undefined ? null : { id: c.id, code: c.code, fullName: c.fullName };
    },
  });
}

/** Form Lên đơn của khung phải; ?khach=<mã hoặc id> (nút "Lên đơn" ở hồ sơ khách) chọn sẵn khách đó. */
export function NewOrderPane(p: Omit<NewOrderProps, "initialCustomer">) {
  const [params] = useSearchParams();
  const khach = (params.get("khach") ?? "").trim();
  const preset = usePresetCustomer(khach);
  if (khach !== "" && preset.isPending) return <LoadingLines />;
  return (
    <>
      {khach !== "" && (preset.data ?? null) === null && (
        <Alert className="mx-3 mt-3 w-auto md:mx-5 md:mt-5">
          <AlertTitle className="wrap-anywhere">{`Không tìm thấy khách "${khach}". Chọn khách ở ô Khách.`}</AlertTitle>
        </Alert>
      )}
      <NewOrder
        key={preset.data?.id ?? ""}
        {...p}
        {...(preset.data === undefined || preset.data === null ? {} : { initialCustomer: preset.data })}
      />
    </>
  );
}

/** /don/moi (đường cũ, nút ở hồ sơ khách): mở form Lên đơn ở khung phải của màn Đơn, giữ ?khach=. */
export function NewOrderRedirect() {
  const [params] = useSearchParams();
  const q = new URLSearchParams({ mo: NEW_ID });
  const khach = params.get("khach");
  if (khach !== null) q.set("khach", khach);
  return <Navigate replace to={`/don?${q.toString()}`} />;
}
