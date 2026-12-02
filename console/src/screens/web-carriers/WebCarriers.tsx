// Thẻ "Hãng trên website" ở cuối màn Kết nối vận chuyển (kế hoạch M5 Task 208, M5-25; mockup
// docs/mockups/m5/web-carriers.html trạng thái A, B, C; HV09–HV12). Bật hiện và thứ tự là cờ showOnWeb, webSort của
// từng tài khoản hãng: bật/ẩn lưu ngay từng tài khoản (updateCarrierAccount của M3), đổi thứ tự lưu cả danh sách một
// lần (reorderWebCarriers, Task 488, giữ version cài đặt); hãng chọn sẵn và phí dự phòng có nút Lưu riêng
// (saveWebCarrierSettings của Task 198, giữ version). Số vận đơn 30 ngày (cả hãng chưa hiện) và người, giờ lưu cuối
// lấy từ getWebCarrierSettings. W15 (ux-2911): "Hãng trên web" là trang riêng 2 cột (WebCarriersPage): trái là hãng
// khách thấy (lưu ngay), phải là "Khi khách đặt hàng" (lưu bằng nút). Lỗi 409 hiện bằng hộp useConflict (W13).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  getWebCarrierSettings,
  reorderWebCarriers,
  saveWebCarrierSettings,
  updateCarrierAccount,
  type CarrierAccount,
  type ReorderWebCarriersRequest,
  type SaveWebCarrierSettingsRequest,
  type WebCarrierSettings,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction, type WriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { accountsKey, useAccounts } from "../carriers/carrierData";
import { usePerms } from "../don/orderData";
import { CARRIER_ACCOUNT_TOPIC, carrierName } from "../carriers/carrierRules";
import { formatMoney } from "../products/productRules";
import {
  blockReason,
  formOf,
  isLastActive,
  moveOrder,
  nextWebSort,
  readiness,
  sameForm,
  savedBy,
  shipmentCounts,
  toRequest,
  validateForm,
  webRows,
  type WebForm,
} from "./webCarrierRules";
import "./web-carriers.css";
import { Button, Notice, useConflict } from "../../ui";

/** Cài đặt hãng trên web: chủ đề của tài khoản hãng, nên báo hiệu tài khoản đổi (bật, ẩn, đổi thứ tự) tải lại số. */
export const WEB_SETTINGS_KEY = queryKey(CARRIER_ACCOUNT_TOPIC, "web-settings");

/** Một lệnh ghi cờ hiện trên web của một tài khoản (thân PATCH kèm version đã đọc). */
interface AccountWrite {
  id: string;
  version: number;
  showOnWeb: boolean;
  webSort?: number;
}

/** Version cài đặt chính người này vừa tăng (đổi thứ tự): bản nháp chọn sẵn/phí dựa trên from thì gửi to. */
interface OwnBump {
  from: number;
  to: number;
}

const isConflict = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "version_conflict";

type Notice = { kind: "unpreferred"; name: string } | { kind: "last" } | null;

/** Hai việc shop phải làm trước khi website dùng báo phí của CRM (Task 198): xanh khi đủ, đỏ một câu khi thiếu. */
function Readiness({ carrier, fallback }: { carrier: boolean; fallback: boolean }) {
  const missing = [carrier ? null : "hãng hiện trên website", fallback ? null : "phí dự phòng"].filter(
    (x): x is string => x !== null,
  );
  if (missing.length === 0) {
    return (
      <Notice tone="ok">Website đã dùng được báo phí của CRM: có hãng hiện trên website và có phí dự phòng.</Notice>
    );
  }
  return (
    <Notice tone="err" title={`Còn thiếu: ${missing.join(", ")}.`}>
      Trước khi website dùng báo phí của CRM, cần bật “Hiện trên website” cho ít nhất một hãng đang hoạt động và nhập
      phí dự phòng.
    </Notice>
  );
}

