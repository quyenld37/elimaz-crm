// Ca màn thật (Task 721; kế hoạch bước 4, chủ shop duyệt 19/12): máy dò vỡ (qa/do-vo.ts) mở từng ca trên Vite dev với
// API giả dữ liệu khó (qa/fakeApi.ts, hồ sơ ở qa/hardData.ts), soát vỡ và chụp ảnh 1512, 1280, 390 cho chủ shop duyệt.
// Thay danh sách route của check-ui (Task 634, đã bỏ ở Task 721). Chạy trên GitHub (workflow do-vo.yml), không chạy trên máy Mac.
//
// Mỗi task module ở bước 4 thêm ca của module mình vào MODULES.<module>.cases (khóa là tên thư mục src/screens), thường là
// `...states("/duong")` cộng các ca có thao tác (mở dòng, mở hộp, chọn nhiều). Màn chưa chuyển sang khung không có ca ở
// đây (vỡ của màn cũ không làm đỏ CI); ca của vỏ app chỉ soát phần vỏ (`onlyShell`).
import type { Page, Route } from "@playwright/test";
import { QA_HOST, routeFakeApi, type Spec } from "./fakeApi.ts";
import { HARD_NAME_60, type ProfileName } from "./hardData.ts";
import { QA_ID } from "./routes.ts";

export interface RealCase {
  /** Đường mở, kèm query (vd. /don?mo=<id>); tham số lấy QA_ID của qa/routes.ts. */
  url: string;
  profile: ProfileName;
  /** Thao tác trước khi soát, chụp (mở hộp, bấm nút…). */
  steps?: (p: Page) => Promise<void>;
  /** Chỉ soát vỏ app (thanh trái, thanh trên, thanh dưới, tấm nổi): nội dung <main> là màn cũ, bỏ qua. */
  onlyShell?: true;
  /** Bề ngang soát (mặc định mọi bề ngang của máy dò); ảnh chụp lấy phần chung với SHOT_WIDTHS. */
  widths?: readonly number[];
}

/** Bề ngang của ảnh chụp màn thật (kế hoạch bước 4, vòng V2, V4). */
export const SHOT_WIDTHS: readonly number[] = [1512, 1280, 390];

/** Trạng thái chuẩn của một màn → hồ sơ dữ liệu của API giả. */
export const STATES = {
  thuong: "thuong",
  rong: "rong",
  mot: "mot",
  nhieu: "200",
  kho: "tron",
  tai: "tai",
  loi: "loi",
  "khong-quyen": "khong-quyen",
} as const satisfies Record<string, ProfileName>;

