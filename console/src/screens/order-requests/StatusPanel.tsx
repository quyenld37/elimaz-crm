// Thẻ "Xử lý yêu cầu" (mockup docs/mockups/ux-2911/nhom-don.html mục 7, D16, D17; HV08). Mỗi trạng thái kế tiếp theo sơ
// đồ của máy chủ là một nút. Đang kiểm tra, Đã nhận hàng gửi về lưu ngay; nút có "…" (Đã xác nhận đổi kèm hướng dẫn gửi
// trả, Cần bổ sung, Từ chối, Hoàn tất) mở hộp riêng, lời nhắn cho khách nằm trong hộp của trạng thái đó. Gửi version đã
// đọc; 409 version_conflict → báo, tải lại yêu cầu, giữ chữ đang gõ, không tự gửi lại. Đang ghi (kể cả đang gửi tin)
// thì khóa mọi thao tác.
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  setOrderRequestStatus,
  type OrderRequest,
  type OrderRequestStatus,
  type SetOrderRequestStatusRequest,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { ActionMenu, Button, CTL, DateInput, Dialog, inpBox, Input, Notice, Textarea, Card, Label } from "../../ui";
import { headers, reloadRequests } from "./requestData";
import {
  MSG_MAX,
  REASON_MAX,
  STATUS_TEXT,
  TRACKING_MAX,
  isDialogStatus,
  messageError,
  nextStatuses,
  runeCount,
  shipBackErrors,
  vnToday,
  type DialogStatus,
  type ShipBackInput,
} from "./requestRules";

interface StatusBody {
  id: string;
  req: SetOrderRequestStatusRequest;
}

const isConflict = (e: unknown) => e instanceof ApiError && e.status === 409 && e.code === "version_conflict";

function Field(o: { label: string; error?: string | null; hint?: ReactNode; children: ReactNode }) {
  return (
    // Lỗi, gợi ý nằm ngoài <Label> để tên của ô nhập chỉ là nhãn (trình đọc màn hình, test theo tên).
    <div className="field">
      <Label className="field">
        <span>{o.label}</span>
        {o.children}
      </Label>
      {o.error !== undefined && o.error !== null ? <span className="field-err">{o.error}</span> : o.hint}
    </div>
  );
}

const DIALOG_TITLE: Readonly<Record<DialogStatus, string>> = {
  needs_info: "Cần khách bổ sung",
  rejected: "Từ chối yêu cầu này?",
  resolved: "Hoàn tất yêu cầu này?",
};
const DIALOG_GO: Readonly<Record<DialogStatus, string>> = {
  needs_info: "Gửi và chuyển trạng thái",
  rejected: "Từ chối yêu cầu",
  resolved: "Hoàn tất yêu cầu",
};

/** Ô nhập của hộp thoại; giữ ở thẻ cha để 409 không làm mất chữ đang gõ. */
interface DialogInput {
  /** Lời nhắn của Cần bổ sung: cùng ô "Lời nhắn cho khách" của thẻ. */
  message: string;
  reason: string;
  tracking: string;
}

