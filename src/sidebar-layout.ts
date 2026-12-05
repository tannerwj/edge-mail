import * as z from "zod/mini";

const key = z.string().check(z.minLength(1), z.maxLength(80));
const items = z.array(key).check(z.maxLength(512));
export const sidebarLayout = z.object({
  pinned: items,
  inboxViews: z.optional(items),
  hidden: items,
  order: items,
  collapsed: z
    .record(key, z.boolean())
    .check(z.refine((value) => Object.keys(value).length <= 512)),
});
export type SidebarPreferences = z.infer<typeof sidebarLayout>;
export const defaultSidebarLayout: SidebarPreferences = {
  pinned: [],
  hidden: [],
  order: [],
  collapsed: { domains: true },
};