function Row({
  a,
  order,
  shown,
  count,
  preferred,
  manage,
  busy,
  saving,
  first,
  last,
  onToggle,
  onMove,
}: {
  a: CarrierAccount;
  order: number | null;
  shown: boolean;
  count: number | undefined;
  preferred: boolean;
  manage: boolean;
  busy: boolean;
  saving: boolean;
  first: boolean;
  last: boolean;
  onToggle: (a: CarrierAccount, on: boolean) => void;
  onMove: (dir: -1 | 1) => void;
}) {
  const reason = blockReason(a);
  // Không bật được khi không hoạt động; tài khoản không hoạt động mà vẫn đang hiện thì vẫn ẩn được.
  const locked = reason !== null && !shown;
  const carrier = carrierName(a.carrierKey);
  let line;
  if (saving) line = <span className="small muted">Đang lưu…</span>;
  else if (locked) line = <span className={a.status === "auth_failed" ? "small err-text" : "small"}>{reason}</span>;
  else {
    const parts = [carrier, a.status === "active" ? "Đang hoạt động" : "Không hoạt động: khách không thấy"];
    if (count !== undefined) parts.push(`${String(count)} vận đơn trong 30 ngày`);
    line = (
      <span className="small muted">
        {parts.join(" · ")}
        {preferred && (
          <>
            {" · "}
            <b>Chọn sẵn</b>
          </>
        )}
      </span>
    );
  }
  return (
    <div className={locked ? "oitem is-off" : "oitem"}>
      <span className="ord">{order === null ? "–" : String(order)}</span>
      <div className="grow">
        <b className="wrap-any">{a.name}</b>
        <br />
        {line}
      </div>
      {manage && (
        <label className={locked || busy ? "sw is-off" : "sw"}>
          <input
            type="checkbox"
            aria-label={`Hiện trên website: ${a.name}`}
            checked={shown}
            disabled={locked || busy}
            onChange={(e) => {
              onToggle(a, e.target.checked);
            }}
          />{" "}
          Hiện trên website
        </label>
      )}
      {manage && shown && (
        <div className="row">
          <button
            type="button"
            className="ibtn"
            aria-label={`Đưa ${a.name} lên`}
            disabled={first || busy}
            onClick={() => {
              onMove(-1);
            }}
          >
            ↑
          </button>
          <button
            type="button"
            className="ibtn"
            aria-label={`Đưa ${a.name} xuống`}
            disabled={last || busy}
            onClick={() => {
              onMove(1);
            }}
          >
            ↓
          </button>
        </div>
      )}
    </div>
  );
}

/** Bản nháp của form và version của bản cài đặt nó dựa vào (gửi đúng version đã đọc, không lấy bản vừa tải lại ngầm). */
interface Draft {
  form: WebForm;
  version: number;
}

