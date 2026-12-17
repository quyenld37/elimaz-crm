// Tải ảnh, tệp (Task 567, mockup mục 2). Ô chỉ nhận, kiểm loại và dung lượng, rồi đưa tệp cho màn; việc tải lên và
// tiến độ là của màn (qua `items`). Đổi thứ tự bằng nút (dùng được bằng bàn phím), ảnh đầu là ảnh bìa.
import { cn } from "./cn";
import { ERR, FLD, HINT } from "./fieldStyles";
import { ChevronLeftIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

const MB = 1024 * 1024;

// Nút nhỏ trên ảnh (xóa, đổi chỗ) = Button của shadcn, tròn nền trắng có bóng để nổi trên ảnh.
const MINI =
  "size-5.5 rounded-full bg-paper text-ink shadow-pop hover:bg-surface max-md:size-7 [&_svg:not([class*='size-'])]:size-3";

export interface RejectedFile {
  file: File;
  reason: string;
}

const MIME_NAMES: Record<string, string> = {
  "image/jpeg": "JPG",
  "image/png": "PNG",
  "image/webp": "WebP",
  "application/pdf": "PDF",
  "text/csv": "CSV",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel",
};

function mimeName(mime: string): string {
  return MIME_NAMES[mime] ?? (mime.split("/")[1] ?? mime).toUpperCase();
}

function mbText(bytes: number): string {
  const mb = bytes / MB;
  return `${Number.isInteger(mb) ? String(mb) : mb.toFixed(1).replace(".", ",")} MB`;
}

export interface FileDropProps {
  /** Tên đọc được của ô chọn tệp. */
  label: string;
  /** Loại tệp nhận (MIME). */
  accept: string[];
  /** Đuôi tệp (".csv") nhận thêm khi trình duyệt để trống hoặc báo sai loại (hay gặp với CSV). */
  extensions?: string[];
  maxBytes: number;
  multiple?: boolean;
  /** Số tệp nhận thêm được tối đa trong một lần (chỗ còn lại); phần dư bị từ chối kèm lý do. */
  maxFiles?: number;
  /** "ảnh" hoặc "tệp": dùng trong câu hướng dẫn. */
  noun?: string;
  disabled?: boolean;
  /** Câu nói vì sao đang khóa. */
  disabledReason?: string;
  onFiles: (files: File[]) => void;
  onReject?: (rejected: RejectedFile[]) => void;
}

export function FileDrop(p: FileDropProps) {
  const inputId = useId();
  const noun = p.noun ?? "tệp";
  const [over, setOver] = useState(false);
  const [rejected, setRejected] = useState<RejectedFile[]>([]);
  const off = p.disabled === true;

  const receive = (incoming: File[]) => {
    const cap = p.multiple === true ? p.maxFiles : 1;
    const ok: File[] = [];
    const bad: RejectedFile[] = [];
    for (const file of incoming) {
      const name = file.name.toLowerCase();
      const typeOk = p.accept.includes(file.type) || (p.extensions ?? []).some((x) => name.endsWith(x.toLowerCase()));
      if (!typeOk) bad.push({ file, reason: `Chỉ nhận ${p.accept.map(mimeName).join(", ")}` });
      else if (file.size > p.maxBytes) bad.push({ file, reason: `Quá ${mbText(p.maxBytes)}` });
      else if (cap !== undefined && ok.length >= cap) {
        bad.push({
          file,
          reason: p.multiple === true ? `Chỉ còn chỗ cho ${String(cap)} ${noun}` : `Chỉ nhận một ${noun} mỗi lần`,
        });
      } else ok.push(file);
    }
    setRejected(bad);
    if (bad.length > 0) p.onReject?.(bad);
    if (ok.length > 0) p.onFiles(ok);
  };
  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (off) return;
    receive(Array.from(e.dataTransfer.files));
  };
  return (
    <div className={FLD}>
      <div
        className={cn(
          "ui-drop relative grid justify-items-center gap-1.5 rounded-box border-[1.5px] border-dashed border-edge p-4 text-center text-small text-label",
          over && "ui-drop-over border-ink bg-surface",
          off && "ui-drop-off border-rule bg-surface text-muted-foreground",
        )}
        data-testid="file-drop-zone"
        onDragOver={(e) => {
          e.preventDefault();
          if (!off) setOver(true);
        }}
        onDragLeave={() => {
          setOver(false);
        }}
        onDrop={onDrop}
      >
        <input
          id={inputId}
          type="file"
          className="ui-drop-in absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          aria-label={p.label}
          accept={[...p.accept, ...(p.extensions ?? [])].join(",")}
          multiple={p.multiple === true}
          disabled={off}
          onChange={(e) => {
            receive(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <label htmlFor={inputId} className="ui-drop-lbl" aria-hidden="true">
          Kéo {noun} vào đây hoặc bấm để chọn
        </label>
        <div className={HINT}>
          {p.accept.map(mimeName).join(", ")} · tối đa {mbText(p.maxBytes)} mỗi {noun}
        </div>
        {off && p.disabledReason !== undefined && <div className={HINT}>{p.disabledReason}</div>}
      </div>
      {rejected.length > 0 && (
        <ul className={cn(ERR, "ui-rej m-0 pl-4")} role="alert">
          {rejected.map((r, i) => (
            <li key={`${r.file.name}-${String(i)}`}>{`${r.file.name}: ${r.reason}`}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface UploadItem {
  id: string;
  name: string;
  /** Ảnh đã có (đã tải xong hoặc xem trước). */
  url?: string;
  /** 0–1 khi đang tải. */
  progress?: number;
  /** Lý do lỗi, hiện trên ảnh. */
  error?: string;
}

export interface ImageUploadProps {
  label: string;
  items: UploadItem[];
  /** Số ảnh tối đa; đủ thì khóa vùng thả. */
  max?: number;
  accept?: string[];
  maxBytes?: number;
  onFiles: (files: File[]) => void;
  onReject?: (rejected: RejectedFile[]) => void;
  onRemove: (id: string) => void;
  /** Đổi chỗ ảnh `id` tới vị trí `toIndex` (0 là ảnh bìa). */
  onMove: (id: string, toIndex: number) => void;
}

export function ImageUpload(p: ImageUploadProps) {
  const full = p.max !== undefined && p.items.length >= p.max;
  // Ảnh đang được kéo trong danh sách (Task 634, mockup "kéo để đổi thứ tự"). null: kéo tệp từ máy, không đổi chỗ.
  const dragging = useRef<string | null>(null);
  return (
    <div className={FLD}>
      <FileDrop
        label={p.label}
        accept={p.accept ?? ["image/jpeg", "image/png", "image/webp"]}
        maxBytes={p.maxBytes ?? 10 * MB}
        multiple
        maxFiles={p.max === undefined ? undefined : p.max - p.items.length}
        noun="ảnh"
        disabled={full}
        disabledReason={full ? `Đã đủ ${String(p.max)} ảnh. Xóa bớt để thêm ảnh khác.` : undefined}
        onFiles={p.onFiles}
        onReject={p.onReject}
      />
      {p.items.length > 0 && (
        <ul className="ui-thumbs m-0 flex list-none flex-wrap gap-2 p-0">
          {p.items.map((it, i) => (
            <li
              className={cn(
                "ui-thumb relative h-22.5 w-18 flex-none cursor-grab overflow-hidden rounded-xs bg-surface",
                it.error !== undefined && "ui-thumb-bad border border-dashed border-edge bg-surface-strong",
              )}
              key={it.id}
              draggable
              onDragStart={(e) => {
                dragging.current = it.id;
                e.dataTransfer.effectAllowed = "move";
                // Firefox chỉ bắt đầu kéo khi có dữ liệu.
                e.dataTransfer.setData("text/plain", it.id);
              }}
              onDragEnd={() => {
                dragging.current = null;
              }}
              onDragOver={(e) => {
                if (dragging.current !== null) e.preventDefault();
              }}
              onDrop={(e) => {
                const from = dragging.current;
                if (from === null) return;
                e.preventDefault();
                dragging.current = null;
                if (from !== it.id) p.onMove(from, i);
              }}
            >
              {it.error !== undefined ? (
                <span className="ui-thumb-err flex h-full items-center justify-center p-0.5 text-center text-2xs text-muted-foreground">
                  {it.error}
                </span>
              ) : it.url !== undefined ? (
                <img src={it.url} alt={it.name} className="size-full object-cover" />
              ) : null}
              {i === 0 && (
                <span className="ui-thumb-cover absolute bottom-0.5 left-0.5 rounded-full bg-ink px-1.25 py-px text-2xs text-paper">
                  Ảnh bìa
                </span>
              )}
              {it.progress !== undefined && it.error === undefined && (
                <Progress
                  className="ui-thumb-prog absolute inset-x-1.5 bottom-6 h-1 w-auto rounded-2xs bg-paper *:data-[slot=progress-indicator]:bg-ink"
                  aria-label={`Đang tải ${it.name}`}
                  value={Math.round(it.progress * 100)}
                  // Progress gốc không đưa `value` xuống Radix: truyền số cho trình đọc màn hình ở đây.
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(it.progress * 100)}
                />
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                className={cn("ui-thumb-x absolute top-0.5 right-0.5", MINI)}
                aria-label={`Xóa ảnh ${it.name}`}
                onClick={() => {
                  p.onRemove(it.id);
                }}
              >
                <XIcon />
              </Button>
              <span className="ui-thumb-mv absolute top-0.5 left-0.5 grid gap-0.5">
                {i > 0 && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className={MINI}
                    aria-label={`Đưa ${it.name} lên trước`}
                    onClick={() => {
                      p.onMove(it.id, i - 1);
                    }}
                  >
                    <ChevronLeftIcon />
                  </Button>
                )}
                {i < p.items.length - 1 && (
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    className={MINI}
                    aria-label={`Đưa ${it.name} ra sau`}
                    onClick={() => {
                      p.onMove(it.id, i + 1);
                    }}
                  >
                    <ChevronRightIcon />
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
