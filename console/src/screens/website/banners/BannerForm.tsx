// Ô soạn một banner: sửa thẳng vào bản nháp của danh sách, lưu cùng cả danh sách.
import { useRef, useState } from "react";
import { Link } from "react-router";
import { ImagePlus, Lock, Trash2, X } from "lucide-react";
import type { HomeBanner, HomeBannerLinkKind, HomeBannerList, ProductListItem } from "../../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { INPUT, Section, TextField, Thumb, usePerms } from "../../../shared/khung";
import { ProductPicker } from "../ProductPicker";
import { WindowFields } from "../WindowFields";
import {
  ALT_MAX,
  BANNER_ACCEPT,
  CTA_MAX,
  FRAME,
  KICKER_MAX,
  KINDS,
  KIND_LONG,
  MAX_PINS,
  THEMES,
  THEME_TEXT,
  TITLE_MAX,
  autoText,
  bannerErrors,
  campaignWindow,
  changeKind,
  clear,
  ratioWarning,
  type Slot,
} from "./bannerRules";
import type { BannerImages } from "./useBannerImages";

export interface KnownProduct {
  id: string;
  code: string;
  name: string;
  cover?: string | undefined;
}

const LINK_TEXT: Readonly<Record<HomeBannerLinkKind, string>> = {
  offers: "Trang ưu đãi",
  campaign: "Chiến dịch",
  category: "Danh mục",
  product: "Sản phẩm",
};
const LINKS: readonly HomeBannerLinkKind[] = ["offers", "campaign", "category", "product"];

