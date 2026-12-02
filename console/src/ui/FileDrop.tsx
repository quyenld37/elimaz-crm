// Tải ảnh, tệp (Task 567, mockup mục 2). Ô chỉ nhận, kiểm loại và dung lượng, rồi đưa tệp cho màn; việc tải lên và
// tiến độ là của màn (qua `items`). Đổi thứ tự bằng nút (dùng được bằng bàn phím), ảnh đầu là ảnh bìa.
import { useId, useRef, useState, type DragEvent } from "react";

const MB = 1024 * 1024;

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
    <div className="ui-fld">
      <div
        className={`ui-drop${over ? " ui-drop-over" : ""}${off ? " ui-drop-off" : ""}`}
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
          className="ui-drop-in"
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
        <div className="ui-hint">
          {p.accept.map(mimeName).join(", ")} · tối đa {mbText(p.maxBytes)} mỗi {noun}
        </div>
        {off && p.disabledReason !== undefined && <div className="ui-hint">{p.disabledReason}</div>}
      </div>
      {rejected.length > 0 && (
        <ul className="ui-err ui-rej" role="alert">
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
    <div className="ui-fld">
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
        <ul className="ui-thumbs">
          {p.items.map((it, i) => (
            <li
              className={`ui-thumb${it.error !== undefined ? " ui-thumb-bad" : ""}`}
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
                <span className="ui-thumb-err">{it.error}</span>
              ) : it.url !== undefined ? (
                <img src={it.url} alt={it.name} />
              ) : null}
              {i === 0 && <span className="ui-thumb-cover">Ảnh bìa</span>}
              {it.progress !== undefined && it.error === undefined && (
                <span
                  className="ui-thumb-prog"
                  role="progressbar"
                  aria-label={`Đang tải ${it.name}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(it.progress * 100)}
                >
                  <span style={{ width: `${String(Math.round(it.progress * 100))}%` }} />
                </span>
              )}
              <button
                type="button"
                className="ui-thumb-x"
                aria-label={`Xóa ảnh ${it.name}`}
                onClick={() => {
                  p.onRemove(it.id);
                }}
              >
                ✕
              </button>
              <span className="ui-thumb-mv">
                {i > 0 && (
                  <button
                    type="button"
                    aria-label={`Đưa ${it.name} lên trước`}
                    onClick={() => {
                      p.onMove(it.id, i - 1);
                    }}
                  >
                    ◀
                  </button>
                )}
                {i < p.items.length - 1 && (
                  <button
                    type="button"
                    aria-label={`Đưa ${it.name} ra sau`}
                    onClick={() => {
                      p.onMove(it.id, i + 1);
                    }}
                  >
                    ▶
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
