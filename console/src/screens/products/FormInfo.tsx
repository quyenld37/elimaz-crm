// Khối "Thông tin" (trái) của form sản phẩm, ô theo thứ tự của Nhanh (plan việc 2).
import { useState } from "react";
import { Plus } from "lucide-react";
import type { Brand, Category, Supplier, Tag } from "../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LockedItems, Section } from "../../shared/khung";
import { BrandForm } from "./BrandForm";
import { CategoryForm } from "./CategoryForm";
import { MAX_NAME, MAX_UNIT, MEASURE_KEYS, setCode, type Draft, type MeasureKey, type Validation } from "./editRules";
import { Gate, TextField } from "./formFields";
import type { SaleStatus } from "../../shared/productRows";
import { STATUSES, STATUS_CHIP, categoryOptions } from "./productRules";
import { ValuePicker } from "./ValuePicker";

const MEASURE_LABEL: Readonly<Record<MeasureKey, string>> = {
  length: "Chiều dài (cm)",
  width: "Chiều rộng (cm)",
  height: "Chiều cao (cm)",
};
const TYPES = [
  "Voucher",
  "Sản phẩm cân đo",
  "Sản phẩm theo IMEI",
  "Gói sản phẩm",
  "Dịch vụ",
  "Dụng cụ",
  "Sản phẩm bán theo Lô",
  "Combo",
  "Sản phẩm nhiều đơn vị tính",
];
const NONE = "none";

/** Ô chọn một thương hiệu, một nhà cung cấp: chỉ cái đang dùng, cộng cái đang gắn dù đã ẩn. */
function PickOne({
  label,
  none,
  hiddenNote,
  options,
  value,
  onValue,
  onAdd,
}: {
  label: string;
  none: string;
  hiddenNote: string;
  options: readonly { id: string; name: string; status: string }[];
  value: string;
  onValue: (id: string) => void;
  onAdd?: (() => void) | undefined;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel>{label}</FieldLabel>
      <div className="flex gap-2">
        <Select
          value={value === "" ? NONE : value}
          onValueChange={(v) => {
            onValue(v === NONE ? "" : v);
          }}
        >
          <SelectTrigger aria-label={label} className="min-w-0 flex-1 data-[size=default]:h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{none}</SelectItem>
            {options
              .filter((o) => o.status === "active" || o.id === value)
              .map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.status === "active" ? o.name : `${o.name} (${hiddenNote})`}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        {onAdd !== undefined && (
          <Button
            type="button"
            variant="outline"
            size="icon-lg"
            aria-label={`Thêm nhanh ${label.toLowerCase()}`}
            onClick={onAdd}
          >
            <Plus />
          </Button>
        )}
      </div>
    </Field>
  );
}

