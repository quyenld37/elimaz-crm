// Khối "Tồn đầu": cửa hàng và nhà cung cấp của phiếu nhập lập khi lưu; số lượng gõ ở cột Tồn đầu của bảng sản phẩm con.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Plus, Truck } from "lucide-react";
import { toast } from "sonner";
import { createSupplier, type CreateSupplierRequest, type Supplier, type Warehouse } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popup, PopupBody, PopupError, PopupFooter, Section, cleanPhone, failToast } from "../../shared/khung";
import { TextField } from "./formFields";

const NONE = "none";

export function OpeningStock({
  warehouses,
  suppliers,
  warehouseId,
  supplierId,
  locked,
  canSupplier,
  canAddSupplier,
  error,
  onWarehouse,
  onSupplier,
}: {
  warehouses: readonly Warehouse[];
  suppliers: readonly Supplier[];
  warehouseId: string;
  supplierId: string;
  /** Phiếu đã lập: không đổi cửa hàng, nhà cung cấp được nữa. */
  locked: boolean;
  /** Chọn nhà cung cấp làm phiếu thành phiếu nhập nhà cung cấp (inventory.receipt.create). */
  canSupplier: boolean;
  canAddSupplier: boolean;
  error: string | undefined;
  onWarehouse: (id: string) => void;
  onSupplier: (id: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <Section title="Tồn đầu" className="flex flex-col gap-3">
      <div className="grid gap-4 md:grid-cols-2">
        <Field className="gap-1.5" data-invalid={error !== undefined}>
          <FieldLabel>Cửa hàng</FieldLabel>
          <Select value={warehouseId} disabled={locked} onValueChange={onWarehouse}>
            <SelectTrigger
              aria-label="Cửa hàng"
              aria-invalid={error !== undefined}
              className="w-full data-[size=default]:h-9"
            >
              <SelectValue placeholder="Chọn cửa hàng" />
            </SelectTrigger>
            <SelectContent>
              {warehouses
                .filter((w) => w.status === "active")
                .map((w) => (
                  <SelectItem key={w.id} value={w.id}>
                    {w.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
          {error !== undefined && <FieldError>{error}</FieldError>}
        </Field>
        <Field className="gap-1.5">
          <FieldLabel>Nhà cung cấp</FieldLabel>
          <div className="flex gap-2">
            <Select
              value={supplierId === "" ? NONE : supplierId}
              disabled={locked || !canSupplier}
              onValueChange={(v) => {
                onSupplier(v === NONE ? "" : v);
              }}
            >
              <SelectTrigger aria-label="Nhà cung cấp" className="min-w-0 flex-1 data-[size=default]:h-9">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Chưa chọn nhà cung cấp</SelectItem>
                {suppliers
                  .filter((s) => s.status === "active")
                  .map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            {canAddSupplier && (
              <Button
                type="button"
                variant="outline"
                size="icon-lg"
                aria-label="Thêm nhà cung cấp"
                disabled={locked}
                onClick={() => {
                  setAdding(true);
                }}
              >
                <Plus />
              </Button>
            )}
          </div>
        </Field>
      </div>
      <p className="text-xs text-foreground-mid">
        Gõ số ở cột Tồn đầu trong bảng Sản phẩm con. Lưu sản phẩm xong thì máy lập và ghi một phiếu nhập nhà cung cấp.
      </p>
      {adding && (
        <SupplierForm
          onClose={() => {
            setAdding(false);
          }}
          onDone={(s) => {
            setAdding(false);
            onSupplier(s.id);
          }}
        />
      )}
    </Section>
  );
}

function SupplierForm({ onClose, onDone }: { onClose: () => void; onDone: (s: Supplier) => void }) {
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const create = useWriteAction((key, body: CreateSupplierRequest) =>
    unwrap(createSupplier({ body, headers: { "Idempotency-Key": key } })),
  );
  const save = async () => {
    const tel = cleanPhone(phone);
    const r = await create.run({ name: name.trim(), ...(tel === "" ? {} : { phone: tel }) });
    if (!r.ok) {
      failToast("Chưa thêm được nhà cung cấp", r.error);
      return;
    }
    qc.setQueryData<Supplier[]>(queryKey(TOPICS.balance, "suppliers"), (old) => [...(old ?? []), r.data]);
    toast.success("Đã thêm nhà cung cấp");
    onDone(r.data);
  };
  return (
    <Popup
      icon={Truck}
      title="Thêm nhà cung cấp"
      text="Lưu xong là chọn ngay cho phiếu tồn đầu"
      busy={create.pending}
      onClose={onClose}
    >
      <PopupBody>
        <TextField
          label="Tên"
          required
          placeholder="VD: Xưởng may Hà Đông"
          maxLength={100}
          value={name}
          onValue={setName}
        />
        <TextField
          label="Số điện thoại"
          inputMode="tel"
          placeholder="VD: 0987 112 233"
          value={phone}
          onValue={setPhone}
        />
        {create.message !== null && <PopupError>{create.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Lưu"
        busy={create.pending}
        disabled={name.trim() === ""}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}
