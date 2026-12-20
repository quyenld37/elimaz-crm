// Ô chọn nhà cung cấp có thêm nhanh của phiếu nhập (M1 Task 327; Task 729 làm lại bằng SearchPick của khung). Gõ để tìm
// trong nhà cung cấp đang dùng (listSuppliers, không gồm đã lưu trữ); tên gõ chưa có thì dòng cuối là
// "+ Thêm nhà cung cấp "…"": một createSupplier rồi ô chọn nhận nhà cung cấp mới.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import { createSupplier, listSuppliers, type Supplier } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { OneLine, SearchPick, useDebounced } from "../../shared/khung";
import { NAME_MAX, SUPPLIERS_KEY, TEXT_NAME_TAKEN, canQuickAdd } from "./supplierRules";

/** Số dòng tối đa trong danh sách gợi ý; gõ thêm để thu hẹp. */
export const PICKER_LIMIT = 8;

type Opt = { kind: "s"; s: Supplier } | { kind: "add"; name: string };
const optKey = (o: Opt) => (o.kind === "s" ? o.s.id : "+add");

export function SupplierPicker(p: {
  value: Supplier | null;
  onChange: (s: Supplier | null) => void;
  /** Có inventory.suppliers.manage: hiện dòng thêm nhanh (máy chủ vẫn kiểm quyền). */
  canCreate: boolean;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const term = useDebounced(text.trim().slice(0, NAME_MAX));
  const create = useWriteAction((key, body: { name: string }) =>
    unwrap(createSupplier({ body, headers: { "Idempotency-Key": key } })),
  );
  const found = useQuery({
    queryKey: [...SUPPLIERS_KEY, "list", { q: term, includeArchived: false }],
    enabled: p.value === null,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listSuppliers({ query: term === "" ? {} : { q: term } })),
  });
  // Kết quả của lần gõ trước (đang chờ gõ xong, đang tải lần mới) không đủ để biết tên gõ đã có chưa.
  const fresh = term === text.trim() && found.isSuccess && !found.isPlaceholderData;
  const items: Opt[] = [
    ...(found.data ?? []).slice(0, PICKER_LIMIT).map((s): Opt => ({ kind: "s", s })),
    ...(p.canCreate && fresh && canQuickAdd(text, found.data)
      ? [{ kind: "add", name: text.trim() } satisfies Opt]
      : []),
  ];
  const err =
    create.error === null
      ? null
      : create.error instanceof ApiError && create.error.code === "supplier_name_taken"
        ? TEXT_NAME_TAKEN
        : create.message;
  const pick = async (o: Opt) => {
    if (o.kind === "s") {
      setText("");
      p.onChange(o.s);
      return;
    }
    const r = await create.run({ name: o.name });
    if (!r.ok) return;
    await qc.invalidateQueries({ queryKey: SUPPLIERS_KEY });
    setText("");
    p.onChange(r.data);
  };
  if (p.value !== null)
    return (
      <div className="flex min-w-0 flex-col gap-1.5">
        <Label>Nhà cung cấp</Label>
        <div className="flex h-9 min-w-0 items-center gap-1 rounded-md border px-3 text-sm">
          <OneLine text={p.value.name} className="flex-1" />
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Bỏ nhà cung cấp"
            onClick={() => {
              p.onChange(null);
            }}
          >
            <X />
          </Button>
        </div>
      </div>
    );
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor="ncc">Nhà cung cấp</Label>
      <SearchPick<Opt>
        id="ncc"
        label="Nhà cung cấp"
        placeholder="Gõ tên để tìm hoặc thêm"
        text={text}
        onText={(s) => {
          setText(s);
          create.reset();
        }}
        items={items}
        itemKey={optKey}
        disabled={(o) => o.kind === "add" && create.pending}
        render={(o) =>
          o.kind === "s" ? (
            <span className="min-w-0 wrap-anywhere">{o.s.name}</span>
          ) : (
            <span className="min-w-0 font-medium wrap-anywhere text-primary">{`+ Thêm nhà cung cấp "${o.name}"`}</span>
          )
        }
        onPick={(o) => void pick(o)}
        status={
          found.isError
            ? "Không tải được nhà cung cấp"
            : fresh && text.trim() !== ""
              ? "Không có nhà cung cấp nào khớp"
              : null
        }
      />
      {err !== null && (
        <p role="alert" className="text-xs text-destructive">
          {err}
        </p>
      )}
    </div>
  );
}
