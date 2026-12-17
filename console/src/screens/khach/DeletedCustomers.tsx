// Thẻ "Đã xóa" của danh sách khách (Task 573 + Task 570, HV23): khách xóa trong 30 ngày gần nhất, mới xóa trước; mỗi dòng
// có "Khôi phục" (customer.write). Khôi phục lỗi 409 identity_taken (SĐT đã thuộc khách khác) hay 410 restore_expired
// hiện đúng câu của bảng lỗi. Quá 30 ngày không còn trong danh sách (hồ sơ vẫn giữ, Task 713).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { restoreCustomer, type DeletedItem } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, DataTable, Dialog, toast, type DataColumn } from "../../ui";
import { shortDate } from "../len-don/orderRules";
import { headers, reloadCustomers, useDeletedCustomers } from "./customerData";
import { daysLeft } from "./customerRules";

export function DeletedCustomers({ canRestore }: { canRestore: boolean }) {
  const qc = useQueryClient();
  const list = useDeletedCustomers(true);
  const restore = useWriteAction((key, body: { id: string; version: number }) =>
    unwrap(restoreCustomer({ path: { id: body.id }, body: { version: body.version }, headers: headers(key) })),
  );

  const [busyId, setBusyId] = useState("");
  // Khôi phục bị identity_taken: dòng nào, và khách đang giữ SĐT/mã đó (ownerId của thân lỗi).
  const [taken, setTaken] = useState<{ name: string; ownerId: string | undefined } | null>(null);

  const run = async (c: DeletedItem) => {
    setBusyId(c.id);
    setTaken(null);
    const r = await restore.run({ id: c.id, version: c.version });
    if (!r.ok) {
      // K10: SĐT hoặc mã đã thuộc khách khác thì hiện hộp có nút mở hồ sơ đó; lỗi khác là toast.
      if (r.error instanceof ApiError && r.error.code === "identity_taken") {
        const o = r.error.details.ownerId;
        setTaken({ name: c.name, ownerId: typeof o === "string" ? o : undefined });
      } else toast(errorMessage(r.error), { tone: "err" });
      return;
    }
    reloadCustomers(qc);
    toast(`Đã khôi phục ${c.name}`);
  };

  const now = new Date();
  const columns: DataColumn<DeletedItem>[] = [
    {
      key: "name",
      header: "Khách",
      truncate: true,
      cell: (c) => (
        <>
          <Link to={`/khach/${c.id}`}>{c.name}</Link>
          {c.code !== undefined && <span className="small muted num"> {c.code}</span>}
        </>
      ),
    },
    { key: "deletedAt", header: "Xóa lúc", cell: (c) => shortDate(c.deletedAt) },
    {
      key: "left",
      header: "Còn khôi phục",
      cell: (c) => {
        const d = daysLeft(c.restoreUntil, now);
        return d === 0 ? "Hết hạn hôm nay" : `${String(d)} ngày`;
      },
    },
  ];
  if (canRestore) {
    columns.push({
      key: "restore",
      header: "",
      align: "right",
      cell: (c) => (
        <>
          <Button
            size="sm"
            loading={restore.pending && busyId === c.id}
            disabled={restore.pending && busyId !== c.id}
            onClick={() => void run(c)}
          >
            Khôi phục
          </Button>
        </>
      ),
    });
  }
  return (
    <>
      <DataTable
        caption="Khách đã xóa"
        empty={{ title: "Chưa có khách nào trong Đã xóa", text: "Khách bị xóa nằm ở đây 30 ngày rồi mới mất hẳn." }}
        columns={columns}
        rows={list.data}
        loading={list.isPending}
        error={list.isError ? list.error : undefined}
        rowKey={(c) => c.id}
        onRetry={() => void list.refetch()}
      />
      {taken !== null && (
        <Dialog
          open
          tone="warn"
          title={`Chưa khôi phục được ${taken.name}`}
          onClose={() => {
            setTaken(null);
          }}
          footer={
            <>
              <Button
                onClick={() => {
                  setTaken(null);
                }}
              >
                Đóng
              </Button>
              {taken.ownerId !== undefined && (
                <Button variant="primary" to={`/khach/${taken.ownerId}`}>
                  Mở hồ sơ khách đó
                </Button>
              )}
            </>
          }
        >
          <p>
            SĐT hoặc mã của khách này đã thuộc một khách khác (sau khi xóa, SĐT được nhả ra). Gộp hoặc gỡ SĐT ở khách đó
            rồi thử lại.
          </p>
        </Dialog>
      )}
    </>
  );
}
