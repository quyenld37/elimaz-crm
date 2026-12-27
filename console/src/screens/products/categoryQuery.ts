// Danh sách danh mục, dùng chung cho màn Danh mục, form danh mục và các màn Sản phẩm.
import { useQuery } from "@tanstack/react-query";
import { listCategories } from "../../api";
import { unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";

export const categoriesKey = queryKey(TOPICS.product, "categories");

export const categoriesQuery = { queryKey: categoriesKey, queryFn: () => unwrap(listCategories()) };

export const useCategories = () => useQuery(categoriesQuery);
