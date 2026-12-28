// Tab Website của sản phẩm (plan việc 13): tình trạng trên website theo đúng ô Trạng thái, mô tả ngắn, bài viết. Dùng
// cho form thêm, sửa (WebsiteTab) và popup chi tiết (DetailWebsite, chỉ xem).
import { useId, useState, type ReactNode } from "react";
import { ExternalLink, Eye, EyeOff } from "lucide-react";
import type { Product } from "../../api";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { formatCount, LockedBlock, Section, StatusBadge } from "../../shared/khung";
import type { SaleStatus } from "../../shared/productRows";
import { useWebsites } from "../../shared/websites";
import { srcsOf, useArticleSrcs } from "./articleImages";
import { ArticlePreview } from "./ArticlePreview";
import { editBlocks } from "./articleRules";
import { charCount, MAX_DESCRIPTION, type Draft } from "./editRules";
import { STATUS_CHIP } from "./productRules";
import { ON_WEB, productUrl } from "./shelfRules";

const LOCKED = [
  "Meta title",
  "Meta description",
  "Meta keywords",
  "Tags",
  "UpSale",
  "Video",
  "Tên khác",
  "Giá cũ",
  "Thứ tự",
  "Hiển thị trang chủ",
  "SP mới",
  "SP hot",
  "Đặc điểm nổi bật",
  "Khuyến mại",
];

/** Khung chung: bài viết bên trái, tình trạng và mục khóa bên phải; điện thoại thì tình trạng đứng đầu. */
function Layout({ status, children }: { status: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-4">
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="lg:order-last">{status}</div>
        <div className="flex min-w-0 flex-col gap-4">{children}</div>
      </div>
      <LockedBlock title="Mục khác trên website" items={LOCKED} />
    </div>
  );
}

/** `saved`: bản đang có ở máy chủ, để mở đúng trang trên website; chưa tạo thì vắng. */
function WebStatus({
  status,
  saved,
  children,
}: {
  status: SaleStatus;
  saved: { status: SaleStatus; name: string; code: string } | undefined;
  children?: ReactNode;
}) {
  const sites = useWebsites();
  const domain = sites.data?.find((s) => s.isDefault)?.domain;
  const chip = STATUS_CHIP[status];
  return (
    <Section title="Tình trạng trên website" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge hue={chip.hue}>{chip.label}</StatusBadge>
        <span className="text-sm font-semibold">{ON_WEB[status]}</span>
      </div>
      {status !== (saved?.status ?? "draft") && (
        <p className="text-xs text-foreground-mid">Trạng thái vừa đổi, bấm Lưu để áp dụng.</p>
      )}
      {children}
      {saved?.status === "active" && domain !== undefined && (
        <Button asChild variant="outline" className="h-10 max-md:h-11">
          <a href={productUrl(domain, saved)} target="_blank" rel="noreferrer">
            <ExternalLink /> Xem trên website
          </a>
        </Button>
      )}
    </Section>
  );
}

export function WebsiteTab({
  draft,
  saved,
  error,
  canEdit,
  canStatus,
  busy,
  onDescription,
  onStatus,
  children,
}: {
  draft: Draft;
  saved: { status: SaleStatus; name: string; code: string } | undefined;
  error: string | undefined;
  canEdit: boolean;
  canStatus: boolean;
  busy: boolean;
  onDescription: (v: string) => void;
  /** Hiện (Đang bán) hay ẩn (Mới): lưu luôn cả form. */
  onStatus: (s: "active" | "draft") => void;
  /** Trình soạn bài viết. */
  children: ReactNode;
}) {
  const id = useId();
  const n = charCount(draft.description);
  const over = n > MAX_DESCRIPTION;
  const live = draft.status === "active";
  return (
    <Layout
      status={
        <WebStatus status={draft.status} saved={saved}>
          {canStatus && (
            <>
              <Button
                type="button"
                variant="outline"
                className="h-10 max-md:h-11"
                disabled={busy}
                onClick={() => {
                  onStatus(live ? "draft" : "active");
                }}
              >
                {live ? <EyeOff /> : <Eye />} {live ? "Ẩn khỏi website" : "Hiện lên website"}
              </Button>
              <p className="text-xs text-foreground-mid">
                {live
                  ? "Sản phẩm về trạng thái Mới. Đơn cũ không đổi, nhân viên vẫn lên đơn được."
                  : "Sản phẩm sang Đang bán. Cần có ảnh, danh mục, giá và ít nhất một màu, size đang bán."}{" "}
                Bấm là lưu luôn những gì đang sửa.
              </p>
            </>
          )}
        </WebStatus>
      }
    >
      <Section
        title="Mô tả ngắn"
        aside={
          <span className={cn("text-xs text-foreground-mid tabular-nums", over && "font-semibold text-destructive")}>
            {formatCount(n)}/{formatCount(MAX_DESCRIPTION)}
          </span>
        }
      >
        <Field className="gap-1.5" data-invalid={over || error !== undefined}>
          <FieldLabel htmlFor={id} className="sr-only">
            Mô tả ngắn
          </FieldLabel>
          <Textarea
            id={id}
            className="min-h-24"
            disabled={!canEdit}
            aria-invalid={over || error !== undefined}
            placeholder="VD: Sơ mi linen dáng suông, thoáng mát, dễ phối đồ công sở."
            value={draft.description}
            onChange={(e) => {
              onDescription(e.target.value);
            }}
          />
          {(over || error !== undefined) && (
            <FieldError>{error ?? "Mô tả ngắn tối đa 1.000 ký tự, bớt chữ đi"}</FieldError>
          )}
        </Field>
      </Section>
      {children}
    </Layout>
  );
}

const EMPTY = "rounded-lg border border-dashed p-4 text-sm text-foreground-mid";

export function DetailWebsite({ product }: { product: Product }) {
  // Khóa của khối sinh mới ở mỗi lần đổi: chỉ đổi lại khi sản phẩm khác đi.
  const [blocks] = useState(() => editBlocks(product.article));
  const srcs = useArticleSrcs(blocks, srcsOf(product.images));
  return (
    <Layout status={<WebStatus status={product.status} saved={product} />}>
      <Section title="Mô tả ngắn">
        {product.description === "" ? (
          <p className={EMPTY}>Chưa có mô tả ngắn.</p>
        ) : (
          <p className="text-sm whitespace-pre-line wrap-anywhere">{product.description}</p>
        )}
      </Section>
      <Section title="Bài viết chi tiết">
        {blocks.length === 0 ? (
          <p className={EMPTY}>Chưa có bài viết. Website chỉ hiện mô tả ngắn.</p>
        ) : (
          <ArticlePreview blocks={blocks} srcs={srcs} />
        )}
      </Section>
    </Layout>
  );
}
