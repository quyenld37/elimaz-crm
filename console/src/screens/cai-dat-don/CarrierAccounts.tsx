// Khối "Kết nối dịch vụ vận chuyển": tài khoản SPX của shop, các hãng khác khóa. Khóa kết nối chỉ ghi: gõ ở ô mật
// khẩu, gửi xong xóa khỏi màn, không đọc lại được; không đưa vào cache, bộ nhớ trình duyệt hay log.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { KeyRound, PlugZap, Plus, Truck, TriangleAlert, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import {
  checkCarrierAccount,
  createCarrierAccount,
  getWarehousePickup,
  listCarrierAccounts,
  listWarehouses,
  putCarrierCredentials,
  setCarrierAccountStatus,
  updateCarrierAccount,
  type CarrierAccount,
  type CreateCarrierAccountRequest,
  type Warehouse,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  EmptyBlock,
  ErrorBlock,
  INPUT,
  LoadingLines,
  LockedItems,
  PickField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  failToast,
  formatDateTime,
  isConflict,
  usePerms,
  type Hue,
} from "../../shared/khung";
import { CarrierAreas } from "./CarrierAreas";

const LOCKED_CARRIERS = ["GHN", "Viettel Post", "J&T Express", "EMS", "Best Express", "VNPost", "Ahamove", "Grab"];
const STATUS: Readonly<Record<CarrierAccount["status"], { text: string; hue: Hue }>> = {
  draft: { text: "Chưa kiểm tra", hue: "gray" },
  checking: { text: "Đang kiểm tra", hue: "amber" },
  active: { text: "Đã kết nối", hue: "green" },
  auth_failed: { text: "Sai khóa", hue: "red" },
  paused: { text: "Tạm dừng", hue: "orange" },
  revoked: { text: "Đã ngắt", hue: "gray" },
  disabled: { text: "Đã ngắt", hue: "gray" },
};
/** Đợi kết quả kiểm: hỏi lại sau mỗi nhịp, quá số nhịp thì thôi. */
const POLL_MS = 1_500;
const MAX_POLLS = 20;
/** Chủ đề máy chủ báo khi tài khoản hãng đổi (fulfillment.accountSignalTopic). */
const ACCOUNTS = queryKey("fulfillment.carrier_account", "list");

/** Danh sách luôn được đọc lại sau mỗi lần bấm, nên người khác vừa đổi thì chỉ cần bấm lại. */
const conflictText = (e: unknown) =>
  isConflict(e) ? "Tài khoản này vừa đổi ở chỗ khác. Đã tải bản mới, xem lại rồi bấm lại." : e;

/** Kết quả lần kiểm gần nhất, chỉ từ mã của máy chủ. */
function checkText(a: CarrierAccount): string | null {
  const code = a.lastCheckResult;
  if (code === undefined) return null;
  if (code === "ok") return "Đã kết nối";
  if (code === "spx_credentials" || code === "spx_no_credentials") return "SPX không nhận khóa này";
  if (a.status === "auth_failed") return `SPX không nhận khóa này (mã ${code})`;
  return `Chưa kiểm được với SPX (mã ${code})`;
}