function StatusDialog(o: {
  status: DialogStatus | "confirmed";
  input: DialogInput;
  ship: ShipBackInput;
  today: string;
  onShip: (p: Partial<ShipBackInput>) => void;
  onInput: (p: Partial<DialogInput>) => void;
  pending: boolean;
  error: string | null;
  onGo: () => void;
  onClose: () => void;
}) {
  const { status, input } = o;
  const msgErr = messageError(input.message, true);
  const reasonLen = runeCount(input.reason.trim());
  const trackLen = runeCount(input.tracking.trim());
  const optMsgErr = messageError(input.message, false);
  const invalid =
    status === "needs_info"
      ? msgErr !== null
      : status === "confirmed"
        ? optMsgErr !== null || Object.values(shipBackErrors(o.ship, o.today)).some((e) => e !== null)
        : status === "rejected"
          ? reasonLen === 0 || reasonLen > REASON_MAX
          : trackLen > TRACKING_MAX;
  return (
    <Dialog
      open
      busy={o.pending}
      title={status === "confirmed" ? "Đã xác nhận đổi" : DIALOG_TITLE[status]}
      onClose={o.onClose}
      footer={
        <>
          <Button variant="text" onClick={o.onClose}>
            Đóng
          </Button>
          <Button
            variant={status === "rejected" ? "danger" : "primary"}
            loading={o.pending}
            disabled={invalid}
            onClick={o.onGo}
          >
            {status === "confirmed" ? "Lưu" : DIALOG_GO[status]}
          </Button>
        </>
      }
    >
      {status === "needs_info" && (
        <>
          <Field label="Lời nhắn cho khách *" error={input.message.trim() === "" ? null : msgErr}>
            <Textarea
              className="input"
              maxLength={MSG_MAX + 200}
              value={input.message}
              onChange={(e) => {
                o.onInput({ message: e.target.value });
              }}
            />
          </Field>
          <p className="hint">
            Khách thấy lời nhắn ở trang đơn hàng và gửi thêm thông tin; yêu cầu quay về &quot;Đang kiểm tra&quot; khi
            nhân viên xem lại.
          </p>
        </>
      )}
      {status === "confirmed" && (
        <>
          <ShipBackFields v={o.ship} today={o.today} onChange={o.onShip} />
          <Field label="Lời nhắn cho khách" error={optMsgErr}>
            <Textarea
              className="input"
              placeholder="Không bắt buộc"
              maxLength={MSG_MAX + 200}
              value={input.message}
              onChange={(e) => {
                o.onInput({ message: e.target.value });
              }}
            />
          </Field>
        </>
      )}
      {status === "rejected" && (
        <>
          <p>
            Khách sẽ thấy lý do từ chối. Yêu cầu đóng lại và <b>không mở lại được</b>.
          </p>
          <Field
            label="Lý do từ chối *"
            error={reasonLen > REASON_MAX ? "Lý do tối đa 500 ký tự." : null}
            hint={<span className="hint num">{`${String(reasonLen)} / ${String(REASON_MAX)}`}</span>}
          >
            <Textarea
              className="input"
              value={input.reason}
              onChange={(e) => {
                o.onInput({ reason: e.target.value });
              }}
            />
          </Field>
        </>
      )}
      {status === "resolved" && (
        <>
          <p>
            Yêu cầu đóng lại và <b>không mở lại được</b>.
          </p>
          <Field
            label="Mã vận đơn đơn đổi (nếu có)"
            error={trackLen > TRACKING_MAX ? "Mã vận đơn tối đa 60 ký tự." : null}
            hint={<span className="hint">Tối đa 60 ký tự; khách thấy để tra đơn đổi.</span>}
          >
            <Input
              className="input num"
              value={input.tracking}
              onChange={(e) => {
                o.onInput({ tracking: e.target.value });
              }}
            />
          </Field>
        </>
      )}
      {o.error !== null && <Notice tone="err">{o.error}</Notice>}
    </Dialog>
  );
}

function ShipBackFields(o: { v: ShipBackInput; onChange: (p: Partial<ShipBackInput>) => void; today: string }) {
  const err = shipBackErrors(o.v, o.today);
  // Chỉ báo lỗi ô đã gõ (ô trống lúc mới chọn không đỏ; nút Lưu vẫn khóa).
  const shown = (field: keyof ShipBackInput) => (o.v[field] === "" ? null : err[field]);
  return (
    <fieldset className="rq-ship stack">
      <legend className="label">Hướng dẫn gửi hàng về</legend>
      <Field label="Địa chỉ nhận hàng *" error={shown("address")}>
        <Input
          className="input"
          maxLength={400}
          value={o.v.address}
          onChange={(e) => {
            o.onChange({ address: e.target.value });
          }}
        />
      </Field>
      <div className="grid-f">
        <Field
          label="Mã ghi trên kiện hàng *"
          error={shown("packageCode")}
          hint={<span className="hint">3–40 ký tự, khách ghi ngoài kiện</span>}
        >
          <Input
            className="input"
            maxLength={60}
            value={o.v.packageCode}
            onChange={(e) => {
              o.onChange({ packageCode: e.target.value });
            }}
          />
        </Field>
        <Field label="Gửi trước ngày (giờ Việt Nam) *" error={shown("deadline")}>
          <span className={inpBox({})}>
            <DateInput
              className={CTL}
              min={o.today}
              value={o.v.deadline}
              onChange={(deadline) => {
                o.onChange({ deadline });
              }}
            />
          </span>
        </Field>
      </div>
      <p className="hint">Khách thấy hướng dẫn này ở trang đơn hàng; hạn tính tới 23:59 của ngày đã chọn.</p>
    </fieldset>
  );
}

const EMPTY_SHIP: ShipBackInput = { address: "", packageCode: "", deadline: "" };
const EMPTY_DLG = { reason: "", tracking: "" };

/** Thân gửi máy chủ: chỉ trường của trạng thái đã chọn; chữ đã cắt khoảng trắng; trường rỗng không gửi. */
function bodyFor(
  r: OrderRequest,
  status: OrderRequestStatus,
  message: string,
  ship: ShipBackInput,
  dlg: Omit<DialogInput, "message">,
): SetOrderRequestStatusRequest {
  const req: SetOrderRequestStatusRequest = { status, version: r.version };
  const msg = message.trim();
  if ((status === "needs_info" || status === "confirmed") && msg !== "") req.message = msg;
  if (status === "confirmed") {
    req.shipBack = { address: ship.address.trim(), packageCode: ship.packageCode.trim(), deadline: ship.deadline };
  }
  if (status === "rejected") req.outcome = { reason: dlg.reason.trim() };
  if (status === "resolved" && dlg.tracking.trim() !== "") req.outcome = { trackingCode: dlg.tracking.trim() };
  return req;
}

