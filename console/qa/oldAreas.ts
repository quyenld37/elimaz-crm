// Vài quận của danh mục cũ cho API giả (trích từ bảng chuyển đổi 01/07/2025; mã xã mới là mã của fakeDon).

export interface NewUnit {
  provinceCode: string;
  provinceName: string;
  wardCode: string;
  wardName: string;
}

/** Tỉnh cũ → quận, huyện cũ → xã cũ → các xã mới nhận xã cũ đó. */
export const OLD_AREAS: Record<string, Record<string, Record<string, NewUnit[]>>> = {
  "Thành phố Hà Nội": {
    "Quận Cầu Giấy": {
      "Phường Dịch Vọng": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X6", wardName: "Phường Nghĩa Đô" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X1", wardName: "Phường Cầu Giấy" },
      ],
      "Phường Dịch Vọng Hậu": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X6", wardName: "Phường Nghĩa Đô" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X1", wardName: "Phường Cầu Giấy" },
      ],
      "Phường Mai Dịch": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X6", wardName: "Phường Nghĩa Đô" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X8", wardName: "Phường Từ Liêm" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X9", wardName: "Phường Phú Diễn" },
      ],
      "Phường Nghĩa Tân": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X6", wardName: "Phường Nghĩa Đô" },
      ],
      "Phường Nghĩa Đô": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X4", wardName: "Phường Ngọc Hà" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X5", wardName: "Phường Tây Hồ" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X6", wardName: "Phường Nghĩa Đô" },
      ],
      "Phường Quan Hoa": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X6", wardName: "Phường Nghĩa Đô" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X1", wardName: "Phường Cầu Giấy" },
      ],
      "Phường Trung Hòa": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X7", wardName: "Phường Yên Hòa" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X3", wardName: "Phường Thanh Xuân" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X10", wardName: "Phường Đại Mỗ" },
      ],
      "Phường Yên Hòa": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X1", wardName: "Phường Cầu Giấy" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X7", wardName: "Phường Yên Hòa" },
      ],
    },
    "Quận Nam Từ Liêm": {
      "Phường Cầu Diễn": [{ provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X8", wardName: "Phường Từ Liêm" }],
      "Phường Mễ Trì": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X7", wardName: "Phường Yên Hòa" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X8", wardName: "Phường Từ Liêm" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X10", wardName: "Phường Đại Mỗ" },
      ],
      "Phường Mỹ Đình 1": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X1", wardName: "Phường Cầu Giấy" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X8", wardName: "Phường Từ Liêm" },
      ],
      "Phường Mỹ Đình 2": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X1", wardName: "Phường Cầu Giấy" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X8", wardName: "Phường Từ Liêm" },
      ],
      "Phường Phú Đô": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X8", wardName: "Phường Từ Liêm" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X10", wardName: "Phường Đại Mỗ" },
      ],
      "Phường Phương Canh": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X11", wardName: "Phường Xuân Phương" },
      ],
      "Phường Trung Văn": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X3", wardName: "Phường Thanh Xuân" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X10", wardName: "Phường Đại Mỗ" },
      ],
      "Phường Tây Mỗ": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X11", wardName: "Phường Xuân Phương" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X12", wardName: "Phường Tây Mỗ" },
      ],
      "Phường Xuân Phương": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X11", wardName: "Phường Xuân Phương" },
      ],
      "Phường Đại Mỗ": [
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X11", wardName: "Phường Xuân Phương" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X12", wardName: "Phường Tây Mỗ" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X10", wardName: "Phường Đại Mỗ" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X0", wardName: "Phường Hà Đông" },
        { provinceCode: "T1", provinceName: "Hà Nội", wardCode: "T1X13", wardName: "Phường Dương Nội" },
      ],
    },
  },
  "Thành phố Hồ Chí Minh": {
    "Quận 1": {
      "Phường Bến Nghé": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X0", wardName: "Phường Sài Gòn" },
      ],
      "Phường Bến Thành": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X2", wardName: "Phường Bến Thành" },
      ],
      "Phường Cô Giang": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X6", wardName: "Phường Cầu Ông Lãnh" },
      ],
      "Phường Cầu Kho": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X6", wardName: "Phường Cầu Ông Lãnh" },
      ],
      "Phường Cầu Ông Lãnh": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X2", wardName: "Phường Bến Thành" },
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X6", wardName: "Phường Cầu Ông Lãnh" },
      ],
      "Phường Nguyễn Cư Trinh": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X6", wardName: "Phường Cầu Ông Lãnh" },
      ],
      "Phường Nguyễn Thái Bình": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X0", wardName: "Phường Sài Gòn" },
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X2", wardName: "Phường Bến Thành" },
      ],
      "Phường Phạm Ngũ Lão": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X2", wardName: "Phường Bến Thành" },
      ],
      "Phường Tân Định": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X3", wardName: "Phường Tân Định" },
      ],
      "Phường Đa Kao": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X3", wardName: "Phường Tân Định" },
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X0", wardName: "Phường Sài Gòn" },
      ],
    },
    "Quận Phú Nhuận": {
      "Phường 1": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X8", wardName: "Phường Cầu Kiệu" },
      ],
      "Phường 2": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X8", wardName: "Phường Cầu Kiệu" },
      ],
      "Phường 4": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X7", wardName: "Phường Đức Nhuận" },
      ],
      "Phường 5": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X7", wardName: "Phường Đức Nhuận" },
      ],
      "Phường 7": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X8", wardName: "Phường Cầu Kiệu" },
      ],
      "Phường 8": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X9", wardName: "Phường Phú Nhuận" },
      ],
      "Phường 9": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X7", wardName: "Phường Đức Nhuận" },
      ],
      "Phường 10": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X9", wardName: "Phường Phú Nhuận" },
      ],
      "Phường 11": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X9", wardName: "Phường Phú Nhuận" },
      ],
      "Phường 13": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X9", wardName: "Phường Phú Nhuận" },
      ],
      "Phường 15": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X8", wardName: "Phường Cầu Kiệu" },
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X9", wardName: "Phường Phú Nhuận" },
      ],
    },
    "Huyện Hóc Môn": {
      "Thị trấn Hóc Môn": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X10", wardName: "Xã Hóc Môn" },
      ],
      "Xã Bà Điểm": [{ provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X13", wardName: "Xã Bà Điểm" }],
      "Xã Nhị Bình": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X11", wardName: "Xã Đông Thạnh" },
      ],
      "Xã Thới Tam Thôn": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X11", wardName: "Xã Đông Thạnh" },
      ],
      "Xã Trung Chánh": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X13", wardName: "Xã Bà Điểm" },
      ],
      "Xã Tân Hiệp": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X10", wardName: "Xã Hóc Môn" },
      ],
      "Xã Tân Thới Nhì": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X12", wardName: "Xã Xuân Thới Sơn" },
      ],
      "Xã Tân Xuân": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X10", wardName: "Xã Hóc Môn" },
      ],
      "Xã Xuân Thới Sơn": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X12", wardName: "Xã Xuân Thới Sơn" },
      ],
      "Xã Xuân Thới Thượng": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X13", wardName: "Xã Bà Điểm" },
      ],
      "Xã Xuân Thới Đông": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X12", wardName: "Xã Xuân Thới Sơn" },
      ],
      "Xã Đông Thạnh": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X11", wardName: "Xã Đông Thạnh" },
      ],
    },
  },
  "Tỉnh Bà Rịa - Vũng Tàu": {
    "Thành phố Vũng Tàu": {
      "Phường 1": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X14", wardName: "Phường Vũng Tàu" },
      ],
      "Phường 2": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X14", wardName: "Phường Vũng Tàu" },
      ],
      "Phường 3": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X14", wardName: "Phường Vũng Tàu" },
      ],
      "Phường 4": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X14", wardName: "Phường Vũng Tàu" },
      ],
      "Phường 5": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X14", wardName: "Phường Vũng Tàu" },
      ],
      "Phường 7": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X15", wardName: "Phường Tam Thắng" },
      ],
      "Phường 8": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X15", wardName: "Phường Tam Thắng" },
      ],
      "Phường 9": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X15", wardName: "Phường Tam Thắng" },
      ],
      "Phường 10": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X16", wardName: "Phường Rạch Dừa" },
      ],
      "Phường 11": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X17", wardName: "Phường Phước Thắng" },
      ],
      "Phường 12": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X17", wardName: "Phường Phước Thắng" },
      ],
      "Phường Nguyễn An Ninh": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X15", wardName: "Phường Tam Thắng" },
      ],
      "Phường Rạch Dừa": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X16", wardName: "Phường Rạch Dừa" },
      ],
      "Phường Thắng Nhì": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X14", wardName: "Phường Vũng Tàu" },
      ],
      "Phường Thắng Nhất": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X16", wardName: "Phường Rạch Dừa" },
      ],
      "Phường Thắng Tam": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X14", wardName: "Phường Vũng Tàu" },
      ],
      "Xã Long Sơn": [
        { provinceCode: "T0", provinceName: "TP Hồ Chí Minh", wardCode: "T0X18", wardName: "Xã Long Sơn" },
      ],
    },
  },
  "Tỉnh Ninh Thuận": {
    "Thành phố Phan Rang-Tháp Chàm": {
      "Phường Bảo An": [{ provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X3", wardName: "Phường Bảo An" }],
      "Phường Kinh Dinh": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X4", wardName: "Phường Phan Rang" },
      ],
      "Phường Mỹ Bình": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X5", wardName: "Phường Đông Hải" },
      ],
      "Phường Mỹ Hải": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X5", wardName: "Phường Đông Hải" },
      ],
      "Phường Mỹ Đông": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X5", wardName: "Phường Đông Hải" },
      ],
      "Phường Phước Mỹ": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X3", wardName: "Phường Bảo An" },
      ],
      "Phường Phủ Hà": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X4", wardName: "Phường Phan Rang" },
      ],
      "Phường Văn Hải": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X6", wardName: "Phường Ninh Chử" },
      ],
      "Phường Đài Sơn": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X4", wardName: "Phường Phan Rang" },
      ],
      "Phường Đô Vinh": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X2", wardName: "Phường Đô Vinh" },
      ],
      "Phường Đông Hải": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X5", wardName: "Phường Đông Hải" },
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X7", wardName: "Xã Phước Dinh" },
      ],
      "Phường Đạo Long": [
        { provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X4", wardName: "Phường Phan Rang" },
      ],
      "Xã Thành Hải": [{ provinceCode: "T6", provinceName: "Khánh Hòa", wardCode: "T6X3", wardName: "Phường Bảo An" }],
    },
  },
};

