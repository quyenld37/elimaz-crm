// Trang sửa tài khoản hãng /settings/carriers/:id (kế hoạch M3 Task 132; mockup docs/mockups/m3/ket-noi-van-chuyen.html
// trạng thái C, D, E; HV03, HV04). Không có operation đọc một tài khoản: lấy từ danh sách (carrierData.useAccounts).
// Sửa chỉ gửi trường đã đổi kèm version (409 → tải lại); khóa chỉ "Thay khóa"; kiểm tra kết nối là việc nền, kết quả về
// theo báo hiệu; URL webhook chỉ máy chủ trả cho quyền manage; người chỉ có quyền xem thấy bảng đọc.
import { Button, Dialog, StatusChip, type Tone } from "../../ui";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { Link, useParams } from "react-router";
import {
  setCarrierAccountStatus,
  updateCarrierAccount,
  type CarrierAccount,
  type SetCarrierAccountStatusRequest,
  type UpdateCarrierAccountRequest,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { shortTime } from "../../app/time";
import { useWriteAction } from "../../app/idempotency";
import { usePerms } from "../don/orderData";
import { RefusalBox } from "../staff/staffData";
import { PERM_MANAGE } from "./CarrierAccountsPage";
import { CredentialsDialog } from "./CredentialsDialog";
import { LocationsPanel } from "./LocationsPanel";
import { PickupPanel } from "./PickupPanel";
import { accountsKey, useAccounts, usePendingChecks, useSendCheck, useWarehouses } from "./carrierData";
import { ENV_TEXT, carrierName, accountChip, isChecking, lastCheckCell, parseWebSort, webText } from "./carrierRules";
import "./carriers.css";

const TEXT_CONFLICT = "Tài khoản vừa được người khác sửa — tải lại";

interface EditDraft {
  name: string;
  environment: "production" | "sandbox";
  warehouseId: string;
  defaultService: string;
  isDefaultForWarehouse: boolean;
  showOnWeb: boolean;
  webSort: string;
  /** Giao hàng cho hãng (Task 629): defaultOptions.dropOff / pickup. "" = hãng khác chưa chọn (theo mặc định của hãng). */
  handover: Handover;
}

type Handover = "" | "pickup" | "dropoff";

/** SPX chưa chọn gì là hãng tới kho lấy (mặc định của shop); hãng khác chưa chọn giữ hành vi riêng của hãng. */
function handoverOf(a: CarrierAccount): Handover {
  const o = a.defaultOptions;
  if (o?.dropOff === true) return "dropoff";
  return o?.pickup === true || a.carrierKey === "spx" ? "pickup" : "";
}

const draftOf = (a: CarrierAccount): EditDraft => ({
  name: a.name,
  environment: a.environment,
  warehouseId: a.warehouseId,
  defaultService: a.defaultService ?? "",
  isDefaultForWarehouse: a.isDefaultForWarehouse,
  showOnWeb: a.showOnWeb,
  webSort: String(a.webSort),
  handover: handoverOf(a),
});

/** Chỉ trường người dùng đổi (Bẫy Task 85); không đổi gì → null. */
function patchOf(a: CarrierAccount, d: EditDraft, webSort: number): UpdateCarrierAccountRequest | null {
  const p: UpdateCarrierAccountRequest = { version: a.version };
  if (d.name.trim() !== a.name) p.name = d.name.trim();
  if (d.environment !== a.environment) p.environment = d.environment;
  if (d.warehouseId !== a.warehouseId) p.warehouseId = d.warehouseId;
  if (d.defaultService.trim() !== (a.defaultService ?? "")) p.defaultService = d.defaultService.trim();
  if (d.isDefaultForWarehouse !== a.isDefaultForWarehouse) p.isDefaultForWarehouse = d.isDefaultForWarehouse;
  if (d.showOnWeb !== a.showOnWeb) p.showOnWeb = d.showOnWeb;
  if (webSort !== a.webSort) p.webSort = webSort;
  if (d.handover !== handoverOf(a)) {
    // PATCH thay cả khối defaultOptions: giữ các khóa khác, chỉ đổi cách giao hàng cho hãng.
    const next = { ...a.defaultOptions };
    delete next.pickup;
    delete next.dropOff;
    p.defaultOptions = {
      ...next,
      ...(d.handover === "pickup" ? { pickup: true } : {}),
      ...(d.handover === "dropoff" ? { dropOff: true } : {}),
    };
  }
  return Object.keys(p).length === 1 ? null : p;
}

function AccountHead({ a, chip }: { a: CarrierAccount; chip: { text: string; tone: Tone } }) {
  return (
    <div className="row-between">
      <h2 className="wrap-any">{a.name}</h2>
      <StatusChip tone={chip.tone}>{chip.text}</StatusChip>
    </div>
  );
}

function EditCard({ a, chip }: { a: CarrierAccount; chip: { text: string; tone: Tone } }) {
  const qc = useQueryClient();
  const warehouses = useWarehouses();
  const [d, setD] = useState<EditDraft>(() => draftOf(a));
  const [nameErr, setNameErr] = useState(false);
  const save = useWriteAction((key, body: UpdateCarrierAccountRequest & { id: string }) => {
    const { id, ...rest } = body;
    return unwrap(updateCarrierAccount({ path: { id }, body: rest, headers: { "Idempotency-Key": key } }));
  });
  const set = (p: Partial<EditDraft>) => {
    setD((x) => ({ ...x, ...p }));
  };
  const webSort = parseWebSort(d.webSort);
  const patch = webSort === null ? null : patchOf(a, d, webSort);
  const onSave = async () => {
    const bad = d.name.trim() === "";
    setNameErr(bad);
    if (bad || patch === null) return;
    const r = await save.run({ id: a.id, ...patch });
    if (r.ok) void qc.invalidateQueries({ queryKey: accountsKey });
  };
  const whName = warehouses.nameOf(d.warehouseId) || "kho này";
  return (
    <section className="card" aria-label="Thông tin tài khoản">
      <AccountHead a={a} chip={chip} />
      <div className="grid-f">
        <label className="field">
          <span>Tên tài khoản *</span>
          <input
            className={nameErr ? "input is-err" : "input"}
            maxLength={120}
            value={d.name}
            onChange={(e) => {
              set({ name: e.target.value });
            }}
          />
          {nameErr && <span className="field-err">Nhập tên tài khoản</span>}
        </label>
        {a.mode === "api" && (
          <label className="field">
            <span>Môi trường</span>
            <span className="select-wrap">
              <select
                value={d.environment}
                onChange={(e) => {
                  set({ environment: e.target.value === "sandbox" ? "sandbox" : "production" });
                }}
              >
                <option value="production">Thật (production)</option>
                <option value="sandbox">Thử (sandbox)</option>
              </select>
            </span>
          </label>
        )}
        <label className="field">
          <span>Kho gửi hàng</span>
          <span className="select-wrap">
            <select
              value={d.warehouseId}
              onChange={(e) => {
                set({ warehouseId: e.target.value });
              }}
            >
              {warehouses.items.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </span>
        </label>
        {a.mode === "api" && (
          <label className="field">
            <span>Giao hàng cho hãng</span>
            <span className="select-wrap">
              <select
                aria-label="Giao hàng cho hãng"
                value={d.handover}
                onChange={(e) => {
                  const v = e.target.value;
                  set({ handover: v === "pickup" || v === "dropoff" ? v : "" });
                }}
              >
                {a.carrierKey !== "spx" && <option value="">Theo mặc định của hãng</option>}
                <option value="pickup">Hãng tới kho lấy</option>
                <option value="dropoff">Shop mang ra bưu cục</option>
              </select>
            </span>
            {a.carrierKey === "spx" && (
              <span className="hint">Mặc định của shop. SPX Hỏa tốc luôn do hãng tới kho lấy.</span>
            )}
          </label>
        )}
        {a.mode === "api" && (
          <label className="field">
            <span>Dịch vụ mặc định</span>
            <input
              className="input"
              maxLength={64}
              value={d.defaultService}
              onChange={(e) => {
                set({ defaultService: e.target.value });
              }}
            />
          </label>
        )}
      </div>
      <div className="row" style={{ marginTop: 8 }}>
        <label className="check">
          <input
            type="checkbox"
            checked={d.isDefaultForWarehouse}
            onChange={(e) => {
              set({ isDefaultForWarehouse: e.target.checked });
            }}
          />{" "}
          {`Mặc định cho ${whName}`}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={d.showOnWeb}
            onChange={(e) => {
              set({ showOnWeb: e.target.checked });
            }}
          />{" "}
          Hiện trên website
        </label>
        <label className="unit">
          <span>thứ tự</span>
          <input
            className={webSort === null ? "input is-err" : "input"}
            inputMode="numeric"
            aria-label="Thứ tự trên web"
            value={d.webSort}
            onChange={(e) => {
              set({ webSort: e.target.value });
            }}
          />
        </label>
      </div>
      {webSort === null && <span className="field-err">Thứ tự từ 0 đến 1000</span>}
      <div className="savebar" style={{ marginTop: 16 }}>
        <Button
          type="button"
          variant="text"
          disabled={patch === null}
          onClick={() => {
            setD(draftOf(a));
            save.reset();
          }}
        >
          Hủy
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={patch === null || save.pending}
          onClick={() => {
            void onSave();
          }}
        >
          Lưu thay đổi
        </Button>
      </div>
      {save.error !== null && (
        <RefusalBox
          error={save.error}
          message={save.message}
          conflictTitle={TEXT_CONFLICT}
          onReload={() => {
            void qc.invalidateQueries({ queryKey: accountsKey });
          }}
        />
      )}
      <p className="hint">Chỉ gửi trường đã đổi, kèm phiên bản đang xem.</p>
    </section>
  );
}

function ReadCard({
  a,
  chip,
  warehouse,
}: {
  a: CarrierAccount;
  chip: { text: string; tone: Tone };
  warehouse: string;
}) {
  const last = lastCheckCell(a, false);
  return (
    <section className="card" aria-label="Thông tin tài khoản">
      <AccountHead a={a} chip={chip} />
      <dl className="kv" style={{ marginTop: 8 }}>
        <dt>Kho</dt>
        <dd>{a.isDefaultForWarehouse ? `${warehouse} · Mặc định` : warehouse}</dd>
        {a.mode === "api" && (
          <>
            <dt>Môi trường</dt>
            <dd>{ENV_TEXT[a.environment]}</dd>
          </>
        )}
        <dt>Lần kiểm</dt>
        <dd>{last.text}</dd>
        <dt>Hiện trên web</dt>
        <dd>{webText(a)}</dd>
      </dl>
    </section>
  );
}

function CheckCard({ a, checking }: { a: CarrierAccount; checking: boolean }) {
  const id = useId();
  const sendCheck = useSendCheck();
  const check = useWriteAction((key, x: Pick<CarrierAccount, "id" | "lastCheckAt">) => sendCheck(key, x));
  const last = lastCheckCell(a, false);
  return (
    <section className="card" aria-labelledby={id}>
      <h2 id={id}>Kiểm tra kết nối</h2>
      <p className="small">
        Lần kiểm gần nhất: <b className={last.err ? "err-text" : undefined}>{last.text}</b>
      </p>
      {checking && (
        <p className="small" role="status">
          <StatusChip tone="current">Đang kiểm tra…</StatusChip>
        </p>
      )}
      <Button
        variant="secondary"
        disabled={checking || check.pending}
        onClick={() => {
          void check.run({ id: a.id, ...(a.lastCheckAt === undefined ? {} : { lastCheckAt: a.lastCheckAt }) });
        }}
      >
        Kiểm tra kết nối
      </Button>
      {check.error !== null && <RefusalBox error={check.error} message={check.message} />}
    </section>
  );
}

function capabilityLines(a: CarrierAccount): string[] | null {
  const c = a.capabilities;
  if (c === undefined) return null;
  const core = [
    c.quote && "báo phí",
    c.create && "tạo vận đơn",
    c.cancel && "hủy",
    c.track && "tra trạng thái",
    c.webhook && "nhận webhook",
  ].filter((x) => typeof x === "string");
  const lines: string[] = [];
  if (core.length > 0) lines.push(core.join(", ").replace(/^./, (s) => s.toUpperCase()));
  if (c.labels)
    lines.push(c.labelsBatch === true ? "In nhãn theo lô (một tệp PDF cho nhiều mã)" : "In nhãn từng vận đơn");
  lines.push(`Sửa địa chỉ sau khi gửi: ${c.updateAddress ? "có" : "không"}`);
  lines.push(`Bảng kê COD: ${c.statement ? "có định dạng" : "chưa có định dạng"}`);
  return lines;
}

function StatusCard({ a }: { a: CarrierAccount }) {
  const qc = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const act = useWriteAction((key, body: SetCarrierAccountStatusRequest & { id: string }) => {
    const { id, ...rest } = body;
    return unwrap(setCarrierAccountStatus({ path: { id }, body: rest, headers: { "Idempotency-Key": key } }));
  });
  const run = async (status: SetCarrierAccountStatusRequest["status"]) => {
    const r = await act.run({ id: a.id, status, version: a.version });
    setConfirm(false);
    if (r.ok) void qc.invalidateQueries({ queryKey: accountsKey });
  };
  const paused = a.status === "paused" || a.status === "disabled";
  return (
    <section className="card" aria-label="Trạng thái tài khoản">
      <h2>Trạng thái tài khoản</h2>
      <div className="acts" style={{ marginTop: 8 }}>
        <div className="act">
          {paused ? (
            <Button
              type="button"
              variant="secondary"
              disabled={act.pending}
              onClick={() => {
                void run("active");
              }}
            >
              Bật lại
            </Button>
          ) : (
            <Button
              type="button"
              variant="secondary"
              disabled={act.pending}
              onClick={() => {
                void run("paused");
              }}
            >
              Tạm ngừng
            </Button>
          )}
          <span className="reason">
            {paused ? "Báo phí, gửi đơn mới trở lại" : "Không báo phí, không gửi đơn mới, không tra trạng thái tự động"}
          </span>
        </div>
        <div className="act">
          <Button
            type="button"
            variant="danger"
            disabled={act.pending}
            onClick={() => {
              setConfirm(true);
            }}
          >
            Thu hồi
          </Button>
          <span className="reason">Ngừng hẳn; không bật lại được</span>
        </div>
      </div>
      {act.error !== null && (
        <RefusalBox
          error={act.error}
          message={act.message}
          conflictTitle={TEXT_CONFLICT}
          onReload={() => {
            void qc.invalidateQueries({ queryKey: accountsKey });
          }}
        />
      )}
      {confirm && (
        <Dialog
          busy={act.pending}
          open
          title="Thu hồi tài khoản"
          tone="danger"
          onClose={() => {
            setConfirm(false);
          }}
          footer={
            <>
              <Button
                type="button"
                variant="text"
                onClick={() => {
                  setConfirm(false);
                }}
              >
                Hủy
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={act.pending}
                onClick={() => {
                  void run("revoked");
                }}
              >
                Thu hồi hẳn
              </Button>
            </>
          }
        >
          <p className="wrap-any">
            Thu hồi <b>{a.name}</b>: không gửi đơn mới, vận đơn cũ không được tra tự động nữa. Không bật lại được.
          </p>
        </Dialog>
      )}
    </section>
  );
}

function Detail({ a }: { a: CarrierAccount }) {
  const perms = usePerms();
  const warehouses = useWarehouses();
  const pending = usePendingChecks();
  const [rekey, setRekey] = useState(false);
  const manage = perms.can(PERM_MANAGE) && a.status !== "revoked";
  const checking = isChecking(a, pending[a.id]);
  const chip = accountChip(a, checking);
  const warehouse = warehouses.nameOf(a.warehouseId);
  const caps = capabilityLines(a);
  const api = a.mode === "api";
  return (
    <>
      {a.status === "auth_failed" && (
        <div className="box box-err small" style={{ marginBottom: 16 }}>
          <b>Cần cấp quyền lại.</b>{" "}
          {a.lastCheckAt === undefined
            ? "Hãng từ chối khóa."
            : `Lần kiểm ${shortTime(a.lastCheckAt).replace(" ", " · ")}: hãng từ chối khóa.`}{" "}
          Không báo phí, không gửi đơn mới bằng tài khoản này; CRM không tự chuyển sang tài khoản khác. Vận đơn đã gửi
          không được tra tự động tới khi thay khóa đạt; theo dõi trên trang hãng hoặc trong "Đơn kẹt".
        </div>
      )}
      {a.status === "revoked" && (
        <div className="box box-info small" style={{ marginBottom: 16 }}>
          <b className="wrap-any">{`${a.name} · Đã thu hồi`}</b>. Không gửi đơn mới. Vận đơn cũ không được tra tự động
          nữa; theo dõi trên trang hãng.
        </div>
      )}
      <div className="cols">
        <div className="stack">
          {manage ? (
            <EditCard key={a.version} a={a} chip={chip} />
          ) : (
            <ReadCard a={a} chip={chip} warehouse={warehouse} />
          )}
          {!perms.can(PERM_MANAGE) && (
            <p className="hint">
              Bạn chỉ có quyền xem kết nối vận chuyển. Sửa, thay khóa, URL webhook cần quyền "Quản lý kết nối vận
              chuyển" (Chủ, Quản lý).
            </p>
          )}
          {api && manage && (
            <section className="card" aria-label="Khóa API">
              <div className="row-between">
                <h2>Khóa API</h2>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setRekey(true);
                  }}
                >
                  {a.hasCredentials ? "Thay khóa" : "Nhập khóa"}
                </Button>
              </div>
              <p>{a.hasCredentials ? "Đã lưu khóa" : "Chưa có khóa: tài khoản ở trạng thái Nháp"}</p>
              <p className="hint">
                Khóa không bao giờ hiện lại. "Thay khóa" mở hộp nhập khóa mới (ô trống), lưu xong tự kiểm tra kết nối.
              </p>
              {a.needsRewrap && (
                <div className="box box-soft small" style={{ marginTop: 8 }}>
                  <b>Khóa đang mã hóa bằng khóa cũ của hệ thống.</b> Nhập lại khóa (Thay khóa) để mã hóa bằng khóa mới;
                  tài khoản vẫn gửi đơn bình thường.
                </div>
              )}
            </section>
          )}
          {a.webhookUrl !== undefined && a.webhookUrl !== "" && perms.can(PERM_MANAGE) && (
            <WebhookCard url={a.webhookUrl} carrier={carrierName(a.carrierKey)} />
          )}
          {api && <LocationsPanel account={a} manage={manage} canReadUnits={perms.can("customer.read")} />}
        </div>
        <div className="stack">
          {api && manage && a.hasCredentials && <CheckCard a={a} checking={checking} />}
          {api && caps !== null && (
            <section className="card" aria-label="Hãng này làm được">
              <h2>Hãng này làm được</h2>
              <ul className="small caps">
                {caps.map((l) => (
                  <li key={l}>
                    {l.includes(": ") ? (
                      <>
                        {l.slice(0, l.indexOf(": ") + 2)}
                        <b>{l.slice(l.indexOf(": ") + 2)}</b>
                      </>
                    ) : (
                      l
                    )}
                  </li>
                ))}
              </ul>
              <p className="hint">Nút trên đơn ẩn/hiện theo danh sách này; máy chủ vẫn kiểm.</p>
            </section>
          )}
          {manage && <StatusCard a={a} />}
          {perms.can("fulfillment.settings.manage") && (
            <PickupPanel warehouseId={a.warehouseId} warehouseName={warehouse || "kho"} />
          )}
        </div>
      </div>
      {rekey && (
        <CredentialsDialog
          account={a}
          onClose={() => {
            setRekey(false);
          }}
        />
      )}
    </>
  );
}

