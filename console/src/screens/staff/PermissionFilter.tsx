// Hàng lọc của tab Phân quyền một người: chọn nhân viên, so sánh với nhóm quyền hay người khác, bấm Lọc mới đổi bảng.
// Đường link chỉ mang mã người, mã nhóm.
import { useState } from "react";
import { Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { PickField, Suggest } from "../../shared/khung";
import type { RoleColumn, StaffRow } from "./pendingApi";
import { fold } from "./staffFormRules";

export interface Picked {
  nv: string;
  /** Khóa nhóm đem so; "": nhóm của chính người đó. */
  group: string;
  /** Mã người đem so; "": không so với người. */
  person: string;
}

const KINDS = [
  { id: "nhom", name: "Nhóm quyền" },
  { id: "nv", name: "Nhân viên" },
];
const SELECT = "max-md:data-[size=default]:h-11";

export function PermissionFilter({
  value,
  people,
  groups,
  onFilter,
}: {
  value: Picked;
  people: readonly StaffRow[];
  groups: readonly RoleColumn[];
  onFilter: (v: Picked) => void;
}) {
  const [nv, setNv] = useState(value.nv);
  const [kind, setKind] = useState(value.person === "" ? "nhom" : "nv");
  const [group, setGroup] = useState(value.group);
  const [person, setPerson] = useState(value.person);
  return (
    <form
      className="flex shrink-0 flex-wrap items-end gap-2 p-3 max-md:flex-col max-md:items-stretch"
      onSubmit={(e) => {
        e.preventDefault();
        onFilter({ nv, group: kind === "nhom" ? group : "", person: kind === "nv" ? person : "" });
      }}
    >
      <PersonPick
        id="quyen-nhan-vien"
        label="Nhân viên"
        people={people}
        value={nv}
        onPick={setNv}
        className="md:w-80"
      />
      <div className="md:w-40">
        <PickField
          label="So sánh với"
          empty=""
          value={kind}
          options={KINDS}
          disabled={false}
          onChange={setKind}
          className={SELECT}
        />
      </div>
      <div className="md:w-72">
        {kind === "nhom" ? (
          <PickField
            label="Nhóm quyền đem so"
            empty="Nhóm của nhân viên"
            value={group}
            options={groups.map((g) => ({ id: g.key, name: g.name }))}
            disabled={false}
            onChange={setGroup}
            className={SELECT}
          />
        ) : (
          <PersonPick id="quyen-so-voi" label="Nhân viên đem so" people={people} value={person} onPick={setPerson} />
        )}
      </div>
      <Button type="submit" variant="outline" size="lg" className="max-md:h-11" disabled={nv === ""}>
        <Filter /> Lọc
      </Button>
    </form>
  );
}

/** Ô gõ tên để chọn một người. */
function PersonPick({
  id,
  label,
  people,
  value,
  onPick,
  className,
}: {
  id: string;
  label: string;
  people: readonly StaffRow[];
  value: string;
  onPick: (id: string) => void;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const typed = fold(text?.trim() ?? "");
  const chosen = people.find((p) => p.id === value)?.displayName ?? "";
  return (
    <Field className={`gap-1.5 ${className ?? ""}`}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Suggest
        id={id}
        look="select"
        placeholder="Gõ tên để tìm nhân viên"
        value={text ?? chosen}
        onValue={setText}
        items={people.filter((p) => fold(`${p.displayName} ${p.username}`).includes(typed))}
        loading={false}
        empty="Không có người này"
        itemKey={(p) => p.id}
        render={(p) => (
          <span className="min-w-0">
            <span className="block truncate">{p.displayName}</span>
            <span className="block truncate text-xs text-muted-foreground">
              {p.username}
              {p.status === "locked" ? " · Đã khóa" : ""}
            </span>
          </span>
        )}
        onBlurCapture={() => {
          // Gõ dở mà không chọn: trả ô về người đang chọn.
          setText(null);
        }}
        onPick={(p) => {
          setText(null);
          onPick(p.id);
        }}
      />
    </Field>
  );
}
