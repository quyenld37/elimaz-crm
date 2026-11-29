// Điều chỉnh COD hai bước (kế hoạch M3 Task 138; mockup docs/mockups/m3/tien-tren-don.html trạng thái C; HV32, HV35):
// bước 1 chọn cách (đảo một bút toán đã ghi / chuyển tiền giữa hai ngăn), số, lý do → previewCodAdjustment (không đổi
// dữ liệu); bước 2 số dư trước/sau của các ngăn đổi, cảnh báo (ngăn âm vẫn cho xác nhận) → createCodAdjustment gửi
// token của bản xem trước. 409 preview_stale (sổ vừa đổi, ví dụ bảng kê vừa chốt) → tự xem trước lại, hiện bản mới
// kèm câu TEXT_NEW_PREVIEW. Cần cash.adjust (máy chủ kiểm). Không xóa bút toán cũ.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  createCodAdjustment,
  previewCodAdjustment,
  type CodAccount,
  type CodAdjustmentPreview,
  type CodAdjustmentRequest,
  type CodBalances,
  type CodTransfer,
  type Shipment,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { formatMoney } from "../products/productRules";
import { SHIPMENT_TOPIC, shipmentKey, useShipmentCod } from "../shipping/useShipment";
import {
  Button,
  DataTable,
  Dialog,
  MoneyField,
  Notice,
  RadioGroup,
  Select,
  TextField,
  type DataColumn,
} from "../../ui";
import { ACCOUNTS, ACCOUNT_TEXT, TEXT_NEW_PREVIEW } from "./paymentRules";
import { reversible, transferText } from "./codLedger";

const BAL_KEY: Record<CodAccount, keyof CodBalances> = {
  to_collect: "toCollect",
  carrier_holding: "carrierHolding",
  shop_received: "shopReceived",
  carrier_fee: "carrierFee",
  sales_clearing: "salesClearing",
};

const signed = (v: number) => (v < 0 ? `−${formatMoney(-v)}` : formatMoney(v));

export interface CodAdjustmentDialogProps {
  s: Shipment;
  orderCode: string;
  onClose: () => void;
}

interface Form {
  mode: CodAdjustmentRequest["mode"];
  transferId: string;
  from: CodAccount;
  to: CodAccount;
  amount: number | null;
  reason: string;
}

/** Yêu cầu của form f (null kèm lý do khi chưa đủ). */
function toRequest(shipmentId: string, f: Form): { req: CodAdjustmentRequest | null; why: string | null } {
  const reason = f.reason.trim();
  if (f.mode === "reverse") {
    if (f.transferId === "") return { req: null, why: "Chọn bút toán cần đảo" };
    if (reason === "") return { req: null, why: "Ghi lý do điều chỉnh" };
    return { req: { shipmentId, mode: "reverse", reversesTransferId: f.transferId, reason }, why: null };
  }
  const n = f.amount;
  if (f.from === f.to) return { req: null, why: "Hai ngăn phải khác nhau" };
  if (n === null || n <= 0) return { req: null, why: "Nhập số tiền (đồng)" };
  if (reason === "") return { req: null, why: "Ghi lý do điều chỉnh" };
  return { req: { shipmentId, mode: "move", from: f.from, to: f.to, amount: n, reason }, why: null };
}

function Step1({ f, set, transfers }: { f: Form; set: (p: Partial<Form>) => void; transfers: readonly CodTransfer[] }) {
  const options = reversible(transfers);
  const accountOptions = ACCOUNTS.map((a) => ({ value: a, label: ACCOUNT_TEXT[a] }));
  const account = (v: string) => ACCOUNTS.find((a) => a === v);
  return (
    <>
      <RadioGroup
        legend="Cách điều chỉnh"
        value={f.mode}
        options={[
          { value: "reverse", label: "Đảo một bút toán đã ghi" },
          { value: "move", label: "Chuyển tiền giữa hai ngăn" },
        ]}
        onChange={(v) => {
          if (v === "reverse" || v === "move") set({ mode: v });
        }}
      />
      {f.mode === "reverse" ? (
        <Select
          label="Bút toán cần đảo"
          required
          placeholder="Chọn bút toán"
          value={f.transferId}
          options={options.map((t) => ({ value: t.id, label: transferText(t) }))}
          onChange={(v) => {
            set({ transferId: v });
          }}
        />
      ) : (
        <>
          <Select
            label="Từ ngăn"
            value={f.from}
            options={accountOptions}
            onChange={(v) => {
              const a = account(v);
              if (a !== undefined) set({ from: a });
            }}
          />
          <Select
            label="Sang ngăn"
            value={f.to}
            options={accountOptions}
            onChange={(v) => {
              const a = account(v);
              if (a !== undefined) set({ to: a });
            }}
          />
          <MoneyField
            label="Số tiền"
            required
            value={f.amount}
            onChange={(v) => {
              set({ amount: v });
            }}
          />
        </>
      )}
      <TextField
        label="Lý do"
        required
        maxLength={500}
        value={f.reason}
        onChange={(v) => {
          set({ reason: v });
        }}
      />
    </>
  );
}

