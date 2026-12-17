// Bộ chọn quyền của vai trò (H15–H17, docs/mockups/ux-2911/nhom-he-thong.html): cột trái chọn nhóm, cột phải chỉ hiện
// quyền của nhóm đó; ô "Tìm quyền" lọc không dấu trên danh sách đã tải; "Chọn cả nhóm" tích / bỏ cả nhóm một lần (bỏ
// qua quyền người sửa không có). Dùng cho cả chế độ xem (editable=false: mọi ô mờ).
import { useState } from "react";
import type { Grant, PermissionInfo } from "../../api";
import { Checkbox, cn, SearchField, ShadButton } from "../../ui";
import { canChange, groupPermissions, groupState, matchPermissions, scopeChip, toggleGroup } from "./roleRules";

export const TEXT_CANNOT_CHANGE = "Bạn không có quyền này nên không cấp được";

interface Props {
  catalog: readonly PermissionInfo[];
  selected: ReadonlySet<string>;
  actor: readonly Grant[];
  editable: boolean;
  onChange?: (next: Set<string>) => void;
}

export function PermPicker({ catalog, selected, actor, editable, onChange }: Props) {
  const groups = groupPermissions(catalog);
  const [active, setActive] = useState<string>(groups[0]?.group ?? "");
  const [query, setQuery] = useState("");
  const searching = query.trim() !== "";
  // Khi tìm: mỗi nhóm chỉ giữ quyền khớp; nhóm không khớp ẩn khỏi cột trái.
  const view = groups
    .map((g) => ({ ...g, items: matchPermissions(g.items, query) }))
    .filter((g) => !searching || g.items.length > 0);
  const current = view.find((g) => g.group === active) ?? view[0];

  const toggleOne = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    onChange?.(next);
  };

  return (
    <div className="perm-picker">
      <div className="perm-search">
        <SearchField
          label="Tìm quyền"
          placeholder="Tìm quyền, ví dụ: hủy đơn, kho, nhật ký"
          onSearch={setQuery}
          debounceMs={150}
        />
      </div>
      <div className="perm-cols">
        <nav className="perm-nav" aria-label="Nhóm quyền">
          {view.map((g) => {
            const n = g.items.filter((p) => selected.has(p.key)).length;
            return (
              <ShadButton
                variant="ghost"
                key={g.group}
                type="button"
                className={cn(
                  "inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent",
                  g.group === current?.group ? "perm-nav-b is-on" : "perm-nav-b",
                )}
                aria-current={g.group === current?.group ? "true" : undefined}
                onClick={() => {
                  setActive(g.group);
                }}
              >
                <span className="perm-nav-t">{g.group}</span>
                <span className="small muted">{`${String(n)}/${String(g.items.length)}`}</span>
              </ShadButton>
            );
          })}
        </nav>
        <div className="perm-pane">
          {current === undefined ? (
            <p className="muted">{`Không có quyền nào khớp "${query.trim()}".`}</p>
          ) : (
            <>
              <div className="row-between perm-pane-h">
                <h3 className="wrap-any">{current.group}</h3>
                {editable && (
                  <GroupToggle
                    items={current.items}
                    selected={selected}
                    actor={actor}
                    onChange={(on) => {
                      onChange?.(toggleGroup(selected, current.items, on, actor));
                    }}
                  />
                )}
              </div>
              <div className="perm-list">
                {current.items.map((p) => {
                  const off = !editable || !canChange(p, actor);
                  return (
                    <PermItem
                      key={p.key}
                      p={p}
                      checked={selected.has(p.key)}
                      disabled={off}
                      why={editable && off ? TEXT_CANNOT_CHANGE : undefined}
                      onToggle={(on) => {
                        toggleOne(p.key, on);
                      }}
                    />
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function GroupToggle({
  items,
  selected,
  actor,
  onChange,
}: {
  items: readonly PermissionInfo[];
  selected: ReadonlySet<string>;
  actor: readonly Grant[];
  onChange: (on: boolean) => void;
}) {
  const st = groupState(selected, items, actor);
  return (
    <Checkbox
      label="Chọn cả nhóm"
      checked={st.checked}
      indeterminate={st.mixed}
      disabled={st.disabled}
      onChange={onChange}
    />
  );
}

interface PermItemProps {
  p: PermissionInfo;
  checked: boolean;
  disabled: boolean;
  why?: string;
  onToggle: (on: boolean) => void;
}

function PermItem({ p, checked, disabled, why, onToggle }: PermItemProps) {
  const chip = scopeChip(p);
  return (
    <Checkbox
      label={
        <>
          {p.label}
          {chip !== null && <span className="chip">{chip}</span>}
          <br />
          <code>{p.key}</code>
        </>
      }
      description={why}
      checked={checked}
      disabled={disabled}
      onChange={onToggle}
    />
  );
}