export function FormInfo({
  draft,
  onDraft,
  errors,
  codeLocked,
  categories,
  tags,
  brands,
  suppliers,
  weight,
  onWeight,
  onWeightDone,
  canEdit,
  canLater,
  canStatus,
  canAddCategory,
  canAddBrand,
}: {
  /** Ô đi cùng lệnh tạo, sửa sản phẩm: tên, mã, số đo. */
  canEdit: boolean;
  /** Ô ghi bằng lệnh sau khi tạo (catalog.update): danh mục, nhãn, khối lượng. */
  canLater: boolean;
  canStatus: boolean;
  canAddCategory: boolean;
  canAddBrand: boolean;
  draft: Draft;
  onDraft: (d: Draft) => void;
  errors: Validation["fields"];
  /** Mã sản phẩm đã lưu: không đổi được. */
  codeLocked: boolean;
  categories: readonly Category[];
  tags: readonly Tag[];
  brands: readonly Brand[];
  /** Thiếu quyền xem nhà cung cấp: vắng, không hiện ô. */
  suppliers: readonly Pick<Supplier, "id" | "name" | "status">[] | undefined;
  weight: string;
  onWeight: (v: string) => void;
  onWeightDone: () => void;
}) {
  const [addingCategory, setAddingCategory] = useState(false);
  const [addingBrand, setAddingBrand] = useState(false);
  const options = categoryOptions(categories);
  // Sản phẩm đang thuộc danh mục đã cất: vẫn hiện tên, không tự đổi.
  const kept = categories.find((c) => c.id === draft.categoryId && c.status !== "active");
  const tagName = (id: string) => tags.find((t) => t.id === id)?.name ?? "";
  return (
    <Section title="Thông tin" className="grid gap-4 sm:grid-cols-2">
      <Gate on={canEdit}>
        <TextField
          label="Tên"
          required
          className="sm:col-span-2"
          placeholder="VD: Sơ mi dài tay linen nữ"
          maxLength={MAX_NAME}
          value={draft.name}
          error={errors.name}
          onValue={(name) => {
            onDraft({ ...draft, name });
          }}
        />
      </Gate>
      <Field className="gap-1.5">
        <FieldLabel>
          Loại sản phẩm<span className="text-destructive">*</span>
        </FieldLabel>
        <Select value="product">
          <SelectTrigger aria-label="Loại sản phẩm" className="w-full data-[size=default]:h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="product">Sản phẩm</SelectItem>
            {TYPES.map((t) => (
              <SelectItem key={t} value={t} disabled>
                {t} (khóa)
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Gate on={canEdit}>
        <TextField
          label="Mã sản phẩm"
          required
          placeholder="VD: EA27-045"
          maxLength={64}
          disabled={codeLocked}
          value={draft.code}
          error={errors.code}
          onValue={(code) => {
            onDraft(setCode(draft, code));
          }}
        />
      </Gate>
      <Field className="gap-1.5">
        <FieldLabel>Trạng thái</FieldLabel>
        <Select
          value={draft.status}
          disabled={!canStatus}
          onValueChange={(v) => {
            const status: SaleStatus | undefined = STATUSES.find((s) => s === v);
            if (status !== undefined) onDraft({ ...draft, status });
          }}
        >
          <SelectTrigger aria-label="Trạng thái" className="w-full data-[size=default]:h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_CHIP[s].label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field className="gap-1.5" data-block="category">
        <FieldLabel>Danh mục</FieldLabel>
        <div className="flex gap-2">
          <Select
            value={draft.categoryId === "" ? NONE : draft.categoryId}
            disabled={!canLater}
            onValueChange={(v) => {
              onDraft({ ...draft, categoryId: v === NONE ? "" : v });
            }}
          >
            <SelectTrigger aria-label="Danh mục" className="min-w-0 flex-1 data-[size=default]:h-9">
              <SelectValue placeholder="Chọn danh mục" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>Chưa chọn danh mục</SelectItem>
              {kept !== undefined && <SelectItem value={kept.id}>{kept.name} (đã ẩn)</SelectItem>}
              {options.map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canLater && canAddCategory && (
            <Button
              type="button"
              variant="outline"
              size="icon-lg"
              aria-label="Thêm nhanh danh mục"
              onClick={() => {
                setAddingCategory(true);
              }}
            >
              <Plus />
            </Button>
          )}
        </div>
        {addingCategory && (
          <CategoryForm
            onClose={() => {
              setAddingCategory(false);
            }}
            onSaved={(c) => {
              setAddingCategory(false);
              onDraft({ ...draft, categoryId: c.id });
            }}
          />
        )}
      </Field>
      <Gate on={canEdit}>
        <PickOne
          label="Thương hiệu"
          none="Chưa chọn thương hiệu"
          hiddenNote="đã ẩn"
          options={brands}
          value={draft.brandId}
          onValue={(brandId) => {
            onDraft({ ...draft, brandId });
          }}
          onAdd={
            canEdit && canAddBrand
              ? () => {
                  setAddingBrand(true);
                }
              : undefined
          }
        />
        {suppliers !== undefined && (
          <PickOne
            label="Nhà cung cấp của sản phẩm"
            none="Chưa chọn nhà cung cấp"
            hiddenNote="ngừng dùng"
            options={suppliers}
            value={draft.supplierId}
            onValue={(supplierId) => {
              onDraft({ ...draft, supplierId });
            }}
          />
        )}
        <TextField
          label="Mã vạch"
          placeholder="VD: 2000000029245"
          maxLength={32}
          value={draft.barcode}
          error={errors.barcode}
          onValue={(barcode) => {
            onDraft({ ...draft, barcode });
          }}
        />
      </Gate>
      {addingBrand && (
        <BrandForm
          onClose={() => {
            setAddingBrand(false);
          }}
          onSaved={(b) => {
            setAddingBrand(false);
            onDraft({ ...draft, brandId: b.id });
          }}
        />
      )}
      <fieldset disabled={!canLater} className="min-w-0 sm:col-span-2">
        <ValuePicker
          label="Nhãn"
          noun="nhãn"
          options={tags.map((t) => ({ id: t.id, value: t.name }))}
          selected={draft.tagIds.map(tagName).filter((n) => n !== "")}
          onPick={(c) => {
            onDraft({ ...draft, tagIds: [...draft.tagIds, c.id] });
          }}
          onRemove={(name) => {
            onDraft({ ...draft, tagIds: draft.tagIds.filter((id) => tagName(id) !== name) });
          }}
        />
      </fieldset>
      <fieldset disabled={!canEdit} className="grid min-w-0 grid-cols-3 gap-3 sm:col-span-2">
        {MEASURE_KEYS.map((k) => (
          <TextField
            key={k}
            label={MEASURE_LABEL[k]}
            inputMode="decimal"
            placeholder="VD: 30"
            value={draft.measure[k]}
            error={errors[k]}
            onValue={(v) => {
              onDraft({ ...draft, measure: { ...draft.measure, [k]: v } });
            }}
          />
        ))}
      </fieldset>
      <Gate on={canEdit}>
        <TextField
          label="Đơn vị tính"
          placeholder="VD: Chiếc"
          maxLength={MAX_UNIT}
          value={draft.unit}
          onValue={(unit) => {
            onDraft({ ...draft, unit });
          }}
        />
      </Gate>
      <fieldset disabled={!canLater} className="flex min-w-0 flex-col gap-1.5">
        <TextField
          label="Khối lượng (gram)"
          inputMode="numeric"
          placeholder="VD: 250"
          value={weight}
          onValue={onWeight}
          onBlur={onWeightDone}
        />
        <FieldDescription className="text-xs">
          Ghi cho mọi sản phẩm con; dòng nào khác thì sửa trong bảng.
        </FieldDescription>
      </fieldset>
      <div className="sm:col-span-2">
        <LockedItems items={["Sản phẩm cha", "Danh mục nội bộ", "Lấy số lượng đến số thập phân", "Thêm nhanh nhãn"]} />
      </div>
    </Section>
  );
}
