// Khung gọi bên phải của "Cần gọi lại" (HV20, rà UI 29/11 bản 2; mockup man-chinh mục 9): một nút Gọi to (hiện số khi
// bấm, đồng thời nhận việc nếu chưa ai nhận), chọn kết quả cuộc gọi, ghi chú, rồi "Lưu và sang đơn tiếp". Năm kết quả;
// "Không nghe máy" và "Khách hẹn gọi lại" có ô "Gọi lại lúc" (việc sang Đang xử lý); "Giao lại tới địa chỉ mới" đòi địa
// chỉ (người nhận và SĐT lấy từ đơn). Gửi `version` đã xem: 409 → câu "người khác vừa sửa" và tải lại danh sách (khung
// nhận bản mới của việc từ danh sách, lưu lại không 409 lặp). Phần "Lịch sử" của mockup (cuộc gọi trước của đơn) là
// CallbackHistory, đọc listCallbackTaskCalls (Task 604, việc sau của QĐ-571-b).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { getOrder, recordCallbackOutcome, type CallbackTask, type RecordCallbackOutcomeRequest } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useWriteAction } from "../../shared";
import { Button, DateTimeField, Drawer, Notice, RadioGroup, TextField } from "../../ui";
import { ProvinceField, WardField } from "../len-don/AddressFields";
import type { AddressInput } from "../len-don/orderRules";
import { carrierName } from "../shipping/QuoteTable";
import { fromVnLocal } from "../shipping/shipmentRules";
import { CallbackHistory } from "./CallbackHistory";
import { headers, reloadOps, useClaimCallback, usePerms } from "./opsData";
import { OUTCOMES, needsCallTime, outcomeHelp, phoneText, telHref, type OutcomeKey } from "./opsRules";

interface Req {
  id: string;
  body: RecordCallbackOutcomeRequest;
}