const PROVINCES = Object.entries(OLD_AREAS).map(([name, districts], p) => ({
  code: `C${String(p)}`,
  name,
  districts: Object.entries(districts).map(([district, wards], d) => ({
    code: `C${String(p)}Q${String(d)}`,
    name: district,
    wards: Object.entries(wards).map(([ward, newAreas], w) => ({
      code: `C${String(p)}Q${String(d)}X${String(w)}`,
      name: ward,
      newAreas,
    })),
  })),
}));

/** Như listOldAdminUnits: rỗng → tỉnh, mã tỉnh → quận, mã quận → xã kèm xã mới. */
export function oldUnits(parent: string) {
  const bare = (u: { code: string; name: string }) => ({ code: u.code, name: u.name, newAreas: [] });
  if (parent === "") return PROVINCES.map(bare);
  const province = PROVINCES.find((p) => p.code === parent);
  if (province !== undefined) return province.districts.map(bare);
  return PROVINCES.flatMap((p) => p.districts).find((d) => d.code === parent)?.wards ?? [];
}

/** Phần oldArea của địa chỉ trả về; mã rỗng hay lạ → undefined. */
export function oldAreaOf(wardCode: unknown) {
  for (const p of PROVINCES)
    for (const d of p.districts)
      for (const w of d.wards)
        if (w.code === wardCode)
          return {
            provinceCode: p.code,
            provinceName: p.name,
            districtCode: d.code,
            districtName: d.name,
            wardCode: w.code,
            wardName: w.name,
          };
  return undefined;
}
