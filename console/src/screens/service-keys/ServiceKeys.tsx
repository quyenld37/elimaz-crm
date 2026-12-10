// Màn Khóa dịch vụ /website/khoa-dich-vu (kế hoạch M5 Task 208, M5-25; mockup docs/mockups/m5/service-keys.html trạng
// thái A–D; HV13; ADR-18). Khóa để website gọi CRM: danh sách chỉ có tiền tố; khóa đầy đủ (trường secret của câu trả lời
// 201) chỉ nằm trong state của hộp "Đã tạo khóa", đóng hộp là mất — không vào localStorage, sessionStorage, bộ đệm
// React Query hay console. Gửi lại cùng khóa chống trùng (mạng rớt) → 409 already_processed: không hiện lại được.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { createServiceKey, listServiceKeys, revokeServiceKey, type ServiceKey } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import {
  ActionMenu,
  Button,
  DataTable,
  Dialog,
  Notice,
  PageHeader,
  Stack,
  StatusChip,
  confirm,
  useConflict,
  type DataColumn,
} from "../../ui";
import {
  KEY_PERMISSIONS,
  MAX_NAME,
  fullDate,
  keyStatus,
  parseCidrs,
  permChips,
  prefixText,
  validateCreate,
} from "./serviceKeyRules";
import "./service-keys.css";

export const KEYS_KEY = queryKey("identity.service_key", "list");

const isCode = (e: unknown, status: number, code: string) =>
  e instanceof ApiError && e.status === status && e.code === code;

const COLUMNS = (onRevoke: (k: ServiceKey) => void): readonly DataColumn<ServiceKey>[] => [
  {
    key: "name",
    header: "Tên",
    phone: "title",
    grow: true,
    cell: (k) => (
      <div className="stack-sm sk-name">
        <b className="clamp2 wrap-any" title={k.name}>
          {k.name}
        </b>
        <span className="small muted">Tạo {fullDate(k.createdAt)}</span>
      </div>
    ),
  },
  {
    key: "prefix",
    header: "Tiền tố",
    kind: "date",
    cell: (k) => <span className="code wrap-any">{prefixText(k)}</span>,
  },
  {
    key: "perms",
    header: "Quyền",
    cell: (k) => (
      <div className="perms">
        {permChips(k.permissions).map((c) => (
          <span key={c} className="chip">
            {c}
          </span>
        ))}
      </div>
    ),
  },
  {
    key: "ips",
    header: "IP được gọi",
    kind: "date",
    cell: (k) => (
      <span className="small num wrap-any">
        {k.allowedCidrs.length === 0 ? "Mọi địa chỉ" : k.allowedCidrs.join(", ")}
      </span>
    ),
  },
  {
    key: "lastUsed",
    // Cột ngắn (giờ, chip, nút) vừa nội dung, một dòng; bề ngang còn lại cho các cột chữ.
    header: "Lần dùng cuối",
    kind: "date",
    cell: (k) =>
      k.lastUsedAt === undefined ? (
        <span className="small muted">Chưa dùng</span>
      ) : (
        <span className="small num">{shortTime(k.lastUsedAt).replace(" ", " · ")}</span>
      ),
  },
  {
    key: "status",
    header: "Trạng thái",
    phone: "badge",
    kind: "date",
    cell: (k) => {
      const st = keyStatus(k);
      return <StatusChip tone={st.tone}>{st.text}</StatusChip>;
    },
  },
  {
    key: "act",
    header: <span className="sr-only">Thao tác</span>,
    phone: "value",
    kind: "date",
    cell: (k) =>
      k.revokedAt !== undefined ? null : (
        <ActionMenu
          label={`Thao tác với khóa ${k.name}`}
          items={[
            {
              label: "Thu hồi khóa…",
              danger: true,
              onSelect: () => {
                onRevoke(k);
              },
            },
          ]}
        />
      ),
  },
];

