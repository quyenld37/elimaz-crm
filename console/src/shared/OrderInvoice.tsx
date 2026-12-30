// Phần Hóa đơn điện tử nằm trong màn Đơn hàng (plan docs/plan/hoa-don-dien-tu.md, việc 9): hai mục của menu đơn, dòng
// hóa đơn ở chi tiết đơn, tab Xuất hóa đơn của form đơn. Mới chạy bằng dữ liệu giả (`npm run dev:gia`); trang thật các
// chỗ này vẫn là mục khóa. Không ghi vào index.ts vì là mã tạm tới khi nối API (việc 13).
import { useState, type ReactNode } from "react";
import { FileText, Lock, Send } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { INVOICE_DEMO, STATUS_TEXT, demo, useInvoiceDemo, type Invoice } from "./invoiceDemo";
import { LockedField, LockedItems, Popup, PopupBody, PopupFooter, StatusBadge, TextField } from "./khung";

const LIST = "/kenh-ban/hoa-don-dien-tu";
const TEXT_NEED_DELIVERED = "Đơn phải ở trạng thái Thành công mới tạo được hóa đơn";

/** Điều menu đơn cần biết về đơn để tạo hóa đơn. */
export interface InvoiceOrder {
  code: string;
  delivered: boolean;
  total: number;
  buyer: string;
  createdAt: string;
}

function useOrderInvoiceOf(code: string | undefined): Invoice | undefined {
  const { invoices } = useInvoiceDemo();
  return code === undefined ? undefined : invoices.find((i) => i.ref === code);
}

/**
 * Hai mục của menu đơn. `items` null: chưa có màn (trang thật), menu giữ hai mục khóa. `popup` đặt ngoài menu.
 */
