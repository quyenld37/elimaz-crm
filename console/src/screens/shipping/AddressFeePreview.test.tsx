// @vitest-environment jsdom
// Xem trước phí đổi địa chỉ trong hộp "Đổi địa chỉ giao" (Task 624, SPX 2.3): chỉ khi máy chủ báo addressFeePreview;
// chọn đủ tỉnh, xã → POST requestAddressFeeEstimate có khóa chống trùng → đọc kết quả tới khi xong; lỗi báo nhưng không
// chặn gửi yêu cầu đổi địa chỉ.
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddressFeeEstimate } from "../../api";
import { stubDialog } from "../don/donTestkit";
import { feeErrorText } from "./AddressFeePreview";
import {
  SENDER,
  SH1,
  WH,
  confirmedOrder,
  grantsAt,
  installFake,
  openAddressDialog,
  renderPanel,
  shipment,
  type Fake,
} from "./shippingTestkit";

let fake: Fake;
beforeEach(() => {
  fake = installFake();
  stubDialog();
  fake.adminUnits = [
    { code: "79", name: "TP. Hồ Chí Minh", level: "province" },
    { code: "26734", name: "Phường Sài Gòn", level: "ward", parentCode: "79" },
  ];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const EST = "0195f3b2-0000-7000-8000-00000000fe01";
const est = (p: Partial<AddressFeeEstimate> = {}): AddressFeeEstimate => ({ id: EST, status: "pending", ...p });
const feeWrites = () => fake.writes.filter((w) => w.path.endsWith(`/shipments/${SH1}/address-fee-estimates`));

/** Đơn có vận đơn SPX chờ lấy (addressFeePreview theo tham số). */
function spxOrder(preview: boolean) {
  fake.grants = grantsAt(WH, ...SENDER, "fulfillment.cancel");
  fake.shipments.set(
    SH1,
    shipment({
      status: "awaiting_pickup",
      createState: "created",
      label: "Chờ thu gom",
      carrierKey: "spx",
      accountName: "SPX — Kho chính",
      trackingCode: "SPXVN06281757410B",
      addressFeePreview: preview,
    }),
  );
  return confirmedOrder({ currentShipmentId: SH1, version: 7 });
}

/** Mở hộp đổi địa chỉ, nhập số nhà, chọn TP. Hồ Chí Minh / Phường Sài Gòn; trả hộp. */
async function chooseWard(preview: boolean) {
  renderPanel(spxOrder(preview));
  const d = await openAddressDialog();
  fireEvent.change(within(d).getByLabelText("Địa chỉ mới *"), { target: { value: "5 Lê Lợi" } });
  const province = within(d).getByLabelText("Tỉnh *");
  await within(province).findByRole("option", { name: "TP. Hồ Chí Minh" });
  fireEvent.change(province, { target: { value: "79" } });
  expect(feeWrites()).toHaveLength(0); // chưa chọn xã: chưa hỏi
  const ward = within(d).getByLabelText("Xã/phường *");
  fireEvent.focus(ward);
  fireEvent.change(ward, { target: { value: "Sài" } });
  fireEvent.click(await within(d).findByRole("option", { name: "Phường Sài Gòn" }));
  return d;
}

describe("Xem trước phí đổi địa chỉ (Task 624)", () => {
  it("hãng ước tính được: POST một lần có khóa, đúng mã tỉnh/xã; đang hỏi → hiện phí đổi địa chỉ và phí ship mới", async () => {
    fake.replies.push({ status: 201, body: est() });
    fake.addressFees.set(EST, [est(), est({ status: "ok", shippingFee: 32_000, adjustmentFee: 15_000 })]);
    const d = await chooseWard(true);
    await waitFor(() => {
      expect(feeWrites()).toHaveLength(1);
    });
    const w = feeWrites()[0];
    expect(w?.method).toBe("POST");
    expect(w?.key).toBeTruthy();
    expect(w?.body).toEqual({ provinceCode: "79", wardCode: "26734" });
    await waitFor(
      () => {
        expect(d.textContent).toContain("Phí đổi địa chỉ: 15.000 đ · Phí ship theo địa chỉ mới: 32.000 đ");
      },
      { timeout: 4000 },
    );
    expect(feeWrites()).toHaveLength(1);
    // Chỉ để xem: nút gửi yêu cầu vẫn bấm được.
    expect(within(d).getByRole<HTMLButtonElement>("button", { name: "Gửi yêu cầu cho hãng" }).disabled).toBe(false);
  });

  it("hãng chưa trả lời: hiện đang hỏi, nút gửi vẫn bấm được", async () => {
    fake.replies.push({ status: 201, body: est() });
    fake.addressFees.set(EST, [est()]);
    const d = await chooseWard(true);
    expect(await within(d).findByText("Đang hỏi SPX phí đổi địa chỉ…")).toBeTruthy();
    expect(within(d).getByRole<HTMLButtonElement>("button", { name: "Gửi yêu cầu cho hãng" }).disabled).toBe(false);
  });

  it("SPX không tìm thấy địa chỉ (spx_99001): báo chưa ước tính được, vẫn gửi yêu cầu được", async () => {
    fake.replies.push({ status: 201, body: est() });
    fake.addressFees.set(EST, [est({ status: "error", errorCode: "spx_99001" })]);
    const d = await chooseWard(true);
    await waitFor(() => {
      expect(d.textContent).toContain("SPX chưa ước tính được phí cho địa chỉ này. Vẫn gửi yêu cầu đổi địa chỉ được.");
    });
    expect(within(d).getByRole<HTMLButtonElement>("button", { name: "Gửi yêu cầu cho hãng" }).disabled).toBe(false);
  });

  it("POST bị từ chối (409 address_fee_not_available): câu tiếng Việt, không chặn gửi", async () => {
    fake.replies.push({ status: 409, body: { error: "address_fee_not_available", request_id: "t" } });
    const d = await chooseWard(true);
    await waitFor(() => {
      expect(d.textContent).toContain("Hãng không xem trước được phí đổi địa chỉ cho vận đơn này");
    });
    expect(within(d).getByRole<HTMLButtonElement>("button", { name: "Gửi yêu cầu cho hãng" }).disabled).toBe(false);
  });

  it("máy chủ không báo addressFeePreview (hãng khác): không hỏi phí, không có khung", async () => {
    const d = await chooseWard(false);
    await within(d).findByRole("button", { name: "Gửi yêu cầu cho hãng" });
    expect(feeWrites()).toHaveLength(0);
    expect(d.textContent).not.toContain("phí đổi địa chỉ");
  });

  it("câu lỗi theo mã", () => {
    expect(feeErrorText("SPX", "timeout")).toBe("SPX chưa trả lời phí đổi địa chỉ.");
    expect(feeErrorText("SPX", "spx_11001")).toBe("Chưa xem trước được phí đổi địa chỉ (mã spx_11001).");
  });
});
