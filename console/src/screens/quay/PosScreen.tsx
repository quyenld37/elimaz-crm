// Màn Bán lẻ: lập hóa đơn tại quầy (docs/plan/kenh-ban.md, việc A2). Toàn màn hình, nhiều hóa đơn mở cùng lúc, lưu trên
// máy tới khi bấm Lưu. Máy chủ tính lại giá, giảm, tổng tiền lúc lưu; lệch thì từ chối.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { keepPreviousData, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { LockKeyhole, Maximize, Minimize, Plus, Trash2, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  checkCoupon,
  createPosSale,
  getMe,
  listCustomers,
  listStaff,
  listWarehouses,
  openPosShift,
  quoteStaffCampaigns,
  searchVariants,
  type CreatePosSaleRequest,
  type OpenPosShiftRequest,
  type VariantSearchHit,
} from "../../api";
import { ApiError, COUPON_REASON_MESSAGES, ERROR_MESSAGES, NetworkError, errorMessage, unwrap } from "../../app/errors";
import { outcomeUnknown, useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { useSourceList } from "../../shared/sources";
import {
  LockedItems,
  PERM,
  Popup,
  PopupBody,
  PopupFooter,
  cleanPhone,
  failToast,
  formatMoney,
  parseMoney,
  thumbSrc,
  usePerms,
} from "../../shared/khung";
import { cn } from "cn";
import {
  addLine,
  closeBill,
  isEmptyBill,
  loadAutoPrint,
  loadBills,
  newBill,
  openBill,
  resetBill,
  saveAutoPrint,
  saveBills,
  type Bill,
  type BillCustomer,
} from "./bills";
import { PHONE, SHIFT_KEY, shiftQuery } from "./billParts";
import { useAutoPrint } from "./BillPrint";
import { BottomTabs, GENDERS, OpenShiftPopup, TEXT_ASK_SHIFT, type BottomTab, type Lookup } from "./PosBottom";
import { FOCUS, LinesTable, ProductSearch, type LineView } from "./PosItems";
import { PayPanel, type CouponState } from "./PosPay";
import { posErrorText } from "./posErrors";
import { billMoney, payErrorText, settle } from "./posMoney";
import { applyCredit } from "./returnMoney";
import { ShiftJobs, type ShiftJob } from "./ShiftJobs";
import { shiftStale } from "./shiftMoney";

const FALLBACK = newBill(1, "trong");
/** So hai SĐT: chỉ lấy số, +84 và 84 đầu thành 0. */
const localPhone = (p: string) => p.replace(/\D/gu, "").replace(/^84(?=\d{9}$)/u, "0");

function focusField(id: string) {
  const el = document.getElementById(id);
  if (el === null) return;
  el.focus();
  if (el instanceof HTMLInputElement) el.select();
}

function onFullscreen(cb: () => void) {
  const off = new AbortController();
  document.addEventListener("fullscreenchange", cb, { signal: off.signal });
  return () => {
    off.abort();
  };
}

/** Câu cho lỗi của lệnh bán tại quầy; `walkIn`: hóa đơn Khách lẻ. Mã khác dùng câu chung. */
function saleErrorText(e: unknown, walkIn: boolean): string {
  if (e instanceof NetworkError) return "Mất kết nối lúc lưu. Hóa đơn còn nguyên, bấm Thử lại.";
  if (!(e instanceof ApiError)) return errorMessage(e);
  switch (e.code) {
    case "shift_not_open":
      return "Chưa mở ca. Bấm Tiền vào ca rồi lưu lại.";
    case "out_of_stock":
      return "Có món không đủ hàng trong kho (xem dòng báo đỏ). Giảm số lượng hoặc bỏ món đó.";
    case "campaign_changed":
      return "Giá vừa đổi. Xem lại giá mới trong bảng rồi bấm Lưu.";
    case "coupon_rejected": {
      const reason = typeof e.details.reason === "string" ? e.details.reason : "";
      // Khách lẻ thì máy chủ không đếm được lượt của từng khách nên từ chối luôn.
      if (reason === "customer_limit" && walkIn) return "Mã giới hạn lượt mỗi khách: nhập SĐT khách để dùng.";
      return `Mã giảm giá bị từ chối: ${COUPON_REASON_MESSAGES[reason] ?? ERROR_MESSAGES.coupon_rejected ?? "mã không dùng được"}.`;
    }
    default:
      return e.status >= 500 ? "Máy chủ đang lỗi. Hóa đơn còn nguyên, bấm Thử lại." : posErrorText(e);
  }
}

/** Chờ biết ai đang đăng nhập rồi mới nạp hóa đơn lưu trên máy: hóa đơn của người khác không được hiện. */
export function PosScreen() {
  const perms = usePerms();
  if (!perms.loaded) return <p className="p-4 text-sm text-muted-foreground">Đang tải…</p>;
  return <PosDesk key={perms.userId} />;
}

function PosDesk() {
  const perms = usePerms();
  const client = useQueryClient();
  const [state, setState] = useState(() => loadBills(perms.userId));
  useEffect(() => {
    saveBills(state, perms.userId);
  }, [state, perms.userId]);
  const bill = state.bills.find((b) => b.id === state.activeId) ?? state.bills[0] ?? FALLBACK;
  const patchBill = (id: string, fn: (b: Bill) => Bill) => {
    setState((s) => ({ ...s, bills: s.bills.map((b) => (b.id === id ? fn(b) : b)) }));
  };
  const patch = (p: Partial<Bill>) => {
    patchBill(bill.id, (b) => ({ ...b, ...p }));
  };
  const patchCustomer = (p: Partial<BillCustomer>) => {
    patchBill(bill.id, (b) => ({ ...b, customer: { ...b.customer, ...p } }));
  };

  const [tab, setTab] = useState<BottomTab>("khach");
  const [lookups, setLookups] = useState<Readonly<Record<string, Lookup>>>({});
  const [autoPrint, setAutoPrint] = useState(loadAutoPrint);
  const printer = useAutoPrint();
  const [closing, setClosing] = useState<string | null>(null);
  const [openingShift, setOpeningShift] = useState(false);
  const [shiftJob, setShiftJob] = useState<ShiftJob | null>(null);
  const now = useNow();
  // Lỗi của lần lưu: gắn với đúng bản hóa đơn lúc bấm, sửa gì là hết báo.
  const [problem, setProblem] = useState<{ bill: Bill; text: string; retry: boolean } | null>(null);
  const fullscreen = useSyncExternalStore(
    onFullscreen,
    () => document.fullscreenElement !== null,
    () => false,
  );

  // Kho duy nhất của cửa hàng (chung tồn với đơn online): kho đang hoạt động đầu tiên.
  const canStock = perms.can("inventory.read");
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    enabled: canStock,
    queryFn: () => unwrap(listWarehouses()),
  });
  const warehouse = canStock ? warehouses.data?.find((w) => w.status === "active")?.id : undefined;

  // Số tồn mới của từng món đang có trong hóa đơn.
  const stock = useQueries({
    queries: bill.lines.map((l) => ({
      queryKey: queryKey("catalog.changed", "variant-search", l.sku, 5, warehouse ?? ""),
      enabled: warehouse !== undefined,
      queryFn: () => unwrap(searchVariants({ query: { q: l.sku, limit: 5, warehouseId: warehouse ?? "" } })),
    })),
  });

  // Giá đang chạy, gồm chiến dịch giảm giá áp cho mọi đơn (cùng luật với đơn nhân viên lên).
  const variantIds = bill.lines.map((l) => l.variantId).sort();
  const campaigns = useQuery({
    queryKey: queryKey("promo.staff-campaigns", variantIds),
    enabled: variantIds.length > 0,
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(quoteStaffCampaigns({ body: { variantIds } })),
  });
  const priceWaiting = variantIds.length > 0 && (campaigns.isPending || campaigns.isPlaceholderData);
  const prices = new Map((campaigns.data?.items ?? []).map((p) => [p.variantId, p]));
  const canPrice = perms.can(PERM.orderPrice);
  // Không có quyền giảm giá: chiết khấu coi như trống, kể cả số còn nằm trong hóa đơn lưu trên máy.
  const canDiscount = perms.can(PERM.orderDiscount);
  const billDiscount = canDiscount ? bill.discount : "";

  const views = bill.lines.map((l, i) => {
    const quote = prices.get(l.variantId);
    const running = Math.max(0, (quote?.listPrice ?? l.listPrice) - (quote?.campaign?.unitDiscount ?? 0));
    const typed = canPrice && l.price.trim() !== "" ? parseMoney(l.price) : undefined;
    const hits: readonly VariantSearchHit[] = stock[i]?.data ?? [];
    const unitPrice = typed === undefined ? running : (typed ?? Number.NaN);
    // Dòng ăn giá chiến dịch không giảm tay thêm được: máy chủ từ chối (ADR-56). Gõ giá khác thì hết là dòng chiến dịch.
    const promo = quote?.campaign !== undefined && unitPrice === running;
    const available = hits.find((h) => h.variantId === l.variantId)?.available ?? l.available;
    return {
      line: l,
      running,
      campaign: quote?.campaign?.name,
      available,
      promo,
      typed: typed !== undefined,
      input: {
        qty: l.qty,
        unitPrice,
        discount: canDiscount && !promo ? l.discount : "",
        discountKind: l.discountKind,
        available,
      },
    };
  });
  const inputs = views.map((v) => v.input);
  const pre = billMoney({ lines: inputs, discount: billDiscount, discountKind: bill.discountKind, couponDiscount: 0 });

  const phone = cleanPhone(bill.customer.phone);
  const couponQuery = {
    code: bill.coupon,
    base: pre.couponBase,
    ...(bill.customer.id === "" ? {} : { customerId: bill.customer.id }),
    ...(bill.customer.id !== "" || !PHONE.test(phone) ? {} : { phone }),
  };
  const couponOn = bill.coupon !== "" && pre.error === undefined && pre.couponBase > 0;
  const check = useQuery({
    queryKey: queryKey("promo.coupon-check", couponQuery),
    enabled: couponOn,
    queryFn: () => unwrap(checkCoupon({ query: couponQuery })),
  });
  const couponTyped = bill.couponText.trim().toUpperCase();
  const coupon: CouponState =
    couponTyped !== bill.coupon
      ? { kind: couponTyped === "" ? "none" : "typing" }
      : !couponOn
        ? { kind: "none" }
        : check.isFetching || check.isPending
          ? { kind: "checking" }
          : check.isError
            ? { kind: "rejected", text: errorMessage(check.error) }
            : check.data.ok
              ? { kind: "ok", discount: check.data.discount }
              : {
                  kind: "rejected",
                  text: COUPON_REASON_MESSAGES[check.data.reason ?? ""] ?? ERROR_MESSAGES.coupon_rejected ?? "",
                };
  const money = billMoney({
    lines: inputs,
    discount: billDiscount,
    discountKind: bill.discountKind,
    couponDiscount: coupon.kind === "ok" ? coupon.discount : 0,
  });
  const rows: LineView[] = views.map((v, i) => ({
    line: v.line,
    running: v.running,
    campaign: v.campaign,
    promo: v.promo,
    available: v.available,
    money: money.lines[i] ?? { qty: 0, gross: 0, discount: 0, total: 0 },
  }));
  // Đổi hàng: tiền của phiếu trả trừ vào Tổng thanh toán, khách chỉ trả phần chênh.
  const credit = bill.credit === undefined ? null : applyCredit(money.total, bill.credit.amount);
  const pay = settle(credit?.due ?? money.total, bill);

  const shiftQ = useQuery(shiftQuery);
  const shift = shiftQ.data?.shift;
  const canShift = perms.can(PERM.posShift);
  const stale = shift !== undefined && shift !== null && shiftStale(shift.openedAt, now);

  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const staffQ = useQuery({
    queryKey: queryKey("identity.staff"),
    enabled: perms.can(PERM.staffManage),
    queryFn: () => unwrap(listStaff()),
  });
  const active = (staffQ.data ?? [])
    .filter((u) => u.status === "active")
    .map((u) => ({ id: u.id, name: u.displayName }));
  const myName = me.data?.displayName ?? "";
  const staff =
    perms.userId === "" || active.some((u) => u.id === perms.userId)
      ? active
      : [{ id: perms.userId, name: myName === "" ? "Tôi" : myName }, ...active];
  const sellerId = bill.sellerId === "" ? perms.userId : bill.sellerId;
  const sources = (useSourceList().data?.items ?? []).filter((s) => s.active).map((s) => ({ id: s.id, name: s.name }));

  // Khóa chống ghi trùng đi theo hóa đơn (bill.sending), không theo màn: tải lại trang vẫn gửi lại đúng khóa cũ.
  const sale = useWriteAction((_k: string, r: { key: string; body: CreatePosSaleRequest }) =>
    unwrap(createPosSale({ body: r.body, headers: { "Idempotency-Key": r.key } })),
  );
  const opening = useWriteAction((key, body: OpenPosShiftRequest) =>
    unwrap(openPosShift({ body, headers: { "Idempotency-Key": key } })),
  );
  const busy = sale.pending;
  /** Đã gửi mà chưa rõ kết quả: không cho sửa, chỉ cho gửi lại. */
  const locked = bill.sending !== undefined;
  const frozen = busy || locked;
  const lookup = lookups[bill.id] ?? "idle";
  /** Không hồ sơ, không SĐT, không tên: máy chủ ghi Khách lẻ. */
  const walkIn = bill.customer.id === "" && phone === "" && bill.customer.name.trim() === "";

  /** Lý do chưa lưu được; null là lưu được. */
  const blocker = (): string | null => {
    if (bill.lines.length === 0) return "Chưa có món nào. Quét mã hoặc tìm sản phẩm trước.";
    if (priceWaiting) return "Đang lấy giá, chờ một chút rồi bấm Lưu lại.";
    if (money.error === "lines") return "Có dòng chưa đúng: xem chữ đỏ trong bảng món.";
    if (money.error !== undefined) return "Chiết khấu hóa đơn chưa đúng.";
    if (coupon.kind === "typing") return "Mã giảm giá chưa kiểm: bấm Kiểm tra, hoặc xóa mã.";
    if (coupon.kind === "checking") return "Đang kiểm mã giảm giá, chờ một chút rồi bấm Lưu lại.";
    if (coupon.kind === "rejected") return `Mã giảm giá bị từ chối: ${coupon.text}. Xóa mã hoặc đổi mã khác.`;
    if (phone !== "" && !PHONE.test(phone)) return "SĐT khách chưa đúng. Sửa lại, hoặc xóa để ghi Khách lẻ.";
    if (lookup === "searching") return "Đang tìm khách theo SĐT, chờ một chút rồi bấm Lưu lại.";
    if (phone !== "" && bill.customer.id === "" && bill.customer.name.trim() === "") {
      return "Khách mới chưa có tên. Gõ tên, hoặc xóa SĐT để ghi Khách lẻ.";
    }
    if (shift === null) return canShift ? "Chưa mở ca. Bấm Tiền vào ca rồi lưu lại." : `Chưa mở ca. ${TEXT_ASK_SHIFT}`;
    if (stale)
      return canShift
        ? "Ca hôm trước chưa kết. Bấm Kết ca, mở ca mới rồi lưu lại."
        : `Ca hôm trước chưa kết. ${TEXT_ASK_SHIFT}`;
    if (pay.error !== undefined) return payErrorText(pay.error);
    if (pay.short > 0) return `Khách đưa thiếu ${formatMoney(pay.short)}. Bán tại quầy không ghi nợ.`;
    return null;
  };

  // Bấm Lưu hai lần liền nhau (F9 giữ phím): lần hai không làm gì, kể cả khi màn chưa kịp vẽ lại "đang lưu".
  const saving = useRef(false);
  const save = async () => {
    if (busy || saving.current) return;
    const why = locked ? null : blocker();
    if (why !== null) {
      setProblem({ bill, text: why, retry: false });
      failToast("Chưa lưu được hóa đơn", why);
      return;
    }
    const c = bill.customer;
    const gender = GENDERS.find((g) => g.id === c.gender)?.id;
    const customer = {
      ...(c.id === "" ? {} : { customerId: c.id }),
      ...(phone === "" ? {} : { phone }),
      ...(c.name.trim() === "" ? {} : { name: c.name.trim() }),
      // Giới tính, ngày sinh chỉ ghi khi tạo khách mới.
      ...(c.id !== "" || gender === undefined ? {} : { gender }),
      ...(c.id !== "" || c.birthday === "" ? {} : { birthday: c.birthday }),
      ...(c.sourceId === "" ? {} : { sourceId: c.sourceId }),
      ...(c.address.trim() === "" ? {} : { address: c.address.trim() }),
      ...(c.note.trim() === "" ? {} : { note: c.note.trim() }),
    };
    const fresh: CreatePosSaleRequest = {
      lines: bill.lines.map((l, i) => ({
        variantId: l.variantId,
        qty: money.lines[i]?.qty ?? 0,
        unitPrice: inputs[i]?.unitPrice ?? 0,
        ...(views[i]?.typed === true ? { priceTyped: true } : {}),
        lineDiscount: money.lines[i]?.discount ?? 0,
      })),
      orderDiscount: money.discount,
      ...(coupon.kind === "ok" ? { couponCode: bill.coupon } : {}),
      couponDiscount: money.coupon,
      grandTotal: money.total,
      payment: { cash: pay.cash, bankTransfer: pay.bank, tendered: pay.tendered },
      ...(bill.credit === undefined || credit === null || credit.used === 0
        ? {}
        : { returnCredit: { returnId: bill.credit.returnId, amount: credit.used } }),
      ...(sellerId === "" ? {} : { sellerId }),
      ...(bill.note.trim() === "" ? {} : { note: bill.note.trim() }),
      ...(Object.keys(customer).length === 0 ? {} : { customer }),
    };
    // Ghi khóa và nội dung vào hóa đơn trước khi gửi: lần gửi lại nào cũng y nguyên.
    const sending = bill.sending ?? { key: crypto.randomUUID(), body: fresh };
    if (!locked) patchBill(bill.id, (b) => ({ ...b, sending }));
    setProblem(null);
    saving.current = true;
    const r = await sale.run(sending);
    saving.current = false;
    if (r.ok) {
      toast.success(`Đã lưu hóa đơn ${r.data.code}`, {
        description: [
          `Tổng thanh toán ${formatMoney(r.data.grandTotal)}.`,
          pay.change > 0 ? `Tiền thừa trả khách ${formatMoney(pay.change)}.` : "",
          credit !== null && credit.back > 0 ? `Trả lại khách phần thừa ${formatMoney(credit.back)}.` : "",
          autoPrint ? "Đang mở hộp in." : "",
        ]
          .filter((x) => x !== "")
          .join(" "),
        duration: 10_000,
      });
      // Lưu xong mới in: in hỏng không ảnh hưởng hóa đơn, in lại ở chi tiết hóa đơn.
      if (autoPrint) void printer.print(r.data);
      setState((s) => resetBill(s, bill.id));
      setLookups((m) => ({ ...m, [bill.id]: "idle" }));
      void client.invalidateQueries({ queryKey: queryKey("catalog.changed", "variant-search") });
      requestAnimationFrame(() => {
        focusField(FOCUS.search);
      });
      return;
    }
    const e = r.error;
    if (e instanceof DOMException && e.name === "AbortError") return;
    const text = saleErrorText(e, walkIn);
    // Máy chủ từ chối dứt khoát thì mở khóa cho sửa; chưa rõ kết quả thì giữ khóa và nội dung để gửi lại.
    const kept = outcomeUnknown(e);
    const after: Bill = { ...bill, sending };
    if (!kept) delete after.sending;
    patchBill(bill.id, () => after);
    setProblem({ bill: after, text, retry: kept });
    failToast("Chưa lưu được hóa đơn", text);
    if (!(e instanceof ApiError)) return;
    if (e.code === "shift_not_open" || e.code === "shift_stale") void client.invalidateQueries({ queryKey: SHIFT_KEY });
    // Giá, mã giảm vừa đổi: tải lại số mới cho nhân viên xem, không tự lưu.
    const changed = e.code === "quote_changed";
    if (changed || e.code === "campaign_changed") {
      void client.invalidateQueries({ queryKey: queryKey("promo.staff-campaigns") });
    }
    if (changed || e.code === "coupon_rejected") {
      void client.invalidateQueries({ queryKey: queryKey("promo.coupon-check") });
    }
    if (e.code === "out_of_stock") {
      const { variantId, available } = e.details;
      void client.invalidateQueries({ queryKey: queryKey("catalog.changed", "variant-search") });
      if (typeof variantId === "string" && typeof available === "number") {
        // Dòng giữ nguyên; sửa số tồn nên bản hóa đơn đổi, phải gắn lại câu báo với bản mới.
        const next = {
          ...after,
          lines: after.lines.map((l) => (l.variantId === variantId ? { ...l, available } : l)),
        };
        patchBill(bill.id, () => next);
        setProblem({ bill: next, text, retry: false });
      }
    }
  };

  const pickVariant = (v: VariantSearchHit) => {
    const thumb = thumbSrc(v.thumbnail);
    patchBill(bill.id, (b) => ({
      ...b,
      lines: addLine(b.lines, {
        variantId: v.variantId,
        sku: v.sku,
        barcode: v.barcode,
        name: v.productName,
        color: v.color,
        size: v.size,
        thumb,
        listPrice: v.price,
        available: v.available,
      }),
    }));
  };

  const lookupCustomer = async () => {
    const billId = bill.id;
    const set = (l: Lookup) => {
      setLookups((m) => ({ ...m, [billId]: l }));
    };
    if (bill.customer.id !== "") return;
    if (!PHONE.test(phone)) {
      set("idle");
      return;
    }
    // Không có quyền xem khách: máy chủ tự khớp SĐT lúc lưu.
    if (!perms.can(PERM.customerRead)) {
      set("new");
      return;
    }
    set("searching");
    try {
      const page = await unwrap(listCustomers({ query: { q: phone, limit: 5 } }));
      const hit = page.items.find(
        (c) => c.matchedBy === "phone" || c.phones.some((p) => localPhone(p) === localPhone(phone)),
      );
      // Trong lúc tìm nhân viên đã gõ số khác thì bỏ kết quả này.
      patchBill(billId, (b) =>
        hit === undefined || cleanPhone(b.customer.phone) !== phone
          ? b
          : {
              ...b,
              customer: {
                ...b.customer,
                id: hit.id,
                code: hit.code,
                name: hit.fullName,
                // Hồ sơ là đúng: số gõ tay cho khách cũ không được lưu. API danh sách khách không có giới tính.
                gender: "",
                birthday: hit.birthday ?? "",
              },
            },
      );
      set(hit === undefined ? "new" : "found");
    } catch {
      set("failed");
    }
  };

  const checkCouponNow = () => {
    if (couponTyped === bill.coupon) void check.refetch();
    else patch({ coupon: couponTyped, couponText: couponTyped });
  };

  const toggleAutoPrint = (on: boolean) => {
    setAutoPrint(on);
    saveAutoPrint(on);
    toast.info(on ? "Đã bật tự động in sau khi lưu" : "Đã tắt tự động in sau khi lưu");
  };

  const toggleFullscreen = () => {
    const done = fullscreen ? document.exitFullscreen() : document.documentElement.requestFullscreen();
    done.catch(() => {
      failToast("Chưa đổi được chế độ toàn màn hình", "Trình duyệt này không cho. Thử phím F11.");
    });
  };

  const startShift = async (openingCash: number) => {
    const r = await opening.run({ openingCash });
    if (r.ok) {
      client.setQueryData(SHIFT_KEY, { shift: r.data });
      setOpeningShift(false);
      setProblem(null);
      toast.success("Đã mở ca", { description: `Tiền đầu ca ${formatMoney(r.data.openingCash)}.` });
      return;
    }
    if (r.error instanceof ApiError && r.error.code === "shift_already_open") {
      void client.invalidateQueries({ queryKey: SHIFT_KEY });
      setOpeningShift(false);
      toast.info("Ca đã được mở từ trước");
    }
  };

  // Phím tắt như Nhanh. Đang lưu hay đang mở popup thì phím vẫn bị chặn (khỏi bật tìm kiếm, làm mới của trình duyệt).
  const keys = useRef<Readonly<Record<string, () => void>>>({});
  useEffect(() => {
    const idle = !busy && closing === null && !openingShift && shiftJob === null;
    keys.current = !idle
      ? {
          F3: () => undefined,
          F4: () => undefined,
          F6: () => undefined,
          F8: () => undefined,
          F9: () => undefined,
          F10: () => undefined,
        }
      : {
          F3: () => {
            focusField(FOCUS.search);
          },
          F4: () => {
            setTab("khach");
            requestAnimationFrame(() => {
              focusField(FOCUS.phone);
            });
          },
          F6: () => {
            focusField(FOCUS.discount);
          },
          F8: () => {
            // Ô đang hiện thì vào ngay: thu ngân gõ tiền liền sau F8, không chờ khung hình kế.
            if (bill.cashOn) {
              focusField(FOCUS.cash);
              return;
            }
            patch({ cashOn: true });
            requestAnimationFrame(() => {
              focusField(FOCUS.cash);
            });
          },
          F9: () => {
            void save();
          },
          F10: () => {
            toggleAutoPrint(!autoPrint);
          },
        };
  });
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const act = keys.current[e.key];
      if (act === undefined) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", on);
    return () => {
      window.removeEventListener("keydown", on);
    };
  }, []);

  const closingBill = state.bills.find((b) => b.id === closing);
  const shown =
    problem !== null && problem.bill === bill
      ? problem
      : locked && !busy
        ? {
            text: "Hóa đơn này đã gửi nhưng chưa rõ đã lưu chưa. Bấm Thử lại, đừng lập hóa đơn khác cho khách này.",
            retry: true,
          }
        : null;

  return (
    <div className="@container flex min-w-0 flex-col gap-3 p-3 md:p-4">
      <header className="flex flex-wrap items-center gap-2">
        <h1 className="mr-1 text-2xl font-bold tracking-tight">Bán lẻ</h1>
        <div className="min-w-0 flex-1 basis-72">
          <ProductSearch warehouse={warehouse} disabled={frozen} onPick={pickVariant} />
        </div>
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto" role="group" aria-label="Hóa đơn đang mở">
          {state.bills.map((b) => {
            const on = b.id === bill.id;
            return (
              <span
                key={b.id}
                className={cn(
                  "flex shrink-0 items-center rounded-lg border",
                  on ? "border-primary bg-primary-soft text-primary-strong" : "bg-card",
                )}
              >
                <Button
                  variant="ghost"
                  className="h-9 rounded-r-none px-3 max-md:h-11"
                  aria-pressed={on}
                  disabled={busy}
                  onClick={() => {
                    setState((s) => ({ ...s, activeId: b.id }));
                  }}
                >
                  Hóa đơn {b.no}
                  {b.lines.length > 0 && <span className="text-xs font-normal tabular-nums">({b.lines.length})</span>}
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="rounded-l-none max-md:size-11"
                  aria-label={`Đóng Hóa đơn ${String(b.no)}`}
                  disabled={busy || b.sending !== undefined}
                  onClick={() => {
                    if (isEmptyBill(b)) setState((s) => closeBill(s, b.id));
                    else setClosing(b.id);
                  }}
                >
                  <X />
                </Button>
              </span>
            );
          })}
          <Button
            variant="outline"
            size="icon"
            className="shrink-0 max-md:size-11"
            aria-label="Mở thêm hóa đơn"
            disabled={busy}
            onClick={() => {
              setState(openBill);
            }}
          >
            <Plus />
          </Button>
        </div>
        <LockedItems items={["Nhãn", "Đổi kho"]} />
        {typeof document.documentElement.requestFullscreen === "function" && (
          <Button
            variant="outline"
            size="icon"
            className="max-md:size-11"
            aria-label={fullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
            onClick={toggleFullscreen}
          >
            {fullscreen ? <Minimize /> : <Maximize />}
          </Button>
        )}
      </header>

      <div className="grid items-start gap-3 @3xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="@container min-w-0 @3xl:col-start-1">
          <LinesTable
            rows={rows}
            canPrice={canPrice}
            canDiscount={canDiscount}
            disabled={frozen}
            onChange={(variantId, p) => {
              patchBill(bill.id, (b) => ({
                ...b,
                lines: b.lines.map((l) => (l.variantId === variantId ? { ...l, ...p } : l)),
              }));
            }}
            onRemove={(variantId) => {
              patchBill(bill.id, (b) => ({ ...b, lines: b.lines.filter((l) => l.variantId !== variantId) }));
            }}
          />
        </div>
        <div className="min-w-0 @3xl:col-start-2 @3xl:row-span-2 @3xl:row-start-1">
          <PayPanel
            bill={bill}
            money={money}
            pay={pay}
            coupon={coupon}
            walkIn={walkIn}
            credit={bill.credit === undefined || credit === null ? null : { ...credit, code: bill.credit.code }}
            staff={staff}
            sellerId={sellerId}
            busy={busy}
            locked={locked}
            canDiscount={canDiscount}
            autoPrint={autoPrint}
            problem={shown?.text ?? null}
            retry={shown?.retry ?? false}
            notice={
              (shift === null || stale) && (
                <div className="flex flex-col gap-2 rounded-lg border border-st-amber-line bg-st-amber-bg p-3">
                  <p className="text-sm font-medium text-st-amber-fg">
                    {stale
                      ? "Ca hôm trước chưa kết nên chưa lưu được hóa đơn. Kết ca cũ rồi mở ca mới."
                      : "Chưa mở ca nên chưa lưu được hóa đơn."}
                    {!canShift && ` ${TEXT_ASK_SHIFT}`}
                  </p>
                  {canShift && (
                    <Button
                      variant="outline"
                      className="h-10 self-start max-md:h-11"
                      disabled={busy}
                      onClick={() => {
                        if (stale) setShiftJob("close");
                        else setOpeningShift(true);
                      }}
                    >
                      {stale ? <LockKeyhole /> : <Wallet />} {stale ? "Kết ca" : "Tiền vào ca"}
                    </Button>
                  )}
                </div>
              )
            }
            onPatch={(p) => {
              // Sửa chữ ở ô Coupon thì mã đã kiểm hết hiệu lực, phải bấm Kiểm tra lại.
              patch("couponText" in p && p.couponText?.trim().toUpperCase() !== bill.coupon ? { ...p, coupon: "" } : p);
            }}
            onCheckCoupon={checkCouponNow}
            onAutoPrint={toggleAutoPrint}
            onSave={() => {
              void save();
            }}
          />
        </div>
        <div className="min-w-0 @3xl:col-start-1">
          <BottomTabs
            tab={tab}
            onTab={setTab}
            customer={bill.customer}
            lookup={lookup}
            sources={sources}
            walkIn={walkIn}
            busy={frozen}
            shift={{
              canManage: canShift,
              loading: shiftQ.isPending,
              error: shiftQ.isError ? shiftQ.error : null,
              shift,
              stale,
              onRetry: () => {
                void shiftQ.refetch();
              },
              onOpen: () => {
                setOpeningShift(true);
              },
              onClose: () => {
                setShiftJob("close");
              },
              onHistory: () => {
                setShiftJob("history");
              },
              onExpense: () => {
                setShiftJob("expense");
              },
            }}
            onCustomer={patchCustomer}
            onLookup={() => {
              void lookupCustomer();
            }}
          />
        </div>
      </div>

      {closingBill !== undefined && (
        <Popup
          icon={Trash2}
          tone="danger"
          title={`Đóng Hóa đơn ${String(closingBill.no)}?`}
          text={`Hóa đơn có ${String(closingBill.lines.length)} món chưa lưu. Đóng là bỏ hóa đơn này, không lấy lại được.`}
          onClose={() => {
            setClosing(null);
          }}
        >
          <PopupBody>
            <p className="text-sm text-foreground-mid">Chưa bấm Lưu nên kho và tiền chưa đổi gì.</p>
          </PopupBody>
          <PopupFooter
            cancel="Quay lại"
            confirm="Đóng hóa đơn"
            danger
            focusCancel
            onCancel={() => {
              setClosing(null);
            }}
            onConfirm={() => {
              setState((s) => closeBill(s, closingBill.id));
              setClosing(null);
            }}
          />
        </Popup>
      )}
      {shiftJob !== null && (
        <ShiftJobs
          job={shiftJob}
          shift={shift ?? null}
          openBills={state.bills.filter((b) => b.lines.length > 0).length}
          onClose={() => {
            setShiftJob(null);
          }}
        />
      )}
      {printer.frame}
      {openingShift && (
        <OpenShiftPopup
          busy={opening.pending}
          error={opening.message}
          onClose={() => {
            opening.reset();
            setOpeningShift(false);
          }}
          onOpen={(cash) => {
            void startShift(cash);
          }}
        />
      )}
    </div>
  );
}
