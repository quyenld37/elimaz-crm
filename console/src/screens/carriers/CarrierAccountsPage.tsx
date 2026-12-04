// Màn Kết nối vận chuyển /settings/carriers (kế hoạch M3 Task 132, M3-41; mockup docs/mockups/m3/ket-noi-van-chuyen.html
// trạng thái A, B, D, E; HV03–HV05). Bảng tài khoản hãng (sáu trạng thái), lọc theo tên, hãng, kho; thêm tài khoản là
// hộp thoại; sửa là trang riêng /settings/carriers/:id. Nút sửa, thêm, thay khóa chỉ cho quyền
// fulfillment.carrier_accounts.manage (máy chủ vẫn kiểm). Cột "Hiện trên web" là nguồn duy nhất của danh sách hãng trên
// website (Q-30).
import {
  ActionMenu,
  Button,
  DataTable,
  EmptyState,
  LoadingState,
  Notice,
  PageHeader,
  Stack,
  StatusChip,
  Tabs,
  type DataColumn,
} from "../../ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { CarrierAccount } from "../../api";
import { errorMessage } from "../../app/errors";
import { usePerms } from "../don/orderData";
import { usePhone } from "../inventory/m7Parts";
import { WebCarriers } from "../web-carriers/WebCarriers";
import { AddAccountDialog } from "./CarrierAccountForm";
import { CredentialsDialog } from "./CredentialsDialog";
import { useAccounts, usePendingChecks, useWarehouses } from "./carrierData";
import {
  CARRIER_CHOICES,
  ENV_TEXT,
  accountChip,
  accountKind,
  isChecking,
  lastCheckCell,
  webText,
} from "./carrierRules";
import "./carriers.css";

export const PERM_MANAGE = "fulfillment.carrier_accounts.manage";

function RowAction({
  a,
  manage,
  onReplaceKey,
}: {
  a: CarrierAccount;
  manage: boolean;
  onReplaceKey: (a: CarrierAccount) => void;
}) {
  const to = `/settings/carriers/${a.id}`;
  if (!manage || a.status === "revoked") {
    return (
      <Button variant="text" to={to}>
        Xem
      </Button>
    );
  }
  if (a.status === "auth_failed" && a.mode === "api") {
    return (
      <Button
        type="button"
        variant="secondary"
        onClick={() => {
          onReplaceKey(a);
        }}
      >
        Thay khóa
      </Button>
    );
  }
  return (
    <Button variant="text" to={to}>
      {a.mode === "api" && !a.hasCredentials ? "Nhập khóa" : "Sửa"}
    </Button>
  );
}

function accountColumns(
  warehouses: { nameOf: (id: string) => string },
  pending: Record<string, string | undefined>,
  manage: boolean,
  onReplaceKey: (a: CarrierAccount) => void,
): DataColumn<CarrierAccount>[] {
  return [
    {
      key: "name",
      header: "Tài khoản",
      phone: "title",
      grow: true,
      cell: (a) => (
        <div className="ten">
          <b className="clamp2 wrap-any">{a.name}</b>
          {/* Loại và môi trường là chữ phụ một dòng (không chip giữa dòng chữ). */}
          <span className="small muted">
            {a.mode === "api" ? `${accountKind(a)} · ${ENV_TEXT[a.environment]}` : accountKind(a)}
          </span>
        </div>
      ),
    },
    {
      key: "warehouse",
      header: "Kho · mặc định",
      phone: "meta",
      truncate: true,
      cell: (a) => {
        const name = warehouses.nameOf(a.warehouseId);
        if (!a.isDefaultForWarehouse) return name;
        return name === "" ? "Mặc định" : `${name} · Mặc định`;
      },
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      // Cột vừa nội dung (kind "date": một dòng, không cắt), không chia phần bề ngang của cột tên.
      kind: "date",
      cell: (a) => {
        const chip = accountChip(a, isChecking(a, pending[a.id]));
        return <StatusChip tone={chip.tone}>{chip.text}</StatusChip>;
      },
    },
    {
      key: "lastCheck",
      header: "Lần kiểm gần nhất",
      // Cột chữ (tối đa 2 dòng), không ép một dòng: câu lỗi dài của hãng ép một dòng thì bảng rộng hơn khung ở 1280
      // (menu + mục lục Cài đặt chiếm ~500px) và nút Thao tác bị đẩy ra ngoài.
      cell: (a) => {
        const last = lastCheckCell(a, isChecking(a, pending[a.id]));
        return (
          <span className={["small", last.muted ? "muted" : "num", last.err ? "err-text" : ""].join(" ").trim()}>
            {last.text}
          </span>
        );
      },
    },
    { key: "web", header: "Hiện trên web", kind: "date", cell: (a) => webText(a) },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      phone: "value",
      kind: "date",
      cell: (a) => <RowAction a={a} manage={manage} onReplaceKey={onReplaceKey} />,
    },
  ];
}