function WebhookCard({ url, carrier }: { url: string; carrier: string }) {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  return (
    <section className="card" aria-label="Webhook của hãng">
      <h2>URL nhận tin của hãng (webhook)</h2>
      <div className="copy" style={{ marginTop: 8 }}>
        <input className="input" readOnly value={url} aria-label="URL webhook" />
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            navigator.clipboard.writeText(url).then(
              () => {
                setCopied("ok");
              },
              () => {
                setCopied("fail");
              },
            );
          }}
        >
          Sao chép
        </Button>
      </div>
      {copied !== null && (
        <span className="small" role="status">
          {copied === "ok" ? "Đã sao chép." : "Trình duyệt không cho sao chép; chọn ô rồi sao chép tay."}
        </span>
      )}
      <p className="hint">
        Dán URL này vào trang quản lý của {carrier}. Tin của hãng chỉ là tín hiệu: CRM luôn hỏi lại hãng trước khi đổi
        trạng thái. Chỉ người có quyền quản lý kết nối thấy URL.
      </p>
    </section>
  );
}

export function CarrierAccountDetail() {
  const { id = "" } = useParams();
  const accounts = useAccounts();
  const perms = usePerms();
  const warehouses = useWarehouses();
  const a = accounts.data?.find((x) => x.id === id);
  // Chưa biết quyền hay tên kho thì chưa vẽ (không vẽ bảng chỉ đọc rồi mới hiện ô sửa).
  const ready = perms.loaded && !warehouses.isPending;
  return (
    <div className="carriers">
      <div className="page-h">
        <div className="grow">
          <p className="crumb">
            <Link to="/settings/carriers">Kết nối vận chuyển</Link> / Tài khoản
          </p>
          <h1 className="wrap-any">{a?.name ?? "Tài khoản hãng"}</h1>
          {a !== undefined && (
            <p className="sub">{`${carrierName(a.carrierKey)} · ${a.mode === "api" ? "API" : "Nhập mã tay"}`}</p>
          )}
        </div>
      </div>
      {accounts.isError && (
        <div className="box box-err" role="alert">
          {errorMessage(accounts.error)}
        </div>
      )}
      {(accounts.isPending || (!ready && !accounts.isError)) && <p className="muted">Đang tải…</p>}
      {accounts.isSuccess && ready && a === undefined && (
        <p className="muted">Không có tài khoản hãng này, hoặc bạn không được xem.</p>
      )}
      {a !== undefined && ready && <Detail a={a} />}
    </div>
  );
}
