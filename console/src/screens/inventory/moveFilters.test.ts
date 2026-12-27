import { expect, it } from "vitest";
import { moveRange } from "./moveFilters";

// Máy chủ giới hạn 366 ngày và mặc định 30 ngày khi thiếu from: "Mọi ngày" phải gửi from, không quá một năm.
it('"Mọi ngày" gửi 365 ngày tính cả hôm nay, không gửi to', () => {
  const today = Date.parse("2026-12-25T00:00:00+07:00");
  expect(moveRange("all", today)).toEqual({ createdFrom: "2025-12-25T17:00:00.000Z" });
});