function CreateKeyDialog({
  onClose,
  onCreated,
  onReplayed,
}: {
  onClose: () => void;
  onCreated: (name: string, secret: string) => void;
  onReplayed: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [perms, setPerms] = useState<string[]>(KEY_PERMISSIONS.filter((p) => p.byDefault).map((p) => p.key));
  const [ips, setIps] = useState("");
  const [touched, setTouched] = useState(false);
  const create = useWriteAction((key: string, body: { name: string; permissions: string[]; allowedCidrs: string[] }) =>
    unwrap(createServiceKey({ body, headers: { "Idempotency-Key": key } })),
  );
  const errs = validateCreate({ name, perms, ips });
  const bad = Object.keys(errs).length > 0;
  const show = (field: keyof typeof errs) => (touched || field !== "name" ? errs[field] : undefined);

  const submit = async () => {
    const parsed = parseCidrs(ips);
    if (bad || "error" in parsed) return;
    // Giữ đúng thứ tự quyền của danh sách (thân giống nhau thì dùng lại khóa chống trùng khi bấm lại).
    const permissions = KEY_PERMISSIONS.map((p) => p.key).filter((k) => perms.includes(k));
    const r = await create.run({ name: name.trim(), permissions, allowedCidrs: parsed.cidrs });
    if (r.ok) onCreated(r.data.name, r.data.secret);
    else if (isCode(r.error, 409, "already_processed")) onReplayed(name.trim());
  };

  const replayed = isCode(create.error, 409, "already_processed");
  return (
    <Dialog
      busy={create.pending}
      title="Tạo khóa dịch vụ"
      open
      closeButton
      onClose={onClose}
      footer={
        <>
          <Button variant="text" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="primary"
            disabled={bad || create.pending}
            onClick={() => {
              void submit();
            }}
          >
            {create.pending ? "Đang tạo…" : "Tạo khóa"}
          </Button>
        </>
      }
    >
      <div className="sk-dlg">
        <label className="field">
          <span>Tên khóa *</span>
          <input
            className="input"
            aria-label="Tên khóa"
            value={name}
            maxLength={MAX_NAME + 20}
            aria-invalid={show("name") !== undefined}
            onChange={(e) => {
              setName(e.target.value);
              setTouched(true);
            }}
          />
          {show("name") === undefined ? (
            <span className="hint">1–80 ký tự; ghi khóa dùng ở đâu để sau này biết thu hồi khóa nào.</span>
          ) : (
            <span className="hint err-text">{show("name")}</span>
          )}
        </label>
        <fieldset className="perm-d">
          <legend className="label">Quyền của khóa *</legend>
          {KEY_PERMISSIONS.map((p) => (
            <label key={p.key} className="perm">
              <input
                type="checkbox"
                checked={perms.includes(p.key)}
                onChange={(e) => {
                  const on = e.target.checked;
                  setPerms((cur) => (on ? [...cur, p.key] : cur.filter((x) => x !== p.key)));
                }}
              />
              <span>
                <b>{p.label}</b>
                {p.hint !== undefined && (
                  <>
                    <br />
                    <span className="small muted">{p.hint}</span>
                  </>
                )}
              </span>
            </label>
          ))}
          {show("perms") !== undefined && <p className="hint err-text">{show("perms")}</p>}
        </fieldset>
        <label className="field">
          <span>IP được gọi</span>
          <textarea
            className="input"
            aria-label="IP được gọi"
            value={ips}
            placeholder="Để trống: mọi địa chỉ. Mỗi dòng một địa chỉ hoặc dải, ví dụ 13.140.64.56/32"
            aria-invalid={show("ips") !== undefined}
            onChange={(e) => {
              setIps(e.target.value);
            }}
          />
          {show("ips") === undefined ? (
            <span className="hint">Nên giới hạn đúng địa chỉ máy chủ website.</span>
          ) : (
            <span className="hint err-text">{show("ips")}</span>
          )}
        </label>
        {create.message !== null && !replayed && <Notice tone="err">{create.message}</Notice>}
      </div>
    </Dialog>
  );
}

function SecretDialog({ name, secret, onClose }: { name: string; secret: string; onClose: () => void }) {
  const [copied, setCopied] = useState<"ok" | "fail" | null>(null);
  const copy = () => {
    // clipboard thiếu (trang không an toàn) → lỗi trong then, báo "chưa chép được".
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(secret))
      .then(
        () => {
          setCopied("ok");
        },
        () => {
          setCopied("fail");
        },
      );
  };
  return (
    <Dialog
      open
      title={`Đã tạo khóa "${name}"`}
      closeButton={false}
      onClose={() => {
        // Esc hoặc bấm nền: hỏi lại, vì đóng là không xem lại được khóa (mockup mục 9).
        void confirm({
          title: "Bạn đã chép khóa chưa?",
          body: "Đóng hộp này là không xem lại được khóa. Nếu chưa chép: ở lại, hoặc thu hồi khóa và tạo khóa mới.",
          cancelLabel: "Ở lại chép khóa",
          confirmLabel: "Đóng, không xem lại được",
          tone: "warn",
        }).then((yes) => {
          if (yes) onClose();
        });
      }}
      footer={
        <Button variant="primary" onClick={onClose}>
          Tôi đã chép, đóng
        </Button>
      }
    >
      <div className="sk-dlg">
        <div className="once">
          <p>
            <b className="err-text">Khóa chỉ hiện một lần này.</b> Chép ngay và dán vào cấu hình của website (biến{" "}
            <span className="code">CRM_SERVICE_KEY</span>). Đóng hộp này là không xem lại được; CRM chỉ giữ dấu băm của
            khóa.
          </p>
          <div className="copy">
            <input
              className="input"
              readOnly
              autoComplete="off"
              spellCheck={false}
              aria-label="Khóa dịch vụ"
              value={secret}
              onFocus={(e) => {
                e.target.select();
              }}
            />
            <Button variant="primary" onClick={copy}>
              Chép
            </Button>
          </div>
          {copied === "ok" && <p className="small ok-text">Đã chép vào bộ nhớ tạm.</p>}
          {copied === "fail" && (
            <p className="small err-text">Chưa chép được. Bấm vào ô khóa, chọn hết rồi chép bằng tay.</p>
          )}
        </div>
        <p className="hint">
          Màn hình không lưu khóa vào trình duyệt. Nếu lỡ đóng trước khi chép: thu hồi khóa này và tạo khóa mới.
        </p>
      </div>
    </Dialog>
  );
}

