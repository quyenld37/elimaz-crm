// Danh sách bảng kê COD /cod/statements (kế hoạch M3 Task 137; mockup docs/mockups/m3/doi-soat-cod.html trạng thái A;
// HV30). Mới nhất trước, tải thêm theo con trỏ. Máy chủ đọc tệp, khớp dòng chạy nền: dòng "Đang phân tích" đổi theo báo
// hiệu cod_statement.changed (khóa truy vấn theo chủ đề). Lỗi tệp hiện câu tiếng Việt và "Nhập lại".
import { useState } from "react";
import { listCodStatements, type CodStatement } from "../../api";
import { unwrap } from "../../app/errors";
import { Button, PageHeader, StatusChip } from "../../ui";
import { listKey, usePerms } from "./codData";
import {
  accountTitle,
  formatMoney,
  importedText,
  isWorking,
  parseErrorHelp,
  parseErrorText,
  periodText,
  statusView,
} from "./codRules";
import { ImportDialog, type PutFile } from "./ImportDialog";
import { PagedTable, usePaged } from "./Paged";
import "./cod.css";

/** Ô trạng thái: nhãn theo bảng tông của src/ui; lỗi tệp thêm câu lỗi dưới nhãn. */
export function StatusCell({ st }: { st: CodStatement }) {
  const v = statusView(st);
  if (st.status === "parse_failed") {
    return (
      <span className="st-err">
        <StatusChip tone={v.tone}>{v.text}</StatusChip>
        <span className="xs err-text">{parseErrorText(st.parseError)}</span>
      </span>
    );
  }
  return <StatusChip tone={v.tone}>{v.text}</StatusChip>;
}

interface Reimport {
  accountId: string;
  problem?: string;
}

function Action({ st, canImport, onReimport }: { st: CodStatement; canImport: boolean; onReimport: () => void }) {
  if (isWorking(st)) {
    return (
      <Button size="sm" variant="text" disabled>
        Xem
      </Button>
    );
  }
  if (st.status === "parse_failed") {
    return canImport ? (
      <Button size="sm" onClick={onReimport}>
        Nhập lại
      </Button>
    ) : null;
  }
  const href = `/cod/statements/${st.id}`;
  return st.status === "matched" ? (
    <Button size="sm" variant="primary" to={href}>
      Xem và chốt
    </Button>
  ) : (
    <Button size="sm" variant="text" to={href}>
      Xem
    </Button>
  );
}

export function StatementsPage({ put }: { put?: PutFile }) {
  const perms = usePerms();
  const canImport = perms.can("cash.statements.import") && perms.can("files.upload");
  const [dialog, setDialog] = useState<Reimport | "new" | null>(null);
  const paged = usePaged(listKey(), (query) => unwrap(listCodStatements({ query })));

  return (
    <div className="cod">
      <PageHeader
        title="Đối soát COD"
        crumbs={[{ label: "Tiền COD" }, { label: "Đối soát COD" }]}
        actions={
          canImport ? (
            <Button
              variant="primary"
              onClick={() => {
                setDialog("new");
              }}
            >
              Nhập bảng kê
            </Button>
          ) : undefined
        }
      />
      <p className="sub">
        Bảng kê tiền thu hộ của hãng: nhập tệp, CRM tự khớp từng dòng theo mã vận đơn và tài khoản hãng, kế toán chốt.
      </p>
      <PagedTable<CodStatement>
        paged={paged}
        caption="Bảng kê COD"
        rowKey={(st) => st.id}
        emptyTitle="Chưa có bảng kê nào"
        emptyText="Nhập tệp bảng kê tiền thu hộ của hãng để CRM tự khớp theo mã vận đơn."
        noun="bảng kê mới nhất"
        columns={[
          {
            key: "statement",
            header: "Bảng kê",
            cell: (st) => (
              <span className="who-c">
                <b>{accountTitle(st)}</b>
                <span className="xs muted">{importedText(st)}</span>
              </span>
            ),
          },
          { key: "period", header: "Kỳ", cell: (st) => <span className="small num">{periodText(st)}</span> },
          {
            key: "lines",
            header: "Dòng",
            align: "right",
            cell: (st) => (!isWorking(st) && st.status !== "parse_failed" ? String(st.lineCount) : "—"),
          },
          {
            key: "declared",
            header: "Tổng khai trên tệp",
            align: "right",
            cell: (st) =>
              st.declaredTotal === undefined ? (
                <span className="small muted">—</span>
              ) : (
                <span className="money">{formatMoney(st.declaredTotal)}</span>
              ),
          },
          { key: "status", header: "Trạng thái", cell: (st) => <StatusCell st={st} /> },
          {
            key: "act",
            header: <span className="sr-only">Thao tác</span>,
            align: "right",
            cell: (st) => (
              <Action
                st={st}
                canImport={canImport}
                onReimport={() => {
                  setDialog({
                    accountId: st.carrierAccountId,
                    problem: `Tệp lỗi: ${lowerFirst(parseErrorText(st.parseError))}. ${parseErrorHelp(st.parseError)}`,
                  });
                }}
              />
            ),
          },
        ]}
      />
      {dialog !== null && (
        <ImportDialog
          {...(dialog === "new" ? {} : dialog)}
          {...(put === undefined ? {} : { put })}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}
