import * as z from "zod/mini";
import { api } from "./api";

const link = z.object({ href: z.string() });
export async function isolatedFileLink(path: string) {
  const url = new URL(link.parse(await api(path)).href);
  if (!["http:", "https:"].includes(url.protocol) || url.origin === location.origin)
    throw Error("Invalid content origin");
  return url.href;
}
