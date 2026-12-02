// Kiểu tối thiểu cho js-yaml 4 (gói không kèm kiểu; bộ kiểm chỉ dùng `load`, bản 4 mặc định chỉ dựng kiểu dữ liệu
// JSON thuần, không chạy mã).
declare module "js-yaml" {
  export function load(text: string): unknown;
  const yaml: { load: typeof load };
  export default yaml;
}
