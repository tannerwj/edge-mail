import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import {
  defaultSidebarLayout,
  sidebarLayout,
  type SidebarPreferences,
} from "../src/sidebar-layout";
import { api } from "./api";

const response = z.nullable(z.object({ version: z.string(), layout: sidebarLayout }));
type Update = (layout: SidebarPreferences) => SidebarPreferences;
const path = "sidebar-layout";
const read = async () => response.parse(await api(path));
const save = async (version: string | null, layout: SidebarPreferences) =>
  response.parse(await api(path, { version, layout }));

function legacyLayout(email: string) {
  try {
    return sidebarLayout.safeParse(
      JSON.parse(localStorage.getItem("edge-mail-sidebar:" + email) ?? "null"),
    ).data;
  } catch {
    return undefined;
  }
}

export function useSidebarPreferences(email: string) {
  const client = useQueryClient();
  const key = [path, email];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const stored = await read();
      if (stored) return stored;
      const legacy = legacyLayout(email);
      return legacy ? ((await save(null, legacy)) ?? (await read())) : null;
    },
    refetchInterval: 15000,
  });
  const mutation = useMutation({
    scope: { id: path + email },
    mutationFn: async (apply: Update) => {
      await client.cancelQueries({ queryKey: key });
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await read();
        const saved = await save(
          current?.version ?? null,
          apply(current?.layout ?? defaultSidebarLayout),
        );
        if (saved) return saved;
      }
      throw Error("Sidebar changed on another device. Try again.");
    },
    onSuccess: async (saved) => {
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, saved);
    },
  });
  return {
    preferences: query.data?.layout ?? legacyLayout(email) ?? defaultSidebarLayout,
    ready: query.isSuccess,
    error: mutation.error ?? query.error,
    update: mutation.mutate,
    commit: mutation.mutateAsync,
    retry: () => {
      if (mutation.error && mutation.variables) mutation.mutate(mutation.variables);
      else void query.refetch();
    },
  };
}
export type { SidebarPreferences };
