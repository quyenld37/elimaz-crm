// Form thêm và sửa đơn (plan việc 3), dùng ở hộp Thêm mới và tab Xác nhận của chi tiết. Thứ tự khối theo Nhanh: Khách
// hàng, Sản phẩm, Vận chuyển, Đơn hàng, Thanh toán, thanh dưới. Lưu gồm một lệnh chính (tạo hoặc sửa) rồi vài lệnh nhỏ
// (chờ khách, ghi chú nội bộ, mở lại): lệnh chính xong là đơn đã có, lệnh nhỏ lỗi thì báo riêng, không tạo đơn lần hai.
// layout "column": bản gọn trong khung phải Hộp chat (OrderColumn.tsx, compactBits.tsx). Khách của hội thoại cố định, chữ đang gõ và lệnh
// đang chạy nằm trong ngăn nhớ (formMemory.ts) nên form bị tháo ra giữa chừng vẫn không mất, không gửi hai lần.
import { InvoiceBuyerTab, NO_BUYER, saveNewOrderBuyer } from "../../shared/OrderInvoice";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Lock, Plus, Printer, Save, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import {
  addOrderNote,
  checkCoupon,
  checkOrderDuplicates,
  getCustomer,
  listCustomers,
  listOrders,
  searchVariants,
  type CustomerListItem,
  type CustomerStats,
  type Order,
  pickShippingFee,
  quoteStaffCampaigns,
  type CampaignPrice,
  type PickShippingFeeRequest,
  type ShippingFeePick,
  type OrderListItem,
  type VariantSearchHit,
  createOrder,
  type CreateOrderRequest,
} from "../../api";
import { errorMessage, unwrap, ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { NO_STAFF } from "../../shared/orderReport";
import { DEFAULT_FEE, nextFee } from "../../shared/shippingFee";
import { useNow } from "../../app/useNow";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  FullDialog,
  type Hue,
  INPUT,
  LockedItems,
  LockedMenu,
  Money,
  MoneyInput,
  ORDER_HUE,
  type OrderFormProps,
  PickField,
  Section,
  StatusBadge,
  Suggest,
  Thumb,
  cleanPhone,
  displayPhone,
  formatCount,
  isConflict,
  listTime,
  moneyInput,
  parseMoney,
  thumbSrc,
  useDebounced,
  useLeaveBlock,
  useLeaveGuard,
  PERM,
  usePerms,
  vnMidnight,
} from "../../shared/khung";
import {
  PENDING_TEXT,
  addressOf,
  buildRequest,
  buildUpdate,
  couponReasonText,
  customerQuery,
  hasPhoneIdentity,
  maskPhone,
  warningText,
  EMPTY_ADDRESS,
  type AddressInput,
  type FormState,
  type PickedCustomer,
} from "../len-don/orderRules";
import { addressText } from "../../shared/address";
import { AddressArea } from "../../shared/AddressArea";
import { useAreaText } from "../../shared/AreaField";
import { customerPhone, seedFor, seedOfCustomer } from "../../shared/newOrder";
import { isMasked } from "../../shared/phone";
import { CustomerBar, oftenReturns } from "../../shared/CustomerBar";
import { SourceForm } from "../../shared/SourceForm";
import {
  NO_DISCOUNT,
  addressErrors,
  chatAddressErrors,
  firstCareBy,
  formMoney,
  hitText,
  qtyOf,
  safeCreate,
  safeUpdate,
  type AddressField,
  type Discount,
  type EditLine,
  type FormDraft,
  NO_PREPAID,
  prepaidCheck,
  prepaidPatch,
} from "./formRules";
import { memoryOf, type Created } from "./formMemory";
import { chipText } from "./labels";
import { TEXT_CONFLICT, sendAct, failToast } from "./orderActions";
import { OrderStatusBadge, orderHue } from "./orderBits";
import { ORDER_TOPIC, reloadOrder, useItemStock, useOrderWarehouse, useSources } from "./orderData";
import { goodsValue } from "../shipping/parcelRules";
import {
  EMPTY_PARCEL,
  badWeight,
  changedDraft,
  keepParcel,
  parcelOf,
  sizeOf,
  editedParcel,
  withRefuseFee,
  type ParcelDraft,
  type RawParcel,
} from "./parcelDraft";
import { badRefuseFee, useRefuseFee } from "../../shared/refuseFee";
import { ParcelFields, ShipFeeField } from "./ParcelFields";
import { DraftQuoteList, QuoteList } from "./QuoteList";
import { CampaignNote, ChangedPrices, DiscountInput, RemoveButton, Stepper, StockChip } from "./lineInputs";
import {
  campaignPricesOf,
  changedPrices,
  patchLine,
  toFormLine,
  withCampaigns,
  type ChangedPrice,
} from "./campaignLines";
import { levelsQuery, loyaltyOf, loyaltySettingsQuery, reloadLoyalty } from "../../shared/loyalty";
import { RedeemField } from "./RedeemField";
import { earnEstimate, orderPoints, readRedeem, redeemErrorText } from "./redeemRules";
import { Block, CompactLine, FoldButton, countText } from "./compactBits";
import { CompactExtras, CompactOrigin, CompactShipping } from "./compactBlocks";
import { reopenError } from "./ReopenOrder";
import { useStaff } from "./useStaff";
import { useBankFloor } from "../payments/attemptData";

/** Trạng thái chọn được khi lưu; "keep": giữ trạng thái đang có của đơn. */
type Target = "keep" | "confirmed" | "new" | "awaiting_customer" | "out_of_stock";

/** Trạng thái của Nhanh có trong ô chọn khi thêm đơn nhưng nhân viên không tự đặt được. */
const LOCKED_TARGETS = ["Hệ thống hủy", "Thất bại"];

/** Đơn đang ở trạng thái nào thì lưu sang được trạng thái nào. */
function targetsOf(o: Order | undefined): readonly { key: Target; text: string; hue: Hue }[] {
  const confirmed = { key: "confirmed" as const, text: "Đã xác nhận", hue: ORDER_HUE.confirmed };
  const fresh = { key: "new" as const, text: "Mới", hue: ORDER_HUE.new };
  const wait = { key: "awaiting_customer" as const, text: "Chờ xác nhận", hue: ORDER_HUE.awaiting_customer };
  const out = { key: "out_of_stock" as const, text: "Hết hàng", hue: ORDER_HUE.out_of_stock };
  if (o === undefined) return [confirmed, fresh, wait, out];
  const keep = { key: "keep" as const, text: chipText({ ...o, label: o.label ?? "new" }), hue: orderHue(o) };
  switch (o.label) {
    case "new":
      return [keep, confirmed, wait];
    case "awaiting_customer":
      return [keep, confirmed, fresh];
    case "draft":
    case "out_of_stock":
      return [keep, confirmed];
    case "cancelled":
      return [
        { key: "keep", text: "Đã hủy", hue: ORDER_HUE.cancelled },
        { key: "confirmed", text: "Đã xác nhận (mở lại đơn)", hue: ORDER_HUE.confirmed },
      ];
    default:
      return [keep];
  }
}

const lineOf = (hit: VariantSearchHit, key: number): EditLine => ({
  key,
  variantId: hit.variantId,
  sku: hit.sku,
  name: [hit.productName, hit.color, hit.size].filter((x) => x !== "").join(" - "),
  thumb: thumbSrc(hit.thumbnail),
  price: hit.price,
  base: hit.price,
  priceText: moneyInput(hit.price),
  available: hit.available,
  qty: "1",
  discount: NO_DISCOUNT,
});

const asDiscount = (n: number | undefined): Discount =>
  n === undefined || n === 0 ? NO_DISCOUNT : { text: moneyInput(n), unit: "đ" };

const linesOf = (o: Order | undefined): EditLine[] =>
  (o?.items ?? []).map((it, i) => ({
    key: i,
    itemId: it.id,
    variantId: it.variantId,
    sku: it.sku,
    name: it.name,
    thumb: thumbSrc(it.thumbnail),
    price: it.unitPrice,
    base: it.unitPrice,
    priceText: moneyInput(it.unitPrice),
    qty: String(it.qty),
    discount: asDiscount(it.lineDiscount),
    campaign: it.campaign,
  }));