/** focusWeb: mở từ mục menu "Hãng trên web" (nhóm Website, Task 208) → mở thẳng thẻ Hãng trên website (G12). */
export function CarrierAccountsPage({ focusWeb = false }: { focusWeb?: boolean }) {
  const perms = usePerms();
  const manage = perms.can(PERM_MANAGE);
  const accounts = useAccounts();
  const warehouses = useWarehouses();
  const pending = usePendingChecks();
  const [q, setQ] = useState("");
  const [carrier, setCarrier] = useState("");
  const [wh, setWh] = useState("");
  const [tab, setTab] = useState<"accounts" | "web">(focusWeb ? "web" : "accounts");
  const [adding, setAdding] = useState(false);
  const [rekey, setRekey] = useState<CarrierAccount | null>(null);
  const phone = usePhone();
  const navigate = useNavigate();
  const canSettings = perms.can("fulfillment.settings.manage") && perms.can("fulfillment.read");

  // Chưa biết quyền hay tên kho thì chưa vẽ bảng (không hiện "Xem" rồi mới đổi thành "Sửa").
  const ready = accounts.isSuccess && perms.loaded && !warehouses.isPending;
  const all = accounts.data ?? [];
  const term = q.trim().toLowerCase();
  const rows = all.filter(
    (a) =>
      (carrier === "" || a.carrierKey === carrier) &&
      (wh === "" || a.warehouseId === wh) &&
      (term === "" || a.name.toLowerCase().includes(term)),
  );
  const addBtn = manage && (
    <Button
      type="button"
      variant="primary"
      disabled={!warehouses.isSuccess}
      onClick={() => {
        setAdding(true);
      }}
    >
      + Thêm tài khoản
    </Button>
  );

  // H3 (chủ shop duyệt 03/12): trên điện thoại nút phụ "Cài đặt vận chuyển" vào menu "…".
  const actions =
    canSettings || addBtn !== false ? (
      <>
        {canSettings &&
          (phone ? (
            <ActionMenu
              label="Thêm thao tác"
              items={[{ label: "Cài đặt vận chuyển", onSelect: () => void navigate("/settings/fulfillment") }]}
            />
          ) : (
            <Button variant="secondary" to="/settings/fulfillment">
              Cài đặt vận chuyển
            </Button>
          ))}
        {addBtn}
      </>
    ) : undefined;

  return (
    <div className="carriers">
      <Stack gap="lg">
        <PageHeader
          title="Kết nối vận chuyển"
          crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Kết nối vận chuyển" }]}
          meta="Tài khoản của shop ở từng hãng và hãng hiện trên website."
          actions={actions}
        />

        {accounts.isError && <Notice tone="err">{errorMessage(accounts.error)}</Notice>}
        {!ready && !accounts.isError && <LoadingState active label="Đang tải tài khoản hãng" kind="table" />}
        {ready && all.length === 0 && (
          <EmptyState
            title="Chưa kết nối hãng nào"
            text="Thêm tài khoản Viettel Post, Best Express, SPX, hoặc tài khoản nhập mã tay để gửi đơn."
            action={
              manage && warehouses.isSuccess
                ? {
                    label: "+ Thêm tài khoản",
                    onClick: () => {
                      setAdding(true);
                    },
                  }
                : undefined
            }
          />
        )}
        {ready && all.length > 0 && (
          <Stack gap="md">
            <Tabs
              label="Phần của Kết nối vận chuyển"
              value={tab}
              onChange={(k) => {
                setTab(k === "web" ? "web" : "accounts");
              }}
              tabs={[
                { key: "accounts", label: "Tài khoản hãng", count: all.length },
                { key: "web", label: "Hãng trên website", count: all.filter((a) => a.showOnWeb).length },
              ]}
            />
            {tab === "web" && <WebCarriers accounts={all} manage={manage} />}
            {tab === "accounts" && (
              <Stack gap="ms">
                <div className="toolbar">
                  <input
                    className="input is-search"
                    placeholder="Tìm theo tên tài khoản"
                    aria-label="Tìm tài khoản"
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                    }}
                  />
                  <div className="select-wrap">
                    <select
                      aria-label="Hãng"
                      value={carrier}
                      onChange={(e) => {
                        setCarrier(e.target.value);
                      }}
                    >
                      <option value="">Mọi hãng</option>
                      {CARRIER_CHOICES.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="select-wrap">
                    <select
                      aria-label="Kho"
                      value={wh}
                      onChange={(e) => {
                        setWh(e.target.value);
                      }}
                    >
                      <option value="">Mọi kho</option>
                      {warehouses.items.map((w) => (
                        <option key={w.id} value={w.id}>
                          {w.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <DataTable
                  caption="Tài khoản hãng"
                  columns={accountColumns(warehouses, pending, manage, setRekey)}
                  rows={rows}
                  rowKey={(a) => a.id}
                  rowClass={(a) =>
                    a.status === "auth_failed" ? "is-err" : a.status === "revoked" ? "is-muted" : undefined
                  }
                  filtered
                  filteredText="Không có tài khoản khớp bộ lọc."
                />
                <p className="hint">
                  Chỉ tài khoản Đang hoạt động được báo phí và gửi đơn mới; tài khoản lỗi không tự được thay.
                </p>
              </Stack>
            )}
          </Stack>
        )}
      </Stack>
      {adding && (
        <AddAccountDialog
          warehouses={warehouses.items}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
      {rekey !== null && (
        <CredentialsDialog
          account={rekey}
          onClose={() => {
            setRekey(null);
          }}
        />
      )}
    </div>
  );
}
