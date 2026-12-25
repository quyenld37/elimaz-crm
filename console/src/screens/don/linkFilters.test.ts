// Bộ lọc đến từ link (Tổng quan bấm số, bấm kênh): số đơn trong danh sách phải đúng bằng số vừa bấm.
import { describe, expect, it } from "vitest";
import { linkFilters, linkQuery } from "./linkFilters";

const of = (s: string) => linkFilters(new URLSearchParams(s));

describe("linkFilters", () => {
  it("đọc statusGroup, ngày tạo, orderType, channel", () => {
    expect(
      of("statusGroup=packing&createdFrom=2026-12-22&createdTo=2026-12-24&orderType=ship&channel=facebook"),
    ).toEqual({
      statusGroup: "packing",
      createdFrom: "2026-12-22",
      createdTo: "2026-12-24",
      orderType: "ship",
      channel: "facebook",
    });
  });

  it("giá trị lạ, ngày không có thật thì bỏ", () => {
    expect(of("statusGroup=x&createdFrom=2026-02-30&createdTo=mai&orderType=y&channel=z")).toEqual({});
  });
});

describe("linkQuery", () => {
  it("ngày theo giờ Việt Nam, tính trọn cả ngày cuối", () => {
    expect(linkQuery(of("createdFrom=2026-12-22&createdTo=2026-12-24"))).toEqual({
      createdFrom: "2026-12-21T17:00:00.000Z",
      createdTo: "2026-12-24T17:00:00.000Z",
    });
  });

  it("chỉ gửi trường đang lọc", () => {
    expect(linkQuery(of(""))).toEqual({});
    expect(linkQuery(of("statusGroup=new&orderType=ship&channel=web"))).toEqual({
      statusGroup: "new",
      orderType: "ship",
      channel: ["web"],
    });
  });
});