function RevokeDialog({
  k,
  onClose,
  onDone,
  onConflict,
}: {
  k: ServiceKey;
  onClose: () => void;
  onDone: () => void;
  onConflict: (err: unknown) => void;
}) {
  const revoke = useWriteAction((key: string, b: { id: string; version: number }) =>
    unwrap(revokeServiceKey({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );
  const go = async () => {
    const r = await revoke.run({ id: k.id, version: k.version });
    if (r.ok) onDone();
    else if (isCode(r.error, 409, "version_conflict")) onConflict(r.error);
  };
  return (
    <Dialog
      busy={revoke.pending}
      open
      title="Thu hồi khóa này?"
      closeButton
      onClose={onClose}
      footer={
        <>
          <Button variant="text" onClick={onClose}>
            Đóng
          </Button>
          <Button
            variant="danger"
            disabled={revoke.pending}
            onClick={() => {
              void go();
            }}
          >
            {revoke.pending ? "Đang thu hồi…" : "Thu hồi khóa"}
          </Button>
        </>
      }
    >
      <p>
        <b className="wrap-any">{k.name}</b> · <span className="code">{prefixText(k)}</span>
      </p>
      <p>
        Trong vài giây, mọi lần gọi bằng khóa này bị từ chối: website dùng khóa này sẽ không đọc được sản phẩm, không
        gửi được đơn. <b>Không mở lại được</b>; muốn dùng tiếp thì tạo khóa mới.
      </p>
      {revoke.message !== null && <Notice tone="err">{revoke.message}</Notice>}
    </Dialog>
  );
}

export function ServiceKeys() {
  const qc = useQueryClient();
  const keys = useQuery({ queryKey: KEYS_KEY, queryFn: () => unwrap(listServiceKeys()) });
  const [creating, setCreating] = useState(false);
  // Khóa vừa tạo: chỉ trong state này, đóng hộp là xóa.
  const [created, setCreated] = useState<{ name: string; secret: string } | null>(null);
  const [replayed, setReplayed] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<ServiceKey | null>(null);
  const conflict = useConflict();
  const reload = () => {
    void qc.invalidateQueries({ queryKey: KEYS_KEY });
  };

  const all = keys.data ?? [];
  const createBtn = (
    <Button
      variant="primary"
      onClick={() => {
        setReplayed(null);
        setCreating(true);
      }}
    >
      + Tạo khóa
    </Button>
  );

  return (
    <div className="service-keys">
      <Stack gap="lg">
        <PageHeader
          title="Khóa dịch vụ"
          crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Khóa dịch vụ" }]}
          meta="Khóa để website gọi CRM, mỗi khóa chỉ có quyền website cần. Khóa đầy đủ chỉ hiện một lần lúc tạo; danh sách chỉ giữ tiền tố."
          actions={createBtn}
        />

        {replayed !== null && (
          <div role="alert">
            <Notice
              tone="err"
              title="Khóa đã được tạo ở lần bấm trước, không hiện lại được."
              action={{
                label: "Về danh sách",
                onClick: () => {
                  setReplayed(null);
                },
              }}
            >
              Mạng chập chờn nên màn hình gửi lại; CRM không tạo khóa thứ hai. Nếu bạn chưa kịp chép khóa: thu hồi khóa
              &quot;{replayed}&quot; trong danh sách rồi tạo khóa mới.
            </Notice>
          </div>
        )}
        {keys.isError && <Notice tone="err">{errorMessage(keys.error)}</Notice>}
        {keys.isPending && <p className="muted">Đang tải…</p>}
        {keys.isSuccess && all.length === 0 && (
          <div className="empty">
            <h2>Chưa có khóa nào</h2>
            <p className="muted">Website chưa nối được CRM. Tạo một khóa rồi dán vào cấu hình website.</p>
            {createBtn}
          </div>
        )}
        {keys.isSuccess && all.length > 0 && (
          <Stack gap="sm">
            <DataTable
              caption="Khóa dịch vụ"
              columns={COLUMNS((x) => {
                setRevoking(x);
              })}
              rows={all}
              rowKey={(k) => k.id}
              rowClass={(k) => (k.revokedAt !== undefined ? "is-muted" : undefined)}
            />
          </Stack>
        )}

        {creating && (
          <CreateKeyDialog
            onClose={() => {
              setCreating(false);
            }}
            onCreated={(name, secret) => {
              setCreating(false);
              setCreated({ name, secret });
              reload();
            }}
            onReplayed={(name) => {
              setCreating(false);
              setReplayed(name);
              reload();
            }}
          />
        )}
        {created !== null && (
          <SecretDialog
            name={created.name}
            secret={created.secret}
            onClose={() => {
              setCreated(null);
            }}
          />
        )}
        {revoking !== null && (
          <RevokeDialog
            k={revoking}
            onClose={() => {
              setRevoking(null);
            }}
            onDone={() => {
              setRevoking(null);
              reload();
            }}
            onConflict={(err) => {
              setRevoking(null);
              void qc.refetchQueries({ queryKey: KEYS_KEY });
              void conflict.handle(err, {
                what: "khóa này",
                onReload: async () => {
                  await qc.refetchQueries({ queryKey: KEYS_KEY });
                },
              });
            }}
          />
        )}
      </Stack>
    </div>
  );
}