export function CallbackDrawer(props: {
  task: CallbackTask;
  /** Việc kế tiếp để "Lưu và sang đơn tiếp"; không có thì nút là "Lưu kết quả" và khung đóng sau khi lưu. */
  next: CallbackTask | null;
  canManage: boolean;
  onOpenNext: (t: CallbackTask) => void;
  onAssign: (t: CallbackTask) => void;
  onClose: () => void;
}) {
  const { task, next } = props;
  const qc = useQueryClient();
  const perms = usePerms();
  const [phone, setPhone] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [readErr, setReadErr] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<OutcomeKey | "">("");
  const [when, setWhen] = useState("");
  const [note, setNote] = useState("");
  const [addr, setAddr] = useState<AddressInput>({
    name: "",
    phone: "",
    line: "",
    provinceCode: "",
    wardCode: "",
    wardName: "",
  });
  const newAddress = outcome === "redeliver_new_address";
  // Người nhận và SĐT của địa chỉ mới lấy từ đơn (cần quyền xem đơn); chỉ đọc khi chọn kết quả này.
  const order = useQuery({
    queryKey: queryKey("order.changed", "callback-address", task.orderId),
    enabled: newAddress && perms.can("order.read"),
    gcTime: 0,
    queryFn: () => unwrap(getOrder({ path: { id: task.orderId } })),
  });
  const claim = useClaimCallback(perms.userId);
  const write = useWriteAction((key, r: Req) =>
    unwrap(recordCallbackOutcome({ path: { id: r.id }, body: r.body, headers: headers(key) })),
  );
  const canReadOrder = perms.can("order.read");
  const callNow = () => {
    setReading(true);
    setReadErr(null);
    unwrap(getOrder({ path: { id: task.orderId } }))
      .then((o) => {
        setPhone(o.shipAddress?.phone ?? "");
        // Nhận việc tự động khi bấm Gọi (HV20); không nhận được (người khác nhanh hơn) thì báo, vẫn gọi được.
        if (task.assignee === undefined) {
          void claim.run(task).then(() => {
            reloadOps(qc);
          });
        }
      })
      .catch((e: unknown) => {
        setReadErr(errorMessage(e));
      })
      .finally(() => {
        setReading(false);
      });
  };
  const recipient = order.data?.shipAddress;
  const whenIso = when === "" ? null : fromVnLocal(when);
  const line = addr.line.trim();
  const why =
    outcome === ""
      ? "Chọn kết quả cuộc gọi"
      : outcome === "reschedule" && whenIso === null
        ? "Chọn giờ gọi lại"
        : newAddress && !canReadOrder
          ? "Không có quyền xem đơn để lấy người nhận"
          : newAddress && recipient === undefined
            ? "Đang đọc người nhận của đơn"
            : newAddress && line === ""
              ? "Nhập địa chỉ mới"
              : newAddress && addr.provinceCode === ""
                ? "Chọn tỉnh/thành"
                : newAddress && addr.wardCode === ""
                  ? "Chọn xã/phường"
                  : undefined;
  const submit = async () => {
    if (outcome === "") return;
    const body: RecordCallbackOutcomeRequest = { outcome, version: task.version };
    if (note.trim() !== "") body.note = note.trim();
    if (needsCallTime(outcome) && whenIso !== null) body.nextCallAt = whenIso;
    if (newAddress && recipient !== undefined) {
      body.newAddress = {
        name: recipient.name,
        phone: recipient.phone,
        line,
        provinceCode: addr.provinceCode,
        wardCode: addr.wardCode,
      };
    }
    const r = await write.run({ id: task.id, body });
    // Thành công hay 409 (việc đã đổi): tải lại để thấy bản mới; chỉ thành công mới rời khung.
    reloadOps(qc);
    if (!r.ok) return;
    if (next === null) props.onClose();
    else props.onOpenNext(next);
  };
  const href = phone === null ? null : telHref(phone);
  const carrier = task.carrierKey === undefined ? "" : carrierName(task.carrierKey, task.carrierKey);
  return (
    <Drawer
      open
      onClose={props.onClose}
      title={`${task.orderCode} · ${task.customerName ?? "Khách"}`}
      busy={write.pending}
      dirty={outcome !== "" || note !== ""}
      footer={
        <>
          {props.canManage && (
            <Button
              variant="text"
              disabled={write.pending}
              onClick={() => {
                props.onAssign(task);
              }}
            >
              Giao cho…
            </Button>
          )}
          {task.assignee === undefined && (
            <Button
              loading={claim.pending}
              disabled={write.pending}
              onClick={() => {
                void claim.run(task).then(() => {
                  reloadOps(qc);
                });
              }}
            >
              Nhận việc
            </Button>
          )}
          <Button
            variant="primary"
            loading={write.pending}
            loadingLabel="Đang lưu…"
            disabledReason={why}
            onClick={() => void submit()}
          >
            {next === null ? "Lưu kết quả" : "Lưu và sang đơn tiếp"}
          </Button>
        </>
      }
    >
      <p className="small muted">
        {[carrier, `giao thất bại lần ${String(task.attemptNo)}`, task.failedReason ?? ""]
          .filter((x) => x !== "")
          .join(" · ")}
      </p>
      {href !== null ? (
        <Button variant="primary" href={href}>{`Gọi ${phoneText(phone ?? "")}`}</Button>
      ) : phone !== null ? (
        <p className="small muted">Đơn chưa có số điện thoại</p>
      ) : (
        <Button
          variant="primary"
          loading={reading}
          loadingLabel="Đang đọc số…"
          disabledReason={canReadOrder ? undefined : "Không có quyền xem số (cần quyền xem đơn)"}
          onClick={callNow}
        >
          Hiện số để gọi
        </Button>
      )}
      {readErr !== null && <Notice tone="err">{readErr}</Notice>}
      {claim.message !== null && <Notice tone="warn">{claim.message}</Notice>}
      <RadioGroup
        legend="Kết quả cuộc gọi"
        value={outcome}
        onChange={(v) => {
          setOutcome(OUTCOMES.find((o) => o.key === v)?.key ?? "");
        }}
        options={OUTCOMES.map((o) => ({ value: o.key, label: o.label }))}
      />
      {outcome !== "" && <p className="small muted">{outcomeHelp(outcome)}</p>}
      {outcome !== "" && needsCallTime(outcome) && (
        <DateTimeField label="Gọi lại lúc" required={outcome === "reschedule"} value={when} onChange={setWhen} />
      )}
      {newAddress && (
        <>
          <TextField
            label="Địa chỉ mới"
            required
            maxLength={500}
            autoComplete="off"
            value={addr.line}
            onChange={(v) => {
              setAddr({ ...addr, line: v });
            }}
          />
          <div className="grid-f">
            <ProvinceField label="Tỉnh *" value={addr} onChange={setAddr} />
            <WardField value={addr} onChange={setAddr} />
          </div>
        </>
      )}
      <TextField label="Ghi chú" multiline maxLength={1000} value={note} onChange={setNote} />
      {write.message !== null && <Notice tone="err">{write.message}</Notice>}
      <CallbackHistory taskId={task.id} attemptNo={task.attemptNo} />
    </Drawer>
  );
}
