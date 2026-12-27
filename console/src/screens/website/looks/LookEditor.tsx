// Ô soạn một bộ phối: chọn món, chọn ảnh, đặt chấm, điền chữ. Sửa thẳng vào bản nháp của danh sách.
import { useState } from "react";
import { ChevronDown, Lock, X } from "lucide-react";
import type { HomeBannerCategory, Look, LookPhoto, LookProductRef, ProductListItem } from "../../../api";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { INPUT, Section, Thumb } from "../../../shared/khung";
import { ProductPicker } from "../ProductPicker";
import { WindowFields } from "../WindowFields";
import { DotImage } from "./DotImage";
import {
  HEADLINE_MAX,
  MAX_CATEGORIES,
  MAX_HOME,
  MAX_ITEMS,
  NAME_MAX,
  SIZE_MAX,
  STORY_MAX,
  TITLE_MAX,
  isBlank,
  lookErrors,
  photoUrl,
} from "./lookRules";

export type LookProduct = Pick<LookProductRef, "id" | "code" | "name" | "colors"> & { cover?: string | undefined };

const AUTO = "auto";

export function LookEditor({
  look: l,
  product,
  photos,
  photosReady,
  categories,
  autoTitle,
  homeFull,
  canPick,
  onChange,
  onHome,
  onProduct,
}: {
  look: Look;
  product: (id: string) => LookProduct | undefined;
  /** Ảnh của các món đang chọn. */
  photos: readonly LookPhoto[];
  /** false: đang đọc ảnh của món vừa chọn. */
  photosReady: boolean;
  categories: readonly HomeBannerCategory[];
  autoTitle: string | undefined;
  /** Trang chủ đã đủ bộ và bộ này không nằm trong đó. */
  homeFull: boolean;
  canPick: boolean;
  onChange: (fn: (l: Look) => Look) => void;
  onHome: (v: boolean) => void;
  onProduct: (p: ProductListItem) => void;
}) {
  const [active, setActive] = useState(0);
  // Vừa mở, chưa điền gì thì chưa báo đỏ.
  const errors: ReturnType<typeof lookErrors> = isBlank(l) ? {} : lookErrors(l);
  const nameOf = (id: string) => product(id)?.name ?? "Sản phẩm đã xóa";
  const current = Math.min(active, Math.max(0, l.items.length - 1));
  const src = photoUrl(
    photos.find((p) => p.fileId === l.photoFileId),
    800,
  );
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-4">
        <Section
          title="Sản phẩm"
          aside={
            <span className="text-xs text-foreground-mid tabular-nums">
              {l.items.length}/{MAX_ITEMS}
            </span>
          }
          className="flex flex-col gap-3"
        >
          {l.items.map((item, i) => {
            const p = product(item.productId);
            const colors = p?.colors ?? [];
            return (
              <div
                key={item.productId}
                className={cn(
                  "flex flex-col gap-2 rounded-lg border p-2",
                  i === current && l.items.length > 1 && "border-primary",
                )}
              >
                <div className="flex items-center gap-2">
                  <Button
                    variant={i === current ? "default" : "outline"}
                    size="icon"
                    className="size-8 shrink-0 rounded-full max-md:size-11"
                    aria-label={`Đặt chấm cho món ${String(i + 1)}`}
                    aria-pressed={i === current}
                    onClick={() => {
                      setActive(i);
                    }}
                  >
                    {i + 1}
                  </Button>
                  <Thumb src={p?.cover} />
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2">{nameOf(item.productId)}</span>
                    {p !== undefined && <span className="block text-xs text-muted-foreground">{p.code}</span>}
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="shrink-0 max-md:size-11"
                    aria-label={`Bỏ ${nameOf(item.productId)}`}
                    onClick={() => {
                      onChange((x) => {
                        const items = x.items.filter((y) => y.productId !== item.productId);
                        // Ảnh của món vừa bỏ thì phải chọn lại ảnh.
                        const lost = photos.some((f) => f.fileId === x.photoFileId && f.productId === item.productId);
                        return { ...x, items, photoFileId: lost ? "" : x.photoFileId };
                      });
                    }}
                  >
                    <X />
                  </Button>
                </div>
                <Select
                  value={item.color ?? AUTO}
                  onValueChange={(v) => {
                    onChange((x) => ({
                      ...x,
                      items: x.items.map(({ color: old, ...y }) =>
                        y.productId !== item.productId
                          ? { ...y, ...(old === undefined ? {} : { color: old }) }
                          : { ...y, ...(v === AUTO ? {} : { color: v }) },
                      ),
                    }));
                  }}
                >
                  <SelectTrigger
                    aria-label={`Màu của món ${String(i + 1)}`}
                    className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={AUTO} className="max-md:min-h-11">
                      Màu đầu tiên còn hàng
                    </SelectItem>
                    {[
                      ...colors.map((c) => c.name),
                      ...(item.color === undefined || colors.some((c) => c.name === item.color) ? [] : [item.color]),
                    ].map((c) => (
                      <SelectItem key={c} value={c} className="max-md:min-h-11">
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            );
          })}
          {l.items.length < MAX_ITEMS &&
            (canPick ? (
              <ProductPicker
                label="Tìm sản phẩm"
                picked={l.items.map((i) => i.productId)}
                onPick={(p) => {
                  onProduct(p);
                  setActive(l.items.length);
                  onChange((x) => ({
                    ...x,
                    items: [...x.items, { productId: p.id, x: 50, y: 25 + x.items.length * 25 }].slice(0, MAX_ITEMS),
                  }));
                }}
              />
            ) : (
              <p className="text-small text-muted-foreground">Bạn chưa có quyền xem sản phẩm để chọn.</p>
            ))}
          {errors.items !== undefined && <FieldError>{errors.items}</FieldError>}
        </Section>
        <Section title="Ảnh" className="flex flex-col gap-3">
          {src !== undefined && (
            <>
              <DotImage
                src={src}
                items={l.items}
                active={current}
                disabled={false}
                nameOf={nameOf}
                onActive={setActive}
                onDot={(i, at) => {
                  onChange((x) => ({ ...x, items: x.items.map((y, k) => (k === i ? { ...y, ...at } : y)) }));
                }}
              />
              <p className="text-small text-foreground-mid">
                Bấm lên ảnh để đặt chấm {current + 1}
                {l.items[current] !== undefined && ` (${nameOf(l.items[current].productId)})`}.
              </p>
            </>
          )}
          {l.items.length === 0 ? (
            <p className="text-small text-muted-foreground">Chọn sản phẩm trước, rồi chọn một ảnh của sản phẩm đó.</p>
          ) : photos.length === 0 ? (
            <p className="text-small text-muted-foreground">
              {photosReady ? "Các sản phẩm này chưa có ảnh" : "Đang tải ảnh"}
            </p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-2" aria-label="Chọn ảnh">
              {photos.map((p, i) => (
                <li key={p.fileId}>
                  <Button
                    variant="outline"
                    aria-label={`Ảnh ${String(i + 1)}, ${nameOf(p.productId)}`}
                    aria-pressed={p.fileId === l.photoFileId}
                    disabled={!p.ready}
                    className={cn(
                      "aspect-3/4 h-auto w-full overflow-hidden p-0",
                      p.fileId === l.photoFileId && "border-primary ring-2 ring-primary",
                    )}
                    onClick={() => {
                      onChange((x) => ({ ...x, photoFileId: p.fileId }));
                    }}
                  >
                    {p.ready ? (
                      <img src={photoUrl(p, 160)} alt="" loading="lazy" className="size-full object-cover object-top" />
                    ) : (
                      <span className="text-xs whitespace-normal">Đang xử lý</span>
                    )}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {errors.photo !== undefined && l.items.length > 0 && <FieldError>{errors.photo}</FieldError>}
          {l.photoFileId !== "" && src === undefined && photosReady && (
            <FieldError>Ảnh đã chọn không còn dùng được. Chọn ảnh khác.</FieldError>
          )}
          <Button variant="outline" className="h-9 self-start max-md:h-11" disabled>
            <Lock aria-label="Đang khóa, sẽ làm sau" /> Tải ảnh khác
          </Button>
        </Section>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <Section title="Trang chủ" className="flex items-center gap-3">
          <Switch
            id="look-home"
            checked={l.onHome}
            disabled={homeFull}
            onCheckedChange={onHome}
            aria-label="Hiện ở trang chủ"
          />
          <span className="min-w-0">
            Hiện ở trang chủ
            {homeFull && (
              <span className="block text-small text-foreground-mid">
                Trang chủ đã đủ {MAX_HOME} bộ. Bỏ bớt một bộ rồi bật lại.
              </span>
            )}
          </span>
        </Section>
        <Section title="Chữ" className="flex flex-col gap-4">
          <Words
            id="look-name"
            label="Tên"
            max={NAME_MAX}
            placeholder="Ví dụ: Đi làm thứ hai"
            value={l.name}
            error={errors.name}
            onChange={(name) => {
              onChange((x) => ({ ...x, name }));
            }}
          />
          <Words
            id="look-title"
            label="Tiêu đề"
            max={TITLE_MAX}
            placeholder={autoTitle === undefined || autoTitle === "" ? "Tự lấy tên các món" : `Tự điền: ${autoTitle}`}
            value={l.title}
            onChange={(title) => {
              onChange((x) => ({ ...x, title }));
            }}
          />
          <Words
            id="look-headline"
            label="Dòng dẫn"
            max={HEADLINE_MAX}
            placeholder="Để trống thì không hiện"
            value={l.headline}
            onChange={(headline) => {
              onChange((x) => ({ ...x, headline }));
            }}
          />
          <Words
            id="look-story"
            label="Câu chuyện"
            long
            max={STORY_MAX}
            placeholder="Để trống thì không hiện"
            value={l.story}
            onChange={(story) => {
              onChange((x) => ({ ...x, story }));
            }}
          />
        </Section>
        <Section title="Người mẫu" className="grid grid-cols-2 gap-4">
          <Field className="gap-1.5" data-invalid={errors.height !== undefined}>
            <FieldLabel htmlFor="look-height">Chiều cao (cm)</FieldLabel>
            <Input
              id="look-height"
              inputMode="numeric"
              autoComplete="off"
              className={INPUT}
              placeholder="165"
              maxLength={3}
              aria-invalid={errors.height !== undefined}
              value={l.modelHeightCm === undefined ? "" : String(l.modelHeightCm)}
              onChange={(e) => {
                const n = e.target.value.replace(/\D/gu, "");
                onChange((x) => {
                  const next = { ...x };
                  if (n === "") delete next.modelHeightCm;
                  else next.modelHeightCm = Number(n);
                  return next;
                });
              }}
            />
            {errors.height !== undefined && <FieldError>{errors.height}</FieldError>}
          </Field>
          <Words
            id="look-size"
            label="Size mặc"
            max={SIZE_MAX}
            placeholder="S"
            value={l.modelSize}
            onChange={(modelSize) => {
              onChange((x) => ({ ...x, modelSize }));
            }}
          />
        </Section>
        <Section title="Khung giờ và danh mục" className="flex flex-col gap-4">
          <WindowFields
            value={l}
            error={errors.window}
            onChange={(w) => {
              onChange((x) => {
                const next = { ...x };
                delete next.startsAt;
                delete next.endsAt;
                return { ...next, ...w };
              });
            }}
          />
          <Categories
            all={categories}
            value={l.categoryIds ?? []}
            onChange={(categoryIds) => {
              onChange((x) => ({ ...x, categoryIds }));
            }}
          />
        </Section>
      </div>
    </div>
  );
}

function Categories({
  all,
  value,
  onChange,
}: {
  all: readonly HomeBannerCategory[];
  value: readonly string[];
  onChange: (v: string[]) => void;
}) {
  const names = value.flatMap((id) => all.find((c) => c.id === id)?.name ?? []);
  return (
    <Field className="gap-1.5">
      <FieldLabel className="w-full justify-between">
        Danh mục liên quan
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {value.length}/{MAX_CATEGORIES}
        </span>
      </FieldLabel>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            aria-label="Danh mục liên quan"
            className="h-auto min-h-9 w-full justify-between border-input py-1.5 text-left font-normal whitespace-normal max-md:min-h-11"
          >
            <span className={cn("min-w-0", names.length === 0 && "text-muted-foreground")}>
              {names.length === 0 ? "Theo danh mục của các món" : names.join(", ")}
            </span>
            <ChevronDown className="text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-72 w-(--radix-dropdown-menu-trigger-width) overflow-y-auto">
          {all.map((c) => {
            const on = value.includes(c.id);
            return (
              <DropdownMenuCheckboxItem
                key={c.id}
                checked={on}
                disabled={!on && value.length >= MAX_CATEGORIES}
                className="max-md:min-h-11"
                onSelect={(e) => {
                  e.preventDefault();
                }}
                onCheckedChange={(v) => {
                  onChange(v ? [...value, c.id] : value.filter((x) => x !== c.id));
                }}
              >
                {c.name}
              </DropdownMenuCheckboxItem>
            );
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </Field>
  );
}

function Words({
  id,
  label,
  max,
  placeholder,
  value = "",
  error,
  long = false,
  onChange,
}: {
  id: string;
  label: string;
  max: number;
  placeholder: string;
  value: string | undefined;
  error?: string | undefined;
  long?: boolean;
  onChange: (v: string) => void;
}) {
  const common = {
    id,
    maxLength: max,
    placeholder,
    value,
    "aria-invalid": error !== undefined,
    onChange: (e: { target: { value: string } }) => {
      onChange(e.target.value);
    },
  };
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id} className="w-full justify-between">
        {label}
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {value.length}/{max}
        </span>
      </FieldLabel>
      {long ? <Textarea {...common} /> : <Input autoComplete="off" className={INPUT} {...common} />}
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}