function Step2({ p, fresh }: { p: CodAdjustmentPreview; fresh: boolean }) {
  const changed = ACCOUNTS.filter((a) => p.before[BAL_KEY[a]] !== p.after[BAL_KEY[a]]);
  const columns: DataColumn<CodAccount>[] = [
    { key: "account", header: "Ngăn", cell: (a) => ACCOUNT_TEXT[a] },
    { key: "before", header: "Trước", align: "right", cell: (a) => signed(p.before[BAL_KEY[a]]) },
    { key: "after", header: "Sau", align: "right", cell: (a) => signed(p.after[BAL_KEY[a]]) },
  ];
  return (
    <>
      {fresh && <Notice tone="info">{TEXT_NEW_PREVIEW} Xem lại trước khi xác nhận.</Notice>}
      <DataTable caption="Số dư các ngăn đổi" columns={columns} rows={changed} rowKey={(a) => a} />
      {p.warnings.map((w) => (
        <Notice key={w} tone="err">
          {`${w}. Kiểm lại số tiền; vẫn xác nhận được nếu đúng.`}
        </Notice>
      ))}
      <p className="ui-hint">Ghi một bút toán điều chỉnh hai vế, kèm lý do và người làm. Không xóa bút toán cũ.</p>
    </>
  );
}

export function CodAdjustmentDialog({ s, orderCode, onClose }: CodAdjustmentDialogProps) {
  const qc = useQueryClient();
  const cod = useShipmentCod(s.id, true);
  const [f, setF] = useState<Form>({
    mode: "reverse",
    transferId: "",
    from: "carrier_holding",
    to: "carrier_fee",
    amount: null,
    reason: "",
  });
  const [preview, setPreview] = useState<{ p: CodAdjustmentPreview; req: CodAdjustmentRequest } | null>(null);
  const [fresh, setFresh] = useState(false);
  const look = useWriteAction((key, req: CodAdjustmentRequest) =>
    unwrap(previewCodAdjustment({ body: req, headers: { "Idempotency-Key": key } })),
  );
  const save = useWriteAction((key, b: CodAdjustmentRequest & { token: string }) =>
    unwrap(createCodAdjustment({ body: b, headers: { "Idempotency-Key": key } })),
  );
  const { req, why } = toRequest(s.id, f);

  const runPreview = async (r: CodAdjustmentRequest, isFresh: boolean) => {
    const res = await look.run(r);
    if (!res.ok) return;
    setPreview({ p: res.data, req: r });
    setFresh(isFresh);
  };
  const confirm = async () => {
    if (preview === null) return;
    const res = await save.run({ ...preview.req, token: preview.p.token });
    if (res.ok) {
      void qc.invalidateQueries({ queryKey: shipmentKey(s.id) });
      void qc.invalidateQueries({ queryKey: queryKey(SHIPMENT_TOPIC, "cod", s.id) });
      onClose();
      return;
    }
    if (res.error instanceof ApiError && res.error.code === "preview_stale") {
      save.reset();
      await runPreview(preview.req, true);
    }
  };
  const busy = look.pending || save.pending;
  const where = `${s.accountName ?? s.carrierKey} ${s.trackingCode ?? s.code}`;
  return (
    <Dialog
      open
      title={`Điều chỉnh COD · ${orderCode}`}
      closeButton
      onClose={onClose}
      busy={busy}
      footer={
        preview === null ? (
          <>
            <Button onClick={onClose}>Đóng</Button>
            <Button
              variant="primary"
              disabled={req === null || busy}
              loading={look.pending}
              onClick={() => {
                if (req !== null) void runPreview(req, false);
              }}
            >
              Xem trước
            </Button>
          </>
        ) : (
          <>
            <Button
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setFresh(false);
                save.reset();
              }}
            >
              Quay lại
            </Button>
            <Button variant="primary" disabled={busy} loading={save.pending} onClick={() => void confirm()}>
              Xác nhận điều chỉnh
            </Button>
          </>
        )
      }
    >
      {preview === null ? (
        <>
          <p className="ui-hint">{`Bước 1/2 · ${where}`}</p>
          {cod.isError ? (
            <Notice tone="err">{errorMessage(cod.error)}</Notice>
          ) : (
            <Step1
              f={f}
              set={(p) => {
                setF((x) => ({ ...x, ...p }));
              }}
              transfers={cod.data?.transfers ?? []}
            />
          )}
          {why !== null && <p className="ui-hint">{why}</p>}
          {look.message !== null && <Notice tone="err">{look.message}</Notice>}
        </>
      ) : (
        <>
          <p className="ui-hint">{`Bước 2/2 · chưa ghi gì · ${where}`}</p>
          <Step2 p={preview.p} fresh={fresh} />
          {(save.message ?? look.message) !== null && <Notice tone="err">{save.message ?? look.message}</Notice>}
        </>
      )}
    </Dialog>
  );
}
