import { useQuery } from "@tanstack/react-query";
import { listWebsites } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";

export const websitesKey = queryKey("platform.websites");

export const useWebsites = () =>
  useQuery({ queryKey: websitesKey, queryFn: async () => (await unwrap(listWebsites())).items });
