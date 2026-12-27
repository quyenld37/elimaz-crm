// Hai người cùng sửa một dòng: đặt hai bản cạnh nhau, chọn bản nào thì giữ bản đó.
import { useState } from "react";
import { UsersRound } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Popup, PopupBody, PopupFooter } from "../../shared/khung";
import type { Picks } from "./mergeConflict";
import type { ListDraft } from "./useListDraft";

/** Từng ô của một dòng thành chữ; chỉ ô nào khác nhau mới hiện. */
export type Facts = Readonly<Record<string, string>>;

export function ConflictPopup<T>({
  what,
  who,
  draft,
  nameOf,
  factsOf,
}: {
  /** "banner", "bộ phối". */
  what: string;
  /** Tên người vừa lưu. */
  who: string | undefined;
  draft: ListDraft<T>;
  nameOf: (x: T) => string;
  factsOf: (x: T) => Facts;
}) {
  const { conflicts, cancelMerge } = draft;
  const [picks, setPicks] = useState<Picks>({});
  const left = conflicts.filter((c) => picks[c.id] === undefined).length;
  return (
    <Popup
      icon={UsersRound}
      tone="warning"
      size="md"
      title={`Có ${String(conflicts.length)} ${what} cả hai người cùng sửa`}
      text={`${who ?? "Người khác"} vừa lưu trong lúc bạn đang sửa. Chọn bản muốn giữ, phần còn lại đã gộp sẵn.`}
      onClose={cancelMerge}
    >
      <PopupBody>
        {conflicts.map((c) => {
          const one = c.mine ?? c.theirs;
          return (
            <div key={c.id} className="flex flex-col gap-2 rounded-xl border p-3">
              <p className="font-semibold break-words">{one === undefined ? "" : nameOf(one)}</p>
              <Diff mine={c.mine && factsOf(c.mine)} theirs={c.theirs && factsOf(c.theirs)} what={what} />
              <ToggleGroup
                type="single"
                variant="outline"
                aria-label="Giữ bản nào"
                className="w-full"
                value={picks[c.id] ?? ""}
                onValueChange={(v) => {
                  if (v === "mine" || v === "theirs") setPicks((p) => ({ ...p, [c.id]: v }));
                }}
              >
                <ToggleGroupItem value="mine" className="h-9 flex-1 max-md:h-11">
                  Giữ bản của bạn
                </ToggleGroupItem>
                <ToggleGroupItem value="theirs" className="h-9 flex-1 max-md:h-11">
                  Giữ bản vừa lưu
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
          );
        })}
      </PopupBody>
      <PopupFooter
        cancel="Để sau"
        confirm={left > 0 ? `Còn ${String(left)} ${what} chưa chọn` : "Gộp"}
        disabled={left > 0}
        onCancel={cancelMerge}
        onConfirm={() => {
          draft.resolve(picks);
          toast.info("Đã gộp. Kiểm lại rồi bấm Lưu.");
        }}
      />
    </Popup>
  );
}

function Diff({ mine, theirs, what }: { mine: Facts | undefined; theirs: Facts | undefined; what: string }) {
  const labels = Object.keys({ ...mine, ...theirs }).filter((k) => mine?.[k] !== theirs?.[k]);
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {(
        [
          ["Bản của bạn", mine],
          ["Bản vừa lưu", theirs],
        ] as const
      ).map(([title, facts]) => (
        <div key={title} className="flex min-w-0 flex-col gap-1 rounded-lg bg-muted p-2.5 text-small">
          <Badge variant="secondary">{title}</Badge>
          {facts === undefined ? (
            <p>Đã xóa {what} này</p>
          ) : (
            (mine === undefined || theirs === undefined ? Object.keys(facts).slice(0, 3) : labels).map((k) => (
              <p key={k} className="break-words">
                <span className="text-muted-foreground">{k}: </span>
                {facts[k] === "" ? "để trống" : facts[k]}
              </p>
            ))
          )}
        </div>
      ))}
    </div>
  );
}
