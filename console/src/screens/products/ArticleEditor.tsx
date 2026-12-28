// Soạn bài viết theo khối: đoạn văn, tiêu đề, danh sách, ảnh có chú thích. Kéo tay nắm (hay bấm mũi tên) đổi thứ tự.
import { useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, GripVertical, ImageIcon, Images, Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { INPUT, Popup, PopupBody, PopupFooter, Section } from "../../shared/khung";
import { IMAGE_ACCEPT, moveTo } from "../../shared/uploadRules";
import type { ImageSrcs } from "./articleImages";
import { ArticlePreview } from "./ArticlePreview";
import { BLOCK_LABEL, BLOCK_TYPES, MAX_BLOCKS, newBlock, type EditBlock } from "./articleRules";

export interface ProductPhoto {
  fileId: string;
  src: string;
  label: string;
}
export interface BlockUpload {
  src?: string | undefined;
  busy: boolean;
  error?: string | undefined;
}

const PLACEHOLDER = {
  paragraph: "VD: Vải linen mềm, thoáng, mặc cả ngày không bí.",
  heading: "VD: Chất liệu và form dáng",
  list: "Mỗi dòng là một ý, VD:\nGiặt tay nước lạnh\nPhơi nơi thoáng mát",
} as const;

export function ArticleEditor({
  blocks,
  srcs,
  photos,
  uploads,
  errors,
  articleError,
  canEdit,
  onUpload,
  onChange,
}: {
  blocks: readonly EditBlock[];
  srcs: ImageSrcs;
  /** Ảnh của sản phẩm, để chọn vào bài. */
  photos: readonly ProductPhoto[];
  /** Ảnh đang tải lên theo uploadKey của khối. */
  uploads: Readonly<Record<string, BlockUpload>>;
  /** Khóa khối → câu lỗi. */
  errors: Readonly<Record<string, string>>;
  articleError?: string | undefined;
  canEdit: boolean;
  /** Tải tệp lên, trả khóa từng tệp; không có quyền tải: không truyền. */
  onUpload?: ((files: File[]) => string[]) | undefined;
  onChange: (next: (old: readonly EditBlock[]) => EditBlock[]) => void;
}) {
  const [view, setView] = useState("soan");
  const [picking, setPicking] = useState("");
  const dragged = useRef("");
  const full = blocks.length >= MAX_BLOCKS;
  const patch = (key: string, p: Partial<EditBlock>) => {
    onChange((old) => old.map((b) => (b.key === key ? { ...b, ...p } : b)));
  };
  const move = (key: string, to: number) => {
    onChange((old) => {
      const from = old.findIndex((b) => b.key === key);
      return from < 0 || to < 0 || to >= old.length ? [...old] : moveTo(old, from, to);
    });
  };
  /** Tệp đầu vào khối đang đứng, các tệp sau thành khối ảnh ngay dưới. */
  const upload = (key: string, files: File[]) => {
    const [first, ...rest] = onUpload?.(files.slice(0, MAX_BLOCKS - blocks.length + 1)) ?? [];
    if (first === undefined) return;
    // Khối tạo ngoài hàm cập nhật: React gọi lại hàm đó thì khóa khối vẫn giữ nguyên.
    const below = rest.map((uploadKey) => ({ ...newBlock("image"), uploadKey }));
    onChange((old) => old.flatMap((b) => (b.key === key ? [{ ...b, fileId: "", uploadKey: first }, ...below] : [b])));
  };

  return (
    <Section
      title="Bài viết chi tiết"
      className="flex flex-col gap-3"
      aside={
        <Tabs value={view} onValueChange={setView}>
          <TabsList aria-label="Cách xem bài viết">
            <TabsTrigger value="soan">{canEdit ? "Soạn" : "Khối"}</TabsTrigger>
            <TabsTrigger value="xem">Xem trước</TabsTrigger>
          </TabsList>
        </Tabs>
      }
    >
      {blocks.length === 0 ? (
        <p className="rounded-lg border border-dashed p-4 text-sm text-foreground-mid">
          Chưa có bài viết. Website chỉ hiện mô tả ngắn.
        </p>
      ) : view === "xem" ? (
        <ArticlePreview blocks={blocks} srcs={srcs} />
      ) : (
        <ol className="flex flex-col gap-3">
          {blocks.map((b, i) => (
            <BlockCard
              key={b.key}
              block={b}
              n={i + 1}
              count={blocks.length}
              src={srcs[b.fileId]}
              up={b.uploadKey === undefined ? undefined : uploads[b.uploadKey]}
              error={errors[b.key]}
              canPick={photos.length > 0}
              canUpload={onUpload !== undefined}
              onPatch={(p) => {
                patch(b.key, p);
              }}
              onPick={() => {
                setPicking(b.key);
              }}
              onFiles={(files) => {
                upload(b.key, files);
              }}
              onMove={(to) => {
                move(b.key, to);
              }}
              onRemove={() => {
                onChange((old) => old.filter((x) => x.key !== b.key));
              }}
              onGrab={() => {
                dragged.current = b.key;
              }}
              onDrop={() => {
                if (dragged.current !== "") move(dragged.current, i);
                dragged.current = "";
              }}
            />
          ))}
        </ol>
      )}
      {articleError !== undefined && (
        <p aria-invalid="true" className="text-sm text-destructive">
          {articleError}
        </p>
      )}
      {canEdit && view === "soan" && (
        <div className="flex flex-wrap items-center gap-2">
          {BLOCK_TYPES.map((t) => (
            <Button
              key={t}
              type="button"
              variant="outline"
              className="h-9 max-md:h-11"
              disabled={full}
              onClick={() => {
                const block = newBlock(t);
                onChange((old) => [...old, block]);
              }}
            >
              <Plus /> {BLOCK_LABEL[t]}
            </Button>
          ))}
          <span className="ml-auto text-xs text-foreground-mid tabular-nums">
            {blocks.length}/{MAX_BLOCKS} khối
          </span>
        </div>
      )}
      {picking !== "" && (
        <Popup
          icon={Images}
          title="Chọn ảnh sản phẩm"
          text="Bấm vào ảnh để đưa vào bài viết"
          size="lg"
          onClose={() => {
            setPicking("");
          }}
        >
          <PopupBody>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-3">
              {photos.map((p) => (
                <Button
                  key={p.fileId}
                  type="button"
                  variant="outline"
                  className="h-auto flex-col gap-1 p-1.5"
                  onClick={() => {
                    patch(picking, { fileId: p.fileId });
                    setPicking("");
                  }}
                >
                  <img src={p.src} alt="" className="aspect-square w-full rounded-md object-cover object-top" />
                  <span className="w-full truncate text-xs">{p.label}</span>
                </Button>
              ))}
            </div>
          </PopupBody>
          <PopupFooter
            cancel="Hủy"
            onCancel={() => {
              setPicking("");
            }}
          />
        </Popup>
      )}
    </Section>
  );
}

function BlockCard({
  block: b,
  n,
  count,
  src,
  up,
  error,
  canPick,
  canUpload,
  onPatch,
  onPick,
  onFiles,
  onMove,
  onRemove,
  onGrab,
  onDrop,
}: {
  block: EditBlock;
  n: number;
  count: number;
  src: string | undefined;
  up: BlockUpload | undefined;
  error: string | undefined;
  canPick: boolean;
  canUpload: boolean;
  onPatch: (p: Partial<EditBlock>) => void;
  onPick: () => void;
  onFiles: (files: File[]) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
  onGrab: () => void;
  onDrop: () => void;
}) {
  const card = useRef<HTMLLIElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const label = BLOCK_LABEL[b.type];
  const aria = { "aria-label": `Khối ${String(n)}: ${label}`, "aria-invalid": error !== undefined };
  let body: ReactNode;
  if (b.type === "heading")
    body = (
      <Input
        {...aria}
        className={cn(INPUT, "font-semibold")}
        placeholder={PLACEHOLDER.heading}
        value={b.text}
        onChange={(e) => {
          onPatch({ text: e.target.value });
        }}
      />
    );
  else if (b.type === "paragraph")
    body = (
      <Textarea
        {...aria}
        className="min-h-24"
        placeholder={PLACEHOLDER.paragraph}
        value={b.text}
        onChange={(e) => {
          onPatch({ text: e.target.value });
        }}
      />
    );
  else if (b.type === "list")
    body = (
      <Textarea
        {...aria}
        className="min-h-24"
        placeholder={PLACEHOLDER.list}
        value={b.lines}
        onChange={(e) => {
          onPatch({ lines: e.target.value });
        }}
      />
    );
  else {
    const shown = src ?? (b.fileId === "" ? up?.src : undefined);
    const busy = b.fileId === "" && up?.busy === true;
    body = (
      <div className="flex gap-3 max-sm:flex-col">
        <div className="relative grid size-32 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-muted-foreground">
          {shown === undefined ? (
            <ImageIcon className="size-6" aria-hidden />
          ) : (
            <img src={shown} alt={b.caption} className="size-full object-cover object-top" />
          )}
          {busy && (
            <span className="absolute inset-0 grid place-items-center bg-background/70">
              <Spinner />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            {canUpload && (
              <>
                <Input
                  ref={input}
                  type="file"
                  multiple
                  accept={IMAGE_ACCEPT}
                  className="sr-only"
                  aria-label={`Chọn tệp ảnh cho khối ${String(n)}`}
                  tabIndex={-1}
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])];
                    e.target.value = "";
                    if (files.length > 0) onFiles(files);
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-9 max-md:h-11"
                  disabled={busy}
                  onClick={() => input.current?.click()}
                >
                  <Upload /> Tải ảnh lên
                </Button>
              </>
            )}
            {canPick && (
              <Button type="button" variant="outline" className="h-9 max-md:h-11" disabled={busy} onClick={onPick}>
                <Images /> Chọn ảnh sản phẩm
              </Button>
            )}
          </div>
          <Input
            {...aria}
            className={INPUT}
            placeholder="Chú thích ảnh, VD: Dáng suông, qua gối"
            value={b.caption}
            onChange={(e) => {
              onPatch({ caption: e.target.value });
            }}
          />
        </div>
      </div>
    );
  }
  return (
    <li
      ref={card}
      className={cn(
        "flex flex-col gap-2 rounded-lg border bg-card p-3",
        error !== undefined && "border-destructive",
        over && "border-primary",
      )}
      onDragEnter={(e) => {
        // Thả ngay khi vừa chạm khối: chưa có dragover nào, trình duyệt cần dragenter nhận chỗ thả.
        e.preventDefault();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => {
        setOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDrop();
      }}
    >
      <div className="flex items-center gap-1">
        {/* Chỉ tay nắm kéo được: kéo cả khối thì không bôi đen được chữ trong ô. */}
        <span
          draggable
          title="Kéo để đổi thứ tự"
          className="-ml-1 cursor-grab text-muted-foreground max-md:hidden"
          onDragStart={(e) => {
            if (card.current !== null) e.dataTransfer.setDragImage(card.current, 16, 16);
            onGrab();
          }}
        >
          <GripVertical className="size-4" aria-hidden />
        </span>
        <span className="min-w-0 flex-1 text-small font-semibold text-foreground-mid">
          {n}. {label}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="max-md:size-11"
          aria-label={`Đưa khối ${String(n)} lên`}
          disabled={n === 1}
          onClick={() => {
            onMove(n - 2);
          }}
        >
          <ArrowUp />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="max-md:size-11"
          aria-label={`Đưa khối ${String(n)} xuống`}
          disabled={n === count}
          onClick={() => {
            onMove(n);
          }}
        >
          <ArrowDown />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="max-md:size-11"
          aria-label={`Xóa khối ${String(n)}`}
          onClick={onRemove}
        >
          <Trash2 />
        </Button>
      </div>
      {body}
      {error !== undefined && <p className="text-xs text-destructive">{error}</p>}
    </li>
  );
}
