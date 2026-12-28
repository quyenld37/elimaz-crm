// Ngân hàng nhận chuyển khoản, chép từ https://api.vietqr.io/v2/banks ngày 25/12/2026 (78 dòng). Màn không gọi ra ngoài lúc
// chạy. Bỏ ViCasso: trùng BIN 971022 với BaoKim (cùng là ví của Bảo Kim).

export interface Bank {
  bin: string;
  code: string;
  /** Tên ngắn, gửi lên máy chủ làm bankName. */
  name: string;
  full: string;
}

const ROWS: readonly (readonly [bin: string, code: string, name: string, full: string])[] = [
  ["970415", "ICB", "VietinBank", "Ngân hàng TMCP Công thương Việt Nam"],
  ["970436", "VCB", "Vietcombank", "Ngân hàng TMCP Ngoại Thương Việt Nam"],
  ["970418", "BIDV", "BIDV", "Ngân hàng TMCP Đầu tư và Phát triển Việt Nam"],
  ["970405", "VBA", "Agribank", "Ngân hàng Nông nghiệp và Phát triển Nông thôn Việt Nam"],
  ["970448", "OCB", "OCB", "Ngân hàng TMCP Phương Đông"],
  ["970422", "MB", "MBBank", "Ngân hàng TMCP Quân đội"],
  ["970407", "TCB", "Techcombank", "Ngân hàng TMCP Kỹ thương Việt Nam"],
  ["970416", "ACB", "ACB", "Ngân hàng TMCP Á Châu"],
  ["970432", "VPB", "VPBank", "Ngân hàng TMCP Việt Nam Thịnh Vượng"],
  ["970423", "TPB", "TPBank", "Ngân hàng TMCP Tiên Phong"],
  ["970403", "STB", "Sacombank", "Ngân hàng TMCP Sài Gòn Tài Lộc"],
  ["970437", "HDB", "HDBank", "Ngân hàng TMCP Phát triển Thành phố Hồ Chí Minh"],
  ["970454", "VCCB", "VietCapitalBank", "Ngân hàng TMCP Bản Việt"],
  ["970429", "SCB", "SCB", "Ngân hàng TMCP Sài Gòn"],
  ["970441", "VIB", "VIB", "Ngân hàng TMCP Quốc tế Việt Nam"],
  ["970443", "SHB", "SHB", "Ngân hàng TMCP Sài Gòn - Hà Nội"],
  ["970431", "EIB", "Eximbank", "Ngân hàng TMCP Xuất Nhập khẩu Việt Nam"],
  ["970426", "MSB", "MSB", "Ngân hàng TMCP Hàng Hải"],
  ["546034", "CAKE", "CAKE", "TMCP Việt Nam Thịnh Vượng - Ngân hàng số CAKE by VPBank"],
  ["546035", "Ubank", "Ubank", "TMCP Việt Nam Thịnh Vượng - Ngân hàng số Ubank by VPBank"],
  [
    "971005",
    "VTLMONEY",
    "ViettelMoney",
    "Tổng Công ty Dịch vụ số Viettel - Chi nhánh tập đoàn công nghiệp viễn thông Quân Đội",
  ],
  ["963388", "TIMO", "Timo", "Ngân hàng số Timo by Ban Viet Bank (Timo by Ban Viet Bank)"],
  [
    "971011",
    "VNPTMONEY",
    "VNPTMoney",
    "Trung tâm dịch vụ tài chính số VNPT- Chi nhánh Tổng công ty truyền thông (VNPT Fintech)",
  ],
  ["970400", "SGICB", "SaigonBank", "Ngân hàng TMCP Sài Gòn Công Thương"],
  ["970409", "BAB", "BacABank", "Ngân hàng TMCP Bắc Á"],
  ["970412", "PVCB", "PVcomBank", "Ngân hàng TMCP Đại Chúng Việt Nam"],
  ["971133", "PVDB", "PVcomBank Pay", "Ngân hàng số PVcomBank"],
  ["971025", "momo", "MoMo", "CTCP Dịch Vụ Di Động Trực Tuyến"],
  ["970414", "MBV", "MBV", "Ngân hàng TNHH MTV Việt Nam Hiện Đại"],
  ["970419", "NCB", "NCB", "Ngân hàng TMCP Quốc Dân"],
  ["970424", "SHBVN", "ShinhanBank", "Ngân hàng TNHH MTV Shinhan Việt Nam"],
  ["970425", "ABB", "ABBANK", "Ngân hàng TMCP An Bình"],
  ["970427", "VAB", "VietABank", "Ngân hàng TMCP Việt Á"],
  ["970428", "NAB", "NamABank", "Ngân hàng TMCP Nam Á"],
  ["970430", "PGB", "PGBank", "Ngân hàng TMCP Thịnh vượng và Phát triển"],
  ["970433", "VIETBANK", "VietBank", "Ngân hàng TMCP Việt Nam Thương Tín"],
  ["970438", "BVB", "BaoVietBank", "Ngân hàng TMCP Bảo Việt"],
  ["970440", "SEAB", "SeABank", "Ngân hàng TMCP Đông Nam Á"],
  ["970446", "COOPBANK", "COOPBANK", "Ngân hàng Hợp tác xã Việt Nam"],
  ["970449", "LPB", "LPBank", "Ngân hàng TMCP Lộc Phát Việt Nam"],
  ["970452", "KLB", "KienLongBank", "Ngân hàng TMCP Kiên Long"],
  ["668888", "KBank", "KBank", "Ngân hàng Đại chúng TNHH Kasikornbank"],
  ["970467", "KEBHANAHN", "KEBHANAHN", "Ngân hàng KEB Hana – Chi nhánh Hà Nội"],
  ["168999", "CUBHCM", "CUBHCM", "Ngân hàng Cathay United Bank – Chi nhánh Hồ Chí Minh"],
  ["977777", "MAFC", "MAFC", "Công ty Tài chính TNHH MTV Mirae Asset (Việt Nam)"],
  ["963326", "TNEX", "TNEX", "TNEX by MSB"],
  ["971101", "ZALOPAY", "ZaloPay", "Ví điện tử ZaloPay"],
  ["971022", "BAOKIM", "BaoKim", "Công ty Cổ phần Thương mại Điện tử Bảo Kim"],
  ["970466", "KEBHANAHCM", "KEBHanaHCM", "Ngân hàng KEB Hana – Chi nhánh Thành phố Hồ Chí Minh"],
  ["999888", "VBSP", "VBSP", "Ngân hàng Chính sách Xã hội"],
  ["971032", "MVAS", "MVAS", "Trung tâm Dịch vụ số Mobifone – Chi nhánh Tổng Công ty viễn thông Mobifone"],
  ["963669", "ICBC", "ICBC", "Ngân hàng Công thương Trung Quốc – Chi nhánh thành phố Hà Nội"],
  ["963686", "ESUN", "ESUN", "Ngân hàng Thương mại TNHH E.SUN – Chi nhánh Đồng Nai (ESUNBANK)"],
  ["970465", "BSP", "BSP", "Ngân hàng SinoPac - Chi nhánh Thành phố Hồ Chí Minh"],
  ["963688", "BOCHK", "BOCHK", "Ngân hàng Bank of China (Hong Kong) Limited – Chi nhánh Hồ Chí Minh"],
  ["963668", "BNP HN", "BNP HN", "Ngân hàng BNP Paribas – Chi nhánh Hà Nội"],
  ["555666", "BIDC", "BIDC", "Ngân hàng Đầu Tư Và Phát Triển Campuchia - Chi nhánh Hà Nội"],
  ["963666", "BNP HCM", "BNP HCM", "Ngân hàng BNP Paribas – Chi nhánh Thành phố Hồ Chí Minh"],
  ["970434", "IVB", "IndovinaBank", "Ngân hàng TNHH Indovina"],
  [
    "970444",
    "CBB",
    "CBBank",
    "Ngân hàng Thương mại trách nhiệm hữu hạn một thành viên Ngoại thương Công nghệ số (Vietcombank Neo Limited)",
  ],
  ["422589", "CIMB", "CIMB", "Ngân hàng TNHH MTV CIMB Việt Nam"],
  ["796500", "DBS", "DBSBank", "DBS Bank Ltd - Chi nhánh Thành phố Hồ Chí Minh"],
  ["970406", "Vikki", "Vikki", "Ngân hàng TNHH Một thành viên số Vikki"],
  ["970408", "GPB", "GPBank", "Ngân hàng Thương mại TNHH MTV Dầu Khí Toàn Cầu"],
  ["970442", "HLBVN", "HongLeong", "Ngân hàng TNHH MTV Hong Leong Việt Nam"],
  ["458761", "HSBC", "HSBC", "Ngân hàng TNHH MTV HSBC (Việt Nam)"],
  ["970455", "IBK - HN", "IBKHN", "Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh Hà Nội"],
  ["970456", "IBK - HCM", "IBKHCM", "Ngân hàng Công nghiệp Hàn Quốc - Chi nhánh TP. Hồ Chí Minh"],
  ["533948", "CITIBANK", "Citibank", "Ngân hàng Citibank, N.A. - Chi nhánh Hà Nội"],
  ["801011", "NHB HN", "Nonghyup", "Ngân hàng Nonghyup - Chi nhánh Hà Nội"],
  ["970439", "PBVN", "PublicBank", "Ngân hàng TNHH MTV Public Việt Nam"],
  ["970410", "SCVN", "StandardChartered", "Ngân hàng TNHH MTV Standard Chartered Bank Việt Nam"],
  ["970458", "UOB", "UnitedOverseas", "Ngân hàng United Overseas - Chi nhánh TP. Hồ Chí Minh"],
  ["970421", "VRB", "VRB", "Ngân hàng Liên doanh Việt - Nga"],
  ["970457", "WVN", "Woori", "Ngân hàng TNHH MTV Woori Việt Nam"],
  ["970462", "KBHN", "KookminHN", "Ngân hàng Kookmin - Chi nhánh Hà Nội"],
  ["970463", "KBHCM", "KookminHCM", "Ngân hàng Kookmin - Chi nhánh Thành phố Hồ Chí Minh"],
];

export const BANKS: readonly Bank[] = ROWS.map(([bin, code, name, full]) => ({ bin, code, name, full }));

export const bankOf = (bin: string) => BANKS.find((b) => b.bin === bin);

/** Bỏ dấu, hoa thường, khoảng trắng: "viet com" cũng ra Vietcombank. */
const fold = (s: string) =>
  s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase().replace(/\s+/gu, "");

const INDEX = BANKS.map((bank) => ({
  bank,
  code: fold(bank.code),
  name: fold(bank.name),
  all: [bank.name, bank.code, bank.full, bank.bin].map(fold).join("|"),
}));

/** Đúng mã viết tắt trước, rồi tên ngắn bắt đầu bằng chữ gõ, rồi chỗ khác có chữ đó. */
export function searchBanks(q: string): Bank[] {
  const text = fold(q);
  if (text === "") return [...BANKS];
  const rank = (x: (typeof INDEX)[number]) => (x.code === text ? 0 : x.name.startsWith(text) ? 1 : 2);
  return INDEX.filter((x) => x.all.includes(text))
    .sort((a, b) => rank(a) - rank(b))
    .map((x) => x.bank);
}
