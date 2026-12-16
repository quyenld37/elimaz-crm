// Hướng dẫn sử dụng của một màn (mockup docs/mockups/ux-1612/huong-dan, chủ shop OK 16/12): nút "? Hướng dẫn" ở đầu trang
// mở khung bên phải (điện thoại: tràn màn dưới thanh trên). Không phải hộp thoại: trang vẫn dùng được, không có lớp phủ;
// đóng bằng ✕ hoặc Esc. Nội dung viết trong mã cùng màn (tệp guide.ts của màn), không cần máy chủ.
import { useEffect, useId, useState } from "react";
import { Button, IconButton } from "./Button";
import { Segmented } from "./Choice";

export interface GuideTask {
  /** Tên việc, hiện trên nút chọn (ngắn: 1–3 từ). */
  label: string;
  /** Các bước, mỗi bước một câu; **chữ đậm** bằng dấu ** như Markdown. */
  steps: readonly string[];
  /** Mẹo hoặc lưu ý, hiện trong ô vàng dưới các bước. */
  tip?: string;
}

export interface GuideContent {
  /** Tên màn, hiện sau "Hướng dẫn · ". */
  screen: string;
  tasks: readonly GuideTask[];
  /** Câu cuối khung (luật cần nhớ của màn). */
  note?: string;
}

/** "Bấm **Ghi sổ**" → chữ thường xen chữ đậm. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split("**").map((part, i) =>
        // Chuỗi tách theo ** cố định thứ tự, vị trí là khóa ổn định.
        i % 2 === 1 ? <b key={i}>{part}</b> : <span key={i}>{part}</span>,
      )}
    </>
  );
}

export function GuidePanel({ guide, onClose }: { guide: GuideContent; onClose: () => void }) {
  const [task, setTask] = useState(guide.tasks[0]?.label ?? "");
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    // Laptop: nội dung trang lùi sang trái nhường chỗ cho khung (ui.css `.ui-guide-open .main`), không nút nào bị che.
    document.documentElement.classList.add("ui-guide-open");
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("ui-guide-open");
    };
  }, [onClose]);
  const current = guide.tasks.find((t) => t.label === task) ?? guide.tasks[0];
  return (
    <aside className="ui-guide" aria-labelledby={titleId}>
      <div className="ui-guide-h">
        <h2 id={titleId}>{`Hướng dẫn · ${guide.screen}`}</h2>
        <IconButton label="Đóng hướng dẫn" icon={<span aria-hidden="true">✕</span>} size="sm" onClick={onClose} />
      </div>
      {guide.tasks.length > 1 && (
        <Segmented
          label="Việc cần làm"
          value={task}
          onChange={setTask}
          options={guide.tasks.map((t) => ({ value: t.label, label: t.label }))}
        />
      )}
      {current !== undefined && (
        <>
          <ol className="ui-guide-steps">
            {current.steps.map((s) => (
              <li key={s}>
                <Rich text={s} />
              </li>
            ))}
          </ol>
          {current.tip !== undefined && (
            <p className="ui-guide-tip">
              <Rich text={current.tip} />
            </p>
          )}
        </>
      )}
      {guide.note !== undefined && (
        <p className="small muted">
          <Rich text={guide.note} />
        </p>
      )}
    </aside>
  );
}

/** Nút "? Hướng dẫn" kèm khung; PageHeader đặt nó trước các nút của trang. */
export function GuideButton({ guide }: { guide: GuideContent }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="secondary"
        aria-expanded={open}
        onClick={() => {
          setOpen((o) => !o);
        }}
      >
        ? Hướng dẫn
      </Button>
      {open && (
        <GuidePanel
          guide={guide}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}
