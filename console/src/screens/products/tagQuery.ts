// Nhãn sản phẩm và các danh sách chọn, dùng chung cho chi tiết và form sản phẩm.
import { useQuery } from "@tanstack/react-query";
import { listTags } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useAttributes } from "./attributeQuery";
import { useBrands } from "./brandQuery";
import { useCategories } from "./categoryQuery";

const useTags = () => useQuery({ queryKey: queryKey(TOPICS.product, "tags"), queryFn: () => unwrap(listTags()) });

export function useProductChoices() {
  return { categories: useCategories(), attributes: useAttributes(), brands: useBrands(), tags: useTags() };
}