export function CarrierAccounts() {
  const qc = useQueryClient();
  const { can } = usePerms();
  const manage = can("fulfillment.carrier_accounts.manage");
  const [adding, setAdding] = useState(false);
  const [rekey, setRekey] = useState<CarrierAccount | null>(null);
  /** Tài khoản đang chờ kết quả kiểm, kèm giờ kiểm trước đó để biết khi nào có kết quả mới. */
  const [waiting, setWaiting] = useState<{ id: string; before: string | undefined; polls: number } | null>(null);
  const accounts = useQuery({
    queryKey: ACCOUNTS,
    queryFn: () => unwrap(listCarrierAccounts({ query: { limit: 100 } })),
  });
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const reload = () => void qc.invalidateQueries({ queryKey: ACCOUNTS });
  const list = accounts.data?.items.filter((a) => a.carrierKey === "spx") ?? [];
  const connected = list.find((a) => a.status === "active");

  const watched = waiting === null ? undefined : list.find((a) => a.id === waiting.id);
  const answered = watched !== undefined && watched.status !== "checking" && watched.lastCheckAt !== waiting?.before;
  const { refetch } = accounts;
  useEffect(() => {
    if (waiting === null) return;
    if (answered) {
      const text = checkText(watched) ?? "Đã kiểm xong";
      if (watched.lastCheckResult === "ok") toast.success(`${watched.name}: ${text}`);
      else failToast(watched.name, text);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- báo kết quả một lần rồi thôi đợi
      setWaiting(null);
      return;
    }
    if (waiting.polls >= MAX_POLLS) {
      toast.info("Chưa có kết quả kiểm", { description: "Xem lại trạng thái của tài khoản sau ít phút." });
      setWaiting(null);
      return;
    }
    const t = setTimeout(() => {
      void refetch();
      setWaiting({ ...waiting, polls: waiting.polls + 1 });
    }, POLL_MS);
    return () => {
      clearTimeout(t);
    };
  }, [waiting, answered, watched, refetch]);

  const check = useWriteAction((key, id: string) =>
    unwrap(checkCarrierAccount({ path: { id }, headers: { "Idempotency-Key": key } })),
  );
  const makeDefault = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(
      updateCarrierAccount({
        path: { id: b.id },
        body: { version: b.version, isDefaultForWarehouse: true },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const status = useWriteAction((key, b: { id: string; version: number; status: "active" | "paused" }) =>
    unwrap(
      setCarrierAccountStatus({
        path: { id: b.id },
        body: { status: b.status, version: b.version },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const busy = check.pending || makeDefault.pending || status.pending;

  const onCheck = async (a: CarrierAccount) => {
    const r = await check.run(a.id);
    if (!r.ok) {
      failToast(`Chưa kiểm được ${a.name}`, r.error);
      return;
    }
    setWaiting({ id: a.id, before: a.lastCheckAt, polls: 0 });
    reload();
  };
  const onDefault = async (a: CarrierAccount) => {
    const r = await makeDefault.run({ id: a.id, version: a.version });
    if (r.ok) toast.success(`${a.name} là tài khoản mặc định của kho`);
    else failToast("Chưa đặt được mặc định", conflictText(r.error));
    reload();
  };
  const onStatus = async (a: CarrierAccount, to: "active" | "paused") => {
    const r = await status.run({ id: a.id, version: a.version, status: to });
    if (!r.ok) failToast(to === "paused" ? "Chưa tạm dừng được" : "Chưa bật lại được", conflictText(r.error));
    else if (to === "paused")
      toast.success(`Đã tạm dừng ${a.name}`, {
        description: "Không gửi đơn mới qua tài khoản này. Đơn đang đi vẫn cập nhật.",
      });
    else toast.success(`Đã bật lại ${a.name}`);
    reload();
  };

  return (
    <Section
      title="Kết nối dịch vụ vận chuyển"
      className="flex flex-col gap-3"
      aside={
        manage && (
          <Button
            size="sm"
            className="max-md:h-11"
            disabled={warehouses.data === undefined}
            onClick={() => {
              setAdding(true);
            }}
          >
            <Plus /> Thêm tài khoản SPX
          </Button>
        )
      }
    >
      {accounts.data === undefined && accounts.isError ? (
        <ErrorBlock error={accounts.error} what="tài khoản hãng" onRetry={() => void refetch()} />
      ) : accounts.isPending ? (
        <LoadingLines />
      ) : list.length === 0 ? (
        <EmptyBlock icon={Truck} title="Chưa nối tài khoản SPX" text="Nối xong mới gửi đơn sang hãng được." />
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.map((a) => {
            const checking = waiting?.id === a.id || a.status === "checking";
            const result = checkText(a);
            const warehouse = warehouses.data?.find((w) => w.id === a.warehouseId);
            const off = a.status === "revoked" || a.status === "disabled";
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-3 p-3">
                <div className="min-w-0 flex-1 basis-64">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold break-words">{a.name}</span>
                    <StatusBadge hue={STATUS[a.status].hue}>{STATUS[a.status].text}</StatusBadge>
                    {a.isDefaultForWarehouse && <StatusBadge hue="sky">Mặc định của kho</StatusBadge>}
                  </div>
                  <div className="text-small text-foreground-mid">
                    Kho lấy hàng: {warehouse?.name ?? "không rõ"} · {a.hasCredentials ? "Đã có khóa" : "Chưa có khóa"} ·{" "}
                    {a.lastCheckAt === undefined ? "Chưa kiểm lần nào" : `Kiểm ${formatDateTime(a.lastCheckAt)}`}
                  </div>
                  {result !== null && a.lastCheckResult !== "ok" && (
                    <div className="text-small text-destructive">{result}</div>
                  )}
                  <PickupWarning warehouse={warehouse} />
                </div>
                {manage && !off && (
                  <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:h-11 max-md:[&>*]:flex-1">
                    {a.hasCredentials && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || waiting !== null}
                        onClick={() => void onCheck(a)}
                      >
                        {checking ? <Spinner /> : <PlugZap />} Kiểm tra kết nối
                      </Button>
                    )}
                    {a.status === "active" && !a.isDefaultForWarehouse && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => void onDefault(a)}>
                        Đặt mặc định
                      </Button>
                    )}
                    {a.status === "active" && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => void onStatus(a, "paused")}>
                        Tạm dừng
                      </Button>
                    )}
                    {a.status === "paused" && (
                      <Button variant="outline" size="sm" disabled={busy} onClick={() => void onStatus(a, "active")}>
                        Bật lại
                      </Button>
                    )}
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        setRekey(a);
                      }}
                    >
                      <KeyRound /> Đổi khóa
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {connected !== undefined && <CarrierAreas accountId={connected.id} manage={manage} />}
      {accounts.data?.nextCursor !== undefined && (
        <p className="text-small text-muted-foreground">Còn tài khoản khác chưa hiện ở đây.</p>
      )}
      <LockedItems items={LOCKED_CARRIERS} />
      {adding && warehouses.data !== undefined && (
        <AddAccount
          warehouses={warehouses.data.filter((w) => w.status === "active")}
          onClose={() => {
            setAdding(false);
          }}
          onDone={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
      {rekey !== null && (
        <ChangeKey
          account={rekey}
          onClose={() => {
            setRekey(null);
          }}
          onDone={() => {
            setRekey(null);
            reload();
          }}
        />
      )}
    </Section>
  );
}

/** SPX cần địa chỉ lấy hàng của kho. Chỉ người đổi được cài đặt của shop đọc được địa chỉ này. */
function PickupWarning({ warehouse }: { warehouse: Warehouse | undefined }) {
  const { can } = usePerms();
  const id = warehouse?.id ?? "";
  const pickup = useQuery({
    queryKey: queryKey("inventory.pickup", id),
    enabled: id !== "" && can("shop.settings.manage"),
    queryFn: () => unwrap(getWarehousePickup({ path: { id } })),
  });
  if (pickup.data === undefined || (pickup.data.wardCode ?? "") !== "") return null;
  return (
    <div className="mt-1 flex items-start gap-2 rounded-lg bg-st-amber-bg px-2 py-1.5 text-small text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        Kho chưa có địa chỉ lấy hàng.{" "}
        <Link to={`/cai-dat/chung?kho=${id}#dia-chi-lay-hang`} className="font-semibold underline">
          Nhập ở Cài đặt chung
        </Link>
      </span>
    </div>
  );
}

/** Hai ô của khóa kết nối SPX. Người gọi giữ state và xóa ngay sau khi gửi. */
function useKeys() {
  const [userId, setUserId] = useState("");
  const [secret, setSecret] = useState("");
  const [tried, setTried] = useState(false);
  const idError = /^\d+$/u.test(userId.trim()) ? undefined : "Nhập User ID bằng số, lấy ở trang đối tác SPX";
  const secretError = secret.trim() === "" ? "Dán User Secret" : undefined;
  return {
    valid: idError === undefined && secretError === undefined,
    take: () => ({ user_id: userId.trim(), user_secret: secret.trim() }),
    clear: () => {
      setUserId("");
      setSecret("");
      setTried(false);
    },
    check: () => {
      setTried(true);
    },
    fields: (
      <>
        <Field className="gap-1.5" data-invalid={tried && idError !== undefined}>
          <FieldLabel htmlFor="spx-user-id">User ID *</FieldLabel>
          <Input
            id="spx-user-id"
            className={INPUT}
            inputMode="numeric"
            autoComplete="off"
            placeholder="VD: 1234567"
            maxLength={20}
            aria-invalid={tried && idError !== undefined}
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
            }}
          />
          {tried && idError !== undefined && <FieldError>{idError}</FieldError>}
        </Field>
        <Field className="gap-1.5" data-invalid={tried && secretError !== undefined}>
          <FieldLabel htmlFor="spx-secret">Khóa kết nối (User Secret) *</FieldLabel>
          <Input
            id="spx-secret"
            type="password"
            className={INPUT}
            autoComplete="new-password"
            placeholder="Dán khóa SPX cấp"
            maxLength={4096}
            aria-invalid={tried && secretError !== undefined}
            value={secret}
            onChange={(e) => {
              setSecret(e.target.value);
            }}
          />
          {tried && secretError !== undefined && <FieldError>{secretError}</FieldError>}
        </Field>
      </>
    ),
  };
}

function AddAccount({
  warehouses,
  onClose,
  onDone,
}: {
  warehouses: readonly Warehouse[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [warehouseId, setWarehouseId] = useState(warehouses[0]?.id ?? "");
  const [tried, setTried] = useState(false);
  const keys = useKeys();
  const save = useWriteAction((key, body: CreateCarrierAccountRequest) =>
    unwrap(createCarrierAccount({ body, headers: { "Idempotency-Key": key } })),
  );
  const submit = async () => {
    if (save.pending) return;
    setTried(true);
    keys.check();
    if (name.trim() === "" || warehouseId === "" || !keys.valid) return;
    const sent = save.run({
      carrierKey: "spx",
      mode: "api",
      name: name.trim(),
      warehouseId,
      credentials: keys.take(),
    });
    keys.clear();
    setTried(false);
    const r = await sent;
    if (!r.ok) return;
    toast.success("Đã thêm tài khoản SPX", { description: "Bấm Kiểm tra kết nối để dùng được." });
    onDone();
  };
  return (
    <KeyPopup
      icon={Truck}
      title="Thêm tài khoản SPX"
      text="Khóa lưu xong không xem lại được."
      save={save}
      onClose={onClose}
      onSave={submit}
    >
      <Field className="gap-1.5" data-invalid={tried && name.trim() === ""}>
        <FieldLabel htmlFor="spx-ten">Tên tài khoản *</FieldLabel>
        <Input
          id="spx-ten"
          className={INPUT}
          autoComplete="off"
          placeholder="VD: SPX shop chính"
          maxLength={120}
          aria-invalid={tried && name.trim() === ""}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        {tried && name.trim() === "" && <FieldError>Nhập tên tài khoản</FieldError>}
      </Field>
      <PickField
        label="Kho lấy hàng *"
        empty="Chọn kho"
        value={warehouseId}
        options={warehouses}
        disabled={save.pending}
        onChange={setWarehouseId}
        className="max-md:data-[size=default]:h-11"
      />
      {keys.fields}
    </KeyPopup>
  );
}

interface KeyPopupProps {
  icon: LucideIcon;
  title: string;
  text: string;
  save: { pending: boolean; error: unknown };
  onClose: () => void;
  onSave: () => Promise<void>;
  children: ReactNode;
}

/** Hộp có ô khóa: gửi hỏng thì ô khóa đã xóa, nên câu báo nhắc nhập lại. */
function KeyPopup({ icon, title, text, save, onClose, onSave, children }: KeyPopupProps) {
  const run = () => void onSave();
  const failed = save.error === null ? null : `${errorMessage(save.error)}. Nhập lại khóa rồi bấm Lưu.`;
  return (
    <Popup icon={icon} title={title} text={text} busy={save.pending} onClose={onClose}>
      <PopupBody className="gap-3" onEnter={run}>
        {children}
        {failed !== null && <PopupError>{failed}</PopupError>}
      </PopupBody>
      <PopupFooter confirm="Lưu" busy={save.pending} onCancel={onClose} onConfirm={run} />
    </Popup>
  );
}

function ChangeKey({ account, onClose, onDone }: { account: CarrierAccount; onClose: () => void; onDone: () => void }) {
  const keys = useKeys();
  const save = useWriteAction((key, b: { id: string; credentials: Record<string, string> }) =>
    unwrap(
      putCarrierCredentials({
        path: { id: b.id },
        body: { credentials: b.credentials },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const submit = async () => {
    if (save.pending) return;
    keys.check();
    if (!keys.valid) return;
    const sent = save.run({ id: account.id, credentials: keys.take() });
    keys.clear();
    const r = await sent;
    if (!r.ok) return;
    toast.success(`Đã đổi khóa của ${account.name}`, { description: "Bấm Kiểm tra kết nối để dùng được." });
    onDone();
  };
  return (
    <KeyPopup
      icon={KeyRound}
      title="Đổi khóa kết nối"
      text={account.name}
      save={save}
      onClose={onClose}
      onSave={submit}
    >
      {keys.fields}
    </KeyPopup>
  );
}