export function BannerForm({
  banner: b,
  data,
  images,
  product,
  canPick,
  canUpload,
  onChange,
  onProduct,
}: {
  banner: HomeBanner;
  data: HomeBannerList;
  images: BannerImages;
  product: (id: string) => KnownProduct | undefined;
  /** Tìm sản phẩm (catalog.read). */
  canPick: boolean;
  /** Tải ảnh (files.upload). */
  canUpload: boolean;
  /** Nhận bản mới nhất của banner: việc tải ảnh xong sau có thể chạy khi ô khác đã đổi. */
  onChange: (fn: (b: HomeBanner) => HomeBanner) => void;
  onProduct: (p: ProductListItem) => void;
}) {
  const errors = bannerErrors(b);
  const set = (patch: Partial<HomeBanner>) => {
    onChange((x) => ({ ...x, ...patch }));
  };
  const campaign = data.campaigns.find((c) => c.id === b.campaignId);
  const auto = autoText(b, campaign?.name ?? data.categories.find((c) => c.id === b.categoryId)?.name);
  const pins = b.productIds ?? [];
  return (
    <div className="flex flex-col gap-4">
      <Section title="Loại banner" className="flex flex-col gap-4">
        <Choose
          label="Loại"
          value={b.kind}
          options={KINDS.map((k) => ({ id: k, name: KIND_LONG[k] }))}
          onChange={(v) => {
            const kind = KINDS.find((k) => k === v);
            if (kind !== undefined) onChange((x) => changeKind(x, kind));
          }}
        />
        {b.kind === "campaign" && (
          <>
            <CampaignChoice
              data={data}
              value={b.campaignId}
              error={errors.campaign}
              onChange={(campaignId) => {
                set({ campaignId });
              }}
            />
            <Button variant="outline" className="h-9 self-start max-md:h-11" disabled>
              <Lock aria-label="Đang khóa, sẽ làm sau" /> Tạo chiến dịch
            </Button>
          </>
        )}
        {b.kind === "category" && (
          <CategoryChoice
            data={data}
            value={b.categoryId}
            error={errors.category}
            onChange={(categoryId) => {
              set({ categoryId });
            }}
          />
        )}
      </Section>

      {b.kind === "image" ? (
        <Section title="Ảnh thiết kế" className="flex flex-col gap-4">
          <ImageField slot="desktop" banner={b} images={images} canUpload={canUpload} onChange={onChange} />
          <ImageField slot="mobile" banner={b} images={images} canUpload={canUpload} onChange={onChange} />
          <TextField
            id="banner-alt"
            label="Mô tả ảnh"
            placeholder="Khách dùng trình đọc màn hình sẽ nghe câu này"
            maxLength={ALT_MAX}
            value={b.alt ?? ""}
            error={errors.alt}
            onChange={(e) => {
              set({ alt: e.target.value });
            }}
          />
          <Choose
            label="Bấm vào sẽ tới"
            value={b.linkKind ?? "offers"}
            options={LINKS.map((k) => ({ id: k, name: LINK_TEXT[k] }))}
            onChange={(v) => {
              const linkKind = LINKS.find((k) => k === v);
              if (linkKind === undefined) return;
              onChange((x) => ({ ...clear(x, "link"), linkKind }));
            }}
          />
          {b.linkKind === "campaign" && (
            <CampaignChoice
              data={data}
              value={b.linkId}
              error={errors.link}
              onChange={(linkId) => {
                set({ linkId });
              }}
            />
          )}
          {b.linkKind === "category" && (
            <CategoryChoice
              data={data}
              value={b.linkId}
              error={errors.link}
              onChange={(linkId) => {
                set({ linkId });
              }}
            />
          )}
          {b.linkKind === "product" && (
            <Field className="gap-1.5">
              <FieldLabel>Sản phẩm</FieldLabel>
              {b.linkId === undefined ? (
                <>
                  <Finder
                    can={canPick}
                    picked={[]}
                    onPick={(p) => {
                      onProduct(p);
                      set({ linkId: p.id });
                    }}
                  />
                  {errors.link !== undefined && <FieldError>{errors.link}</FieldError>}
                </>
              ) : (
                <ProductLine
                  product={product(b.linkId)}
                  onRemove={() => {
                    onChange((x) => clear(x, "link"));
                  }}
                />
              )}
            </Field>
          )}
        </Section>
      ) : (
        <>
          <Section title="Chữ và màu" className="grid gap-4 sm:grid-cols-2">
            <Words
              id="banner-kicker"
              label="Chữ nhỏ"
              max={KICKER_MAX}
              auto={auto.kicker}
              value={b.kicker}
              onChange={(kicker) => {
                set({ kicker });
              }}
            />
            <Words
              id="banner-cta"
              label="Chữ trên nút"
              max={CTA_MAX}
              auto={auto.cta}
              value={b.cta}
              onChange={(cta) => {
                set({ cta });
              }}
            />
            <div className="sm:col-span-2">
              <Words
                id="banner-title"
                label="Tiêu đề"
                max={TITLE_MAX}
                auto={auto.title}
                value={b.title}
                onChange={(title) => {
                  set({ title });
                }}
              />
            </div>
            <Field className="gap-1.5 sm:col-span-2">
              <FieldLabel>Màu nền</FieldLabel>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label="Màu nền"
                className="w-full"
                value={b.theme ?? "auto"}
                onValueChange={(v) => {
                  const theme = THEMES.find((t) => t === v);
                  if (theme !== undefined) set({ theme });
                }}
              >
                {THEMES.map((t) => (
                  <ToggleGroupItem key={t} value={t} className="h-9 flex-1 max-md:h-11">
                    {THEME_TEXT[t]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </Field>
          </Section>
          <Section
            title="Sản phẩm ghim"
            aside={
              <span className="text-xs text-foreground-mid tabular-nums">
                {pins.length}/{MAX_PINS}
              </span>
            }
            className="flex flex-col gap-3"
          >
            {pins.map((id) => (
              <ProductLine
                key={id}
                product={product(id)}
                onRemove={() => {
                  onChange((x) => ({ ...x, productIds: (x.productIds ?? []).filter((p) => p !== id) }));
                }}
              />
            ))}
            {pins.length < MAX_PINS && (
              <Finder
                can={canPick}
                picked={pins}
                onPick={(p) => {
                  onProduct(p);
                  onChange((x) => ({ ...x, productIds: [...(x.productIds ?? []), p.id].slice(0, MAX_PINS) }));
                }}
              />
            )}
            <p className="text-xs text-muted-foreground">Không ghim thì website tự chọn.</p>
          </Section>
        </>
      )}

      <Section title="Khung giờ" className="flex flex-col gap-3">
        <WindowFields
          value={b}
          error={errors.window}
          onChange={(w) => {
            onChange((x) => ({ ...clear(x, "window"), ...w }));
          }}
        />
        {campaign !== undefined && (
          <Button
            variant="outline"
            className="h-9 self-start max-md:h-11"
            onClick={() => {
              set(campaignWindow(campaign));
            }}
          >
            Theo thời gian chiến dịch
          </Button>
        )}
      </Section>
    </div>
  );
}

function Finder({
  can,
  picked,
  onPick,
}: {
  can: boolean;
  picked: readonly string[];
  onPick: (p: ProductListItem) => void;
}) {
  if (!can) return <p className="text-small text-muted-foreground">Bạn chưa có quyền xem sản phẩm để chọn.</p>;
  return <ProductPicker label="Tìm sản phẩm" picked={picked} onPick={onPick} />;
}

function ProductLine({ product, onRemove }: { product: KnownProduct | undefined; onRemove: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border p-2">
      <Thumb src={product?.cover} />
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2">{product?.name ?? "Sản phẩm không còn bán"}</span>
        {product !== undefined && <span className="block text-xs text-muted-foreground">{product.code}</span>}
      </span>
      <Button
        variant="ghost"
        size="icon-lg"
        className="max-md:size-11"
        aria-label={`Bỏ ${product?.name ?? "sản phẩm này"}`}
        onClick={onRemove}
      >
        <X />
      </Button>
    </div>
  );
}

function Words({
  id,
  label,
  max,
  auto,
  value = "",
  onChange,
}: {
  id: string;
  label: string;
  max: number;
  auto: string;
  value: string | undefined;
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor={id} className="w-full justify-between">
        {label}
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {value.length}/{max}
        </span>
      </FieldLabel>
      <Input
        id={id}
        autoComplete="off"
        className={INPUT}
        maxLength={max}
        placeholder={`Tự điền: ${auto}`}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </Field>
  );
}

function Choose({
  label,
  value,
  options,
  placeholder = "Chọn",
  error,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string | undefined;
  options: readonly { id: string; name: string }[];
  placeholder?: string;
  error?: string | undefined;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel>{label}</FieldLabel>
      <Select value={value ?? ""} disabled={disabled} onValueChange={onChange}>
        <SelectTrigger
          aria-label={label}
          aria-invalid={error !== undefined}
          className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11 [&>span]:truncate"
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.id} value={o.id} className="max-md:min-h-11">
              {o.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {error !== undefined && <FieldError>{error}</FieldError>}
    </Field>
  );
}

interface ChoiceProps {
  data: HomeBannerList;
  value: string | undefined;
  error: string | undefined;
  onChange: (v: string) => void;
}

function CampaignChoice({ data, value, error, onChange }: ChoiceProps) {
  const { can } = usePerms();
  if (data.campaigns.length === 0) {
    return (
      <p className="rounded-lg bg-muted px-3 py-2 text-sm text-foreground-mid">
        Chưa có chiến dịch.{" "}
        {can("promotion.manage") && (
          <Link to="/khuyen-mai/chien-dich?sua=moi" className="font-medium text-primary-strong hover:underline">
            Tạo chiến dịch giảm giá
          </Link>
        )}
      </p>
    );
  }
  return (
    <Choose
      label="Chiến dịch"
      placeholder="Chọn chiến dịch"
      value={value}
      error={error}
      options={data.campaigns.map((c) => ({
        id: c.id,
        name: `${c.name} (−${String(c.percent)}%${c.running ? "" : ", chưa áp dụng"})`,
      }))}
      onChange={onChange}
    />
  );
}

function CategoryChoice({ data, value, error, onChange }: ChoiceProps) {
  const names = new Map(data.categories.map((c) => [c.id, c.name]));
  return (
    <Choose
      label="Danh mục"
      placeholder={data.categories.length === 0 ? "Chưa có danh mục" : "Chọn danh mục"}
      disabled={data.categories.length === 0}
      value={value}
      error={error}
      options={data.categories.map((c) => {
        const parent = c.parentId === undefined ? undefined : names.get(c.parentId);
        return { id: c.id, name: parent === undefined ? c.name : `${parent} › ${c.name}` };
      })}
      onChange={onChange}
    />
  );
}

const SLOT: Readonly<Record<Slot, { label: string; field: "imageDesktop" | "imageMobile" }>> = {
  desktop: { label: "Ảnh máy tính", field: "imageDesktop" },
  mobile: { label: "Ảnh điện thoại", field: "imageMobile" },
};

function ImageField({
  slot,
  banner,
  images,
  canUpload,
  onChange,
}: {
  slot: Slot;
  banner: HomeBanner;
  images: BannerImages;
  canUpload: boolean;
  onChange: (fn: (b: HomeBanner) => HomeBanner) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const { label, field } = SLOT[slot];
  const f = FRAME[slot];
  const shown = images.image(banner, slot);
  const warn =
    shown?.width === undefined || shown.height === undefined ? null : ratioWarning(shown.width, shown.height, slot);
  const error =
    refused ??
    (shown?.phase === "rejected" ? shown.message : shown?.phase === "missing" ? "Ảnh không còn trên máy chủ" : null) ??
    (slot === "desktop" ? bannerErrors(banner).image : undefined);
  const busy = shown?.phase === "uploading" || shown?.phase === "processing";
  const pick = async (file: File) => {
    const r = await images.add(file);
    if ("error" in r) setRefused(r.error);
    else {
      setRefused(null);
      onChange((b) => ({ ...b, [field]: r.id }));
    }
  };
  return (
    <Field className="gap-1.5" data-invalid={error !== undefined}>
      <FieldLabel>
        {label}
        {slot === "mobile" && <span className="font-normal text-muted-foreground">(không bắt buộc)</span>}
      </FieldLabel>
      {shown?.url !== undefined && (
        <img src={shown.url} alt="" className="max-h-32 w-full rounded-lg border bg-muted object-contain" />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {canUpload && (
          <Button
            variant="outline"
            className="h-9 max-md:h-11"
            disabled={shown?.phase === "uploading"}
            onClick={() => input.current?.click()}
          >
            <ImagePlus /> {shown === null ? "Tải ảnh lên" : "Đổi ảnh"}
          </Button>
        )}
        {shown !== null && (
          <Button
            variant="ghost"
            className="h-9 max-md:h-11"
            onClick={() => {
              setRefused(null);
              onChange((x) => clear(x, slot));
            }}
          >
            <Trash2 /> Bỏ ảnh
          </Button>
        )}
        {busy && (
          <span role="status" className="flex items-center gap-1.5 text-small text-foreground-mid">
            <Spinner /> {shown.phase === "uploading" ? "Đang tải lên" : "Đang xử lý ảnh"}
          </span>
        )}
      </div>
      {canUpload && (
        <Input
          ref={input}
          type="file"
          accept={BANNER_ACCEPT}
          className="hidden"
          aria-label={`Chọn ${label.toLowerCase()}`}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file !== undefined) void pick(file);
          }}
        />
      )}
      {error !== undefined && <FieldError>{error}</FieldError>}
      {warn !== null && <p className="text-small text-st-amber-fg">Ảnh {warn}.</p>}
      <FieldDescription className="text-xs">
        Nên dùng {f.w} × {f.h} px, chữ nằm trong {f.safe} px ở giữa. Tối thiểu rộng 600 px, tối đa 8 MB.
        {slot === "mobile" && " Để trống thì dùng ảnh máy tính."}
      </FieldDescription>
    </Field>
  );
}
