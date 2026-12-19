// Trình soạn bài viết dạng khối (Task 723 chuyển sang shadcn; logic của Task 326, Q34): danh sách khối, thêm/xóa/đổi
// thứ tự, khối ảnh chọn từ ảnh sẵn sàng của mẫu; "Xem trước" dựng giống trang sản phẩm trên web. Mọi chữ hiện bằng phần
// tử văn bản của React (không dangerouslySetInnerHTML): chuỗi như "<img onerror>" hiện nguyên văn, không chạy (R7). Lỗi
// (trước khi gửi, hay invalid_article của máy chủ) hiện tại đúng khối. Nằm trong ngăn Sheet của form sửa mẫu.
import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import { Fragment, useState, type ReactNode } from "react";
import type { ProductImage } from "../../api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { Thumb, formatCount } from "../../shared/khung";
import {
  BLOCK_LABEL,
  BLOCK_TYPES,
  collapsedRange,
  hasUsableImage,
  imageChoices,
  imageOf,
  itemsOf,
  MAX_BLOCKS,
  newBlock,
  type BlockType,
  type EditBlock,
} from "./articleRules";
import { moveTo } from "./imageRules";
import { coverPicture } from "./productRules";

const TEXT_RAW_HINT = "Chữ được giữ nguyên văn, kể cả ký tự < >; không có định dạng HTML.";
export const TEXT_ARTICLE_EMPTY = "Bài viết chưa có khối nào. Website chỉ hiện mô tả ngắn.";
const TEXT_NO_IMAGE = "Tải ảnh lên khối Ảnh trước, rồi thêm khối ảnh.";
const TEXT_PREVIEW_HINT = "Xem trước dựng giống trang sản phẩm trên web: chữ hiện nguyên văn, không chạy mã.";
/** Giá trị của "Chọn ảnh" trong ô chọn (Radix không nhận giá trị rỗng). */
const NO_IMAGE = "chua-chon";

export interface ArticleEditorProps {
  blocks: readonly EditBlock[];
  images: readonly ProductImage[];
  /** Khóa khối → câu lỗi. */
  errors: Readonly<Record<string, string>>;
  /** Lỗi của cả bài (số khối, cỡ). */
  articleError?: string;
  /** Không sửa được (thiếu catalog.manage hay đang lưu): chỉ Xem trước. */
  readOnly: boolean;
  onChange: (blocks: EditBlock[]) => void;
}

export function ArticleEditor({ blocks, images, errors, articleError, readOnly, onChange }: ArticleEditorProps) {
  const [expanded, setExpanded] = useState(false);
  const count = <p className="text-sm text-muted-foreground">{formatCount(blocks.length)} khối</p>;
  if (readOnly)
    return (
      <div className="flex flex-col gap-3">
        {count}
        <Preview blocks={blocks} images={images} />
      </div>
    );
  return (
    <div className="flex flex-col gap-3">
      {count}
      <Tabs defaultValue="soan">
        <TabsList aria-label="Bài viết chi tiết">
          <TabsTrigger value="soan">Soạn</TabsTrigger>
          <TabsTrigger value="xem">Xem trước</TabsTrigger>
        </TabsList>
        <TabsContent value="soan" className="flex flex-col gap-3 pt-2">
          <Compose
            blocks={blocks}
            images={images}
            errors={errors}
            expanded={expanded}
            onExpand={() => {
              setExpanded(true);
            }}
            onChange={onChange}
          />
        </TabsContent>
        <TabsContent value="xem" className="pt-2">
          <Preview blocks={blocks} images={images} />
        </TabsContent>
      </Tabs>
      {articleError !== undefined && <p className="text-sm text-destructive">{articleError}</p>}
    </div>
  );
}

