import { useQuery } from "@tanstack/react-query";
import { listWebsites, websitesKey } from "./pendingApi";

export const useWebsites = () => useQuery({ queryKey: websitesKey, queryFn: listWebsites });
