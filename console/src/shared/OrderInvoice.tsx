// Phần Hóa đơn điện tử nằm trong màn Đơn hàng (plan docs/plan/hoa-don-dien-tu.md, việc 9): hai mục của menu đơn, dòng
// hóa đơn ở chi tiết đơn, hộp Xuất hóa đơn (thông tin người mua) của đơn. Mục nào cũng theo quyền của module (việc 11).
import { useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Send } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { ApiError } from "../app/errors";
import { useWriteAction } from "../app/idempotency";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import {
  INVOICE_PATH,
  INVOICE_PERM,
  NO_BUYER,
  STATUS_HUE,
  STATUS_TEXT,
  bulkInvoices,
  bulkSummary,
  buyerErrors,
  cleanBuyer,
  createInvoice,
  orderBuyerQuery,
  orderInvoicesQuery,
  reloadInvoices,
  saveOrderBuyer,
  type OrderInvoiceBuyer,
} from "./invoice";
import {
  ListPending,
  LockedField,
  LockedItems,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  TextField,
  failToast,
  usePerms,
} from "./khung";

/** Điều menu đơn cần biết về đơn để tạo hóa đơn. */
export interface InvoiceOrder {
  id: string;
  code: string;
}

const viewPath = (id: string) => `${INVOICE_PATH}?hd=${id}&tao=all`;

/**
 * Các mục hóa đơn của menu đơn. `opened`: menu đã từng mở, lúc đó mới hỏi máy chủ đơn có hóa đơn chưa (danh sách đơn
 * có một menu mỗi dòng). `items` null: người xem không có quyền nào của hóa đơn. `popup` đặt ngoài menu.
 */
export function useOrderInvoiceMenu(
  o: InvoiceOrder | undefined,
  opened: boolean,
): { items: ReactNode; popup: ReactNode } {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { can } = usePerms();
  const reads = can(INVOICE_PERM.read);
  const creates = can(INVOICE_PERM.create);
  const issues = can(INVOICE_PERM.issue);
  const list = useQuery({ ...orderInvoicesQuery(o?.id ?? ""), enabled: o !== undefined && opened && reads });
  const create = useWriteAction(createInvoice);
  const send = useWriteAction(bulkInvoices);
  const [asking, setAsking] = useState(false);
  if (o === undefined || !(reads || creates)) return { items: null, popup: null };
  const busy = create.pending || send.pending;
  // Không có quyền xem thì không biết đơn đã có hóa đơn chưa: tạo nháp vẫn bấm được, máy chủ trả hóa đơn sẵn có.
  const loading = reads && list.data === undefined && !list.isError;
  const had = list.data?.items.find((i) => i.kind === "sale");

  const draft = async () => {
    const r = await create.run({ orderId: o.id });
    if (!r.ok) {
      failToast(`Chưa tạo được hóa đơn cho đơn ${o.code}`, r.error);
      return;
    }
    void reloadInvoices(qc);
    const made = r.data;
    const todo = made.status === "todo";
    const title = todo
      ? `Hóa đơn của đơn ${o.code} nằm ở Cần xử lý`
      : made.status === "skipped"
        ? `Đơn ${o.code} không xuất hóa đơn`
        : `Đã tạo hóa đơn nháp cho đơn ${o.code}`;
    (todo || made.status === "skipped" ? toast.warning : toast.success)(title, {
      ...(made.error === undefined ? {} : { description: made.error }),
      ...(reads
        ? {
            action: {
              label: "Xem hóa đơn",
              onClick: () => {
                void navigate(viewPath(made.id));
              },
            },
          }
        : {}),
    });
  };
  const issue = async () => {
    const made = had ?? (await create.run({ orderId: o.id }));
    if ("ok" in made && !made.ok) {
      setAsking(false);
      failToast(`Chưa tạo được hóa đơn cho đơn ${o.code}`, made.error);
      return;
    }
    const id = "ok" in made ? made.data.id : made.id;
    const r = await send.run({ what: "issue", ids: [id] });
    setAsking(false);
    void reloadInvoices(qc);
    if (!r.ok) {
      failToast(`Chưa phát hành được hóa đơn của đơn ${o.code}`, r.error);
      return;
    }
    const s = bulkSummary("issue", r.data);
    toast[s.tone](s.title, s.description === undefined ? {} : { description: s.description, duration: 10_000 });
  };

  return {
    items: (
      <>
        {had !== undefined ? (
          <DropdownMenuItem
            className="py-1.5"
            onSelect={() => {
              void navigate(viewPath(had.id));
            }}
          >
            Xem hóa đơn điện tử
          </DropdownMenuItem>
        ) : (
          creates && (
            <DropdownMenuItem className="py-1.5" disabled={loading || busy} onSelect={() => void draft()}>
              Hóa đơn điện tử nháp
            </DropdownMenuItem>
          )
        )}
        {issues && (had === undefined ? creates : had.status === "draft") && (
          <DropdownMenuItem
            className="py-1.5"
            disabled={loading || busy}
            onSelect={() => {
              setAsking(true);
            }}
          >
            Phát hành hóa đơn điện tử
          </DropdownMenuItem>
        )}
      </>
    ),
    popup: asking && (
      <Popup
        icon={Send}
        tone="warning"
        title={`Phát hành hóa đơn của đơn ${o.code}?`}
        text="Phát hành rồi không sửa, không xóa được. Hóa đơn gửi sang hãng và cơ quan thuế."
        busy={busy}
        onClose={() => {
          setAsking(false);
        }}
      >
        <PopupFooter
          cancel="Quay lại"
          confirm="Phát hành"
          busy={busy}
          focusCancel
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={() => void issue()}
        />
      </Popup>
    ),
  };
}

