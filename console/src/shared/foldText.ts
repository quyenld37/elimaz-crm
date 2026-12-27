/** Chữ thường, khoảng trắng gọn. */
export const lowerText = (s: string) => s.trim().replace(/\s+/gu, " ").normalize("NFC").toLocaleLowerCase("vi");
/** Bỏ thêm dấu tiếng Việt, để tìm không cần gõ dấu. */
export const foldText = (s: string) => lowerText(s).normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gu, "d");
