// Khối "Ảnh": tải lên, kéo (hay bấm mũi tên) đổi thứ tự, gắn vào màu. Ảnh chỉ gắn vào sản phẩm khi bấm Lưu.
import { useRef } from "react";
import { ArrowLeft, ArrowRight, ImageOff, ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "cn";
import { Section } from "../../shared/khung";
import { IMAGE_ACCEPT, moveTo } from "../../shared/uploadRules";
import { colorChoices } from "./imageRules";
import type { FormImage } from "./saveSteps";

export const MAX_IMAGES = 50;
const NONE = "none";

export interface ImageTile extends FormImage {
  src?: string | undefined;
  /** Đang tải lên hay chờ xử lý. */
  busy: boolean;
  /** Câu lỗi của riêng ảnh này. */
  error?: string | undefined;
}

export function FormImages({
  tiles,
  colors,
  onAdd,
  onMove,
  onColor,
  onRemove,
  canUpload,
  canDelete,
  canArrange,
}: {
  canUpload: boolean;
  /** Xóa ảnh đã gắn vào sản phẩm; ảnh vừa chọn thì bỏ được luôn. */
  canDelete: boolean;
  /** Đổi thứ tự, đổi màu ảnh đã gắn (catalog.update). */
  canArrange: boolean;
  tiles: readonly ImageTile[];
  colors: readonly string[];
  onAdd: (files: File[]) => void;
  onMove: (keys: string[]) => void;
  onColor: (key: string, color: string) => void;
  onRemove: (key: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const dragged = useRef("");
  const keys = tiles.map((t) => t.key);
  const move = (from: number, to: number) => {
    if (from >= 0 && to >= 0 && to < keys.length) onMove(moveTo(keys, from, to));
  };
  return (
    <Section
      title="Ảnh"
      aside={
        <span className="text-xs text-foreground-mid tabular-nums">
          {tiles.length}/{MAX_IMAGES}
        </span>
      }
      className="flex flex-col gap-3"
    >
      {tiles.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3">
          {tiles.map((t, i) => (
            <li
              key={t.key}
              draggable={canArrange}
              onDragStart={() => {
                dragged.current = t.key;
              }}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (canArrange) move(keys.indexOf(dragged.current), i);
              }}
              className={cn("flex min-w-0 flex-col gap-1.5 rounded-lg border p-1.5", t.error && "border-destructive")}
            >
              <div className="relative grid aspect-square place-items-center overflow-hidden rounded-md bg-muted">
                {t.src === undefined ? (
                  <ImageOff className="size-5 text-muted-foreground" aria-label="Ảnh bị mất" />
                ) : (
                  <img src={t.src} alt={`Ảnh ${String(i + 1)}`} className="size-full object-cover object-top" />
                )}
                {t.busy && (
                  <span className="absolute inset-0 grid place-items-center bg-background/70">
                    <Spinner />
                  </span>
                )}
                {i === 0 && (
                  <span className="absolute bottom-1 left-1 rounded-full bg-background px-2 text-xs font-semibold">
                    Ảnh đại diện
                  </span>
                )}
              </div>
              {t.error !== undefined && <p className="text-xs text-destructive">{t.error}</p>}
              <Select
                value={t.color === "" ? NONE : t.color}
                disabled={!canArrange && t.id !== undefined}
                onValueChange={(v) => {
                  onColor(t.key, v === NONE ? "" : v);
                }}
              >
                <SelectTrigger aria-label={`Màu của ảnh ${String(i + 1)}`} className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {colorChoices(t.color, colors).map((c) => (
                    <SelectItem key={c.value || NONE} value={c.value || NONE}>
                      {c.value === "" ? "Ảnh chung" : c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex justify-between">
                {canArrange && (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Đưa ảnh ${String(i + 1)} lên trước`}
                      disabled={i === 0}
                      onClick={() => {
                        move(i, i - 1);
                      }}
                    >
                      <ArrowLeft />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Đưa ảnh ${String(i + 1)} ra sau`}
                      disabled={i === tiles.length - 1}
                      onClick={() => {
                        move(i, i + 1);
                      }}
                    >
                      <ArrowRight />
                    </Button>
                  </>
                )}
                {(canDelete || t.id === undefined) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="ml-auto"
                    aria-label={`Xóa ảnh ${String(i + 1)}`}
                    onClick={() => {
                      onRemove(t.key);
                    }}
                  >
                    <Trash2 />
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canUpload && (
        <>
          <Input
            ref={input}
            type="file"
            multiple
            accept={IMAGE_ACCEPT}
            className="sr-only"
            aria-label="Chọn ảnh"
            tabIndex={-1}
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              const room = MAX_IMAGES - tiles.length;
              if (files.length > room)
                toast.warning(`Tối đa ${String(MAX_IMAGES)} ảnh, chỉ lấy thêm ${String(room)} ảnh`);
              if (room > 0) onAdd(files.slice(0, room));
            }}
          />
          <Button
            type="button"
            variant="outline"
            className="h-10 self-start max-md:h-11"
            disabled={tiles.length >= MAX_IMAGES}
            onClick={() => input.current?.click()}
          >
            <ImagePlus /> Tải ảnh lên
          </Button>
        </>
      )}
    </Section>
  );
}
