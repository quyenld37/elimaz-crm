// Ba khối cuối của form Thêm đơn bản gọn (docs/plan/hop-chat.md, việc 4): Vận chuyển, bốn nút mở ô ít dùng, Nguồn và nhân
// viên bán hàng.
import { useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { MoneyInput } from "../../shared/khung";
import { Block, FoldButton, LaterLine } from "./compactBits";
import { ParcelFields, ShipFeeField } from "./ParcelFields";
import { badWeight, type ParcelDraft } from "./parcelDraft";
import { badRefuseFee } from "../../shared/refuseFee";

/** Một dòng đọc nhanh: kích thước, khối lượng, khai giá và các tùy chọn đang bật. */
function parcelText(d: ParcelDraft): string {
  const size = [d.length, d.width, d.height].map((x) => x.trim());
  return [
    size.every((x) => x !== "") ? `${size.join(" x ")} cm` : "Chưa có kích thước",
    d.weight.trim() === "" ? "" : `${d.weight.trim()} gram`,
    d.declared.trim() === "" ? "" : `Khai giá ${d.declared.trim()}đ`,
    d.partial ? "Giao một phần" : "",
    d.feeOnRefuse.trim() === "" ? "" : `Khách từ chối nhận: thu ${d.feeOnRefuse.trim()}đ`,
  ]
    .filter((x) => x !== "")
    .join(" · ");
}

export function CompactShipping({
  parcel,
  onParcel,
  declare,
  fee,
  feeError,
  feeHint,
  onFee,
  canQuote,
  badSize,
  badDeclared,
}: {
  parcel: ParcelDraft;
  onParcel: (d: ParcelDraft) => void;
  declare: number;
  fee: string;
  feeError: string | null;
  feeHint: string | null;
  onFee: (v: string) => void;
  /** Được xem bảng giá của hãng. */
  canQuote: boolean;
  badSize: boolean;
  badDeclared: boolean;
}) {
  const [opened, setOpened] = useState(false);
  const open = opened || badSize || badDeclared || badWeight(parcel) || badRefuseFee(parcel.feeOnRefuse);
  const fold = (
    <FoldButton
      open={open}
      what="vận chuyển"
      onToggle={() => {
        setOpened(!open);
      }}
    />
  );
  if (!open)
    return (
      <Block
        title="Vận chuyển"
        aside={
          <>
            <span aria-hidden className="text-small text-foreground-mid">
              Phí ship
            </span>
            <div className="w-26">
              <MoneyInput
                id="don-ship"
                label="Phí ship báo khách"
                placeholder="Nhập phí ship"
                className="h-8 max-md:h-11"
                disabled={false}
                invalid={feeError !== null}
                value={fee}
                onChange={onFee}
              />
            </div>
            {fold}
          </>
        }
      >
        {feeError !== null && <FieldError>{feeError}</FieldError>}
        <p className="-mt-0.5 text-xs text-foreground-mid">{parcelText(parcel)}</p>
        {feeHint !== null && (
          <p role="status" className="text-xs break-words text-foreground-mid">
            {feeHint}
          </p>
        )}
      </Block>
    );
  return (
    <Block title="Vận chuyển" aside={fold}>
      <div className="flex flex-col gap-2">
        <ParcelFields
          compact
          value={parcel}
          onChange={(d) => {
            // Ô sai vừa sửa đúng: khối vẫn mở, không tự thu giữa chừng.
            setOpened(true);
            onParcel(d);
          }}
          declare={declare}
        >
          {/* Đơn chưa lưu thì chưa có phí SPX nên ô "Lấy theo phí HVC" chưa tích được. */}
          <ShipFeeField
            id="don-ship"
            value={fee}
            error={feeError}
            disabled={false}
            follow={false}
            noFollow={!canQuote}
            followHint="Tích được khi đơn đã có phí SPX."
            hint={feeHint}
            onChange={onFee}
            onFollow={() => undefined}
          />
        </ParcelFields>
        {badSize && <FieldError data-bad="true">Kích thước: điền đủ dài, rộng, cao bằng số, hoặc bỏ trống.</FieldError>}
        {canQuote && <p className="text-xs text-muted-foreground">Bảng giá SPX hiện ngay sau khi lưu đơn.</p>}
        <LaterLine
          text="Hàng dễ vỡ · Gộp kiện · Hãng khác · 3 mục nữa"
          items={["Hàng dễ vỡ", "Gộp kiện", "Hãng khác", "Tự vận chuyển", "Ngày giao hàng", "Mã khuyến mại của hãng"]}
        />
      </div>
    </Block>
  );
}

interface Extra {
  /** id của ô nhập, để đặt con trỏ khi vừa mở. */
  id: string;
  name: string;
  /** null: thiếu quyền, không có nút. */
  field: ReactNode;
  filled: boolean;
}

/** Ô ít dùng: mỗi ô một nút, bấm mới mở; ô đã có chữ thì tự mở. */
export function CompactExtras({ fields, children }: { fields: readonly Extra[]; children: ReactNode }) {
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const all = fields.filter((f) => f.field !== null);
  const isOpen = (f: Extra) => f.filled || opened.has(f.id);
  // Mở theo thứ tự cố định; đã mở thì giữ, xóa hết chữ không làm ô biến mất.
  const shown = all.filter(isOpen);
  const rest = all.filter((f) => !isOpen(f));
  return (
    <section aria-label="Chiết khấu, mã giảm giá, ghi chú" className="flex flex-col gap-3 border-b px-4 py-3">
      {shown.map((f) => (
        <div
          key={f.id}
          onInput={() => {
            setOpened((s) => new Set([...s, f.id]));
          }}
        >
          {f.field}
        </div>
      ))}
      {rest.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {rest.map((f) => (
            <Button
              key={f.id}
              variant="outline"
              size="sm"
              className="max-md:h-11"
              onClick={() => {
                setOpened((s) => new Set([...s, f.id]));
                // Chờ ô vẽ xong rồi đặt con trỏ.
                setTimeout(() => document.getElementById(f.id)?.focus());
              }}
            >
              <Plus /> {f.name}
            </Button>
          ))}
        </div>
      )}
      {children}
    </section>
  );
}

export function CompactOrigin({
  source,
  seller,
  children,
}: {
  source: string | undefined;
  seller: string | undefined;
  /** Hai ô chọn, hiện khi bấm Sửa. */
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section aria-label="Nguồn đơn và nhân viên bán hàng" className="flex flex-col gap-2 px-4 py-3">
      <div className="flex items-center gap-2">
        <p className="min-w-0 flex-1 break-words text-foreground-mid">
          Nguồn <span className="font-medium text-foreground">{source ?? "chưa chọn"}</span> · Bán hàng{" "}
          <span className="font-medium text-foreground">{seller ?? "chưa giao ai"}</span>
        </p>
        <FoldButton
          open={open}
          what="nguồn, nhân viên bán hàng"
          onToggle={() => {
            setOpen(!open);
          }}
        />
      </div>
      {open && <div className="flex flex-col gap-3">{children}</div>}
      <LaterLine
        text="8 mục làm sau"
        items={["Cấp độ khách", "Nhãn", "Loại đơn", "Kho hàng", "Lý do xử lý", "Đặt cọc", "Chuyển khoản", "Quẹt thẻ"]}
      />
    </section>
  );
}
