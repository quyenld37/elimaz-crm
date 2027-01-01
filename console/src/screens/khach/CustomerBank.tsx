// Tài khoản ngân hàng nhận tiền hoàn trong hồ sơ khách: xem dạng che, thêm, sửa, kể cả khi khách không có khoản hoàn nào.
// Số đầy đủ chỉ xem được ở khoản hoàn đang mở (màn Cần hoàn khách): máy chủ không có đường xem theo khách.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Landmark, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { getCustomerBankAccount, putCustomerBankAccount, type Customer } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { CustomerBankForm } from "../../shared/CustomerBankForm";
import { accountLabel } from "../../shared/customerBank";
import { ErrorBlock, LoadingLines, PERM, Section, formatDate, usePerms } from "../../shared/khung";

/** Khách lẻ và hồ sơ đã xóa không lưu được tài khoản: không hiện khối. */
export function CustomerBank({ c }: { c: Customer }) {
  const { can } = usePerms();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);
  const key = queryKey("customer.changed", "bank-account", c.id);
  const q = useQuery({
    queryKey: key,
    meta: { realtimeEntity: c.id },
    queryFn: () => unwrap(getCustomerBankAccount({ path: { id: c.id } })),
  });
  if (c.deletedAt !== undefined || q.data?.storable === false) return null;
  const a = q.data?.bankAccount;
  return (
    <Section
      title="Tài khoản ngân hàng"
      aside={
        q.data !== undefined &&
        can(PERM.customerUpdate) && (
          <Button
            variant="outline"
            size="sm"
            className="max-md:h-9"
            onClick={() => {
              setEditing(true);
            }}
          >
            {a === undefined ? <Plus /> : <Pencil />}
            {a === undefined ? "Thêm tài khoản" : "Sửa tài khoản"}
          </Button>
        )
      }
    >
      {q.data === undefined ? (
        q.isError ? (
          <ErrorBlock error={q.error} what="tài khoản ngân hàng" onRetry={() => void q.refetch()} />
        ) : (
          <LoadingLines n={2} />
        )
      ) : a === undefined ? (
        <p className="text-muted-foreground">Chưa có tài khoản nhận tiền hoàn.</p>
      ) : (
        <div className="flex gap-2">
          <Landmark className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1 break-words">
            <div className="tabular-nums">{accountLabel(a)}</div>
            <div className="text-xs text-foreground-mid">
              {a.accountHolder} · lưu ngày {formatDate(a.savedAt)}
            </div>
          </div>
        </div>
      )}
      {editing && (
        <CustomerBankForm
          old={a}
          about={c.fullName}
          send={(idem, body) =>
            unwrap(putCustomerBankAccount({ path: { id: c.id }, body, headers: { "Idempotency-Key": idem } }))
          }
          onSaved={() => {
            void qc.invalidateQueries({ queryKey: key });
            toast.success(`Đã lưu tài khoản nhận hoàn của ${c.fullName}`);
          }}
          onClose={() => {
            setEditing(false);
          }}
        />
      )}
    </Section>
  );
}
