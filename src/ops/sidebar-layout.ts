import * as z from "zod/mini";
import { ulid } from "ulid";
import { Problem, type Bindings } from "../env";
import { sidebarLayout } from "../sidebar-layout";
import type { User } from "./access";

const update = z.object({
  version: z.nullable(z.string().check(z.length(26))),
  layout: sidebarLayout,
});

export async function getSidebarLayout(env: Bindings, user: User) {
  const row = await env.DB.prepare("SELECT version,layout FROM sidebar_layouts WHERE actor=?")
    .bind(user.id)
    .first<{ version: string; layout: string }>();
  return row ? { version: row.version, layout: sidebarLayout.parse(JSON.parse(row.layout)) } : null;
}

export async function saveSidebarLayout(env: Bindings, user: User, data: Record<string, unknown>) {
  const { success, data: change } = update.safeParse(data);
  if (!success) throw new Problem(400, "Invalid sidebar layout");
  const version = ulid();
  const result = await env.DB.prepare(`INSERT INTO sidebar_layouts(actor,version,layout)
    SELECT id,?1,?2 FROM users WHERE id=?3 AND disabled_at IS NULL
      AND (SELECT version FROM sidebar_layouts WHERE actor=?3) IS ?4
    ON CONFLICT(actor) DO UPDATE SET version=excluded.version,layout=CASE
      WHEN json_type(excluded.layout,'$.inboxViews') IS NULL AND json_type(sidebar_layouts.layout,'$.inboxViews')='array'
      THEN json_set(excluded.layout,'$.inboxViews',json_extract(sidebar_layouts.layout,'$.inboxViews')) ELSE excluded.layout END
    RETURNING layout`)
    .bind(version, JSON.stringify(change.layout), user.id, change.version)
    .first<{ layout: string }>();
  return result ? { version, layout: sidebarLayout.parse(JSON.parse(result.layout)) } : null;
}