/** Bấm dòng đầu của danh sách đơn, chờ khung chi tiết vẽ xong khối Sản phẩm. */
async function openFirst(p: Page): Promise<void> {
  // Bảng (máy tính) hoặc thẻ (dưới 1024px).
  await p.locator("main tbody tr:visible, main ul > li:visible").first().click();
  // Chỉ tìm trong main, chữ đang hiện: menu trái cũng có mục "Sản phẩm" (ẩn khi thu gọn).
  const main = p.locator("main");
  await main
    .getByText(/^Đơn 1 \//u)
    .locator("visible=true")
    .first()
    .waitFor();
  await main.getByText("Sản phẩm", { exact: true }).locator("visible=true").first().waitFor();
}

/** Bấm dòng đầu của danh sách (bảng hay thẻ), chờ khung phải hiện chữ `marker`. */
function openRow(marker: string): (p: Page) => Promise<void> {
  return async (p) => {
    await p.locator("main tbody tr:visible, main ul > li:visible").first().click();
    await p.locator("main").getByText(marker, { exact: true }).locator("visible=true").first().waitFor();
  };
}

/** Mở hồ sơ khách đầu rồi vào khung Gộp (gợi ý trùng nếu có, không thì tự tìm). */
async function openMerge(p: Page): Promise<void> {
  await openRow("Liên hệ")(p);
  const main = p.locator("main");
  const pick = main.getByRole("button", { name: "So sánh và gộp" }).locator("visible=true").first();
  if ((await pick.count()) > 0) await pick.click();
  else {
    await main.getByRole("button", { name: "Thêm thao tác" }).locator("visible=true").first().click();
    await p.getByRole("menuitem", { name: "Gộp với khách khác…" }).click();
  }
  await main.getByText("Gộp khách", { exact: true }).locator("visible=true").first().waitFor();
}

/** Hộp chat: màn hẹp hơn xl thì bấm ⓘ mở tấm thông tin khách; chờ khung khách vẽ xong. */
async function openInfo(p: Page): Promise<void> {
  const info = p.getByRole("button", { name: "Thông tin khách" }).locator("visible=true");
  await info.or(p.getByText("Đơn gần đây").locator("visible=true")).first().waitFor();
  if ((await info.count()) > 0) await info.first().click();
  await p.getByText("Đơn gần đây").locator("visible=true").first().waitFor();
}

/** Hộp chat: mở khung khách rồi bấm "Lên đơn cho khách này", chờ tấm Lên đơn. */
async function openNewOrder(p: Page): Promise<void> {
  await openInfo(p);
  await p.getByRole("button", { name: "Lên đơn cho khách này" }).locator("visible=true").first().click();
  await p.getByRole("dialog", { name: "Lên đơn" }).waitFor();
}

/** Mở một mục của menu Công cụ ở đầu màn Khách, chờ hộp hiện. */
function openTool(item: string): (p: Page) => Promise<void> {
  return async (p) => {
    await p.locator("main").getByRole("button", { name: "Công cụ" }).locator("visible=true").first().click();
    await p.getByRole("menuitem", { name: item }).click();
    await p.getByRole("dialog").waitFor();
  };
}

/** Đường mở form Lên đơn (NEW_ID của shared/khung/list-detail.tsx; qa chạy bằng Node nên không nhập tệp React). */
const NEW_ORDER = "/don?mo=moi";

/** Form Lên đơn: chọn khách đầu theo đuôi SĐT, thêm sản phẩm đầu theo chữ tìm (gõ như nhân viên). */
async function fillNewOrder(p: Page): Promise<void> {
  const main = p.locator("main");
  const pick = async (name: string, text: string) => {
    const box = main.getByRole("combobox", { name }).locator("visible=true").first();
    await box.fill(text);
    await p.getByRole("option").first().click();
  };
  await pick("Tìm khách theo đuôi SĐT, tên hoặc mã KH", "5678");
  await main.getByRole("button", { name: "Bỏ chọn khách" }).locator("visible=true").first().waitFor();
  await pick("Thêm sản phẩm theo mã, tên hoặc barcode", "dam");
  await main
    .getByRole("button", { name: /^Bỏ dòng / })
    .locator("visible=true")
    .first()
    .waitFor();
}

/** Mở đơn đầu rồi mở hộp của nút `name` (trong menu ⋯ "Thêm" của đầu khung khi `inMenu`). */
function dialogOf(name: string, inMenu = false): (p: Page) => Promise<void> {
  return async (p) => {
    await openFirst(p);
    const main = p.locator("main");
    // Nút có thể bị khóa ở đơn đầu (vd đơn đã gửi hãng thì không ghi phiếu thu): sang đơn sau, tối đa 10 đơn.
    for (let i = 0; i < 10; i++) {
      if (inMenu) await main.getByRole("button", { name: "Thêm", exact: true }).locator("visible=true").first().click();
      const target = inMenu
        ? p.getByRole("menuitem", { name })
        : main.getByRole("button", { name, exact: true }).locator("visible=true").first();
      const locked = (await target.getAttribute("aria-disabled")) === "true" || (await target.isDisabled());
      if (!locked) {
        await target.click();
        await p.locator("[role=dialog], [role=alertdialog]").locator("visible=true").first().waitFor();
        return;
      }
      if (inMenu) await p.keyboard.press("Escape");
      const next = main.getByRole("button", { name: "Dòng sau" }).locator("visible=true").first();
      if (await next.isDisabled()) break;
      await next.click();
    }
    throw new Error(`"${name}" bị khóa ở mọi đơn đã thử`);
  };
}

/** Mọi trạng thái chuẩn của một màn ở đường `url` (khóa là tên trạng thái của STATES). */
export function states(url: string): Record<string, RealCase> {
  return Object.fromEntries(Object.entries(STATES).map(([k, profile]) => [k, { url, profile }]));
}

/** states(url) cho module có nhiều màn: tên ca thêm tiền tố (vd. "ton-thuong"). */
function statesAs(prefix: string, url: string): Record<string, RealCase> {
  return Object.fromEntries(Object.entries(states(url)).map(([k, c]) => [`${prefix}-${k}`, c]));
}

const DESKTOP: readonly number[] = [768, 1024, 1280, 1512, 1920];

export interface Module {
  /** Task bước 4 làm lại module này (kế hoạch docs/yeu-cau/2026-12-19-ke-hoach-buoc-4.md mục 3, 4). */
  task: number;
  /** Đường của module thuộc task khác (vd. Đóng gói của thư mục warehouse thuộc Đơn hàng). */
  routeTasks?: Record<string, number>;
  /** Ca màn thật: tên ca → ca. Màn chưa chuyển sang khung để trống (vỡ của màn cũ không làm đỏ CI). */
  cases: Record<string, RealCase>;
}

/**
 * Module → task → ca. Khóa là thư mục src/screens/<module>, `shell` (trang khai ở src/app/router.tsx) hoặc `vo` (vỏ
 * app). Mọi đường màn của app phải thuộc một task ở đây (qa/manThat.test.ts đỏ kèm tên đường; chủ shop 19/12).
 */
export const MODULES: Record<string, Module> = {
  // Vỏ app (Task 719 phần 1, duyệt ở 719a; 19/12: thanh trái thu gọn mặc định, màn con trong menu thay hàng tab con).
  // Nội dung các màn chưa làm lại là "Màn này đang làm lại" (Task 719b), hiện trong ảnh của các ca này.
  vo: {
    task: 719,
    cases: {
      "may-tinh": { url: "/don", profile: "thuong", onlyShell: true, widths: DESKTOP },
      tim: {
        url: "/don",
        profile: "thuong",
        onlyShell: true,
        widths: [1280, 1512],
        steps: async (p) => {
          await p.getByRole("button", { name: "Tìm mọi thứ" }).click();
          await p.getByRole("dialog").waitFor();
        },
      },
      "man-con": {
        url: "/don",
        profile: "thuong",
        onlyShell: true,
        widths: [1280, 1512],
        steps: async (p) => {
          await p.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Đơn hàng" }).click();
          await p.getByRole("menu").waitFor();
        },
      },
      "mo-rong": {
        url: "/don",
        profile: "thuong",
        onlyShell: true,
        widths: DESKTOP,
        steps: async (p) => {
          await p.getByRole("button", { name: "Mở rộng menu" }).click();
          await p.getByRole("button", { name: "Thu gọn menu" }).waitFor();
        },
      },
      "dien-thoai": { url: "/don", profile: "thuong", onlyShell: true, widths: [390] },
      "dien-thoai-them": {
        url: "/don",
        profile: "thuong",
        onlyShell: true,
        widths: [390],
        steps: async (p) => {
          await p.getByRole("navigation", { name: "Menu dưới" }).getByRole("button", { name: "Thêm" }).click();
          await p.getByRole("dialog", { name: "Menu" }).waitFor();
        },
      },
    },
  },
  shell: { task: 735, cases: {} }, // /cai-dat (trang Tất cả cài đặt)
  // Đợt 1
  // Đơn hàng (Task 719, mẫu chốt 19/12): danh sách, khung chi tiết, chọn nhiều, trang Đóng gói (đường /warehouse/pack,
  // code ở src/screens/don nên ca nằm ở đây), Phiếu nhặt hàng.
  don: {
    task: 719,
    cases: {
      ...states("/don"),
      chon: {
        url: "/don",
        profile: "thuong",
        steps: async (p) => {
          // Ô đầu là "Chọn cả trang này"; chọn hai dòng đầu.
          const boxes = p.getByRole("checkbox", { name: /^Chọn / });
          await boxes.nth(1).check();
          await boxes.nth(2).check();
          await p.getByRole("region", { name: "Thao tác hàng loạt" }).waitFor();
        },
      },
      "loc-mo": {
        url: "/don",
        profile: "thuong",
        steps: async (p) => {
          await p.getByRole("button", { name: /^Thêm lọc/ }).click();
          await p.getByRole("dialog").waitFor();
        },
      },
      // Mở đơn bằng bấm dòng đầu (như nhân viên): khung biết vị trí "Đơn 1 / n" và nút lên, xuống như mẫu. Ca lỗi, không
      // quyền thì danh sách không có dòng, mở thẳng bằng ?mo=.
      mo: { url: "/don", profile: "thuong", steps: openFirst },
      "mo-kho": { url: "/don", profile: "tron", steps: openFirst },
      "mo-loi": { url: `/don?mo=${QA_ID}`, profile: "loi" },
      "mo-khong-quyen": { url: `/don?mo=${QA_ID}`, profile: "khong-quyen" },
      // Hộp hỏi lại, hộp nhập ở dữ liệu khó (chủ shop 19/12: hộp hủy đơn tràn màn với tên dài). Gửi SPX, hủy vận đơn,
      // tạo phiếu trả chưa có ca: API giả không có đơn đã xác nhận chưa gửi, vận đơn chờ thu gom, đơn đã giao.
      "hop-huy": { url: "/don", profile: "tron", widths: [1512, 390], steps: dialogOf("Hủy đơn", true) },
      // "kho": chi tiết đơn là một đối tượng (dòng 0), ở "tron" tổng đơn dòng 0 là 0 nên không ghi phiếu thu được.
      "hop-thu": { url: "/don", profile: "kho", widths: [1512, 390], steps: dialogOf("Ghi phiếu thu") },
      "hop-chi": { url: "/don", profile: "tron", widths: [1512, 390], steps: dialogOf("Ghi phiếu chi") },
      "hop-mien": { url: "/don", profile: "tron", widths: [1512, 390], steps: dialogOf("Miễn hoàn") },
      "hop-nhan-tra": { url: "/don", profile: "tron", widths: [1512, 390], steps: dialogOf("Nhận hàng trả") },
      "hop-trung": {
        url: "/don/trung",
        profile: "tron",
        widths: [1512, 390],
        steps: async (p) => {
          await p.getByRole("button", { name: "Hủy đơn này" }).first().click();
          await p.getByRole("alertdialog").waitFor();
        },
      },
      "dong-goi": { url: "/warehouse/pack", profile: "thuong" },
      "dong-goi-rong": { url: "/warehouse/pack", profile: "rong" },
      "dong-goi-nhieu": { url: "/warehouse/pack", profile: "200" },
      "phieu-nhat": { url: `/warehouse/picking-list?shipmentIds=${QA_ID}`, profile: "thuong" },
      "phieu-nhat-rong": { url: "/warehouse/picking-list", profile: "thuong" },
      trung: { url: "/don/trung", profile: "thuong" },
      "trung-rong": { url: "/don/trung", profile: "rong" },
      "trung-dai": { url: "/don/trung", profile: "tron" },
      "trung-loi": { url: "/don/trung", profile: "loi" },
      "trung-khong-quyen": { url: "/don/trung", profile: "khong-quyen" },
    },
  },
  // Đóng gói về Đơn → tab Đóng gói (719). Nhận hàng hoàn (Task 729): hai cột, thẻ nhận Tốt / Hỏng / Thiếu.
  warehouse: {
    task: 729,
    routeTasks: { "/warehouse/pack": 719, "/warehouse/picking-list": 719 },
    cases: {
      ...statesAs("nhan-hoan", "/warehouse/returns/receive"),
      "nhan-hoan-mo": { url: `/warehouse/returns/receive/${QA_ID}`, profile: "thuong" },
      "nhan-hoan-mo-kho": { url: `/warehouse/returns/receive/${QA_ID}`, profile: "tron" },
      "nhan-hoan-mo-loi": { url: `/warehouse/returns/receive/${QA_ID}`, profile: "loi" },
    },
  },
  // Lên đơn mở ở khung phải của màn Đơn (?mo=moi). "day": chọn khách và một sản phẩm của dữ liệu khó (tên 120 chữ,
  // mã dài, nhiều địa chỉ đã lưu), để soát thẻ khách, ô Giao tới, dòng sản phẩm, khối Tổng, cảnh báo trùng đơn.
  "len-don": {
    task: 722,
    cases: {
      form: { url: NEW_ORDER, profile: "thuong" },
      "form-kho": { url: NEW_ORDER, profile: "tron" },
      "form-day": { url: NEW_ORDER, profile: "tron", steps: fillNewOrder },
      "form-khong-quyen": { url: NEW_ORDER, profile: "khong-quyen" },
    },
  },
  // Sản phẩm (Task 723, mẫu src/mau1812/ProductListScreen.tsx, ProductScreen.tsx): danh sách, form sửa và thêm ở khung
  // phải, ngăn bài viết, thẻ Đã xóa, lọc thêm. Hồ sơ "tron" có dữ liệu khó riêng (qa/fakeSanPham.ts).
  products: {
    task: 723,
    cases: {
      ...states("/san-pham"),
      "sp-mo": { url: `/san-pham?mo=${QA_ID}`, profile: "tron" },
      "sp-mo-loi": { url: `/san-pham?mo=${QA_ID}`, profile: "loi" },
      "sp-bien-the": {
        url: `/san-pham?mo=${QA_ID}`,
        profile: "tron",
        steps: async (p) => {
          // Lưới biến thể và khối Giá (Đặt cùng lúc) nằm dưới phần đầu form: cuộn tới khối Giá.
          await p.getByText("Đặt cùng lúc", { exact: false }).locator("visible=true").first().scrollIntoViewIfNeeded();
        },
      },
      "sp-moi": { url: "/san-pham?mo=moi", profile: "tron" },
      "sp-da-xoa": { url: "/san-pham?tab=da-xoa", profile: "tron" },
      "sp-luu-loi": {
        url: "/san-pham?mo=moi",
        profile: "tron",
        steps: async (p) => {
          // Form trống bấm Lưu: khối "Chưa lưu được: N lỗi cần sửa" và các ô tô đỏ.
          await p
            .locator("main")
            .getByRole("button", { name: "Lưu", exact: true })
            .locator("visible=true")
            .first()
            .click();
          await p.getByRole("alert").first().waitFor();
        },
      },
      "sp-bai-viet": {
        url: `/san-pham?mo=${QA_ID}`,
        profile: "tron",
        steps: async (p) => {
          await p
            .locator("main")
            .getByRole("button", { name: "Mở", exact: true })
            .locator("visible=true")
            .first()
            .click();
          await p.getByRole("dialog").waitFor();
        },
      },
      "sp-loc": {
        url: "/san-pham",
        profile: "tron",
        widths: [1280, 1512],
        steps: async (p) => {
          await p.getByRole("button", { name: /^Lọc thêm/u }).click();
          await p.getByRole("dialog").waitFor();
        },
      },
    },
  },
  // Nhập Excel (Task 723, mẫu bước 1 không có: dựng từ khung). Có ?id= là kết quả kiểm của một bản nhập.
  imports: {
    task: 723,
    cases: {
      "nx-dau": { url: "/nhap-excel", profile: "thuong" },
      "nx-ket-qua": {
        url: `/nhap-excel?id=${QA_ID}&tep=${encodeURIComponent(`${HARD_NAME_60}.xlsx`)}`,
        profile: "tron",
      },
      "nx-loi": { url: `/nhap-excel?id=${QA_ID}`, profile: "loi" },
      "nx-hop-le": { url: `/nhap-excel?id=${QA_ID}&tep=san-pham-thang-12.xlsx`, profile: "mot" },
    },
  },
  khach: {
    task: 724,
    cases: {
      ...states("/khach"),
      "da-xoa": { url: "/khach?nhom=deleted", profile: "tron" },
      mo: { url: "/khach", profile: "thuong", steps: openRow("Liên hệ") },
      "mo-kho": { url: "/khach", profile: "tron", steps: openRow("Liên hệ") },
      "mo-loi": { url: `/khach?mo=${QA_ID}`, profile: "loi" },
      "mo-khong-quyen": { url: `/khach?mo=${QA_ID}`, profile: "khong-quyen" },
      gop: { url: "/khach", profile: "tron", steps: openMerge },
      moi: { url: "/khach?mo=moi", profile: "thuong" },
      "moi-khong-quyen": { url: "/khach?mo=moi", profile: "khong-quyen" },
      "cc-nguong": { url: "/khach", profile: "tron", steps: openTool("Ngưỡng nhóm khách") },
      "cc-nhan": { url: "/khach", profile: "tron", steps: openTool("Nhãn khách và quy tắc") },
      "cc-nhap": { url: "/khach", profile: "thuong", steps: openTool("Nhập khách từ Excel") },
      "cc-xuat": { url: "/khach", profile: "tron", steps: openTool("Xuất danh sách khách") },
    },
  },
  feedback: {
    task: 724,
    cases: {
      ...states("/khach/gop-y"),
      mo: { url: "/khach/gop-y", profile: "thuong", steps: openRow("Nội dung") },
      "mo-kho": { url: "/khach/gop-y", profile: "tron", steps: openRow("Nội dung") },
    },
  }, // Góp ý
  // Hộp chat (Task 725, mẫu src/mau1812/ChatScreen.tsx): danh sách, hội thoại mở, khung khách, tấm Lên đơn.
  inbox: {
    task: 725,
    cases: {
      ...states("/inbox"),
      mo: { url: `/inbox/${QA_ID}`, profile: "thuong" },
      "mo-kho": { url: `/inbox/${QA_ID}`, profile: "tron" },
      "mo-loi": { url: `/inbox/${QA_ID}`, profile: "loi" },
      "mo-khong-quyen": { url: `/inbox/${QA_ID}`, profile: "khong-quyen" },
      "thong-tin": { url: `/inbox/${QA_ID}`, profile: "tron", steps: openInfo },
      "len-don": { url: `/inbox/${QA_ID}`, profile: "thuong", steps: openNewOrder },
    },
  },
  // Đợt 2
  // Yêu cầu về đơn (Task 726): bảng, thanh trạng thái, chi tiết ở khung phải (?mo=), thanh con "Đã đóng".
  "order-requests": {
    task: 726,
    cases: {
      ...states("/don/yeu-cau"),
      mo: { url: "/don/yeu-cau", profile: "thuong", steps: openRow("Lịch sử") },
      "mo-kho": { url: "/don/yeu-cau", profile: "tron", steps: openRow("Lịch sử") },
      "mo-loi": { url: `/don/yeu-cau?mo=${QA_ID}`, profile: "loi" },
      "mo-khong-quyen": { url: `/don/yeu-cau?mo=${QA_ID}`, profile: "khong-quyen" },
      "da-dong": {
        url: "/don/yeu-cau",
        profile: "tron",
        steps: async (p) => {
          await p.getByRole("tab", { name: /^Đã đóng/u }).click();
          await p.getByRole("radiogroup", { name: "Trạng thái đã đóng" }).waitFor();
        },
      },
    },
  },
  // Cài đặt đơn và trang mục lục Cài đặt (Task 726): khung cài đặt chung (shared/khung/settings.tsx).
  "cai-dat-don": {
    task: 726,
    cases: {
      thuong: { url: "/cai-dat/don", profile: "thuong" },
      kho: { url: "/cai-dat/don", profile: "tron" },
      tai: { url: "/cai-dat/don", profile: "tai" },
      loi: { url: "/cai-dat/don", profile: "loi" },
      "khong-quyen": { url: "/cai-dat/don", profile: "khong-quyen" },
    },
  },
  "ops-lists": { task: 727, cases: {} },
  "dispatch-review": { task: 727, cases: {} },
  "auto-dispatch": { task: 727, cases: {} },
  carriers: { task: 727, cases: {} }, // kết nối, tài khoản, cài đặt vận chuyển
  cod: { task: 728, cases: {} },
  payments: { task: 728, cases: {} }, // Nghĩa vụ hoàn
  // Kho (Task 729, không có mẫu mau1812: theo khung như Đơn, Sản phẩm): Tồn kho, Phiếu kho (?mo=), Nhà cung cấp, Kiểm
  // kho, Kiểm kho mở sổ, Hàng hoàn đơn cũ.
  inventory: {
    task: 729,
    cases: {
      ...statesAs("ton", "/kho/ton"),
      ...statesAs("phieu", "/kho/phieu"),
      "phieu-mo": { url: `/kho/phieu?mo=${QA_ID}`, profile: "thuong" },
      "phieu-mo-kho": { url: `/kho/phieu?mo=${QA_ID}`, profile: "tron" },
      "phieu-mo-loi": { url: `/kho/phieu?mo=${QA_ID}`, profile: "loi" },
      "phieu-moi": { url: "/kho/phieu?mo=moi&kind=import", profile: "thuong" },
      ...statesAs("ncc", "/kho/nha-cung-cap"),
      ...statesAs("kiem", "/kho/kiem-kho"),
      "kiem-phien": { url: `/kho/kiem-kho/${QA_ID}`, profile: "thuong" },
      "kiem-phien-kho": { url: `/kho/kiem-kho/${QA_ID}`, profile: "tron" },
      "kiem-phien-loi": { url: `/kho/kiem-kho/${QA_ID}`, profile: "loi" },
      "mo-so": { url: "/kho/mo-so", profile: "thuong" },
      "mo-so-khong-quyen": { url: "/kho/mo-so", profile: "khong-quyen" },
      "mo-so-phien": { url: `/kho/mo-so/${QA_ID}`, profile: "thuong" },
      "mo-so-phien-kho": { url: `/kho/mo-so/${QA_ID}`, profile: "tron" },
      ...statesAs("hoan-cu", "/kho/hang-hoan-cu"),
    },
  },
  // Đợt 3
  kenh: { task: 730, cases: {} }, // kênh, cài đặt hộp chat, Page, nhãn, mẫu trả lời
  live: { task: 730, cases: {} },
  "ma-giam-gia": { task: 731, cases: {} },
  "web-campaigns": { task: 731, cases: {} }, // Chiến dịch giảm giá
  "flash-sales": { task: 731, cases: {} },
  "birthday-gifts": { task: 731, cases: {} },
  ctv: { task: 732, cases: {} },
  "web-banners": { task: 733, cases: {} },
  "web-looks": { task: 733, cases: {} },
  "web-carriers": { task: 733, cases: {} },
  "web-intake": { task: 733, cases: {} },
  "service-keys": { task: 733, cases: {} }, // Khóa dịch vụ
  reports: { task: 734, cases: {} },
  errors: { task: 735, cases: {} },
  health: { task: 735, cases: {} },
  jobs: { task: 735, cases: {} },
  "lost-files": { task: 735, cases: {} },
  audit: { task: 735, cases: {} },
  roles: { task: 735, cases: {} },
  staff: { task: 735, cases: {} },
  "bo-component": { task: 735, cases: {} }, // bỏ màn ở 735
};

/** Task của một đường màn (module là thư mục màn hay `shell`); undefined khi chưa có task nào nhận. */
export function taskOf(module: string, path: string): number | undefined {
  const m = MODULES[module];
  return m === undefined ? undefined : (m.routeTasks?.[path] ?? m.task);
}

export interface NamedCase extends RealCase {
  module: string;
  task: number;
  /** `<module>-<ca>`: tên báo cáo, tên ảnh. */
  name: string;
}

export function realCases(): NamedCase[] {
  return Object.entries(MODULES).flatMap(([module, m]) =>
    Object.entries(m.cases).map(([k, c]) => ({ ...c, module, task: m.task, name: `${module}-${k}` })),
  );
}

/** Ảnh PNG 1×1 xám trả cho mọi ảnh của API giả. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
  "base64",
);
/** Không còn yêu cầu API mới trong chừng này thì coi như màn đã vẽ xong; tối đa MAX_WAIT_MS. */
const QUIET_MS = 600;
/** Hồ sơ "loi": màn thử lại lỗi 5xx hai lần, cách 1 giây rồi 2 giây (app/queryClient shouldRetry, nhịp mặc định của
 *  TanStack Query); chờ im lâu hơn nhịp đó để chụp đúng trạng thái lỗi, không chụp lúc đang thử lại. */
const QUIET_ERROR_MS = 2_500;
const MAX_WAIT_MS = 10_000;

/**
 * Mở một ca trên Vite dev: API giả theo hồ sơ của ca, ảnh của API giả trả ảnh xám, mọi origin khác bị chặn. Chờ API im
 * QUIET_MS (hồ sơ "tai" không bao giờ trả lời: chờ đủ một nhịp rồi soát), phông chữ, thao tác của ca.
 */
export async function openRealCase(page: Page, base: string, spec: Spec, c: RealCase): Promise<void> {
  const hits = { n: 0, last: Date.now() };
  await page.route("**/*", async (route: Route) => {
    const url = new URL(route.request().url());
    if (url.origin === base) await route.fallback();
    else if (url.hostname === QA_HOST) await route.fulfill({ status: 200, contentType: "image/png", body: PNG });
    else await route.abort("blockedbyclient");
  });
  await routeFakeApi(page, spec, c.profile, () => {
    hits.n++;
    hits.last = Date.now();
  });
  await page.goto(`${base}${c.url}`, { waitUntil: "domcontentloaded", timeout: 120_000 });
  await page.locator("main").first().waitFor({ timeout: 60_000 });
  const start = Date.now();
  const quiet = c.profile === "loi" ? QUIET_ERROR_MS : QUIET_MS;
  while (Date.now() - start < MAX_WAIT_MS && !(hits.n > 0 && Date.now() - hits.last >= quiet)) {
    await page.waitForTimeout(100);
  }
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await c.steps?.(page);
  if (c.onlyShell === true) {
    await page.evaluate(() => {
      for (const m of document.querySelectorAll("main")) m.setAttribute("data-qa-ignore", "");
    });
  }
  await page.waitForTimeout(500);
}