/**
 * Dòng "Hóa đơn điện tử" ở chi tiết đơn: hóa đơn bán và các hóa đơn điều chỉnh của đơn, bấm mở hóa đơn; kèm nút Xuất hóa
 * đơn (thông tin người mua). Không có quyền nào của hóa đơn thì không vẽ gì.
 */
export function OrderInvoiceFact({ orderId }: { orderId: string }) {
  const navigate = useNavigate();
  const { can } = usePerms();
  const reads = can(INVOICE_PERM.read);
  const list = useQuery({ ...orderInvoicesQuery(orderId), enabled: reads });
  if (!reads && !can(INVOICE_PERM.create)) return null;
  const items = list.data?.items ?? [];
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <span className="text-muted-foreground">Hóa đơn điện tử</span>
      <div className="flex flex-wrap items-center justify-end gap-1">
        {!reads ? null : list.data === undefined ? (
          <span className="text-foreground-mid">{list.isError ? "Chưa tải được" : "Đang tải"}</span>
        ) : items.length === 0 ? (
          <span className="text-foreground-mid">Chưa có</span>
        ) : (
          items.map((i) => (
            <Button
              key={i.id}
              variant="ghost"
              className="h-auto gap-2 px-1 py-0.5 max-md:min-h-11"
              onClick={() => {
                void navigate(viewPath(i.id));
              }}
            >
              {i.kind === "adjust" && <span className="text-foreground-mid">Điều chỉnh</span>}
              <StatusBadge hue={STATUS_HUE[i.status]}>{STATUS_TEXT[i.status]}</StatusBadge>
              {i.number !== undefined && <span className="font-semibold tabular-nums">{i.number}</span>}
            </Button>
          ))
        )}
        <InvoiceBuyerTab orderId={orderId} />
      </div>
    </div>
  );
}

/** Gợi ý dưới ô SĐT khi số đang che (người xem không có quyền xem số): máy chủ không nhận số còn dấu *. */
const TEXT_PHONE_HIDDEN = "Số đang che. Gõ lại đủ số, hoặc xóa trống ô này rồi lưu.";

const BUYER_KINDS = [
  { id: "company", name: "Công ty" },
  { id: "household", name: "Hộ kinh doanh" },
  { id: "person", name: "Cá nhân" },
  { id: "sole", name: "Cá nhân kinh doanh" },
] as const;