function Compose({
  blocks,
  images,
  errors,
  expanded,
  onExpand,
  onChange,
}: {
  blocks: readonly EditBlock[];
  images: readonly ProductImage[];
  errors: Readonly<Record<string, string>>;
  expanded: boolean;
  onExpand: () => void;
  onChange: (blocks: EditBlock[]) => void;
}) {
  const canImage = hasUsableImage(images);
  const full = blocks.length >= MAX_BLOCKS;
  const add = (t: BlockType) => {
    onChange([...blocks, newBlock(t)]);
  };
  const addBar = (
    <div className="flex flex-wrap items-center gap-1">
      <span className="text-sm text-muted-foreground">Thêm khối:</span>
      {BLOCK_TYPES.map((t) => (
        <Button
          key={t}
          variant="ghost"
          size="sm"
          disabled={full || (t === "image" && !canImage)}
          onClick={() => {
            add(t);
          }}
        >
          <Plus />
          {BLOCK_LABEL[t]}
        </Button>
      ))}
    </div>
  );
  const noImageHint = !canImage && <p className="text-xs text-muted-foreground">{TEXT_NO_IMAGE}</p>;
  if (blocks.length === 0)
    return (
      <>
        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">{TEXT_ARTICLE_EMPTY}</p>
        {addBar}
        {noImageHint}
      </>
    );

  const errIdx = blocks.flatMap((b, i) => (errors[b.key] === undefined ? [] : [i]));
  const gap = collapsedRange(blocks.length, errIdx, expanded);
  const set = (i: number, b: EditBlock) => {
    onChange(blocks.map((x, j) => (j === i ? b : x)));
  };
  const move = (from: number, to: number) => {
    // Dời khối vào đoạn đang thu gọn thì mở hết, để khối vừa dời không biến mất.
    onExpand();
    onChange(moveTo(blocks, from, to));
  };
  return (
    <>
      <div className="flex flex-col gap-2">
        {blocks.map((b, i) => {
          if (gap !== null && i >= gap.from && i < gap.to) {
            if (i !== gap.from) return null;
            return (
              <Button key="gap" variant="link" className="self-start" onClick={onExpand}>
                Khối {gap.from + 1}–{gap.to} ({formatCount(gap.to - gap.from)} khối) đang thu gọn — bấm để mở
              </Button>
            );
          }
          return (
            <BlockCard
              key={b.key}
              block={b}
              n={i + 1}
              last={i === blocks.length - 1}
              images={images}
              error={errors[b.key]}
              onChange={(nb) => {
                set(i, nb);
              }}
              onMove={(d) => {
                move(i, i + d);
              }}
              onRemove={() => {
                onChange(blocks.filter((_, j) => j !== i));
              }}
            />
          );
        })}
      </div>
      {addBar}
      {noImageHint}
    </>
  );
}

