// @vitest-environment jsdom
// Màn Hệ thống — Việc nền (Task 615): danh sách việc hỏng / không chắc đã gửi / đã bỏ của tenant (loại, lúc, số lượt,
// lỗi cuối; không payload), nút "Chạy lại" hỏi xác nhận, gửi kèm khóa chống trùng, lỗi máy chủ có trạng thái riêng.
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Job } from "../../api";
import {
  NOT_FOUND,
  emptyWrites,
  meReply,
  renderScreens,
  reply,
  stubApi,
  type WriteQueue,
} from "../../app/screenTestkit";
import { DialogHost, ToastHost, clearDialogs, clearToasts } from "../../ui";
import { PAGE_LIMIT } from "./JobsPage";
import { screens } from "./route";

interface Fake extends WriteQueue {
  jobs: Job[];
  listStatus: number;
  reads: URLSearchParams[];
  /** Quyền của người xem (mặc định chỉ Việc nền) và số lần máy chủ nhận yêu cầu đọc Sức khỏe. */
  perms: string[];
  healthCalls: number;
  /** Có thì câu trả lời danh sách chờ lời hứa này rồi mới có thân (xem trạng thái "đang tải"). */
  readHold: Promise<void> | null;
}

/** Trả lời JSON mà thân chỉ tới sau khi hold xong. */
const heldReply = (body: unknown, hold: Promise<void>) =>
  new Response(
    new ReadableStream({
      async start(c) {
        await hold;
        c.enqueue(new TextEncoder().encode(JSON.stringify(body)));
        c.close();
      },
    }),
    { headers: { "Content-Type": "application/json" } },
  );

const job = (over: Partial<Job> = {}): Job => ({
  id: "j1",
  kind: "event.cash_refunds",
  status: "dead",
  attempts: 8,
  lastError: "cấn trừ đơn đổi: khóa đơn quá hạn",
  createdAt: "2026-11-28T01:00:00Z",
  finishedAt: "2026-11-29T17:04:05Z",
  ...over,
});

let fake: Fake;
beforeEach(() => {
  fake = stubApi<Fake>(
    {
      ...emptyWrites(),
      jobs: [job()],
      listStatus: 200,
      reads: [],
      perms: ["platform.jobs.manage"],
      healthCalls: 0,
      readHold: null,
    },
    (f, path, q) => {
      if (path === "/api/v1/me")
        return meReply(f.perms.map((permission) => ({ permission, scope: { type: "all", id: "" } })));
      if (path === "/api/v1/platform/health") {
        f.healthCalls += 1;
        return reply({
          processes: [],
          queue: { dead: 4, inDoubt: 2, pending: 0, oldestPendingAgeS: 0 },
          ingest: { spoolFiles: 0 },
          backup: {},
          errors: [],
          alerts: [],
        });
      }
      if (path === "/api/v1/platform/jobs") {
        f.reads.push(q);
        if (f.listStatus !== 200)
          return reply({ error: f.listStatus === 403 ? "forbidden" : "internal", request_id: "t" }, f.listStatus);
        const rows = f.jobs.filter((j) => j.status === (q.get("status") ?? j.status));
        return f.readHold === null ? reply(rows) : heldReply(rows, f.readHold);
      }
      return reply(NOT_FOUND, 404);
    },
    (f, path) => {
      const id = /^\/api\/v1\/platform\/jobs\/([^/]+)\/retry$/.exec(path)?.[1];
      const j = f.jobs.find((x) => x.id === id);
      if (j === undefined) return reply(NOT_FOUND, 404);
      j.status = "pending";
      j.attempts = 0;
      delete j.finishedAt;
      return reply(j);
    },
  );
  render(
    <>
      <DialogHost />
      <ToastHost />
    </>,
  );
});
afterEach(() => {
  clearDialogs();
  clearToasts();
  cleanup();
});