export function OrderForm({
  order: live,
  hold,
  customerId,
  draft,
  onDirty,
  onSaved,
  onReload,
  onOpenOrder,
  layout = "page",
  initial,
  column,
}: {
  /** Đơn đang sửa; không có: đơn mới. */
  order?: Order;
  /** Đang chờ khách chuyển khoản: không đổi trạng thái, không in. */
  hold?: string | undefined;
  /** Đơn mới cho khách có sẵn. */
  customerId?: string | undefined;
  /** Đơn mới copy từ một đơn có sẵn. */
  draft?: FormDraft | undefined;
  onDirty: (v: boolean) => void;
  /** print: nhân viên bấm Lưu và in. */
  onSaved: (o: Order, print: boolean) => void;
  /** Bản mới của đơn khi người khác vừa sửa. */
  onReload?: () => void;
  /** Có: toast lưu xong kèm nút Mở đơn (dùng khi lưu xong là rời màn Đơn). */
  onOpenOrder?: ((o: Order) => void) | undefined;
  /** column: một cột cho khung hẹp; đi cùng `initial` và `column`. */
  layout?: "page" | "column";
  /** Điều đã biết khi lên đơn từ một hội thoại. */
  initial?: OrderFormProps["initial"];
  column?: Omit<OrderFormProps, "initial" | "round">;
}) {
  const narrow = layout === "column";
  const [memory] = useState(() => (column === undefined ? undefined : memoryOf(column.box)));
  const [was] = useState(() => memory?.kept);
  const qc = useQueryClient();
  const { can, userId } = usePerms();
  const sources = useSources();
  const staff = useStaff();
  // Bản đơn mà các ô đang sửa trên đó; `live` là bản mới nhất, khác version thì người khác vừa đổi đơn.
  const [order, setOrder] = useState(live);
  const scope = order?.editScope;

  const fixedId = initial?.customerId ?? customerId;
  const [customer, setCustomer] = useState<PickedCustomer>(
    was !== undefined && initial?.customerId === undefined
      ? was.customer
      : order !== undefined
        ? { kind: "existing", id: order.customerId }
        : draft !== undefined
          ? { kind: "existing", id: draft.customerId }
          : fixedId === undefined
            ? { kind: "new" }
            : { kind: "existing", id: fixedId },
  );
  // Mở từ "Tạo đơn cho khách": tên, địa chỉ của dòng đang mở (hồ sơ khách tải được thì điền đè).
  const [seed] = useState(() =>
    order === undefined && draft === undefined && customerId !== undefined ? seedFor(customerId) : undefined,
  );
  const [address, setAddress] = useState<AddressInput>(
    () =>
      was?.address ??
      draft?.address ??
      seed?.address ??
      (initial === undefined
        ? addressOf(order?.shipAddress)
        : { ...EMPTY_ADDRESS, name: initial.name, phone: displayPhone(initial.phone) }),
  );
  // SĐT đang lưu ở máy chủ mà ô đang hiện: số che còn y nguyên thì được giữ, không bắt gõ lại.
  // `orderId`: số đó là số người nhận của một dòng đơn, không phải của hồ sơ khách.
  // `name`: tên đang có của khách, chỉ dùng ở cột Hộp chat.
  const [kept, setKept] = useState<{ phone: string; name?: string; orderId?: string | undefined }>(() => ({
    ...(was?.base ?? { phone: address.phone, name: address.name, orderId: seed?.phoneFromOrderId }),
  }));
  // Đơn đang copy; đổi khách thì thôi, vì máy chủ sẽ lấy SĐT của đơn gốc nếu khách lại trùng.
  const [copiedFrom, setCopiedFrom] = useState(draft?.fromId);
  const [lines, setLines] = useState<readonly EditLine[]>(() => was?.lines ?? draft?.lines ?? linesOf(order));
  const nextKey = useRef(was?.nextKey ?? 1_000);
  const [orderDiscount, setOrderDiscount] = useState<Discount>(
    () => was?.orderDiscount ?? draft?.orderDiscount ?? asDiscount(order?.orderDiscount),
  );
  // Tiền trả trước. Tạo đơn thì ai thêm được đơn cũng ghi được; đơn có sẵn: chưa gửi hãng, chưa hủy, và có quyền ghi tiền.
  const had = order?.prepaid ?? NO_PREPAID;
  const [deposit, setDeposit] = useState(was?.deposit ?? moneyInput(had.deposit || undefined));
  const [bank, setBank] = useState(was?.bank ?? moneyInput(had.bankTransfer || undefined));
  const prepaidLock =
    order === undefined
      ? null
      : scope?.discounts !== true
        ? order.label === "cancelled"
          ? "Đơn đã hủy, không đổi được tiền trả trước"
          : "Đơn đã gửi hãng, không đổi được tiền trả trước"
        : can(PERM.paymentRecord)
          ? null
          : "Bạn không có quyền đổi tiền trả trước";
  // Tiền chuyển khoản Hệ thống đã ghi: chưa biết số thì chưa cho sửa ô.
  const system = useBankFloor(order?.id, had.bankTransfer > 0 && prepaidLock === null);
  const [couponText, setCouponText] = useState(was?.couponText ?? order?.couponCode ?? "");
  const [coupon, setCoupon] = useState(was?.coupon ?? order?.couponCode ?? "");
  // Tiêu điểm: đơn đang sửa mở ra với số điểm đã tiêu.
  const hadPoints = orderPoints(order);
  const [pointsText, setPointsText] = useState(
    was?.pointsText ?? (hadPoints.redeemed > 0 ? String(hadPoints.redeemed) : ""),
  );
  const [lowered, setLowered] = useState<number | null>(null);
  const [typedFee, setTypedFee] = useState(was?.typedFee ?? moneyInput(order?.shippingFee ?? DEFAULT_FEE));
  // Nhân viên đã gõ phí thì phí gợi ý không bao giờ đè lên nữa.
  const [feeTouched, setFeeTouched] = useState(was?.feeTouched ?? false);
  const [appliedPick, setAppliedPick] = useState<ShippingFeePick | undefined>(was?.appliedPick);
  // Phí SPX của bảng giá và ô "Lấy theo phí HVC": tích thì phí báo khách đi theo phí hãng.
  const [carrierFee, setCarrierFee] = useState<number | null>(null);
  const [follow, setFollow] = useState(false);
  const waitFee = follow && carrierFee === null;
  const shipFee = follow && carrierFee !== null ? moneyInput(carrierFee) : typedFee;
  const [sourceId, setSourceId] = useState(
    was?.sourceId ?? draft?.trafficSourceId ?? order?.trafficSourceId ?? initial?.trafficSourceId ?? "",
  );
  // Đơn mới không lên được với nguồn đã ẩn (đơn copy, hay nguồn vừa bị ẩn lúc đang gõ): coi như chưa chọn. Đơn đang
  // sửa thì giữ nguồn của nó.
  const retired = order === undefined && sources.items.some((s) => s.id === sourceId && !s.active);
  const chosenSource = retired ? "" : sourceId;
  const [addingSource, setAddingSource] = useState(false);
  const [careBy, setCareBy] = useState(
    () => was?.careBy ?? firstCareBy(order, draft?.careBy ?? initial?.careBy, userId),
  );
  const [printNote, setPrintNote] = useState(was?.printNote ?? draft?.carrierNote ?? order?.carrierNote ?? "");
  const [staffNote, setStaffNote] = useState(was?.staffNote ?? draft?.staffNote ?? "");
  const [rawParcel, setParcel] = useState<RawParcel>(
    () => was?.parcel ?? (order === undefined ? EMPTY_PARCEL : parcelOf(order)),
  );
  const { fee: refuseFee } = useRefuseFee();
  const parcel = withRefuseFee(rawParcel, refuseFee ?? 0);
  const changeParcel = (d: ParcelDraft) => {
    setParcel((raw) => editedParcel(raw, parcel, d));
  };
  // Trạng thái lưu được theo quyền: xác nhận (và mở lại đơn) cần quyền xác nhận; chờ khách, hết hàng, đưa về Mới của đơn
  // có sẵn cần quyền hủy đơn.
  const targets = targetsOf(order).filter(
    (t) =>
      t.key === "keep" ||
      (hold === undefined &&
        ((order === undefined && t.key === "new") ||
          can(t.key === "confirmed" ? PERM.orderConfirm : PERM.orderCancel))),
  );
  const [chosen, setTarget] = useState<Target | null>(() => targets.find((t) => t.key === was?.target)?.key ?? null);
  const target: Target = chosen ?? targets[0]?.key ?? "keep";
  const [tried, setTried] = useState(was?.tried ?? false);
  const root = useRef<HTMLDivElement>(null);
  /** Mọi thay đổi của nhân viên đi qua đây để biết form còn thay đổi chưa lưu. */
  const edit =
    <A extends unknown[]>(fn: (...a: A) => void) =>
    (...a: A) => {
      onDirty(true);
      fn(...a);
    };

  // Khách có sẵn: số đơn thành công, hoàn; đơn mới thì tự điền tên, SĐT, địa chỉ.
  const pickedId = customer.kind === "existing" ? customer.id : "";
  const profile = useQuery({
    queryKey: queryKey("customer.changed", "detail", pickedId),
    enabled: pickedId !== "" && can(PERM.customerDetail),
    queryFn: () => unwrap(getCustomer({ path: { id: pickedId } })),
  });
  const recent = useQuery({
    ...recentOrdersQuery(pickedId),
    enabled: order === undefined && pickedId !== "",
    staleTime: 0,
  });
  // Đơn copy đã có sẵn địa chỉ của đơn gốc: không điền đè bằng địa chỉ của khách.
  const filledFor = useRef(was?.filledFor ?? order?.customerId ?? draft?.customerId ?? "");
  useEffect(() => {
    const c = profile.data;
    // Cột Hộp chat dựng form mới ngay sau khi lưu: chờ hồ sơ tải lại, vì đơn đầu vừa ghi SĐT, địa chỉ vào đó.
    // Chờ cả danh sách đơn: đơn vừa lưu phải có trong đó. Không tải được thì dùng địa chỉ trong hồ sơ.
    const waiting = recent.isFetching || (narrow && profile.isFetching);
    if (c?.id !== pickedId || filledFor.current === c.id || waiting) return;
    filledFor.current = c.id;
    // Khách hay nhận ở nơi vừa giao: lấy địa chỉ của đơn gần nhất, chưa có đơn thì lấy địa chỉ mặc định.
    const last = lastShipped(recent.data?.items ?? []);
    // Không có mặc định: địa chỉ thêm gần nhất, như danh sách khách (máy chủ trả cũ trước).
    // Hồ sơ đã gộp có thể có hai mặc định: của hồ sơ gốc đứng trước, đúng thứ tự máy chủ lấy SĐT.
    const defaults = c.addresses.filter((a) => a.isDefault);
    const saved =
      last?.shipAddress ?? (defaults.find((a) => a.customerId === c.id) ?? defaults[0] ?? c.addresses.at(-1))?.address;
    const phone = displayPhone(customerPhone(c.identities.filter((i) => i.kind === "phone").map((i) => i.value)));
    // Đồng bộ từ hồ sơ khách tải bất đồng bộ vào ô nhập, một lần mỗi khách.
    const next = saved === undefined ? { ...EMPTY_ADDRESS, name: c.fullName, phone } : addressOf(saved);
    setKept({ phone: next.phone, name: next.name, orderId: last?.id });
    setAddress((now) => {
      if (!narrow) return saved === undefined ? { ...now, name: c.fullName, phone } : next;
      // Hồ sơ về chậm: chữ nhân viên đã gõ, địa chỉ vừa lấy từ tin thì giữ, chỉ điền ô còn trống.
      const name = now.name === "" || now.name === initial?.name ? next.name : now.name;
      const own = now.phone !== "" && now.phone !== displayPhone(initial?.phone ?? "");
      const area = now.line === "" && now.provinceCode === "" && now.oldArea === undefined ? next : now;
      return { ...area, name, phone: own ? now.phone : next.phone };
    });
  }, [profile.data, profile.isFetching, recent.data, recent.isFetching, pickedId, narrow, initial]);

  const warehouse = useOrderWarehouse(order);
  // Tồn của các món đang có trong đơn: tìm theo mã; số bán được gồm cả phần đơn này đang giữ.
  const stock = useItemStock(order?.items ?? [], warehouse);
  const holds = order !== undefined && order.label !== "cancelled";
  // Giá chiến dịch của món mới thêm. Đơn web, đơn đổi hàng: máy chủ không nhận chiến dịch.
  const [refused, setRefused] = useState<ReadonlyMap<string, CampaignPrice>>(new Map());
  const [changed, setChanged] = useState<readonly ChangedPrice[]>([]);
  const newIds = [...new Set(lines.filter((l) => l.itemId === undefined).map((l) => l.variantId))].sort();
  const askCampaign =
    newIds.length > 0 &&
    can("order.create") &&
    (order === undefined || (order.channel !== "web" && (order.orderType ?? "ship") === "ship"));
  const campaigns = useQuery({
    queryKey: queryKey("promo.staff-campaigns", newIds),
    enabled: askCampaign,
    staleTime: 0,
    // Thêm món thì giá các món trước vẫn hiện trong lúc hỏi lại.
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(quoteStaffCampaigns({ body: { variantIds: newIds } })),
  });
  const campaignWaiting = askCampaign && (campaigns.isPending || campaigns.isPlaceholderData);
  const prices = new Map((askCampaign ? (campaigns.data?.items ?? []) : []).map((p) => [p.variantId, p]));
  for (const [id, p] of refused) prices.set(id, p);
  const known = withCampaigns(lines, prices).map((l) => {
    if (l.itemId === undefined || order === undefined) return l;
    const i = order.items.findIndex((it) => it.id === l.itemId);
    const hits: readonly VariantSearchHit[] = stock[i]?.data ?? [];
    const free = hits.find((h) => h.variantId === l.variantId)?.available;
    return free === undefined ? l : { ...l, available: free + (holds ? (order.items[i]?.qty ?? 0) : 0) };
  });

  const phoneKey = cleanPhone(address.phone);
  const fullPhone = /^\+?\d{10,15}$/u.test(phoneKey) ? phoneKey : undefined;
  const preBase = formMoney(known, orderDiscount, 0, shipFee).couponBase;
  // Đơn đang sửa mà không đổi mã hay tiền hàng: giữ số giảm máy chủ đã tính, mã đã dùng cho chính đơn này không kiểm lại.
  const sameCoupon =
    order !== undefined &&
    coupon === (order.couponCode ?? "") &&
    preBase === formMoney(linesOf(order), asDiscount(order.orderDiscount), 0, "").couponBase;
  const couponQuery = {
    code: coupon,
    base: preBase,
    ...(order === undefined ? {} : { orderId: order.id }),
    ...(pickedId === "" ? {} : { customerId: pickedId }),
    ...(pickedId !== "" || fullPhone === undefined ? {} : { phone: fullPhone }),
  };
  const couponCheck = useQuery({
    queryKey: queryKey("promo.coupon-check", couponQuery),
    enabled: coupon !== "" && preBase > 0 && !sameCoupon,
    queryFn: () => unwrap(checkCoupon({ query: couponQuery })),
  });
  const couponDiscount =
    coupon === ""
      ? 0
      : sameCoupon
        ? (order.couponDiscount ?? 0)
        : couponCheck.data?.ok === true
          ? couponCheck.data.discount
          : 0;
  const couponError =
    coupon === "" || sameCoupon
      ? null
      : couponCheck.isError
        ? errorMessage(couponCheck.error)
        : couponCheck.data?.ok === false
          ? couponReasonText(couponCheck.data.reason)
          : null;
  // Tiêu điểm tính trên tiền hàng sau chiết khấu và mã. Chương trình tắt hay chưa có số của khách: giữ số đơn đang có.
  const loyalty = useQuery(loyaltySettingsQuery).data;
  const levels = useQuery(levelsQuery).data?.items;
  const member = profile.data?.id !== pickedId ? null : loyaltyOf(profile.data, levels);
  const pointsLock =
    scope === undefined || scope.discounts
      ? null
      : order?.label === "cancelled"
        ? "Đơn đã hủy, không sửa được số điểm tiêu"
        : "Đơn đã gửi hãng, không sửa được số điểm tiêu";
  // Không dùng preBase: nền của mã bỏ các dòng chiến dịch cấm mã, còn điểm tính trên mọi dòng.
  const beforePoints = formMoney(known, orderDiscount, couponDiscount, shipFee).totals;
  const pointsBase = beforePoints === null ? 0 : goodsValue(beforePoints);
  const redeem =
    loyalty?.enabled !== true || member === null || pointsLock !== null
      ? null
      : readRedeem(pointsText, pointsBase, member.points, hadPoints.redeemed, loyalty);
  // Đổi món, đổi mã làm số đang gõ vượt mức tối đa: tự hạ về mức tối đa, có dòng nhắc.
  const maxNow = redeem?.max ?? null;
  const [maxWas, setMaxWas] = useState(maxNow);
  if (maxNow !== maxWas) {
    setMaxWas(maxNow);
    const typed = parseMoney(pointsText);
    if (maxNow !== null && maxWas !== null && typed !== null && typed > maxNow && typed <= maxWas) {
      setPointsText(maxNow === 0 ? "" : String(maxNow));
      setLowered(maxNow);
    }
  }
  // Đổi khách: điểm của khách cũ không theo sang.
  const [pointsFor, setPointsFor] = useState(pickedId);
  if (pointsFor !== pickedId) {
    setPointsFor(pickedId);
    setPointsText("");
    setLowered(null);
  }
  const pointsDiscount = redeem === null ? hadPoints.discount : redeem.discount;
  const money = formMoney(known, orderDiscount, couponDiscount + pointsDiscount, shipFee);
  const toEarn =
    loyalty === undefined || member === null || money.totals === null
      ? 0
      : earnEstimate(
          goodsValue(money.totals),
          {
            redeemed: redeem?.points ?? hadPoints.redeemed,
            discounted: money.totals.discountTotal - pointsDiscount > 0,
            multiplierPct: member.level?.multiplierPct ?? 100,
          },
          loyalty,
        );
  /** Chỉ gửi khi số điểm tiêu đổi. Trường chờ máy chủ (TD-5). */
  const pointsPatch: { pointsRedeemed?: number } =
    redeem === null || redeem.points === hadPoints.redeemed ? {} : { pointsRedeemed: redeem.points };
  const paid = prepaidCheck({
    deposit,
    bank,
    grand: money.totals?.grandTotal ?? null,
    had,
    other: Math.max(0, (order?.prepaidTotal ?? 0) - had.deposit - had.bankTransfer),
    locked: scope !== undefined && !scope.discounts,
    floor: system.floor,
  });
  const prepaidSum = money.totals === null || paid.collect === null ? 0 : money.totals.grandTotal - paid.collect;
  // Phí ship gợi ý theo bảng phí: chỉ đơn mới (sửa đơn cũ không tự đổi phí), tính lại khi đổi món, số lượng, tỉnh, xã.
  const question: PickShippingFeeRequest | null =
    order !== undefined || feeTouched || known.length === 0 || money.lineErrors.size > 0
      ? null
      : {
          lines: known.map((l) => ({ variantId: l.variantId, qty: qtyOf(l) })),
          subtotal: known.reduce((n, l) => n + qtyOf(l) * l.price - (money.lineDiscount.get(l.key) ?? 0), 0),
          provinceCode: address.provinceCode,
          wardCode: address.wardCode,
        };
  const asked = question === null ? "" : JSON.stringify(question);
  const settled = useDebounced(asked, 400);
  // Khóa truy vấn là nội dung hỏi, chỉ hỏi khi nội dung đã đứng yên: kết quả về trễ của nội dung cũ không hiện ra.
  const current = question !== null && asked === settled;
  const fee = useQuery({
    queryKey: queryKey("order.shipping-fee", settled),
    enabled: current,
    staleTime: 0,
    retry: false,
    // Chỉ chạy khi `current`, lúc đó `question` đúng là nội dung của khóa.
    queryFn: () =>
      question === null ? Promise.reject(new Error("chưa có gì để tính")) : unwrap(pickShippingFee({ body: question })),
  });
  if (current && fee.data !== undefined && fee.data !== appliedPick) {
    setAppliedPick(fee.data);
    setTypedFee(nextFee({ touched: feeTouched, current: typedFee, pick: fee.data }).fee);
  }
  const feeWaiting = asked !== "" && (asked !== settled || fee.isPending);
  const feeHint = feeTouched
    ? null
    : current && fee.isError
      ? `Chưa tính được phí ship (${errorMessage(fee.error)}), đang giữ ${typedFee}đ. Kiểm lại trước khi lưu.`
      : feeWaiting
        ? "Đang tính phí ship…"
        : appliedPick === undefined
          ? null
          : nextFee({ touched: false, current: typedFee, pick: appliedPick }).note;
  // Nhân viên thêm đơn mới thì bắt nhập đủ địa chỉ ở mọi trạng thái (plan việc 3); sửa đơn có sẵn giữ luật cũ.
  const full =
    order === undefined ||
    target === "confirmed" ||
    (target === "keep" && order.shipAddress?.line !== undefined && order.shipAddress.line !== "");
  // Đổi sang khách mới thì số che của khách cũ không còn dùng được.
  const keptPhone = order === undefined ? kept.phone : addressOf(order.shipAddress).phone;
  const errors =
    narrow && customer.kind === "existing"
      ? chatAddressErrors(address, target === "confirmed", { phone: kept.phone, name: kept.name ?? "" })
      : addressErrors(
          address,
          narrow ? target === "confirmed" : full,
          customer.kind === "existing" ? keptPhone : undefined,
        );
  if (order === undefined && !narrow && errors.line !== undefined) errors.line = "Bạn chưa nhập địa chỉ khách hàng";
  // Khách có nhiều số đang che thì ô để trống: người không được xem SĐT phải hỏi khách đủ số.
  if (errors.phone !== undefined && address.phone === "" && customer.kind === "existing" && !can("customer.phone.read"))
    errors.phone = "Gõ đủ số điện thoại của khách";
  const badSize = sizeOf(parcel) === null;
  // Đơn chưa lưu: đủ món và nơi nhận thì hỏi giá SPX. Tiền thu hộ không tính phí ship khi phí đó đang lấy theo hãng, không
  // thì giá về lại đổi câu hỏi và hỏi mãi.
  const goods = money.totals === null ? 0 : goodsValue(money.totals);
  const draftOrder =
    order !== undefined || money.totals === null || known.length === 0 || address.wardCode === ""
      ? null
      : {
          provinceCode: address.provinceCode,
          wardCode: address.wardCode,
          itemCount: known.reduce((n, l) => n + qtyOf(l), 0),
          subtotal: money.totals.subtotal,
          discountTotal: money.totals.discountTotal,
          codAmount: Math.max(0, goods + (follow ? 0 : money.shippingFee) - prepaidSum),
        };
  const badDeclared = parcel.declared.trim() !== "" && parseMoney(parcel.declared) === null;
  const blocked =
    Object.keys(errors).length > 0 ||
    lines.length === 0 ||
    money.totals === null ||
    couponError !== null ||
    couponCheck.isFetching ||
    (redeem !== null && redeem.error !== null) ||
    waitFee ||
    badSize ||
    badDeclared ||
    paid.value === null ||
    paid.depositError !== null ||
    paid.bankError !== null ||
    badWeight(parcel) ||
    badRefuseFee(parcel.feeOnRefuse);
  const show = (k: AddressField) => (tried ? errors[k] : undefined);

  const variantIds = [...new Set(lines.map((l) => l.variantId))];
  const dupQuery = { variantIds, ...(pickedId === "" ? { phone: fullPhone ?? "" } : { customerId: pickedId }) };
  const duplicates = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "duplicates", dupQuery),
    enabled: can("order.create") && variantIds.length > 0 && (pickedId !== "" || fullPhone !== undefined),
    queryFn: () => unwrap(checkOrderDuplicates({ query: dupQuery })),
  });
  const twins = (duplicates.data?.items ?? []).filter((x) => x.id !== order?.id);
  const hiddenTwins = duplicates.data?.hiddenCount ?? 0;

  const create = useWriteAction(
    async (key, body: CreateOrderRequest): Promise<Created> =>
      memory === undefined
        ? { order: await unwrap(createOrder({ body, headers: { "Idempotency-Key": key } })), changed: false }
        : memory.post(key, body),
    { slot: memory?.create },
  );
  const act = useWriteAction(sendAct, { slot: memory?.act });
  const reopen = useWriteAction(sendAct);
  const note = useWriteAction(
    (key, b: { id: string; body: string }): Promise<unknown> =>
      unwrap(addOrderNote({ path: { id: b.id }, body: { body: b.body }, headers: { "Idempotency-Key": key } })),
    { slot: memory?.note },
  );
  const saving = column?.saving ?? (create.pending || act.pending || reopen.pending || note.pending);
  const [ownFailed, setFailed] = useState<unknown>(null);
  const failed = column === undefined ? ownFailed : column.failed;
  // Cất sau mỗi lần vẽ, trước khi kịp bấm sang hội thoại khác.
  useLayoutEffect(() => {
    memory?.keep({
      customer,
      address,
      base: { phone: kept.phone, name: kept.name ?? "", orderId: kept.orderId },
      filledFor: filledFor.current,
      lines,
      nextKey: nextKey.current,
      orderDiscount,
      deposit,
      bank,
      couponText,
      coupon,
      pointsText,
      typedFee,
      feeTouched,
      appliedPick,
      sourceId,
      careBy,
      printNote,
      staffNote,
      parcel: rawParcel,
      target: chosen ?? "",
      tried,
    });
  });
  /** Tên khách trong câu báo: lưu ở hội thoại này nhưng có thể đang xem hội thoại khác. */
  const whose = initial === undefined ? "" : ` của ${initial.name}`;

  const state: FormState = {
    customer:
      customer.kind === "existing" && profile.data !== undefined
        ? { ...customer, hasPhone: hasPhoneIdentity(profile.data) }
        : customer,
    lines: known.map((l) => toFormLine(l, money.lineDiscount.get(l.key) ?? 0)),
    address,
    phoneIsCustomers: true,
    orderDiscount: money.orderDiscount,
    couponCode: coupon,
    shippingFee: money.shippingFee,
    trafficSourceId: chosenSource,
    carrierNote: printNote,
  };

  /** Giá chiến dịch đã đổi: form tính theo giá mới, nêu giá cũ và mới; nhân viên tự bấm Lưu lại. */
  const noteCampaigns = (error: unknown) => {
    const now = campaignPricesOf(error);
    if (now.length === 0) return;
    setChanged(changedPrices(known, now));
    setRefused((m) => new Map([...m, ...now.map((p) => [p.variantId, p] as const)]));
  };

  /** Lỗi về điểm: tải lại số điểm của khách để ô Tiêu điểm tính theo số mới, đơn đang gõ giữ nguyên. */
  const pointsFailed = (error: unknown) => {
    const text = redeemErrorText(error);
    if (text === null) return null;
    void qc.invalidateQueries({ queryKey: queryKey("customer.changed") });
    reloadLoyalty(qc);
    return text;
  };

  /** Lệnh chính: đơn đã lưu, hoặc lỗi. */
  const saveMain = async (): Promise<Created | { error: unknown }> => {
    // Đã có vận đơn thì lựa chọn gửi hãng nằm ở vận đơn, không lưu nữa.
    const shipping = order?.currentShipmentId === undefined ? changedDraft(rawParcel, order?.shippingDraft) : null;
    if (order === undefined) {
      const req = {
        ...buildRequest(state, target === "confirmed" ? "confirmed" : "new"),
        ...(careBy === "" ? {} : { careBy }),
        // Máy chủ chỉ nhận mã hội thoại khi đơn đúng khách của hội thoại đó.
        ...(initial?.customerId === undefined ? {} : { conversationId: initial.conversationId }),
        ...(shipping === null ? {} : { shippingDraft: shipping }),
        ...prepaidPatch(paid.value, NO_PREPAID, false, false),
        ...pointsPatch,
      };
      const body = safeCreate(req, { copiedFrom, phoneFrom: kept.orderId });
      const r = await create.run(body);
      if (r.ok) return r.data;
      noteCampaigns(r.error);
      failToast(`Chưa tạo được đơn${whose}`, pointsFailed(r.error) ?? r.error);
      return { error: r.error };
    }
    const patch = scope === undefined ? null : buildUpdate(state, order, scope);
    const care =
      scope?.careBy === true && careBy !== (order.careBy?.id ?? "") ? { careBy: careBy === "" ? null : careBy } : {};
    const prepaid = prepaidPatch(paid.value, had, patch !== null, scope?.discounts !== true);
    if (patch === null && Object.keys({ ...care, ...prepaid, ...pointsPatch }).length === 0 && shipping === null)
      return { order, changed: false };
    const req = safeUpdate(
      {
        version: order.version ?? 0,
        ...patch,
        ...care,
        ...prepaid,
        ...pointsPatch,
        ...(shipping === null ? {} : { shippingDraft: shipping }),
      },
      order.shipAddress?.phone ?? "",
    );
    const r = await act.run({ kind: "update", id: order.id, req });
    if (r.ok) return { order: r.data, changed: false };
    noteCampaigns(r.error);
    failToast(`Chưa lưu được đơn ${order.code}`, pointsFailed(r.error) ?? r.error);
    return { error: r.error };
  };

  const save = async (print: boolean) => {
    setTried(true);
    setFailed(null);
    setChanged([]);
    if (blocked) {
      toast.warning("Chưa lưu được đơn", { description: "Còn ô chưa đúng, xem chữ đỏ ở từng ô." });
      // Chờ câu lỗi vẽ xong rồi cuộn tới ô sai đầu tiên.
      setTimeout(() => {
        const bad = root.current?.querySelector<HTMLElement>('[aria-invalid="true"], [data-bad="true"]');
        bad?.scrollIntoView({ block: "center", behavior: "smooth" });
        bad?.focus({ preventScroll: true });
      });
      return;
    }
    if (campaignWaiting) {
      toast.warning("Đang hỏi giá chiến dịch", { description: "Chờ một chút rồi bấm Lưu lại." });
      return;
    }
    if (feeWaiting) {
      toast.warning("Đang tính phí ship", { description: "Chờ một chút rồi bấm Lưu lại." });
      return;
    }
    if (column === undefined) {
      const error = await submit(print);
      if (error !== null) setFailed(error);
      return;
    }
    if (!column.onStart()) return;
    let error: unknown;
    try {
      error = await submit(print);
    } catch (e) {
      error = e;
    }
    column.onEnd(error);
  };

  /** Lưu thật; trả lỗi làm đơn chưa lưu xong, null: đã xong. */
  const submit = async (print: boolean): Promise<unknown> => {
    const main = await saveMain();
    if ("error" in main) return main.error;
    // Số điểm tiêu đổi thì số dư của khách đổi: tải lại hồ sơ khách và sổ điểm.
    if (pointsPatch.pointsRedeemed !== undefined) {
      void qc.invalidateQueries({ queryKey: queryKey("customer.changed") });
      reloadLoyalty(qc);
    } else if (pickedId !== "") {
      void qc.invalidateQueries({ queryKey: queryKey("customer.changed", "detail", pickedId) });
    }
    let saved = main.order;
    keepParcel({ ...saved, shippingDraft: order?.shippingDraft }, rawParcel);
    const problems: string[] = main.changed
      ? ["Đơn này đã lưu từ lần bấm trước. Phần sửa sau đó chưa vào đơn, mở đơn để sửa."]
      : [];
    if (order?.label === "cancelled" && target === "confirmed") {
      const r = await reopen.run({ kind: "reopen", id: saved.id, version: saved.version ?? 0 });
      if (!r.ok) {
        // Nội dung đã lưu nhưng đơn chưa mở lại: ở lại form để sửa tiếp trên bản vừa lưu.
        failToast(`Đã lưu nội dung nhưng chưa mở lại được đơn ${saved.code}`, reopenError(order, r.error) ?? r.error);
        setOrder({ ...order, ...saved });
        reloadOrder(qc, saved.id);
        return r.error;
      }
      saved = r.data;
    } else if (order !== undefined && target === "confirmed") {
      const r = await act.run({ kind: "confirm", id: saved.id, version: saved.version ?? 0 });
      if (r.ok) saved = r.data;
      else problems.push(`Chưa xác nhận được: ${errorMessage(r.error)}`);
    } else if (
      target === "awaiting_customer" ||
      target === "out_of_stock" ||
      (target === "new" && order !== undefined)
    ) {
      const r = await act.run({
        kind: "pending",
        id: saved.id,
        version: saved.version ?? 0,
        ...(target === "new" ? {} : { reason: target }),
      });
      if (r.ok) saved = r.data;
      else problems.push(`Chưa đổi được trạng thái: ${errorMessage(r.error)}`);
    }
    if (can(PERM.orderNote) && staffNote.trim() !== "") {
      const r = await note.run({ id: saved.id, body: staffNote.trim() });
      if (!r.ok) problems.push(`Chưa lưu được ghi chú CSKH: ${errorMessage(r.error)}`);
    }
    if (saved.pendingReason === "discount_approval") problems.push(PENDING_TEXT.discount_approval);
    problems.push(...(saved.warnings ?? []).flatMap((w) => warningText(w) ?? []));
    // Cột Hộp chat: đã sang khách khác hay đóng khung lúc đang lưu thì form không còn, hộp in không mở được.
    const left = root.current === null;
    if (print && left) problems.push("Chưa in, mở đơn để in.");
    onDirty(false);
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    void qc.invalidateQueries({ queryKey: queryKey("catalog.changed") });
    const done = saved;
    const goTo = column?.onOpenOrder;
    const openIt =
      onOpenOrder ??
      (goTo === undefined
        ? undefined
        : (o: Order) => {
            goTo(o.id);
          });
    const open =
      openIt === undefined
        ? {}
        : {
            action: {
              label: "Mở đơn",
              onClick: () => {
                openIt(done);
              },
            },
          };
    if (problems.length === 0) {
      // Cột Hộp chat còn mở: dải xanh đầu khung đã báo; thêm toast là che hai tab và hộp in.
      if (column === undefined || left)
        toast.success(`Đã lưu đơn ${saved.code}${whose}`, { ...open, ...(openIt ? { duration: 10_000 } : {}) });
    } else {
      toast.warning(`Đã lưu đơn ${saved.code}${whose}`, {
        ...open,
        description: problems.join("\n"),
        duration: 15_000,
        className: "whitespace-pre-line",
      });
    }
    onSaved(saved, print);
    return null;
  };

  const setLine = (key: number, patch: Partial<EditLine>) => {
    onDirty(true);
    const now = known.find((l) => l.key === key);
    if (now === undefined) return;
    const next = patchLine(now, patch);
    setLines((ls) => ls.map((l) => (l.key === key ? next : l)));
  };
  const addVariant = (hit: VariantSearchHit) => {
    onDirty(true);
    setLines((ls) => {
      const same = ls.find((l) => l.variantId === hit.variantId);
      if (same !== undefined) return ls.map((l) => (l === same ? { ...l, qty: String(qtyOf(l) + 1) } : l));
      return [...ls, lineOf(hit, nextKey.current++)];
    });
  };
  const moved = !saving && live !== undefined && order !== undefined && (live.version ?? 0) > (order.version ?? 0);
  const noLines = scope !== undefined && !scope.lines;

  const printNoteField = (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="don-ghi-chu-in">Ghi chú khách hàng (để in)</FieldLabel>
      <Textarea
        id="don-ghi-chu-in"
        placeholder="In trên phiếu gửi, shipper đọc được"
        rows={2}
        maxLength={500}
        disabled={scope !== undefined && !scope.carrierNote}
        value={printNote}
        onChange={edit((e: { target: { value: string } }) => {
          setPrintNote(e.target.value);
        })}
      />
    </Field>
  );
  const staffNoteField = can(PERM.orderNote) && (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="don-ghi-chu-nv">Ghi chú CSKH (nội bộ)</FieldLabel>
      <Textarea
        id="don-ghi-chu-nv"
        placeholder="Chỉ nhân viên shop đọc được"
        rows={2}
        maxLength={2000}
        value={staffNote}
        onChange={edit((e: { target: { value: string } }) => {
          setStaffNote(e.target.value);
        })}
      />
    </Field>
  );
  const originFields = (
    <>
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <PickField
            label="Nguồn đơn hàng"
            empty="Chọn nguồn đơn hàng"
            value={chosenSource}
            options={sources.items.filter((s) => s.active || s.id === order?.trafficSourceId)}
            disabled={scope !== undefined && !scope.trafficSource}
            onChange={edit(setSourceId)}
            className="max-md:data-[size=default]:h-11"
          />
        </div>
        {can("order.source.manage") && (scope === undefined || scope.trafficSource) && (
          <Button
            variant="outline"
            className="h-9 max-md:h-11"
            disabled={saving}
            onClick={() => {
              setAddingSource(true);
            }}
          >
            <Plus /> Thêm nguồn
          </Button>
        )}
      </div>
      <PickField
        label="Nhân viên bán hàng"
        empty="Chọn nhân viên"
        value={careBy}
        options={[
          ...withCurrent(staff, order, userId),
          ...(careBy === "" ? [] : [{ id: NO_STAFF, name: "Chưa giao ai" }]),
        ]}
        disabled={scope !== undefined && !scope.careBy}
        onChange={edit((v: string) => {
          setCareBy(v === NO_STAFF ? "" : v);
        })}
        className="max-md:data-[size=default]:h-11"
      />
    </>
  );
  const discountField = can(PERM.orderDiscount) ? (
    <DiscountField
      id="don-giam"
      label="Chiết khấu cả đơn"
      value={orderDiscount}
      error={money.orderError}
      disabled={scope !== undefined && !scope.discounts}
      onChange={edit(setOrderDiscount)}
    />
  ) : (
    <div className="flex justify-between gap-3">
      <span className="text-muted-foreground">Chiết khấu cả đơn</span>
      <Money value={money.orderDiscount} />
    </div>
  );
  const prepaidField = (
    id: string,
    label: string,
    value: string,
    error: string | null,
    onChange: (v: string) => void,
    note: string | null,
    off = prepaidLock !== null,
  ) => (
    <Field className="gap-1.5" data-invalid={error !== null}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <MoneyInput
        id={id}
        label={label}
        placeholder="0"
        value={value}
        invalid={error !== null}
        disabled={off}
        onChange={(v) => {
          // Rời ô gọi lại với đúng số đang có: không tính là đã sửa.
          if (v !== value) edit(onChange)(v);
        }}
      />
      {error !== null && <FieldError>{error}</FieldError>}
      {note !== null && <FieldDescription>{note}</FieldDescription>}
    </Field>
  );
  const depositField = prepaidField("don-coc", "Tiền đặt cọc", deposit, paid.depositError, setDeposit, null);
  const bankField = prepaidField(
    "don-ck",
    "Tiền chuyển khoản",
    bank,
    paid.bankError,
    setBank,
    prepaidLock ?? system.note,
    prepaidLock !== null || system.note !== null,
  );
  const couponField = (
    <Field className="gap-1.5" data-invalid={couponError !== null}>
      <FieldLabel htmlFor="don-ma">Mã giảm giá</FieldLabel>
      <InputGroup className={INPUT}>
        <InputGroupInput
          id="don-ma"
          placeholder="Nhập mã giảm giá"
          autoCapitalize="characters"
          aria-invalid={couponError !== null}
          disabled={scope !== undefined && !scope.coupon}
          value={couponText}
          onChange={edit((e: { target: { value: string } }) => {
            setCouponText(e.target.value.toUpperCase());
          })}
          onKeyDown={(e) => {
            if (e.key === "Enter") setCoupon(couponText.trim());
          }}
          onBlur={() => {
            setCoupon(couponText.trim());
          }}
        />
        <InputGroupAddon align="inline-end">
          {couponCheck.isFetching && <Spinner />}
          {coupon !== "" && (
            <InputGroupButton
              size="icon-xs"
              aria-label="Bỏ mã giảm giá"
              disabled={scope !== undefined && !scope.coupon}
              onClick={edit(() => {
                setCoupon("");
                setCouponText("");
              })}
            >
              <X />
            </InputGroupButton>
          )}
        </InputGroupAddon>
      </InputGroup>
      {couponError !== null && <FieldError>{couponError}</FieldError>}
    </Field>
  );
  const pointsField =
    loyalty?.enabled === true && member !== null ? (
      <RedeemField
        member={member}
        had={hadPoints.redeemed}
        settings={loyalty}
        text={pointsText}
        redeem={redeem ?? { points: hadPoints.redeemed, discount: hadPoints.discount, max: 0, error: null }}
        lowered={lowered}
        locked={pointsLock}
        onText={edit((v: string) => {
          setPointsText(v);
          setLowered(null);
        })}
      />
    ) : null;
  const earnLine = toEarn > 0 && (
    <p className="text-small text-muted-foreground">
      Đơn này được cộng khoảng {formatCount(toEarn)} điểm khi giao thành công
    </p>
  );
  const customerBlock = (
    <CustomerSection
      address={address}
      onAddress={edit(setAddress)}
      customer={customer}
      profile={profile.data}
      canPick={order === undefined && initial?.customerId === undefined}
      narrow={narrow}
      loading={pickedId !== "" && can(PERM.customerDetail) && profile.isPending}
      tool={column?.addressTool({
        address,
        fill: edit((a: Parameters<Parameters<OrderFormProps["addressTool"]>[0]["fill"]>[0]) => {
          setAddress((now) => ({ name: now.name, phone: now.phone, ...a }));
        }),
      })}
      disabled={scope !== undefined && !scope.address}
      onPick={(c) => {
        onDirty(true);
        // Đổi khách: số che, đơn gốc của khách cũ không còn dùng được.
        setCopiedFrom(undefined);
        setKept({ phone: "" });
        setAddress((now) => (isMasked(now.phone) ? { ...now, phone: "" } : now));
        if (c === null) {
          filledFor.current = "";
          setCustomer({ kind: "new" });
          return;
        }
        setCustomer({ kind: "existing", id: c.id });
        // Không xem được hồ sơ thì điền từ chính dòng kết quả tìm.
        if (can(PERM.customerDetail)) return;
        const found = seedOfCustomer(c).address;
        setKept({ phone: found.phone });
        setAddress(found);
      }}
      error={show}
    >
      <div className={cn("grid gap-3", !narrow && "sm:grid-cols-2")}>
        {printNoteField}
        {staffNoteField}
      </div>
    </CustomerSection>
  );
  const productBlock = (
    <ProductSection
      notice={
        <>
          <ChangedPrices items={changed} />
          {campaignWaiting && (
            <span role="status" className="sr-only">
              Đang hỏi giá chiến dịch…
            </span>
          )}
          {askCampaign && campaigns.isError && (
            <p className="text-xs text-st-amber-fg">
              Chưa hỏi được giá chiến dịch ({errorMessage(campaigns.error)}), món mới đang tính giá thường.
            </p>
          )}
        </>
      }
      lines={known}
      money={money}
      disabled={noLines}
      canPrice={can(PERM.orderPrice)}
      canDiscount={can(PERM.orderDiscount)}
      narrow={narrow}
      missing={tried && lines.length === 0}
      warehouse={warehouse}
      onAdd={addVariant}
      onLine={setLine}
      onRemove={edit((key: number) => {
        setLines((ls) => ls.filter((l) => l.key !== key));
      })}
    />
  );
  const changeFee = edit((v: string) => {
    // Rời ô gọi lại với đúng số đang có: không tính là gõ tay.
    if (v !== typedFee) setFeeTouched(true);
    setTypedFee(v);
  });

  return (
    <>
      {/* Cột Hộp chat: đang lưu thì khóa cả form, vì lưu xong là form mới, chữ gõ thêm sẽ mất. */}
      <div ref={root} inert={narrow && saving} className="min-h-0 flex-1 overflow-y-auto">
        {narrow ? (
          <>
            {twins.length + hiddenTwins > 0 && (
              <div className="border-b p-3">
                <Twins items={twins} hidden={hiddenTwins} />
              </div>
            )}
            {productBlock}
            {customerBlock}
            <CompactShipping
              parcel={parcel}
              onParcel={edit(changeParcel)}
              declare={money.totals === null ? 0 : money.totals.subtotal - money.totals.discountTotal}
              fee={shipFee}
              feeError={money.shipError}
              feeHint={feeHint}
              onFee={changeFee}
              canQuote={can(PERM.shipmentQuote)}
              badSize={badSize}
              badDeclared={badDeclared}
            />
            <CompactExtras
              fields={[
                {
                  id: "don-giam",
                  name: "Chiết khấu đơn",
                  field: can(PERM.orderDiscount) ? discountField : null,
                  filled: orderDiscount.text !== "",
                },
                { id: "don-coc", name: "Đặt cọc", field: depositField, filled: deposit !== "" },
                { id: "don-ck", name: "Chuyển khoản", field: bankField, filled: bank !== "" },
                { id: "don-ma", name: "Mã giảm giá", field: couponField, filled: couponText !== "" },
                // Khung gọn: khách chưa đủ điểm để tiêu thì không hiện nút mở ô.
                {
                  id: "don-diem",
                  name: "Tiêu điểm",
                  field:
                    member !== null && loyalty !== undefined && member.points + hadPoints.redeemed >= loyalty.minRedeem
                      ? pointsField
                      : null,
                  filled: pointsText !== "",
                },
                { id: "don-ghi-chu-in", name: "Ghi chú in phiếu", field: printNoteField, filled: printNote !== "" },
                {
                  id: "don-ghi-chu-nv",
                  name: "Ghi chú nội bộ",
                  field: can(PERM.orderNote) ? staffNoteField : null,
                  filled: staffNote !== "",
                },
              ]}
            >
              {(money.totals === null
                ? lines.length > 0
                : money.totals.lineDiscountTotal +
                    money.totals.orderDiscount +
                    couponDiscount +
                    pointsDiscount +
                    prepaidSum >
                  0) && (
                <Sums money={money} couponDiscount={couponDiscount} points={pointsDiscount} prepaid={prepaidSum} />
              )}
              {earnLine}
            </CompactExtras>
            <CompactOrigin
              source={sources.items.find((x) => x.id === chosenSource)?.name}
              seller={withCurrent(staff, order, userId).find((x) => x.id === careBy)?.name}
            >
              {originFields}
            </CompactOrigin>
          </>
        ) : (
          <div className="mx-auto grid w-full max-w-[90rem] gap-4 p-4 md:gap-6 md:p-6 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-4 md:gap-6">
              {moved && (
                <Alert>
                  <TriangleAlert />
                  <AlertTitle>Đơn vừa đổi ở chỗ khác</AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center gap-3">
                    Tải bản mới thì mất những gì đang gõ.
                    <Button variant="outline" size="sm" onClick={onReload}>
                      Xem bản mới
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
              {draft !== undefined && draft.notice !== "" && (
                <p role="status" className="flex gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {draft.notice}
                </p>
              )}
              {twins.length + hiddenTwins > 0 && <Twins items={twins} hidden={hiddenTwins} />}
              {customerBlock}
              {productBlock}
              <Section
                title="Vận chuyển"
                className="flex flex-col gap-4"
                aside={
                  <LockedMenu items={["Hãng khác", "Tự vận chuyển", "Ngày giao hàng", "Mã khuyến mại của hãng"]} />
                }
              >
                <ParcelFields
                  value={parcel}
                  onChange={edit(changeParcel)}
                  declare={money.totals === null ? 0 : money.totals.subtotal - money.totals.discountTotal}
                >
                  <ShipFeeField
                    id="don-ship"
                    value={waitFee ? "" : shipFee}
                    error={waitFee && tried ? "Chưa có phí HVC mới. Bấm Tính lại phí hoặc bỏ tích." : money.shipError}
                    disabled={scope !== undefined && !scope.shipping}
                    follow={follow}
                    noFollow={!can(PERM.shipmentQuote)}
                    followHint={follow || carrierFee !== null ? null : "Tích được khi đã có phí SPX."}
                    hint={feeHint}
                    onChange={changeFee}
                    onFollow={edit((on: boolean) => {
                      // Bỏ tích thì giữ số đang hiện để sửa tiếp.
                      if (!on) setTypedFee(shipFee);
                      setFollow(on);
                    })}
                  />
                </ParcelFields>
                {badSize && (
                  <FieldError data-bad="true">Kích thước: điền đủ dài, rộng, cao bằng số, hoặc bỏ trống.</FieldError>
                )}
                {!can(PERM.shipmentQuote) ? null : order === undefined ? (
                  draftOrder === null ? (
                    <p className="text-muted-foreground">Nhập món hàng, tỉnh và phường xã để xem giá SPX.</p>
                  ) : (
                    <>
                      <Separator />
                      <DraftQuoteList
                        order={draftOrder}
                        parcel={parcel}
                        onPick={edit((pick: string) => {
                          setParcel((p) => ({ ...p, pick }));
                        })}
                        onFee={setCarrierFee}
                      />
                    </>
                  )
                ) : order.currentShipmentId === undefined && order.label !== "cancelled" ? (
                  <>
                    <Separator />
                    <QuoteList
                      order={order}
                      parcel={parcel}
                      enabled={rawParcel.feeOnRefuse !== null || refuseFee !== undefined}
                      onPick={edit((pick: string) => {
                        setParcel((p) => ({ ...p, pick }));
                      })}
                      onFee={setCarrierFee}
                    />
                  </>
                ) : (
                  <p className="text-muted-foreground">Mở lại đơn rồi mới chọn được hãng vận chuyển.</p>
                )}
              </Section>
            </div>
            <div className="flex min-w-0 flex-col gap-4 md:gap-6">
              <Section title="Đơn hàng" className="flex flex-col gap-3">
                {originFields}
                <LockedItems items={["Nhãn", "Loại đơn", "Kho hàng", "Lý do xử lý"]} />
              </Section>
              <Section title="Thanh toán" className="flex flex-col gap-3">
                {discountField}
                {depositField}
                {bankField}
                {couponField}
                {pointsField}
                <Separator />
                <Sums money={money} couponDiscount={couponDiscount} points={pointsDiscount} prepaid={prepaidSum} />
                {earnLine}
                <LockedItems items={["Quẹt thẻ"]} />
              </Section>
              {pickedId !== "" && <RecentOrders customerId={pickedId} except={order?.id} />}
            </div>
          </div>
        )}
      </div>
      <footer
        className={cn(
          "shrink-0 border-t bg-background px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
          !narrow && "md:px-6",
        )}
      >
        {failed !== null && (
          <div
            role="alert"
            className="mb-3 flex flex-wrap items-center gap-3 rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg"
          >
            <span className="min-w-0 flex-1">
              {(order !== undefined ? reopenError(order, failed) : null) ??
                (isConflict(failed) ? TEXT_CONFLICT : errorMessage(failed))}
            </span>
            {isConflict(failed) && onReload !== undefined && (
              <Button variant="outline" size="sm" onClick={onReload}>
                Xem bản mới
              </Button>
            )}
          </div>
        )}
        <div className="mx-auto flex w-full max-w-[90rem] flex-wrap items-center gap-x-4 gap-y-3">
          <div className={cn("flex items-center gap-3 max-md:min-w-0 max-md:flex-1", narrow && "min-w-0 flex-1")}>
            <span className={cn("text-small font-semibold text-foreground-mid max-md:sr-only", narrow && "sr-only")}>
              Trạng thái đơn hàng
            </span>
            {/* Thiếu quyền nên không đổi được trạng thái: hiện chữ, không để ô chọn khóa. */}
            {targets.length < 2 && targetsOf(order).length > 1 ? (
              targets.map((t) => (
                <StatusBadge key={t.key} hue={t.hue}>
                  {t.text}
                </StatusBadge>
              ))
            ) : (
              <Select
                value={target}
                disabled={targets.length < 2 || saving}
                onValueChange={(v) => {
                  const t = targets.find((x) => x.key === v);
                  if (t !== undefined) edit(setTarget)(t.key);
                }}
              >
                <SelectTrigger
                  aria-label="Trạng thái đơn hàng"
                  className={cn("data-[size=default]:h-11 max-md:w-full", narrow ? "w-full" : "md:min-w-52")}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((t) => (
                    <SelectItem key={t.key} value={t.key} className="py-2">
                      <StatusBadge hue={t.hue}>{t.text}</StatusBadge>
                    </SelectItem>
                  ))}
                  {order === undefined &&
                    LOCKED_TARGETS.map((t) => (
                      <SelectItem key={t} value={t} disabled className="py-2">
                        <span className="flex items-center gap-2">
                          {t} <Lock aria-label="Đang khóa" className="size-3.5" />
                        </span>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            )}
          </div>
          <dl className="ml-auto flex h-11 items-stretch overflow-hidden rounded-lg border border-st-green-line">
            {carrierFee !== null && money.totals !== null && (
              <div className="flex items-center gap-2 bg-background px-4 max-md:hidden">
                <dt className="text-small text-foreground-mid">Trả shop</dt>
                <dd>
                  <Money value={money.totals.grandTotal - prepaidSum - carrierFee} className="font-semibold" />
                </dd>
              </div>
            )}
            <div
              className={cn(
                "flex items-center gap-2 bg-st-green-bg px-4 text-st-green-fg max-md:flex-col max-md:items-end max-md:justify-center max-md:gap-0 max-md:px-3",
                narrow && "flex-col items-end justify-center gap-0 px-3",
              )}
            >
              <dt className={cn("text-small font-semibold max-md:text-xs", narrow && "text-xs")}>Thu khách</dt>
              <dd className={cn("text-2xl font-bold tracking-tight max-md:text-base", narrow && "text-base")}>
                {paid.collect === null ? "—" : <Money value={paid.collect} className="[&>span]:text-st-green-fg" />}
              </dd>
            </div>
          </dl>
          <div className={cn("flex gap-2 max-md:w-full max-md:[&>*]:flex-1", narrow && "w-full [&>*]:flex-1")}>
            {can(PERM.shipmentPrint) && (
              <Button
                size="lg"
                variant="outline"
                className="h-11 px-4"
                disabled={saving || hold !== undefined}
                title={hold}
                onClick={() => void save(true)}
              >
                <Printer /> Lưu và in
              </Button>
            )}
            <Button size="lg" className="h-11 px-6 md:min-w-32" disabled={saving} onClick={() => void save(false)}>
              {saving ? <Spinner /> : <Save />} Lưu
            </Button>
          </div>
        </div>
      </footer>
      {addingSource && (
        <SourceForm
          onClose={() => {
            setAddingSource(false);
          }}
          onSaved={edit((s: { id: string }) => {
            setSourceId(s.id);
          })}
        />
      )}
    </>
  );
}

/** Danh sách chọn người phụ trách, luôn có người đang phụ trách và chính mình. */
function withCurrent(staff: readonly { id: string; name: string }[], o: Order | undefined, me: string) {
  const all = new Map(staff.map((s) => [s.id, s.name]));
  if (o?.careBy !== undefined && !all.has(o.careBy.id)) all.set(o.careBy.id, o.careBy.name);
  if (me !== "" && !all.has(me)) all.set(me, "Tôi");
  return [...all].map(([id, name]) => ({ id, name }));
}

function Twins({ items, hidden }: { items: readonly { id: string; code: string }[]; hidden: number }) {
  return (
    <Alert>
      <TriangleAlert />
      <AlertTitle>Khách vừa có đơn giống đơn này</AlertTitle>
      <AlertDescription className="flex flex-wrap gap-x-3">
        <span>Kiểm tra để tránh lên trùng đơn. Vẫn lưu được:</span>
        {items.map((x) => (
          <a
            key={x.id}
            href={`/don?don=${encodeURIComponent(x.id)}`}
            target="_blank"
            rel="noreferrer"
            className="font-semibold text-primary-strong tabular-nums"
          >
            {x.code}
          </a>
        ))}
        {hidden > 0 && <span>{hidden} đơn ngoài phần bạn được xem</span>}
      </AlertDescription>
    </Alert>
  );
}

function CustomerSection({
  address,
  onAddress,
  customer,
  profile,
  canPick,
  narrow,
  loading,
  tool,
  disabled,
  onPick,
  error,
  children,
}: {
  address: AddressInput;
  onAddress: (a: AddressInput) => void;
  customer: PickedCustomer;
  profile: { code: string; fullName: string; stats: CustomerStats } | undefined;
  canPick: boolean;
  /** Bản gọn: đủ thông tin thì chỉ hiện chữ, ghi chú nằm chỗ khác. */
  narrow: boolean;
  /** Hồ sơ khách chưa về: chưa biết thiếu ô nào. */
  loading: boolean;
  /** Nút lấy địa chỉ từ tin, đứng ngay trên ô địa chỉ. */
  tool: ReactNode;
  disabled: boolean;
  onPick: (c: CustomerListItem | null) => void;
  error: (k: AddressField) => string | undefined;
  children: ReactNode;
}) {
  const two = cn("grid gap-3", narrow ? "grid-cols-2 gap-2.5" : "sm:grid-cols-2");
  // Bản gọn: khối nào đang mở để sửa. Đã gõ vào thì giữ mở, không tự thu giữa chừng khi vừa đủ ô.
  const [who, setWho] = useState(false);
  const [where, setWhere] = useState(false);
  const newArea = useAreaText(address, narrow);
  // Khách đọc địa chỉ cũ thì hiện đúng như khách đọc.
  const areaText = address.oldArea === undefined ? newArea : addressText(address);
  const set = (patch: Partial<AddressInput>) => {
    onAddress({ ...address, ...patch });
  };
  const typed = useDebounced(address.phone);
  const q = customerQuery(typed);
  // Kết quả còn của chữ trước thì chưa hiện, kẻo Enter chọn nhầm.
  const current = typed === address.phone;
  // Không có quyền Danh sách khách hàng thì gõ thẳng khách, không gợi ý.
  const canSearch = usePerms().can(PERM.customerRead);
  const searching = canSearch && canPick && customer.kind === "new" && q.kind === "query";
  const found = useQuery({
    queryKey: queryKey("customer.changed", "search", searching ? q.q : ""),
    enabled: searching,
    queryFn: () => unwrap(listCustomers({ query: { q: searching ? q.q : "", limit: 6 } })),
  });
  // Người không được xem SĐT chỉ tìm được bằng đủ số hay đúng 4 số cuối.
  const partial = found.error instanceof ApiError && found.error.code === "query_too_short";
  const text = (k: "name" | "line", label: string, hint: string, max: number) => (
    <Field className="gap-1.5" data-invalid={error(k) !== undefined}>
      <FieldLabel htmlFor={`khach-${k}`} className={cn(narrow && k === "line" && "sr-only")}>
        {label}
      </FieldLabel>
      <Input
        id={`khach-${k}`}
        placeholder={hint}
        className={INPUT}
        maxLength={max}
        autoComplete="off"
        disabled={disabled}
        aria-invalid={error(k) !== undefined}
        value={address[k]}
        onChange={(e) => {
          (k === "name" ? setWho : setWhere)(true);
          set({ [k]: e.target.value });
        }}
      />
      {error(k) !== undefined && <FieldError>{error(k)}</FieldError>}
    </Field>
  );
  const phoneField = (
    <Field className="gap-1.5" data-invalid={error("phone") !== undefined}>
      <FieldLabel htmlFor="khach-sdt">Số điện thoại</FieldLabel>
      <Suggest
        id="khach-sdt"
        inputMode="tel"
        placeholder={narrow ? "Nhập SĐT" : canSearch ? "Nhập SĐT để tìm khách cũ" : "Nhập SĐT của khách"}
        {...(canSearch ? { look: "search" as const } : {})}
        disabled={disabled}
        aria-invalid={error("phone") !== undefined}
        value={address.phone}
        onValue={(phone) => {
          setWho(true);
          set({ phone });
        }}
        items={searching && current ? (partial ? [] : found.data?.items) : undefined}
        loading={searching && (!current || found.isFetching)}
        empty={partial ? "Gõ đủ số hoặc 4 số cuối để tìm khách cũ" : undefined}
        itemKey={(c) => c.id}
        render={(c) => (
          <span className="flex w-full items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block truncate font-medium">{c.fullName}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{maskPhone(c.phones[0] ?? "")}</span>
            </span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatCount(c.stats.deliveredCount)} thành công · {formatCount(c.stats.returnedCount)} hoàn
            </span>
          </span>
        )}
        onPick={(c) => {
          // Đã có khách: thu lại, hồ sơ còn thiếu ô nào thì ô đó tự mở.
          setWho(false);
          onPick(c);
        }}
      />
      {error("phone") !== undefined && <FieldError>{error("phone")}</FieldError>}
    </Field>
  );
  const areaFields = (
    <AddressArea
      bare={narrow}
      value={{
        provinceCode: address.provinceCode,
        wardCode: address.wardCode,
        wardName: address.wardName ?? "",
        oldArea: address.oldArea,
      }}
      disabled={disabled}
      errors={{ province: error("province"), ward: error("ward") }}
      onChange={(a) => {
        setWhere(true);
        set(a);
      }}
    />
  );
  const changeCustomer = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        onPick(null);
      }}
    >
      Đổi khách
    </Button>
  );
  if (narrow) {
    const noPhone = address.phone.trim() === "";
    const noArea = address.line.trim() === "" || address.provinceCode === "" || address.wardCode === "";
    const askWho =
      who ||
      error("phone") !== undefined ||
      error("name") !== undefined ||
      (!loading && (noPhone || address.name.trim() === ""));
    const askWhere =
      where ||
      error("line") !== undefined ||
      error("province") !== undefined ||
      error("ward") !== undefined ||
      (!loading && noArea);
    const editing = who || where;
    return (
      <Block
        title="Khách hàng"
        note={
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            {!loading && (noPhone || noArea) ? (
              <StatusBadge hue="amber">{noPhone ? "Thiếu SĐT" : "Thiếu địa chỉ"}</StatusBadge>
            ) : profile !== undefined && oftenReturns(profile.stats) ? (
              <StatusBadge hue="orange">Hay hoàn hàng</StatusBadge>
            ) : customer.kind === "new" ? (
              "Khách mới"
            ) : (
              <span className="truncate">
                Khách cũ
                {profile !== undefined &&
                  profile.stats.orderCount > 0 &&
                  ` · ${formatCount(profile.stats.orderCount)} đơn`}
              </span>
            )}
          </span>
        }
        aside={
          <FoldButton
            open={editing}
            what="khách hàng"
            onToggle={() => {
              setWho(!editing);
              setWhere(!editing);
            }}
          />
        }
      >
        <div className="flex flex-col gap-2.5">
          {askWho ? (
            <div className={two}>
              {phoneField}
              {text("name", "Tên khách hàng", "Nhập tên khách hàng", 120)}
            </div>
          ) : (
            <p className="font-medium break-words">
              {address.name.trim()}
              {address.name.trim() !== "" && address.phone.trim() !== "" && " · "}
              <span className="whitespace-nowrap">{address.phone.trim()}</span>
            </p>
          )}
          {!askWhere && areaText !== "" && <p className="-mt-2 break-words text-foreground-mid">{areaText}</p>}
          {tool}
          {askWhere && (
            <>
              {text("line", "Địa chỉ", "Số nhà, tên đường", 300)}
              {areaFields}
            </>
          )}
          {editing && profile !== undefined && (
            <>
              <p className="text-xs text-muted-foreground">Mã khách {profile.code}</p>
              <CustomerBar stats={profile.stats} />
            </>
          )}
          {canPick && customer.kind === "existing" && <div>{changeCustomer}</div>}
        </div>
      </Block>
    );
  }
  return (
    <Section
      title="Khách hàng"
      className="flex flex-col gap-3"
      aside={
        customer.kind === "existing" ? (
          <span className="flex items-center gap-2 text-xs text-muted-foreground">
            Khách cũ {profile?.code}
            {canPick && changeCustomer}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Khách mới</span>
        )
      }
    >
      <div className={two}>
        {phoneField}
        {text("name", "Tên khách hàng", "Nhập tên khách hàng", 120)}
      </div>
      {tool}
      {text("line", "Địa chỉ", "Số nhà, tên đường", 300)}
      {areaFields}
      {profile !== undefined && <CustomerBar stats={profile.stats} />}
      {children}
      <LockedItems items={["Cấp độ khách"]} />
    </Section>
  );
}