function BlockCard({
  block: b,
  n,
  last,
  images,
  error,
  onChange,
  onMove,
  onRemove,
}: {
  block: EditBlock;
  n: number;
  last: boolean;
  images: readonly ProductImage[];
  error: string | undefined;
  onChange: (b: EditBlock) => void;
  onMove: (d: -1 | 1) => void;
  onRemove: () => void;
}) {
  const invalid = error !== undefined;
  const name = `Khối ${String(n)} · ${BLOCK_LABEL[b.type]}`;
  const aria = { "aria-label": name, "aria-invalid": invalid || undefined };
  let body: ReactNode;
  let hint: string | null = null;
  switch (b.type) {
    case "heading":
      body = (
        <Input
          className="h-ctl"
          value={b.text}
          {...aria}
          onChange={(e) => {
            onChange({ ...b, text: e.target.value });
          }}
        />
      );
      break;
    case "paragraph":
      body = (
        <Textarea
          rows={4}
          value={b.text}
          {...aria}
          onChange={(e) => {
            onChange({ ...b, text: e.target.value });
          }}
        />
      );
      if (/[<>]/.test(b.text)) hint = TEXT_RAW_HINT;
      break;
    case "list":
      body = (
        <Textarea
          rows={4}
          value={b.lines}
          {...aria}
          onChange={(e) => {
            onChange({ ...b, lines: e.target.value });
          }}
        />
      );
      hint = "Mỗi dòng là một ý";
      break;
    case "image": {
      const img = imageOf(images, b.fileId);
      const pic = img === undefined ? undefined : coverPicture(coverOf(img));
      body = (
        <div className="flex items-center gap-2">
          <Thumb src={pic?.kind === "ready" ? pic.src : undefined} alt={`Ảnh của khối ${String(n)}`} />
          <Select
            value={b.fileId === "" ? NO_IMAGE : b.fileId}
            onValueChange={(v) => {
              onChange({ ...b, fileId: v === NO_IMAGE ? "" : v });
            }}
          >
            <SelectTrigger
              className="h-ctl! min-w-0 flex-1"
              aria-label={`Chọn từ ảnh của mẫu (khối ${String(n)})`}
              aria-invalid={invalid || undefined}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {imageChoices(images, b.fileId).map((c) => (
                <SelectItem key={c.value === "" ? NO_IMAGE : c.value} value={c.value === "" ? NO_IMAGE : c.value}>
                  {c.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      );
      break;
    }
  }
  return (
    <div
      data-testid="article-block"
      className={cn("flex flex-col gap-2 rounded-md border p-3", invalid && "border-destructive")}
    >
      <div className="flex items-center gap-1 text-sm font-medium">
        <span className="min-w-0 flex-1">
          {n} · {BLOCK_LABEL[b.type]}
        </span>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Đưa khối ${String(n)} lên`}
          disabled={n === 1}
          onClick={() => {
            onMove(-1);
          }}
        >
          <ArrowUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Đưa khối ${String(n)} xuống`}
          disabled={last}
          onClick={() => {
            onMove(1);
          }}
        >
          <ArrowDown />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label={`Xóa khối ${String(n)}`} onClick={onRemove}>
          <X />
        </Button>
      </div>
      {body}
      {invalid && <span className="text-xs text-destructive">{error}</span>}
      {!invalid && hint !== null && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

const coverOf = (img: ProductImage) => ({
  imageId: img.id,
  status: img.status,
  ...(img.variants ? { variants: img.variants } : {}),
});

/** <picture> của một ảnh sẵn sàng (cùng luật avif → webp → jpeg của ảnh bìa). */
function Picture({ img, sizes, alt }: { img: ProductImage; sizes: string; alt: string }) {
  const c = coverPicture(coverOf(img));
  if (c.kind !== "ready") return null;
  return (
    <picture>
      {c.sources.map((s) => (
        <source key={s.type} type={s.type} srcSet={s.srcSet} sizes={sizes} />
      ))}
      <img
        src={c.src}
        srcSet={c.srcSet}
        sizes={sizes}
        alt={alt}
        loading="lazy"
        className="w-full max-w-60 rounded-md border object-cover"
      />
    </picture>
  );
}

/** Đoạn văn: xuống dòng thành <br> (như bộ dựng HTML của máy chủ). */
function Lines({ text }: { text: string }) {
  return text.split("\n").map((l, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {l}
    </Fragment>
  ));
}

/** Xem trước như catalog.RenderArticleHTML: tiêu đề hai cấp, đoạn có <br>, danh sách, ảnh kèm chú thích. */
function Preview({ blocks, images }: { blocks: readonly EditBlock[]; images: readonly ProductImage[] }) {
  return (
    <>
      <div
        className="flex flex-col gap-3 rounded-md border p-4 text-sm leading-relaxed wrap-anywhere"
        data-testid="article-preview"
      >
        {blocks.length === 0 && <p className="text-muted-foreground">{TEXT_ARTICLE_EMPTY}</p>}
        {blocks.map((b) => {
          switch (b.type) {
            case "heading":
              return b.level === 3 ? (
                <h4 key={b.key} className="font-semibold">
                  {b.text}
                </h4>
              ) : (
                <h3 key={b.key} className="text-base font-semibold">
                  {b.text}
                </h3>
              );
            case "paragraph":
              return (
                <p key={b.key}>
                  <Lines text={b.text} />
                </p>
              );
            case "list":
              return (
                <ul key={b.key} className="list-disc pl-5">
                  {itemsOf(b.lines).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                </ul>
              );
            case "image": {
              const img = imageOf(images, b.fileId);
              if (img === undefined) return null;
              return (
                <figure key={b.key} className="flex flex-col gap-1">
                  <Picture img={img} sizes="240px" alt={b.caption} />
                  {b.caption !== "" && <figcaption className="text-xs text-muted-foreground">{b.caption}</figcaption>}
                </figure>
              );
            }
          }
        })}
      </div>
      <p className="text-xs text-muted-foreground">{TEXT_PREVIEW_HINT}</p>
    </>
  );
}
