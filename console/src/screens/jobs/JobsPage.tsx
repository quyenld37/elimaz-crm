// Màn Hệ thống — Việc nền (Task 615, việc sau của Task 524; không mockup riêng, QĐ-615-1). Việc nền cần người xử lý của
// tenant (listJobs: hỏng, không chắc đã gửi, đã bỏ; máy chủ không trả payload): loại, lúc, số lượt, lỗi cuối. "Chạy lại"
// (retryJob) hỏi xác nhận, gửi qua useWriteAction (khóa chống trùng, gửi lại cùng khóa), máy chủ ghi audit; trong lúc
// một lần chạy lại đang gửi, mọi nút Chạy lại khóa. Xong thì việc về hàng chờ (rời danh sách) và danh sách tải lại.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { listJobs, retryJob, type Job } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import {
  Button,
  DataTable,
  Notice,
  PageHeader,
  PageState,
  Segmented,
  StatusChip,
  confirm,
  toast,
  type DataColumn,
} from "../../ui";
import { JOB_STATUSES, isJobStatus, jobKind, jobStatus, jobWhen, whenText, type JobStatus } from "./jobsRules";
import "./jobs.css";

/** Số việc mỗi lần tải: trần của listJobs (openapi.yaml, maximum 200; API không có con trỏ). */
export const PAGE_LIMIT = 200;

const JOBS_KEY = "platform.jobs";

const FILTERS: Readonly<Record<JobStatus, { label: string; empty: string }>> = {
  dead: { label: "Hỏng", empty: "Không có việc nền hỏng" },
  in_doubt: { label: "Không chắc đã gửi", empty: "Không có việc nào không chắc đã gửi" },
  expired: { label: "Đã bỏ", empty: "Không có việc nào đã bỏ" },
};

function confirmBody(j: Job) {
  const { group, code } = jobKind(j.kind);
  const doubt =
    j.status === "in_doubt"
      ? " Việc này có thể đã tới bên nhận (hãng, Facebook…): kiểm ở bên nhận trước, chạy lại có thể gửi lần nữa."
      : "";
  return `${group} "${code}" sẽ chạy lại từ đầu ngay (số lượt về 0).${doubt} Chỉ chạy lại khi nguyên nhân lỗi đã được sửa.`;
}

export function JobsPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<JobStatus>("dead");
  const key = queryKey(JOBS_KEY, status);
  const q = useQuery({
    queryKey: key,
    // Không giữ dữ liệu của bộ lọc trước: đang tải bộ lọc mới thì hiện khung xương, không vẽ bảng cũ hay câu "không có".
    queryFn: () => unwrap(listJobs({ query: { status, limit: PAGE_LIMIT } })),
  });
  const retry = useWriteAction((idem, id: string) =>
    unwrap(retryJob({ path: { id }, headers: { "Idempotency-Key": idem } })),
  );

  const onRetry = async (j: Job) => {
    retry.reset();
    const ok = await confirm({
      title: "Chạy lại việc này?",
      body: confirmBody(j),
      confirmLabel: "Chạy lại",
      cancelLabel: "Quay lại",
      tone: "warn",
    });
    if (!ok) return;
    const res = await retry.run(j.id);
    if (res.ok) toast("Đã đưa việc vào hàng chờ chạy lại.");
    // Thành công: việc về pending, rời danh sách. Bị từ chối (người khác vừa đổi): tải lại để thấy trạng thái mới.
    await qc.invalidateQueries({ queryKey: queryKey(JOBS_KEY) });
  };

  const columns: DataColumn<Job>[] = [
    {
      key: "kind",
      header: "Loại việc",
      cell: (j) => {
        const k = jobKind(j.kind);
        return (
          <>
            <b>{k.group}</b>
            <div className="small muted">{k.code}</div>
          </>
        );
      },
    },
    {
      key: "status",
      header: "Trạng thái",
      cell: (j) => <StatusChip tone={jobStatus(j.status).tone}>{jobStatus(j.status).text}</StatusChip>,
    },
    { key: "when", header: "Lúc", cell: (j) => <span className="num nowrap">{whenText(jobWhen(j))}</span> },
    { key: "attempts", header: "Số lượt", align: "right", cell: (j) => <span className="num">{j.attempts}</span> },
    {
      key: "error",
      header: "Lỗi cuối",
      cell: (j) => <span className="jobs-err small">{j.lastError ?? "—"}</span>,
    },
    {
      key: "action",
      header: <span className="sr-only">Việc cần làm</span>,
      align: "right",
      cell: (j) => (
        <Button
          size="sm"
          disabled={retry.pending}
          aria-label={`Chạy lại ${j.kind}`}
          onClick={() => {
            void onRetry(j);
          }}
        >
          Chạy lại
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Việc nền" crumbs={[{ label: "Hệ thống" }, { label: "Việc nền" }]} />
      <p className="muted">
        Việc chạy nền đã thử hết số lần mà vẫn lỗi, hoặc không chắc đã tới bên nhận. Sửa nguyên nhân rồi bấm "Chạy lại";
        mỗi lần chạy lại được ghi vào nhật ký.
      </p>
      <div className="jobs-bar">
        <Segmented
          label="Lọc theo trạng thái"
          value={status}
          onChange={(v) => {
            if (isJobStatus(v)) setStatus(v);
          }}
          options={JOB_STATUSES.map((s) => ({ value: s, label: FILTERS[s].label }))}
        />
      </div>
      {retry.message !== null && (
        <Notice tone="err" title="Chưa chạy lại được.">
          {retry.message}
        </Notice>
      )}
      <PageState
        query={q}
        label="Đang tải việc nền"
        what="xem việc nền"
        skeleton={{ kind: "table", rows: 3, cols: 6 }}
        isEmpty={(rows) => rows.length === 0}
        empty={{ title: FILTERS[status].empty }}
      >
        {(rows) => (
          <>
            <DataTable
              caption="Việc nền cần xử lý"
              columns={columns}
              rows={rows}
              rowKey={(j) => j.id}
              refreshing={q.isFetching}
            />
            {rows.length >= PAGE_LIMIT && (
              <p className="small muted">{`Đang hiện ${String(PAGE_LIMIT)} việc mới nhất; xử lý bớt rồi tải lại để thấy việc cũ hơn.`}</p>
            )}
          </>
        )}
      </PageState>
    </>
  );
}