function SettingsForm({
  data,
  choices,
  busy,
  bump,
  save,
  onSaved,
  onConflict,
}: {
  data: WebCarrierSettings;
  choices: readonly CarrierAccount[];
  busy: boolean;
  bump: OwnBump | null;
  save: WriteAction<SaveWebCarrierSettingsRequest, WebCarrierSettings>;
  onSaved: () => void;
  onConflict: (err: unknown, sent: number) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const base = formOf(data);
  const f = draft?.form ?? base;
  const dirty = draft !== null && !sameForm(draft.form, base);
  const errs = validateForm(
    f,
    choices.map((a) => a.id),
  );
  const bad = Object.keys(errs).length > 0;
  const edit = (p: Partial<WebForm>) => {
    save.reset();
    setDraft({ form: { ...f, ...p }, version: draft?.version ?? data.version });
  };
  const submit = async () => {
    // Bản nháp dựa trên version mà chính người này vừa tăng khi đổi thứ tự → gửi version mới (không tự báo 409 cho mình).
    const read = draft?.version ?? data.version;
    const sent = bump !== null && bump.from === read ? bump.to : read;
    const r = await save.run(toRequest(f, sent));
    if (r.ok) {
      setDraft(null);
      onSaved();
    } else if (isConflict(r.error)) {
      setDraft(null);
      save.reset();
      onConflict(r.error, sent);
    }
  };
  const disabled = busy;
  return (
    <div className="stack wc-form">
      <fieldset className="stack-sm">
        <legend className="label">Hãng chọn sẵn ở bước đặt hàng</legend>
        <div className="radios">
          <label className="check">
            <input
              type="radio"
              name="web-preferred"
              checked={f.preferred === ""}
              disabled={disabled}
              onChange={() => {
                edit({ preferred: "" });
              }}
            />
            Không chọn sẵn (website chọn hãng rẻ nhất)
          </label>
          {choices.map((a) => (
            <label key={a.id} className="check">
              <input
                type="radio"
                name="web-preferred"
                checked={f.preferred === a.id}
                disabled={disabled}
                onChange={() => {
                  edit({ preferred: a.id });
                }}
              />
              {a.name}
            </label>
          ))}
        </div>
        {errs.preferred === undefined ? (
          <p className="hint">
            Chỉ chọn được hãng đang hiện trên website. Hãng chọn sẵn đứng đầu và được tích trước; khách vẫn đổi được.
          </p>
        ) : (
          <p className="hint err-text">{errs.preferred}</p>
        )}
      </fieldset>
      <fieldset className="stack-sm">
        <legend className="label">Phí dự phòng</legend>
        <label className="check">
          <input
            type="checkbox"
            checked={f.useFallback}
            disabled={disabled}
            onChange={(e) => {
              edit({ useFallback: e.target.checked });
            }}
          />
          Dùng phí dự phòng khi không hãng nào báo được phí
        </label>
        <div className="unit">
          <input
            className="input"
            inputMode="numeric"
            placeholder="30.000"
            aria-label="Phí dự phòng"
            aria-invalid={errs.fee !== undefined}
            value={f.fee}
            disabled={disabled || !f.useFallback}
            onChange={(e) => {
              edit({ fee: e.target.value });
            }}
          />
          <span>₫ · 0–500.000</span>
        </div>
        {errs.fee === undefined ? (
          <p className="hint">
            Mặc định tắt: hãng nào cũng không báo được phí thì khách thấy &quot;Chưa tính được phí giao hàng, thử lại
            sau&quot; và chưa đặt được. Bật thì khách thấy phí này ghi &quot;ước tính&quot;.
          </p>
        ) : (
          <p className="hint err-text">{errs.fee}</p>
        )}
      </fieldset>
      {save.message !== null && (
        <div className="box box-err" role="alert">
          {save.message}
        </div>
      )}
      <div className="savebar">
        <span className="small muted grow">{dirty ? "Có thay đổi chưa lưu." : "Chưa có thay đổi."}</span>
        <Button
          variant="text"
          disabled={!dirty || save.pending}
          onClick={() => {
            save.reset();
            setDraft(null);
          }}
        >
          Bỏ thay đổi
        </Button>
        <Button
          variant="primary"
          disabled={!dirty || bad || disabled}
          onClick={() => {
            void submit();
          }}
        >
          {save.pending ? "Đang lưu…" : "Lưu"}
        </Button>
      </div>
    </div>
  );
}

/** Chỉ xem (thiếu quyền ghi): hãng chọn sẵn, phí dự phòng bằng chữ (mockup C). */
function ReadOnlySettings({ data, accounts }: { data: WebCarrierSettings; accounts: readonly CarrierAccount[] }) {
  const pref = accounts.find((a) => a.id === data.preferredAccountId);
  return (
    <div className="stack-sm wc-form">
      <p className="small">
        {pref === undefined ? "Không chọn sẵn (website chọn hãng rẻ nhất)" : `Hãng chọn sẵn: ${pref.name}`}
        <br />
        {data.fallbackFee === undefined ? "Phí dự phòng: tắt" : `Phí dự phòng: ${formatMoney(data.fallbackFee)}`}
      </p>
      <p className="reason">
        Bạn chỉ có quyền xem (thiếu quyền &quot;Quản lý tài khoản hãng&quot;); không bật, tắt, đổi thứ tự được.
      </p>
    </div>
  );
}

export function WebCarriers({
  accounts,
  manage,
  focus = false,
}: {
  accounts: readonly CarrierAccount[];
  manage: boolean;
  /** Cuộn tới thẻ khi mở (chỉ còn dùng khi thẻ nằm trong màn Kết nối vận chuyển). */
  focus?: boolean;
}) {
  const qc = useQueryClient();
  const ref = useRef<HTMLElement>(null);
  const settings = useQuery({ queryKey: WEB_SETTINGS_KEY, queryFn: () => unwrap(getWebCarrierSettings()) });
  const [notice, setNotice] = useState<Notice>(null);
  const conflict = useConflict();
  const [bump, setBump] = useState<OwnBump | null>(null);
  const [savingIds, setSavingIds] = useState<readonly string[]>([]);
  const save = useWriteAction((key: string, body: SaveWebCarrierSettingsRequest) =>
    unwrap(saveWebCarrierSettings({ body, headers: { "Idempotency-Key": key } })),
  );
  const patch = useWriteAction(async (key: string, { id, ...fields }: AccountWrite) =>
    unwrap(updateCarrierAccount({ path: { id }, body: fields, headers: { "Idempotency-Key": key } })),
  );
  const order = useWriteAction((key: string, body: ReorderWebCarriersRequest) =>
    unwrap(reorderWebCarriers({ body, headers: { "Idempotency-Key": key } })),
  );

  useEffect(() => {
    if (focus) ref.current?.scrollIntoView({ block: "start" });
  }, [focus]);

  const reload = () => {
    void qc.invalidateQueries({ queryKey: accountsKey });
    void qc.invalidateQueries({ queryKey: WEB_SETTINGS_KEY });
  };

  /**
   * 409 (W13): tải lại số liệu rồi hiện hộp chung. settingsVersion là version cài đặt đã gửi khi lỗi đến từ thứ tự hay
   * chọn sẵn/phí (hộp nêu người, giờ lưu cuối của bản tải lại); null khi lỗi đến từ một tài khoản (bật/ẩn).
   */
  const raiseConflict = async (err: unknown, settingsVersion: number | null) => {
    await Promise.all([
      qc.refetchQueries({ queryKey: accountsKey }),
      qc.refetchQueries({ queryKey: WEB_SETTINGS_KEY }),
    ]);
    const fresh = qc.getQueryData<WebCarrierSettings>(WEB_SETTINGS_KEY);
    const by = settingsVersion === null || fresh === undefined ? null : savedBy(fresh, settingsVersion, shortTime);
    await conflict.handle(err, {
      what: "phần này",
      ...(by === null ? {} : { summary: `Bản mới do ${by} lưu` }),
      onReload: async () => {
        await Promise.all([
          qc.refetchQueries({ queryKey: accountsKey }),
          qc.refetchQueries({ queryKey: WEB_SETTINGS_KEY }),
        ]);
      },
    });
  };

  const { shown, hidden } = webRows(accounts);
  const data = settings.data;
  const counts = shipmentCounts(data);
  const choices = shown.filter((a) => a.status === "active");
  // Một lần ghi bất kỳ của thẻ (bật/ẩn, thứ tự, lưu chọn sẵn và phí) đang chạy → khóa mọi thao tác ghi khác.
  const busy = patch.pending || save.pending || order.pending;

  const write = async (w: AccountWrite, after?: () => void) => {
    setNotice(null);
    order.reset();
    setSavingIds([w.id]);
    const r = await patch.run(w);
    setSavingIds([]);
    reload();
    if (r.ok) after?.();
    else if (isConflict(r.error)) {
      patch.reset();
      await raiseConflict(r.error, null);
    }
  };

  // Đổi thứ tự: cả danh sách đang hiện một lần ghi, kèm version cài đặt đang thấy (Task 488).
  const move = async (index: number, dir: -1 | 1) => {
    const ids = moveOrder(shown, index, dir);
    if (ids.length === 0 || data === undefined) return;
    setNotice(null);
    patch.reset();
    setSavingIds(ids);
    const r = await order.run({ version: data.version, accountIds: ids });
    setSavingIds([]);
    reload();
    if (r.ok) setBump({ from: data.version, to: r.data.version });
    else if (isConflict(r.error)) {
      order.reset();
      await raiseConflict(r.error, data.version);
    }
  };

  const onToggle = (a: CarrierAccount, on: boolean) => {
    if (!on && isLastActive(shown, a)) {
      setNotice({ kind: "last" });
      return;
    }
    if (on) {
      void write({ id: a.id, version: a.version, showOnWeb: true, webSort: nextWebSort(shown) });
      return;
    }
    const wasPreferred = data?.preferredAccountId === a.id;
    void write({ id: a.id, version: a.version, showOnWeb: false }, () => {
      if (wasPreferred) setNotice({ kind: "unpreferred", name: a.name });
    });
  };

  // Câu trống chỉ khi không tài khoản nào hoạt động và không tài khoản nào đang hiện (còn thì vẽ để ẩn được).
  const noActive = shown.length === 0 && !accounts.some((a) => a.status === "active");
  const ready = readiness(shown, data);

  const settingsForm =
    data === undefined || noActive ? null : manage ? (
      <SettingsForm
        data={data}
        choices={choices}
        busy={busy}
        bump={bump}
        save={save}
        onSaved={reload}
        onConflict={(err, sent) => {
          void raiseConflict(err, sent);
        }}
      />
    ) : (
      <ReadOnlySettings data={data} accounts={accounts} />
    );

  return (
    <section className="webcar" aria-label="Hãng trên website" ref={ref}>
      {settings.isError && (
        <div className="box box-err" role="alert">
          {errorMessage(settings.error)}
        </div>
      )}
      {settings.isPending && <p className="muted">Đang tải…</p>}
      {data !== undefined && noActive && (
        <div className="empty">
          <h2>Chưa có tài khoản hãng nào hoạt động</h2>
          <p className="muted">Website chưa có hãng để khách chọn. Thêm và kiểm tra tài khoản ở Kết nối vận chuyển.</p>
          <Button variant="secondary" to="/settings/carriers">
            Kết nối vận chuyển ›
          </Button>
        </div>
      )}
      {data !== undefined && !noActive && (
        <>
          <Readiness carrier={ready.carrier} fallback={ready.fallback} />
          <div className="wc-cols">
            <div className="card stack-sm">
              <div className="row-between">
                <div>
                  <h2>Hãng khách thấy</h2>
                  <p className="small muted">
                    Bật hiện, đổi thứ tự là lưu ngay từng tài khoản. Trong lúc một lần lưu đang chạy, các ô khác khóa.
                  </p>
                </div>
                <span className="chip chip-ok">{choices.length} hãng đang hiện</span>
              </div>
              {(patch.message ?? order.message) !== null && (
                <div className="box box-err" role="alert">
                  {patch.message ?? order.message}
                </div>
              )}
              <div className="olist">
                {[...shown, ...hidden].map((a, i) => {
                  const isShown = i < shown.length;
                  return (
                    <Row
                      key={a.id}
                      a={a}
                      order={isShown ? i + 1 : null}
                      shown={isShown}
                      count={counts.get(a.id)}
                      preferred={data.preferredAccountId === a.id}
                      manage={manage}
                      busy={busy}
                      saving={savingIds.includes(a.id)}
                      first={i === 0}
                      last={i === shown.length - 1}
                      onToggle={onToggle}
                      onMove={(dir) => {
                        void move(i, dir);
                      }}
                    />
                  );
                })}
              </div>
              {notice?.kind === "unpreferred" && (
                <Notice tone="info">
                  Đã ẩn {notice.name}. Hãng này đang là hãng chọn sẵn nên <b>đã bỏ chọn sẵn</b>: website chọn hãng rẻ
                  nhất.
                </Notice>
              )}
              {notice?.kind === "last" && (
                <Notice tone="err" title="Phải hiện ít nhất 1 hãng">
                  nếu không khách không đặt được hàng trên website.
                </Notice>
              )}
            </div>
            <div className="card stack-sm">
              <h2>Khi khách đặt hàng</h2>
              {settingsForm}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

/**
 * Trang riêng "Hãng trên web" (W15, nhóm Website): cùng API với thẻ trong Kết nối vận chuyển; có liên kết sang đó để
 * thêm tài khoản, kiểm tài khoản. Quyền: xem tài khoản hãng + xem kho (route khai), ghi cần quản lý tài khoản hãng.
 */
export function WebCarriersPage() {
  const perms = usePerms();
  const accounts = useAccounts();
  const manage = perms.can("fulfillment.carrier_accounts.manage");
  let body;
  if (accounts.isError) {
    body = (
      <Notice
        tone="err"
        title="Không tải được danh sách hãng."
        action={{
          label: "Thử lại",
          onClick: () => {
            void accounts.refetch();
          },
        }}
      >
        {errorMessage(accounts.error)}
      </Notice>
    );
  } else if (!accounts.isSuccess || !perms.loaded) {
    body = <p className="muted">Đang tải…</p>;
  } else {
    body = <WebCarriers accounts={accounts.data} manage={manage} />;
  }
  return (
    <div className="stack">
      <div className="page-h">
        <div className="grow">
          <p className="crumb">Website / Hãng trên web</p>
          <h1>Hãng trên web</h1>
          <p className="sub">Thứ tự là thứ tự khách thấy ở bước đặt hàng.</p>
        </div>
        <div className="row">
          <Button variant="text" to="/settings/carriers">
            Kết nối vận chuyển ›
          </Button>
        </div>
      </div>
      {body}
    </div>
  );
}
