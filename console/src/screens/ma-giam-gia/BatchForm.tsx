// Đợt mã (mockup ux-2911 mục 1): thẻ tiến độ gọn một hàng trên bảng; trang "Tạo đợt mã" ở CreatePages.tsx. Máy chủ sinh
// cả đợt trong một yêu cầu (createCouponBatch, một transaction), không báo tiến độ giữa chừng: lúc đang gửi thẻ hiện thanh chạy, xong hiện "n / n" và nút tải danh sách mã (CSV, tải theo trang 100 mã).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { createCouponBatch, type CouponBatch, type CreateCouponBatchRequest } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "../../ui";
import { RefusalBox } from "../staff/staffData";
import { batchCodes, headers, reloadCoupons, saveTextFile } from "./couponData";
import { codesCsv } from "./couponRules";
import "../imports/imports.css";

const NUM = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });

/** Việc tạo đợt đang theo dõi trên danh sách: thân đã gửi và lệnh ghi (giữ khóa chống trùng cho lần gửi lại). */
export function useBatchJob() {
  const qc = useQueryClient();
  const [body, setBody] = useState<CreateCouponBatchRequest | null>(null);
  const [done, setDone] = useState<CouponBatch | null>(null);
  const act = useWriteAction((key, b: CreateCouponBatchRequest) =>
    unwrap(createCouponBatch({ body: b, headers: headers(key) })),
  );
  const start = async (b: CreateCouponBatchRequest) => {
    if (act.pending) return; // một đợt đang sinh: không đổi thân hiển thị sang đợt khác
    setBody(b);
    setDone(null);
    const r = await act.run(b);
    if (!r.ok) return;
    setDone(r.data);
    reloadCoupons(qc);
  };
  return { body, done, act, start };
}

export type BatchJob = ReturnType<typeof useBatchJob>;

/** Thẻ tiến độ của đợt vừa tạo; onShow lọc danh sách theo đợt. */
export function BatchProgress({ job, onShow }: { job: BatchJob; onShow: (batchId: string) => void }) {
  const [loaded, setLoaded] = useState<number | null>(null);
  const [dlError, setDlError] = useState<unknown>(null);
  const { body, done, act } = job;
  if (body === null) return null;
  const total = done?.quantity ?? body.quantity;
  const failed = !act.pending && done === null && act.error !== null;

  const download = async () => {
    if (done === null) return;
    setDlError(null);
    setLoaded(0);
    try {
      const codes = await batchCodes(done.id, setLoaded);
      saveTextFile(
        `ma-${done.prefix === "" ? "dot" : done.prefix}-${done.id.slice(0, 8)}.csv`,
        codesCsv(codes),
        "text/csv;charset=utf-8",
      );
    } catch (e) {
      setDlError(e);
    } finally {
      setLoaded(null);
    }
  };

  return (
    <div className="card stack-sm c-batch">
      <div className="row-between">
        <h2 className="ellip">{body.name}</h2>
        <span className="small muted num">
          {done === null ? `${NUM.format(total)} mã` : `${NUM.format(total)} / ${NUM.format(total)}`}
        </span>
      </div>
      {failed ? (
        <>
          <RefusalBox error={act.error} message={act.message} />
          <div className="row">
            <Button
              onClick={() => {
                void job.start(body);
              }}
            >
              Gửi lại
            </Button>
          </div>
        </>
      ) : (
        <>
          <div
            className={done === null ? "bar is-busy" : "bar"}
            role="progressbar"
            aria-label="Tiến độ sinh mã"
            {...(done === null ? {} : { "aria-valuenow": 100, "aria-valuemin": 0, "aria-valuemax": 100 })}
          >
            <i style={done === null ? undefined : { width: "100%" }} />
          </div>
          <div className="row-between">
            <p className="small muted">
              {done === null
                ? `Đang sinh ${NUM.format(total)} mã… Giữ trang này mở; xong sẽ có nút tải.`
                : `Đã sinh xong ${NUM.format(total)} mã, mỗi mã dùng một lần.`}
            </p>
            <div className="row">
              {done !== null && (
                <Button
                  variant="text"
                  onClick={() => {
                    onShow(done.id);
                  }}
                >
                  Xem các mã của đợt
                </Button>
              )}
              <Button
                disabled={loaded !== null}
                {...(done === null ? { disabledReason: "Có khi sinh xong" } : {})}
                onClick={() => {
                  void download();
                }}
              >
                Tải danh sách mã (.csv)
              </Button>
            </div>
          </div>
          {loaded !== null && (
            <p className="small muted num">{`Đang tải ${NUM.format(loaded)} / ${NUM.format(total)} mã`}</p>
          )}
          {dlError !== null && (
            <div className="box box-err" role="alert">
              {errorMessage(dlError)}
            </div>
          )}
        </>
      )}
    </div>
  );
}
