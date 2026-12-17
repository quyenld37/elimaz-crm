// Thẻ "Nhãn" của hồ sơ khách (mockup khach-ho-so.html trạng thái A; HV28): nhãn gắn tay có nút × (removeCustomerTag),
// nhãn theo quy tắc ghi "theo quy tắc" và không có nút gỡ (quy tắc tự gắn, tự gỡ); ô "+ Thêm nhãn" có các nhãn chưa gắn tay.
// Máy chủ trả mỗi nhãn một dòng: nguồn "staff" khi có ít nhất một dòng gắn tay (queries/customer/tags.sql
// ListGroupTags), nên nhãn đang theo quy tắc vẫn gắn tay thêm được; gỡ tay chỉ gỡ dòng gắn tay. Cần customer.write.
import { Select, ShadButton, StatusChip } from "../../ui";
import { useQueryClient } from "@tanstack/react-query";
import { addCustomerTag, removeCustomerTag, type Customer } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { headers, reloadCustomers, useTags } from "./customerData";
import { tagTone } from "./customerRules";

interface TagBody {
  id: string;
  tagId: string;
  add: boolean;
}

export function TagsEditor({ customer, canWrite }: { customer: Customer; canWrite: boolean }) {
  const qc = useQueryClient();
  const tags = useTags();
  const write = useWriteAction((key, b: TagBody) => {
    const opts = { path: { id: b.id, tagId: b.tagId }, headers: headers(key) };
    return unwrap(b.add ? addCustomerTag(opts) : removeCustomerTag(opts));
  });
  const run = async (tagId: string, add: boolean) => {
    const r = await write.run({ id: customer.rootId, tagId, add });
    if (r.ok) reloadCustomers(qc);
  };
  const linked = new Set(customer.tags.filter((l) => l.source === "staff").map((l) => l.tag.id));
  const free = (tags.data?.items ?? []).filter((t) => !linked.has(t.id));
  const staff = customer.tags.filter((l) => l.source === "staff");
  const rule = customer.tags.filter((l) => l.source === "rule");

  // ux-0312: mọi nhãn cùng một dáng chip (tông theo màu nhãn, không đỏ); nhãn gắn tay có nút × trong chip.
  return (
    <div className="card">
      <h2>Nhãn</h2>
      <div className="stack-sm">
        <div className="p-tags">
          {staff.map((l) => (
            <StatusChip key={`s-${l.tag.id}`} tone={tagTone(l.tag.color)}>
              {l.tag.name}
              {canWrite && (
                <ShadButton
                  variant="ghost"
                  type="button"
                  className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent k-tag-x"
                  aria-label={`Gỡ nhãn ${l.tag.name}`}
                  disabled={write.pending}
                  onClick={() => {
                    void run(l.tag.id, false);
                  }}
                >
                  ×
                </ShadButton>
              )}
            </StatusChip>
          ))}
          {rule.map((l) => (
            <StatusChip key={`r-${l.tag.id}`} tone={tagTone(l.tag.color)}>
              {`${l.tag.name} · theo quy tắc`}
            </StatusChip>
          ))}
          {customer.tags.length === 0 && <span className="muted">Chưa có nhãn</span>}
        </div>
        {canWrite && free.length > 0 && (
          <div className="k-tag-add">
            <Select
              label="Thêm nhãn"
              placeholder="+ Thêm nhãn"
              value=""
              disabled={write.pending}
              options={free.map((t) => ({ value: t.id, label: t.name }))}
              onChange={(v) => {
                if (v !== "") void run(v, true);
              }}
            />
          </div>
        )}
        {write.message !== null && (
          <p className="err-text" role="alert">
            {write.message}
          </p>
        )}
        <p className="hint">Nhãn theo quy tắc tự gắn và tự gỡ khi chỉ số đổi; không gỡ tay được.</p>
      </div>
    </div>
  );
}