/** Các ô của hộp Xuất hóa đơn. `frozen`: đang lưu, hoặc hóa đơn đã phát hành. */
function BuyerFields({
  d,
  tried,
  frozen,
  put,
}: {
  d: OrderInvoiceBuyer;
  tried: boolean;
  frozen: boolean;
  put: (patch: Partial<OrderInvoiceBuyer>) => void;
}) {
  const errors = buyerErrors(d);
  const shown = (k: "taxCode" | "name" | "address" | "phone" | "email") => (tried ? errors[k] : undefined);
  const taxNeeded = d.wantsInvoice && d.kind !== "person";
  const company = d.kind === "company" || d.kind === "household";
  return (
    <fieldset disabled={frozen} className="flex min-w-0 flex-col gap-4">
      <Label className="font-semibold">
        <Switch
          checked={d.wantsInvoice}
          disabled={frozen}
          onCheckedChange={(on) => {
            put({ wantsInvoice: on });
          }}
        />
        Khách lấy hóa đơn điện tử
      </Label>
      {!d.wantsInvoice ? (
        <>
          <p className="text-small text-foreground-mid">
            Không bật thì hóa đơn dùng thông tin khách mặc định ở Cài đặt hóa đơn điện tử.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            <LockedField label="Số hóa đơn" text="Có sau khi phát hành" />
            <LockedField label="Ngày phát hành" text="Có sau khi phát hành" />
          </div>
        </>
      ) : (
        <>
          <RadioGroup
            aria-label="Loại người mua"
            value={d.kind}
            className="flex flex-wrap gap-x-5 gap-y-1"
            onValueChange={(v) => {
              const hit = BUYER_KINDS.find((k) => k.id === v);
              if (hit !== undefined) put({ kind: hit.id });
            }}
          >
            {BUYER_KINDS.map((k) => (
              <Label key={k.id} className="min-h-9 cursor-pointer font-normal max-md:min-h-11">
                <RadioGroupItem value={k.id} /> {k.name}
              </Label>
            ))}
          </RadioGroup>
          <div className="flex flex-col gap-3">
            <p className="font-semibold">Thông tin xuất hóa đơn</p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-0 flex-1">
                <TextField
                  id="xhd-mst"
                  label={taxNeeded ? "Mã số thuế *" : "Mã số thuế"}
                  placeholder="10 hoặc 13 chữ số"
                  inputMode="numeric"
                  maxLength={13}
                  error={shown("taxCode")}
                  value={d.taxCode}
                  onChange={(e) => {
                    put({ taxCode: e.target.value });
                  }}
                />
              </div>
              <LockedItems items={["Tìm thông tin"]} />
            </div>
            <TextField
              id="xhd-ten"
              label={company ? "Tên công ty *" : "Họ tên *"}
              placeholder={company ? "Tên trên giấy đăng ký kinh doanh" : "Họ tên người mua"}
              maxLength={200}
              error={shown("name")}
              value={d.name}
              onChange={(e) => {
                put({ name: e.target.value });
              }}
            />
            <TextField
              id="xhd-dia-chi"
              label="Địa chỉ *"
              placeholder="Địa chỉ in trên hóa đơn"
              maxLength={300}
              error={shown("address")}
              value={d.address}
              onChange={(e) => {
                put({ address: e.target.value });
              }}
            />
          </div>
          <div className="flex flex-col gap-3">
            <p className="font-semibold">Thông tin người nhận</p>
            <div className="grid gap-4 md:grid-cols-2">
              <TextField
                id="xhd-nguoi-nhan"
                label="Người nhận"
                placeholder="Người nhận hóa đơn"
                maxLength={120}
                value={d.receiver}
                onChange={(e) => {
                  put({ receiver: e.target.value });
                }}
              />
              <TextField
                id="xhd-sdt"
                label="Số điện thoại"
                placeholder="VD: 0987 112 233"
                inputMode="tel"
                maxLength={15}
                {...(d.phone.includes("*") && shown("phone") === undefined ? { help: TEXT_PHONE_HIDDEN } : {})}
                error={shown("phone")}
                value={d.phone}
                onChange={(e) => {
                  put({ phone: e.target.value });
                }}
              />
              <TextField
                id="xhd-email"
                label="Email"
                placeholder="Email nhận hóa đơn"
                inputMode="email"
                maxLength={120}
                error={shown("email")}
                value={d.email}
                onChange={(e) => {
                  put({ email: e.target.value });
                }}
              />
              <LockedField label="Email 2" text="Làm sau" />
            </div>
          </div>
        </>
      )}
    </fieldset>
  );
}

const hasError = (d: OrderInvoiceBuyer) => Object.values(buyerErrors(d)).some((e) => e !== undefined);

function BuyerPopup({
  children,
  dirty,
  busy,
  confirm,
  onClose,
  onConfirm,
}: {
  children: ReactNode;
  dirty: boolean;
  busy: boolean;
  /** Không truyền: chỉ xem (hóa đơn đã phát hành, chưa tải được). */
  confirm?: string;
  onClose: () => void;
  onConfirm?: () => void;
}) {
  return (
    <Popup
      icon={FileText}
      title="Xuất hóa đơn"
      text="Thông tin người mua in trên hóa đơn điện tử của đơn này"
      size="md"
      dirty={dirty}
      busy={busy}
      onClose={onClose}
    >
      <PopupBody>{children}</PopupBody>
      {confirm === undefined || onConfirm === undefined ? (
        <PopupFooter cancel="Đóng" onCancel={onClose} />
      ) : (
        <PopupFooter confirm={confirm} busy={busy} onCancel={onClose} onConfirm={onConfirm} />
      )}
    </Popup>
  );
}

