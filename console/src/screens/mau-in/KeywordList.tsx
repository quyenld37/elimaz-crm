// Hộp "Danh sách từ khóa": chia nhóm, tìm, bấm Chọn thì chèn vào chỗ con trỏ.
import { useState } from "react";
import { Braces, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { EmptyBlock, INPUT, Popup, PopupBody } from "../../shared/khung";
import type { Keyword } from "../../shared/in/shopTemplates";
import type { Caret } from "./EditFrame";

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();
const shown = (k: Keyword) =>
  k.type === "image" ? `{{{${k.key}}}}` : k.type === "list" ? `{{#${k.key}}}` : `{{${k.key}}}`;

export function KeywordList({
  keywords,
  caret,
  onPick,
  onClose,
}: {
  keywords: readonly Keyword[];
  caret: Caret;
  onPick: (k: Keyword) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const hits = keywords.filter((k) => plain(`${k.label} ${k.key} ${k.group}`).includes(plain(q.trim())));
  const groups = [...new Set(hits.map((k) => k.group))];
  /** Vì sao chưa chèn được ở chỗ con trỏ này. */
  const why = (k: Keyword) => {
    if (caret === null) return null;
    if (k.list !== undefined && !caret.includes(k.list)) return "Chỉ đặt trong phần lặp sản phẩm";
    return k.type === "list" && caret.includes(k.key) ? "Con trỏ đang ở trong phần lặp này rồi" : null;
  };
  return (
    <Popup
      icon={Braces}
      title="Danh sách từ khóa"
      text={
        caret === null
          ? "Bấm vào chỗ muốn chèn trong ô soạn trước, rồi mở lại hộp này"
          : "Bấm Chọn, từ khóa được chèn vào chỗ con trỏ trong ô soạn"
      }
      size="md"
      onClose={onClose}
    >
      <div className="shrink-0 border-b px-5 py-3">
        <InputGroup className={INPUT}>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Tìm từ khóa"
            placeholder="Tìm từ khóa, VD: tên khách"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
            }}
          />
        </InputGroup>
      </div>
      <PopupBody>
        {hits.length === 0 && <EmptyBlock icon={Search} title="Không có từ khóa nào khớp" />}
        {groups.map((g) => (
          <section key={g} aria-label={g}>
            <h3 className="mb-1 text-small font-semibold text-foreground-mid">{g}</h3>
            <ul className="divide-y rounded-lg border">
              {hits
                .filter((k) => k.group === g)
                .map((k) => {
                  const no = why(k);
                  return (
                    <li key={k.key} className="flex items-center gap-3 px-3 py-2">
                      <span className="min-w-0 flex-1">
                        <span className="block">{k.label}</span>
                        <span className="block text-xs break-all text-foreground-mid">
                          {shown(k)}
                          {no !== null && ` · ${no}`}
                        </span>
                      </span>
                      <Button
                        variant="outline"
                        size="sm"
                        className="max-md:h-11"
                        aria-label={`Chọn ${k.label}`}
                        disabled={caret === null || no !== null}
                        onClick={() => {
                          onPick(k);
                        }}
                      >
                        Chọn
                      </Button>
                    </li>
                  );
                })}
            </ul>
          </section>
        ))}
      </PopupBody>
    </Popup>
  );
}