const open = () => renderScreens(screens, "/he-thong/viec-nen");
const table = async () => within(await screen.findByRole("table", { name: "Việc nền cần xử lý" }));
/** Đúng một yêu cầu chạy lại đã gửi, cho việc id, kèm khóa chống trùng. */
const sentOneRetry = async (id: string) => {
  await waitFor(() => {
    expect(fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual([`POST /api/v1/platform/jobs/${id}/retry`]);
  });
  expect(fake.writes[0]?.key).toEqual(expect.any(String));
};
const askRetry = async () => {
  fireEvent.click((await table()).getByRole("button", { name: /^Chạy lại/ }));
  return within(await screen.findByRole("dialog", { name: "Chạy lại việc này?" }));
};

describe("danh sách", () => {
  it("mặc định đọc việc Hỏng (200 việc mới nhất): nhóm loại, mã, chip, lúc hỏng giờ VN, số lượt, lỗi cuối", async () => {
    open();
    const t = await table();
    expect(await t.findByText("Xử lý sự kiện")).toBeTruthy();
    expect(t.getByText("cash_refunds")).toBeTruthy();
    expect(t.getByText("Hỏng")).toBeTruthy();
    expect(t.getByText("00:04 30/11/2026")).toBeTruthy();
    expect(t.getByText("8")).toBeTruthy();
    expect(t.getByText("cấn trừ đơn đổi: khóa đơn quá hạn")).toBeTruthy();
    expect(fake.reads[0]?.get("status")).toBe("dead");
    expect(fake.reads[0]?.get("limit")).toBe(String(PAGE_LIMIT));
  });

  it("không có lỗi cuối, không có finishedAt: lỗi —, lúc theo lúc tạo; loại lạ giữ mã", async () => {
    fake.jobs = [job({ kind: "fulfillment.track_alert", lastError: undefined, finishedAt: undefined })];
    open();
    const t = await table();
    expect(await t.findByText("fulfillment.track_alert")).toBeTruthy();
    expect(t.getByText("Việc nền")).toBeTruthy();
    expect(t.getByText("08:00 28/11/2026")).toBeTruthy();
    expect(t.getByText("—")).toBeTruthy();
  });

  it("chọn lọc Không chắc đã gửi: đọc lại với status=in_doubt", async () => {
    fake.jobs = [job(), job({ id: "j2", kind: "command.fb.subscribe_page", status: "in_doubt" })];
    open();
    await table();
    fireEvent.click(screen.getByRole("radio", { name: "Không chắc đã gửi" }));
    expect(await (await table()).findByText("fb.subscribe_page")).toBeTruthy();
    expect(fake.reads.at(-1)?.get("status")).toBe("in_doubt");
    expect(screen.queryByText("cash_refunds")).toBeNull();
  });

  it("đổi bộ lọc khi đang tải: không hiện câu rỗng hay bảng của bộ lọc trước, chỉ trạng thái đang tải", async () => {
    fake.jobs = [job({ id: "j2", kind: "command.fb.subscribe_page", status: "in_doubt" })];
    open();
    expect(await screen.findByText("Không có việc nền hỏng")).toBeTruthy();
    let release: () => void = () => undefined;
    fake.readHold = new Promise<void>((r) => {
      release = r;
    });
    fireEvent.click(screen.getByRole("radio", { name: "Không chắc đã gửi" }));
    await waitFor(() => {
      expect(fake.reads.at(-1)?.get("status")).toBe("in_doubt");
    });
    expect(screen.queryByText("Không có việc nền hỏng")).toBeNull();
    expect(screen.queryByText("Không có việc nào không chắc đã gửi")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    release();
    expect(await (await table()).findByText("fb.subscribe_page")).toBeTruthy();
  });

  it("có bảng Hỏng rồi đổi bộ lọc khi đang tải: bảng cũ và nút Chạy lại của nó không còn", async () => {
    fake.jobs = [job(), job({ id: "j2", kind: "command.fb.subscribe_page", status: "in_doubt" })];
    open();
    await (await table()).findByText("cash_refunds");
    fake.readHold = new Promise<void>(() => undefined);
    fireEvent.click(screen.getByRole("radio", { name: "Không chắc đã gửi" }));
    await waitFor(() => {
      expect(screen.queryByText("cash_refunds")).toBeNull();
    });
    expect(screen.queryByRole("button", { name: /^Chạy lại/ })).toBeNull();
  });

  it("không có việc hỏng: ô trống riêng, không có bảng", async () => {
    fake.jobs = [];
    open();
    expect(await screen.findByText("Không có việc nền hỏng")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("đủ 200 việc: nói rõ chỉ hiện 200 việc mới nhất", async () => {
    fake.jobs = Array.from({ length: PAGE_LIMIT }, (_, i) => job({ id: `j${String(i)}` }));
    open();
    expect(await screen.findByText(/Đang hiện 200 việc mới nhất/)).toBeTruthy();
  });

  it("không có quyền (403): trạng thái không có quyền, không phải danh sách rỗng", async () => {
    fake.listStatus = 403;
    open();
    expect(await screen.findByText(/chưa có quyền xem việc nền/)).toBeTruthy();
    expect(screen.queryByText("Không có việc nền hỏng")).toBeNull();
  });

  it("lỗi máy chủ: hộp lỗi có Thử lại", async () => {
    fake.listStatus = 500;
    open();
    expect(await screen.findByRole("button", { name: /Thử lại/ })).toBeTruthy();
  });

  it("thân hiện không có payload: màn chỉ dùng trường tóm tắt", async () => {
    open();
    await table();
    expect(document.body.textContent).not.toContain("payload");
  });
});

describe("chạy lại", () => {
  it("hỏi xác nhận, POST đúng việc kèm Idempotency-Key, báo đã đưa vào hàng chờ, việc rời danh sách Hỏng", async () => {
    open();
    const dlg = await askRetry();
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: "Chạy lại" }));
    await sentOneRetry("j1");
    expect(await screen.findByText(/Đã đưa việc vào hàng chờ chạy lại/)).toBeTruthy();
    expect(await screen.findByText("Không có việc nền hỏng")).toBeTruthy();
  });

  it("bấm Quay lại: không gửi gì", async () => {
    open();
    fireEvent.click((await askRetry()).getByRole("button", { name: "Quay lại" }));
    await waitFor(() => {
      expect(screen.queryAllByRole("dialog")).toEqual([]);
    });
    expect(fake.writes.length + (fake.attempts?.length ?? 0)).toBe(0);
  });

  it("việc không chắc đã gửi: hộp xác nhận nhắc kiểm bên nhận trước", async () => {
    fake.jobs = [job({ status: "in_doubt", kind: "command.fb.subscribe_page" })];
    open();
    await screen.findByText("Không có việc nền hỏng");
    fireEvent.click(screen.getByRole("radio", { name: "Không chắc đã gửi" }));
    await (await table()).findByText("fb.subscribe_page");
    const dlg = await askRetry();
    expect(dlg.getByText(/kiểm ở bên nhận/)).toBeTruthy();
  });

  it("đang gửi: mọi nút Chạy lại khóa, bấm lại không gửi thêm", async () => {
    fake.jobs = [job(), job({ id: "j2" })];
    let release: () => void = () => undefined;
    fake.hold = new Promise<void>((r) => {
      release = r;
    });
    open();
    const t = await table();
    await t.findAllByText("cash_refunds");
    const [first] = t.getAllByRole("button", { name: /^Chạy lại/ });
    if (first === undefined) throw new Error("thiếu nút Chạy lại");
    fireEvent.click(first);
    fireEvent.click(
      within(await screen.findByRole("dialog", { name: "Chạy lại việc này?" })).getByRole("button", {
        name: "Chạy lại",
      }),
    );
    await sentOneRetry("j1");
    for (const b of t.getAllByRole("button", { name: /^Chạy lại/, hidden: true }))
      expect((b as HTMLButtonElement).disabled).toBe(true);
    release();
    await waitFor(() => {
      expect(t.getAllByRole("button", { name: /^Chạy lại/ }).every((b) => !(b as HTMLButtonElement).disabled)).toBe(
        true,
      );
    });
    expect(fake.writes).toHaveLength(1);
  });

  it("người khác vừa đổi việc (409 job_state_conflict): câu tiếng Việt, danh sách tải lại", async () => {
    fake.replies.push({ status: 409, body: { error: "job_state_conflict", request_id: "t" } });
    open();
    await table();
    const before = fake.reads.length;
    fireEvent.click((await askRetry()).getByRole("button", { name: "Chạy lại" }));
    expect(await screen.findByText(/Việc nền đã đổi trạng thái/)).toBeTruthy();
    await waitFor(() => {
      expect(fake.reads.length).toBeGreaterThan(before);
    });
  });
});

describe("số trên thẻ (H10) và bỏ việc (H9)", () => {
  it("chỉ có quyền Việc nền → không gọi Sức khỏe, thẻ không có số", async () => {
    open();
    await table();
    expect(screen.getByRole("radio", { name: "Hỏng" })).toBeTruthy();
    expect(fake.healthCalls).toBe(0);
  });

  it("có quyền xem Sức khỏe → thẻ Hỏng (4) và Không chắc đã gửi (2)", async () => {
    fake.perms = ["platform.jobs.manage", "platform.health.read"];
    open();
    expect(await screen.findByRole("radio", { name: "Hỏng (4)" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Không chắc đã gửi (2)" })).toBeTruthy();
  });

  it("Bỏ việc này…: hỏi xác nhận, POST abandon kèm Idempotency-Key, việc rời danh sách", async () => {
    open();
    const t = await table();
    fireEvent.click(t.getByRole("button", { name: /^Thêm thao tác/ }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Bỏ việc này/ }));
    const dlg = within(await screen.findByRole("dialog", { name: "Bỏ việc này?" }));
    expect(fake.writes).toHaveLength(0);
    fireEvent.click(dlg.getByRole("button", { name: "Bỏ việc" }));
    await waitFor(() => {
      expect(fake.writes.map((w) => `${w.method} ${w.path}`)).toEqual(["POST /api/v1/platform/jobs/j1/abandon"]);
    });
    expect(fake.writes[0]?.key).toEqual(expect.any(String));
  });
});