function ProductSection({
  lines,
  money,
  disabled,
  canPrice,
  canDiscount,
  narrow,
  missing,
  notice,
  warehouse,
  onAdd,
  onLine,
  onRemove,
}: {
  lines: readonly EditLine[];
  money: ReturnType<typeof formMoney>;
  disabled: boolean;
  /** Thiếu quyền sửa giá, chiết khấu: hiện số dạng chữ. */
  canPrice: boolean;
  canDiscount: boolean;
  /** Bản gọn: mỗi món hai hàng, giá và chiết khấu bấm mới mở. */
  narrow: boolean;
  missing: boolean;
  /** Câu báo về giá chiến dịch, đứng trước các dòng. */
  notice: ReactNode;
  /** Kho để hiện số tồn ở ô tìm. */
  warehouse: string | undefined;
  onAdd: (v: VariantSearchHit) => void;
  onLine: (key: number, patch: Partial<EditLine>) => void;
  onRemove: (key: number) => void;
}) {
  const [text, setText] = useState("");
  const typed = text.trim();
  const q = useDebounced(typed);
  // Kết quả còn của chữ trước thì chưa hiện, kẻo Enter chọn nhầm.
  const current = q === typed;
  const hits = useQuery({
    queryKey: queryKey("catalog.changed", "variant-search", q, 20, warehouse ?? ""),
    enabled: q !== "",
    queryFn: () =>
      unwrap(
        searchVariants({ query: { q, limit: 20, ...(warehouse === undefined ? {} : { warehouseId: warehouse }) } }),
      ),
  });
  // Chưa gõ thì vẫn mở danh sách với câu nhắc, để biết ô đang nhận chữ.
  const found: readonly VariantSearchHit[] | undefined =
    typed === "" ? [] : !current ? undefined : hits.isError ? [] : hits.data;
  const goods = lines.reduce((n, l) => n + qtyOf(l) * l.price, 0);
  const net = lines.reduce((n, l) => n + qtyOf(l) * l.price - (money.lineDiscount.get(l.key) ?? 0), 0);
  const count = lines.reduce((n, l) => n + qtyOf(l), 0);
  // Rộng theo khối, không theo màn: đủ 768px thì thành bảng, hẹp hơn thì mỗi sản phẩm một thẻ có nhãn trên từng ô.
  const cols =
    "@3xl:grid @3xl:grid-cols-[minmax(0,1fr)_8.5rem_7rem_8.5rem_7.5rem_2rem] @3xl:items-center @3xl:gap-3 @3xl:px-4";
  const label = "text-xs text-foreground-mid @3xl:hidden";
  const search = (
    <Suggest
      id="don-san-pham"
      aria-label="Tìm sản phẩm"
      aria-invalid={missing}
      placeholder="Tìm sản phẩm theo mã hoặc tên"
      look="search"
      disabled={disabled}
      value={text}
      onValue={setText}
      items={found}
      loading={typed !== "" && (!current || hits.isFetching)}
      empty={
        typed === ""
          ? narrow
            ? undefined
            : "Nhập mã hoặc tên sản phẩm, gõ không dấu cũng được."
          : hits.isError
            ? "Chưa tìm được sản phẩm. Thử lại sau."
            : `Không có sản phẩm nào khớp "${q}".`
      }
      itemKey={(v) => v.variantId}
      disabledItem={(v) => !v.sellable}
      render={(v) => (
        <span className="flex w-full items-center gap-3">
          <Thumb src={thumbSrc(v.thumbnail)} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-medium">
              {[v.productName, v.color, v.size].filter((x) => x !== "").join(" - ")}
            </span>
            <span className="text-xs text-muted-foreground">{v.sku}</span>
          </span>
          <span className="shrink-0 text-right">
            <Money value={v.price} />
            <span className="block text-xs text-muted-foreground tabular-nums">{hitText(v)}</span>
          </span>
        </span>
      )}
      onPick={(v) => {
        onAdd(v);
        setText("");
      }}
    />
  );
  const later = (
    <LockedMenu
      items={["Quét mã", "Giá sỉ", "VAT", "Combo", "Chọn kho", "Thêm nhanh sản phẩm", "Ghi chú từng sản phẩm"]}
    />
  );
  if (narrow)
    return (
      <Block
        title="Sản phẩm"
        note={count > 0 && <span className="text-xs text-muted-foreground">{countText(count)}</span>}
        aside={later}
      >
        {search}
        {missing && <FieldError className="mt-1.5">Thêm ít nhất một sản phẩm.</FieldError>}
        <div className="mt-2 empty:hidden">{notice}</div>
        {lines.length > 0 && (
          <div className="mt-2">
            {lines.map((l) => (
              <CompactLine
                key={l.key}
                line={l}
                qty={qtyOf(l)}
                off={money.lineDiscount.get(l.key) ?? 0}
                bad={money.lineErrors.get(l.key)}
                disabled={disabled}
                canPrice={canPrice}
                canDiscount={canDiscount}
                onLine={(patch) => {
                  onLine(l.key, patch);
                }}
                onRemove={() => {
                  onRemove(l.key);
                }}
              />
            ))}
            <div className="flex justify-between border-t pt-2">
              <span className="text-foreground-mid">Tiền hàng</span>
              <Money value={goods} className="font-semibold" />
            </div>
          </div>
        )}
      </Block>
    );
  return (
    <Section title="Sản phẩm" className="flex flex-col gap-3" aside={later}>
      {search}
      {missing && <FieldError>Thêm ít nhất một sản phẩm.</FieldError>}
      {notice}
      {lines.length > 0 && (
        <div className="@container overflow-hidden rounded-lg border">
          <div className={cn("hidden border-b bg-muted py-2 text-small font-semibold text-foreground-mid", cols)}>
            <span>Sản phẩm</span>
            <span>Giá bán</span>
            <span>Số lượng</span>
            <span>Chiết khấu</span>
            <span className="text-right">Thành tiền</span>
            <span />
          </div>
          <div className="divide-y">
            {lines.map((l) => {
              const qty = qtyOf(l);
              const off = money.lineDiscount.get(l.key) ?? 0;
              const total = qty * l.price - off;
              const bad = money.lineErrors.get(l.key);
              const badPrice = parseMoney(l.priceText) === null;
              return (
                <div key={l.key} className={cn("grid grid-cols-2 gap-3 p-3 @3xl:py-3", cols)}>
                  <div className="flex min-w-0 items-center gap-3 @max-3xl:col-span-2">
                    <Thumb src={l.thumb} className="size-12" />
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 font-medium">{l.name}</div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-foreground-mid">
                        <span className="truncate">{l.sku}</span>
                        <StockChip available={l.available} qty={qty} />
                      </div>
                      <CampaignNote campaign={l.campaign} />
                      {bad !== undefined && (
                        <div data-bad="true" className="mt-0.5 text-xs text-destructive">
                          {bad}
                        </div>
                      )}
                    </div>
                    <RemoveButton
                      name={l.name}
                      disabled={disabled}
                      className="self-start @3xl:hidden"
                      onClick={() => {
                        onRemove(l.key);
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={label}>Giá bán</span>
                    {canPrice ? (
                      <MoneyInput
                        label={`Giá bán ${l.name}`}
                        placeholder="VD: 399.000"
                        value={l.priceText}
                        disabled={disabled}
                        invalid={badPrice}
                        onChange={(priceText) => {
                          onLine(l.key, { priceText, price: parseMoney(priceText) ?? l.price });
                        }}
                      />
                    ) : (
                      <Money value={l.price} />
                    )}
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={label}>Số lượng</span>
                    <Stepper
                      name={l.name}
                      value={l.qty}
                      disabled={disabled}
                      invalid={bad !== undefined && !badPrice}
                      onChange={(qtyText) => {
                        onLine(l.key, { qty: qtyText });
                      }}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className={label}>Chiết khấu</span>
                    {canDiscount ? (
                      <DiscountInput
                        label={`Chiết khấu ${l.name}`}
                        value={l.discount}
                        disabled={disabled}
                        onChange={(discount) => {
                          onLine(l.key, { discount });
                        }}
                      />
                    ) : (
                      <Money value={off} />
                    )}
                  </div>
                  <div className="flex flex-col text-right">
                    <span className={label}>Thành tiền</span>
                    <Money value={total} className="font-semibold @max-3xl:mt-1" />
                    {off > 0 && (
                      <span className="text-xs text-foreground-mid">
                        <Money value={qty * l.price} className="line-through" />
                      </span>
                    )}
                    {qty > 1 && (
                      <span className="text-xs text-foreground-mid">
                        <Money value={Math.floor(total / qty)} />
                        /cái
                      </span>
                    )}
                  </div>
                  <RemoveButton
                    name={l.name}
                    disabled={disabled}
                    className="@max-3xl:hidden"
                    onClick={() => {
                      onRemove(l.key);
                    }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t bg-muted px-4 py-2.5 @max-3xl:px-3">
            <span className="mr-auto text-foreground-mid">
              <b className="font-semibold text-foreground tabular-nums">{formatCount(count)}</b> sản phẩm
            </span>
            {goods !== net && (
              <>
                <span className="text-foreground-mid">
                  Tiền hàng <Money value={goods} className="font-semibold text-foreground" />
                </span>
                <span className="text-foreground-mid">
                  Chiết khấu{" "}
                  <Money value={net - goods} className="font-semibold text-st-orange-fg [&>span]:text-st-orange-fg" />
                </span>
              </>
            )}
            <span className="text-foreground-mid">
              Thành tiền <Money value={net} className="text-base font-semibold text-foreground" />
            </span>
          </div>
        </div>
      )}
    </Section>
  );
}

function DiscountField({
  id,
  label,
  error,
  ...p
}: { id: string; label: string; error: string | null } & Omit<
  Parameters<typeof DiscountInput>[0],
  "id" | "label" | "invalid"
>) {
  return (
    <Field className="gap-1.5" data-invalid={error !== null}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <DiscountInput id={id} label={label} invalid={error !== null} {...p} />
      {error !== null && <FieldError>{error}</FieldError>}
    </Field>
  );
}

function Sums({
  money,
  couponDiscount,
  points,
  prepaid,
}: {
  money: ReturnType<typeof formMoney>;
  couponDiscount: number;
  /** Tiền giảm do tiêu điểm. */
  points: number;
  prepaid: number;
}) {
  const t = money.totals;
  if (t === null) return <p className="text-muted-foreground">Tổng tiền hiện khi các ô trên đã đúng.</p>;
  const rows: { k: string; v: number; sale?: boolean }[] = [{ k: "Tiền hàng", v: t.subtotal }];
  if (t.lineDiscountTotal > 0) rows.push({ k: "Chiết khấu sản phẩm", v: -t.lineDiscountTotal, sale: true });
  if (t.orderDiscount > 0) rows.push({ k: "Chiết khấu cả đơn", v: -t.orderDiscount, sale: true });
  if (couponDiscount > 0) rows.push({ k: "Mã giảm giá", v: -couponDiscount, sale: true });
  if (points > 0) rows.push({ k: "Tiêu điểm", v: -points, sale: true });
  rows.push({ k: "Phí ship báo khách", v: t.shippingFee });
  if (prepaid > 0) rows.push({ k: "Đã trả trước", v: -prepaid });
  return (
    <dl className="flex flex-col gap-2">
      {rows.map((r) => (
        <div key={r.k} className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{r.k}</dt>
          <dd className={cn(r.sale === true && "text-st-orange-fg")}>
            <Money value={r.v} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

const recentOrdersQuery = (customerId: string) => ({
  queryKey: queryKey(ORDER_TOPIC, "recent", customerId),
  queryFn: () => unwrap(listOrders({ query: { customerId, limit: 6 } })),
});

/** Đơn gần nhất có địa chỉ giao đủ; bỏ đơn hủy, đơn khách trả và đơn bán tại quầy (không có địa chỉ). */
const lastShipped = (items: readonly OrderListItem[]) =>
  items.find(
    (o) =>
      o.label !== "cancelled" &&
      o.kind === undefined &&
      (o.shipAddress?.line ?? "") !== "" &&
      (o.shipAddress?.wardCode ?? "") !== "",
  );

function RecentOrders({ customerId, except }: { customerId: string; except: string | undefined }) {
  const today = vnMidnight(useNow(), 0);
  const q = useQuery(recentOrdersQuery(customerId));
  const items: readonly OrderListItem[] = (q.data?.items ?? []).filter((o) => o.id !== except).slice(0, 5);
  return (
    <Section title="Đơn hàng gần đây" className="flex flex-col gap-3">
      {q.isPending ? (
        <Spinner />
      ) : q.isError ? (
        <p className="text-muted-foreground">Chưa tải được đơn cũ của khách.</p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground">Khách chưa có đơn nào khác.</p>
      ) : (
        items.map((o) => (
          <div key={o.id} className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <a
                href={`/don?don=${encodeURIComponent(o.id)}`}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-primary-strong tabular-nums"
              >
                {o.code}
              </a>
              <div className="text-xs text-muted-foreground tabular-nums">
                {listTime(o.createdAt, today)} · <Money value={o.grandTotal} />
              </div>
            </div>
            <OrderStatusBadge o={o} />
          </div>
        ))
      )}
    </Section>
  );
}

const LOCKED_TABS = ["Quà tặng"];

/** Hộp Thêm mới. */
export function NewOrder({
  customerId,
  draft,
  onClose,
  onSaved,
  onOpenOrder,
}: {
  customerId: string | undefined;
  /** Đơn copy từ một đơn có sẵn. */
  draft?: FormDraft | undefined;
  onClose: () => void;
  onSaved: (o: Order, print: boolean) => void;
  onOpenOrder?: (o: Order) => void;
}) {
  const leave = useLeaveGuard("Đơn");
  useLeaveBlock(leave);
  const close = () => {
    leave.guard(onClose);
  };
  // Thông tin xuất hóa đơn điền lúc soạn: đơn có id rồi mới ghi được.
  const [buyer, setBuyer] = useState(NO_BUYER);
  return (
    <FullDialog title="Thêm đơn hàng" text="Nhập khách, sản phẩm rồi lưu" onClose={close}>
      <div className="flex shrink-0 items-center gap-4 border-b bg-background px-4 py-2.5 md:px-6">
        <h2 className="text-2xl font-bold tracking-tight max-md:text-base">Thêm đơn hàng</h2>
        <div className="flex gap-2 max-md:hidden">
          <InvoiceBuyerTab
            value={buyer}
            onChange={(v) => {
              setBuyer(v);
              leave.setDirty(true);
            }}
          />
          {LOCKED_TABS.map((t) => (
            <Button key={t} variant="ghost" size="sm" disabled>
              <Lock /> {t}
            </Button>
          ))}
        </div>
        <Button variant="ghost" size="icon-lg" className="ml-auto" aria-label="Đóng" onClick={close}>
          <X />
        </Button>
      </div>
      <OrderForm
        customerId={customerId}
        draft={draft}
        onDirty={leave.setDirty}
        onSaved={(o, print) => {
          void saveNewOrderBuyer(o, buyer);
          onSaved(o, print);
        }}
        onOpenOrder={onOpenOrder}
      />
      {leave.ask}
    </FullDialog>
  );
}
