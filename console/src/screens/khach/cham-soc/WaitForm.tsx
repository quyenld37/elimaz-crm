// Báo khi có hàng (việc 8): ghi khách đang chờ một màu, size. Mở từ tab Chờ hàng, Hộp chat và hồ sơ khách.
import { useState } from "react";
import { BellRing, X } from "lucide-react";
import { toast } from "sonner";
import type { VariantSearchHit } from "../../../api";
import { ApiError } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Popup, PopupBody, PopupError, PopupFooter, VariantSearch } from "../../../shared/khung";
import { purchaseName } from "../purchaseName";
import { CustomerPick, type Who } from "./CustomerPick";
import { createCareWait } from "./careApi";
import { useCareReload } from "./useCare";

// Món ngừng bán thì không về nữa; món hết hàng vẫn chờ được.
const canWaitFor = (v: VariantSearchHit) => v.sellable || v.saleStatus === "out_of_stock";

export function WaitForm({ customer, onClose }: { customer?: Who; onClose: () => void }) {
  const reload = useCareReload();
  const [who, setWho] = useState<Who | null>(customer ?? null);
  const [item, setItem] = useState<VariantSearchHit | null>(null);
  const [tried, setTried] = useState(false);
  const save = useWriteAction(createCareWait);
  const twice = save.error instanceof ApiError && save.error.code === "already_exists";
  const submit = async () => {
    setTried(true);
    if (who === null || item === null) return;
    const r = await save.run({ customerId: who.id, variantId: item.variantId });
    if (!r.ok) return;
    toast.success(`Hàng về sẽ có việc báo ${who.name}`);
    void reload();
    onClose();
  };
  return (
    <Popup
      icon={BellRing}
      title="Báo khi có hàng"
      text={customer === undefined ? "Kho nhập về thì máy thêm việc báo khách" : `Khách ${customer.name}`}
      busy={save.pending}
      dirty={item !== null || (customer === undefined && who !== null)}
      onClose={onClose}
    >
      <PopupBody>
        {customer === undefined && (
          <CustomerPick
            id="cs-cho-khach"
            who={who}
            busy={save.pending}
            missing={tried && who === null}
            onPick={(w) => {
              save.reset();
              setWho(w);
            }}
          />
        )}
        <Field className="gap-1.5" data-invalid={(tried && item === null) || twice}>
          <FieldLabel htmlFor="cs-cho-mon">Món, màu, size *</FieldLabel>
          {item === null ? (
            <VariantSearch
              id="cs-cho-mon"
              placeholder="Tìm tên hoặc mã sản phẩm"
              keep={canWaitFor}
              onPick={(v) => {
                save.reset();
                setItem(v);
              }}
            />
          ) : (
            <div className="flex min-h-9 items-center gap-2 rounded-lg border border-input bg-muted py-1 pr-1 pl-3 max-md:min-h-11">
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 font-semibold">{purchaseName(item)}</span>
                <span className="text-xs text-foreground-mid">{item.sku}</span>
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Chọn món khác"
                disabled={save.pending}
                onClick={() => {
                  save.reset();
                  setItem(null);
                }}
              >
                <X />
              </Button>
            </div>
          )}
          {tried && item === null && <FieldError>Chọn một món trong danh sách</FieldError>}
          {twice && <FieldError>Khách này đang chờ đúng món này rồi</FieldError>}
        </Field>
        {save.message !== null && !twice && <PopupError>{save.message}</PopupError>}
        <p className="text-small text-foreground-mid">Ai hỏi trước được báo trước. Shop không giữ hàng cho khách.</p>
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={save.pending} onCancel={onClose} onConfirm={() => void submit()} />
    </Popup>
  );
}