/** Hộp Xuất hóa đơn của một đơn đã có: đọc và ghi thẳng vào máy chủ. */
function SavedBuyerPopup({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const saved = useQuery({ ...orderBuyerQuery(orderId), staleTime: 0, gcTime: 0 });
  const act = useWriteAction(saveOrderBuyer);
  const [edit, setEdit] = useState<OrderInvoiceBuyer>();
  const [tried, setTried] = useState(false);
  if (saved.data === undefined) {
    return (
      <BuyerPopup dirty={false} busy={false} onClose={onClose}>
        <ListPending list={saved} what="thông tin xuất hóa đơn" />
      </BuyerPopup>
    );
  }
  const d = edit ?? saved.data;
  // Hóa đơn của đơn đã phát hành: máy chủ không cho đổi người mua nữa (409 invoice_issued_locked).
  const locked = act.error instanceof ApiError && act.error.code === "invoice_issued_locked";
  const save = async () => {
    setTried(true);
    if (hasError(d)) return;
    const r = await act.run({ orderId, buyer: cleanBuyer(d) });
    if (!r.ok) return;
    void reloadInvoices(qc);
    toast.success(
      r.data.wantsInvoice ? "Đã ghi thông tin xuất hóa đơn cho đơn này" : "Đơn này dùng thông tin khách mặc định",
    );
    onClose();
  };
  return (
    <BuyerPopup
      dirty={edit !== undefined}
      busy={act.pending}
      {...(locked ? {} : { confirm: "Lưu", onConfirm: () => void save() })}
      onClose={onClose}
    >
      <BuyerFields
        d={d}
        tried={tried}
        frozen={act.pending || locked}
        put={(patch) => {
          act.reset();
          setEdit({ ...d, ...patch });
        }}
      />
      {act.message !== null && <PopupError>{act.message}</PopupError>}
    </BuyerPopup>
  );
}

/**
 * Nút "Xuất hóa đơn" và hộp điền thông tin người mua (quyền invoice.draft.create; thiếu quyền thì không vẽ).
 * Có `orderId`: đơn đã lưu, hộp đọc và ghi thẳng. Đơn đang soạn: nơi gọi giữ `value`, lưu đơn xong thì gọi
 * `saveNewOrderBuyer`.
 */
export function InvoiceBuyerTab(
  p: { orderId: string } | { value: OrderInvoiceBuyer; onChange: (v: OrderInvoiceBuyer) => void },
) {
  const { can } = usePerms();
  const [d, setD] = useState<OrderInvoiceBuyer | null>(null);
  const [open, setOpen] = useState(false);
  const [tried, setTried] = useState(false);
  if (!can(INVOICE_PERM.create)) return null;
  const on = "value" in p && p.value.wantsInvoice;
  return (
    <>
      <Button
        variant={on ? "secondary" : "ghost"}
        size="sm"
        className="max-md:h-11"
        onClick={() => {
          setTried(false);
          setOpen(true);
          if ("value" in p) setD(p.value);
        }}
      >
        <FileText /> Xuất hóa đơn{on && ": có"}
      </Button>
      {open && "orderId" in p && (
        <SavedBuyerPopup
          orderId={p.orderId}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
      {open && "value" in p && d !== null && (
        <BuyerPopup
          dirty={d !== p.value}
          busy={false}
          confirm="Xong"
          onClose={() => {
            setOpen(false);
          }}
          onConfirm={() => {
            setTried(true);
            if (hasError(d)) return;
            p.onChange(cleanBuyer(d));
            setOpen(false);
          }}
        >
          <BuyerFields
            d={d}
            tried={tried}
            frozen={false}
            put={(patch) => {
              setD({ ...d, ...patch });
            }}
          />
        </BuyerPopup>
      )}
    </>
  );
}

/** Đơn vừa tạo: ghi thông tin xuất hóa đơn đã điền lúc soạn. Hỏng thì báo, đơn vẫn đã lưu. */
export async function saveNewOrderBuyer(order: { id: string; code: string }, buyer: OrderInvoiceBuyer) {
  if (!buyer.wantsInvoice) return;
  try {
    await saveOrderBuyer(crypto.randomUUID(), { orderId: order.id, buyer });
  } catch (e) {
    failToast(`Đơn ${order.code} đã lưu nhưng chưa ghi được thông tin xuất hóa đơn`, e);
  }
}

export { NO_BUYER };