export function useOrderInvoiceMenu(o: InvoiceOrder | undefined): { items: ReactNode; popup: ReactNode } {
  const navigate = useNavigate();
  const { entity, settings } = useInvoiceDemo();
  const had = useOrderInvoiceOf(o?.code);
  const [asking, setAsking] = useState(false);
  if (!INVOICE_DEMO || o === undefined) return { items: null, popup: null };

  const view = (i: Invoice) => {
    void navigate(`${LIST}?hd=${i.id}`);
  };
  /** Lý do chưa tạo được; undefined là tạo được. */
  const blocked =
    entity === null || !settings.orders
      ? "Chưa bật xuất hóa đơn cho Đơn hàng ở Cài đặt hóa đơn điện tử"
      : !o.delivered
        ? TEXT_NEED_DELIVERED
        : settings.startDay !== "" && o.createdAt.slice(0, 10) < settings.startDay
          ? "Đơn tạo trước ngày áp dụng xuất hóa đơn"
          : undefined;
  const draft = () => {
    if (blocked !== undefined) {
      toast.error(blocked);
      return;
    }
    const made = demo.createForOrder(o);
    toast.success(`Đã tạo hóa đơn nháp cho đơn ${o.code}`, {
      action: {
        label: "Xem hóa đơn",
        onClick: () => {
          view(made);
        },
      },
    });
  };
  const issue = () => {
    const made = demo.createForOrder(o);
    const r = demo.issue([made.id]);
    setAsking(false);
    if (r.done === 1) toast.info(`Đã gửi phát hành hóa đơn của đơn ${o.code}`);
    else toast.error(`Hóa đơn của đơn ${o.code} đang ở trạng thái ${STATUS_TEXT[made.status]}, không phát hành được`);
  };

  return {
    items: (
      <>
        {had === undefined ? (
          <DropdownMenuItem className="py-1.5" onSelect={draft}>
            Hóa đơn điện tử nháp
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem
            className="py-1.5"
            onSelect={() => {
              view(had);
            }}
          >
            Xem hóa đơn điện tử
          </DropdownMenuItem>
        )}
        {(had === undefined || had.status === "draft") && (
          <DropdownMenuItem
            className="py-1.5"
            onSelect={() => {
              if (blocked !== undefined) toast.error(blocked);
              else setAsking(true);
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
        onClose={() => {
          setAsking(false);
        }}
      >
        <PopupFooter
          cancel="Quay lại"
          confirm="Phát hành"
          focusCancel
          onCancel={() => {
            setAsking(false);
          }}
          onConfirm={issue}
        />
      </Popup>
    ),
  };
}

const HUE = { todo: "red", draft: "gray", issuing: "sky", issued: "green", skipped: "gray" } as const;

/** Dòng "Hóa đơn điện tử" ở chi tiết đơn: trạng thái và số hóa đơn, bấm mở hóa đơn. Trang thật không vẽ gì. */
export function OrderInvoiceFact({ code }: { code: string }) {
  const navigate = useNavigate();
  const had = useOrderInvoiceOf(code);
  if (!INVOICE_DEMO) return null;
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted-foreground">Hóa đơn điện tử</span>
      {had === undefined ? (
        <span className="text-foreground-mid">Chưa có</span>
      ) : (
        <Button
          variant="ghost"
          className="h-auto gap-2 px-1 py-0.5 max-md:min-h-11"
          onClick={() => {
            void navigate(`${LIST}?hd=${had.id}`);
          }}
        >
          <StatusBadge hue={HUE[had.status]}>{STATUS_TEXT[had.status]}</StatusBadge>
          {had.number !== undefined && <span className="font-semibold tabular-nums">{had.number}</span>}
        </Button>
      )}
    </div>
  );
}

const BUYER_KINDS = [
  { id: "company", name: "Công ty" },
  { id: "household", name: "Hộ kinh doanh" },
  { id: "person", name: "Cá nhân" },
  { id: "sole", name: "Cá nhân kinh doanh" },
] as const;
type BuyerKind = (typeof BUYER_KINDS)[number]["id"];

interface Buyer {
  on: boolean;
  kind: BuyerKind;
  taxCode: string;
  name: string;
  address: string;
  receiver: string;
  phone: string;
  email: string;
}
const NO_BUYER: Buyer = {
  on: false,
  kind: "company",
  taxCode: "",
  name: "",
  address: "",
  receiver: "",
  phone: "",
  email: "",
};

/**
 * Tab "Xuất hóa đơn" của form đơn: nút mở hộp điền thông tin người mua. Trang thật là nút khóa như trước. Dữ liệu giả
 * chưa gửi theo đơn; nối API (việc 9, 13) thì đưa vào createOrder.
 */
export function InvoiceBuyerTab() {
  const [saved, setSaved] = useState<Buyer>(NO_BUYER);
  const [d, setD] = useState<Buyer | null>(null);
  const [tried, setTried] = useState(false);
  if (!INVOICE_DEMO) {
    return (
      <Button variant="ghost" size="sm" disabled>
        <Lock /> Xuất hóa đơn
      </Button>
    );
  }
  const put = (patch: Partial<Buyer>) => {
    setD((x) => (x === null ? x : { ...x, ...patch }));
  };
  const taxNeeded = d !== null && d.on && d.kind !== "person";
  const errors = !d?.on
    ? {}
    : {
        taxCode:
          d.taxCode.trim() === ""
            ? taxNeeded
              ? "Nhập mã số thuế"
              : undefined
            : /^(\d{10}|\d{13})$/u.test(d.taxCode.trim())
              ? undefined
              : "Mã số thuế gồm 10 hoặc 13 chữ số",
        name: d.name.trim() === "" ? "Nhập tên trên hóa đơn" : undefined,
        address: d.address.trim() === "" ? "Nhập địa chỉ" : undefined,
        email: d.email.trim() === "" || /^\S+@\S+\.\S+$/u.test(d.email.trim()) ? undefined : "Email chưa đúng",
      };
  const bad = Object.values(errors).some((e) => e !== undefined);
  const shown = (k: keyof typeof errors) => (tried ? errors[k] : undefined);
  const company = d?.kind === "company" || d?.kind === "household";

  return (
    <>
      <Button
        variant={saved.on ? "secondary" : "ghost"}
        size="sm"
        onClick={() => {
          setTried(false);
          setD(saved);
        }}
      >
        <FileText /> Xuất hóa đơn{saved.on && ": có"}
      </Button>
      {d !== null && (
        <Popup
          icon={FileText}
          title="Xuất hóa đơn"
          text="Thông tin người mua in trên hóa đơn điện tử của đơn này"
          size="md"
          dirty={d !== saved}
          onClose={() => {
            setD(null);
          }}
        >
          <PopupBody>
            <Label className="font-semibold">
              <Switch
                checked={d.on}
                onCheckedChange={(on) => {
                  put({ on });
                }}
              />
              Khách lấy hóa đơn điện tử
            </Label>
            {!d.on ? (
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
          </PopupBody>
          <PopupFooter
            confirm="Xong"
            onCancel={() => {
              setD(null);
            }}
            onConfirm={() => {
              setTried(true);
              if (bad) return;
              setSaved(d);
              setD(null);
              toast.success(
                d.on ? "Đã ghi thông tin xuất hóa đơn cho đơn này" : "Đơn này dùng thông tin khách mặc định",
              );
            }}
          />
        </Popup>
      )}
    </>
  );
}