/** Nút của trạng thái kế tiếp: có "…" khi mở hộp (D16). */
const BUTTON_TEXT: Readonly<Partial<Record<OrderRequestStatus, string>>> = {
  in_review: "Đang kiểm tra",
  items_received: "Đã nhận hàng gửi về",
  confirmed: "Đã xác nhận đổi…",
  needs_info: "Cần bổ sung…",
  rejected: "Từ chối…",
  resolved: "Hoàn tất…",
};

/** Thẻ xử lý của người có order.requests.manage, yêu cầu chưa đóng. busy: đang gửi tin ở thẻ Trao đổi. */
export function StatusPanel(o: { r: OrderRequest; busy: boolean; onPending: (p: boolean) => void }) {
  const { r } = o;
  const qc = useQueryClient();
  const [message, setMessage] = useState("");
  const [ship, setShip] = useState<ShipBackInput>(EMPTY_SHIP);
  const [dlg, setDlg] = useState<Omit<DialogInput, "message">>(EMPTY_DLG);
  const [open, setOpen] = useState<OrderRequestStatus | null>(null);
  const [conflict, setConflict] = useState(false);
  const [today] = useState(() => vnToday(Date.now()));
  const write = useWriteAction((key, b: StatusBody) =>
    unwrap(setOrderRequestStatus({ path: { id: b.id }, body: b.req, headers: headers(key) })),
  );
  const options = nextStatuses(r.kind, r.status);
  const locked = write.pending || o.busy;
  // Một nút chính (trạng thái kế tiếp đầu tiên, không phải Từ chối); các trạng thái còn lại vào menu "…" (ux-0312 điểm 8).
  const primary = options.find((s) => s !== "rejected") ?? options[0];
  const rest = options.filter((s) => s !== primary);
  // Sau khi tải lại (409, báo hiệu), trạng thái của hộp đang mở có thể không còn hợp lệ: đóng hộp.
  const dialogStatus = open !== null && options.includes(open) ? open : null;

  const submit = async (status: OrderRequestStatus) => {
    setConflict(false);
    o.onPending(true);
    const res = await write.run({ id: r.id, req: bodyFor(r, status, message, ship, dlg) });
    o.onPending(false);
    if (res.ok) {
      setMessage("");
      setShip(EMPTY_SHIP);
      setDlg(EMPTY_DLG);
      setOpen(null);
      reloadRequests(qc);
      return;
    }
    if (isConflict(res.error)) {
      setOpen(null);
      setConflict(true);
      write.reset();
      reloadRequests(qc);
    }
  };

  const pick = (status: OrderRequestStatus) => {
    if (status === "in_review" || status === "items_received") {
      void submit(status);
      return;
    }
    write.reset();
    setOpen(status);
  };

  return (
    <Card as="section" className="rq-act">
      <h2>Xử lý yêu cầu</h2>
      {conflict && (
        <Notice
          tone="err"
          title="Yêu cầu vừa được người khác đổi trạng thái."
          action={{
            label: "Đã hiểu",
            onClick: () => {
              setConflict(false);
            },
          }}
        >
          {`Đã tải lại: yêu cầu giờ là "${STATUS_TEXT[r.status]}". Chữ bạn đang gõ vẫn giữ; mở lại hộp để xem.`}
        </Notice>
      )}
      <p className="small muted">Chuyển sang:</p>
      <div className="row" role="group" aria-label="Chuyển sang trạng thái">
        {primary !== undefined && (
          <Button
            variant="primary"
            disabled={locked}
            onClick={() => {
              pick(primary);
            }}
          >
            {BUTTON_TEXT[primary] ?? STATUS_TEXT[primary]}
          </Button>
        )}
        {rest.length > 0 && (
          <ActionMenu
            label="Trạng thái khác"
            disabled={locked}
            items={rest.map((s) => ({
              label: BUTTON_TEXT[s] ?? STATUS_TEXT[s],
              danger: s === "rejected",
              onSelect: () => {
                pick(s);
              },
            }))}
          />
        )}
      </div>
      <p className="xs muted">Hoàn tất, Từ chối không mở lại được.</p>
      {dialogStatus === null && write.message !== null && <Notice tone="err">{write.message}</Notice>}
      {dialogStatus !== null && (
        <StatusDialog
          status={dialogStatus === "confirmed" ? "confirmed" : isDialogStatus(dialogStatus) ? dialogStatus : "resolved"}
          input={{ ...dlg, message }}
          ship={ship}
          today={today}
          onShip={(p) => {
            setShip((v) => ({ ...v, ...p }));
          }}
          onInput={({ message: m, ...p }) => {
            if (m !== undefined) setMessage(m);
            setDlg((d) => ({ ...d, ...p }));
          }}
          pending={write.pending}
          error={write.message}
          onGo={() => {
            void submit(dialogStatus);
          }}
          onClose={() => {
            if (!write.pending) setOpen(null);
          }}
        />
      )}
    </Card>
  );
}
