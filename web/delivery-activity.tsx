import { useState } from "react";
import { createPortal } from "react-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, Inbox } from "lucide-react";
import * as z from "zod/mini";
import { api } from "./api";
import { WorkspaceDialog } from "./workspace-dialog";

const notice = z.object({
  audit_id: z.string(),
  mailbox_id: z.string(),
  address: z.string(),
  name: z.string(),
  at: z.number(),
  op: z.string(),
  revision: z.nullable(z.number()),
  rule_name: z.nullable(z.string()),
  reversible: z.number(),
});
type Notice = z.infer<typeof notice>;
const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const labels: Record<string, string> = {
  egress_destination_add: "Registered a forwarding address",
  webhook_create: "Created a webhook",
  webhook_disable: "Disabled a webhook",
  webhook_rotate: "Rotated a webhook key",
  rule_disable: "Disabled a rule",
  rule_restore: "Restored a rule",
};
function actionLabel(n: Notice) {
  return labels[n.op] ?? (n.revision === 1 ? "Created a rule" : "Changed a delivery rule");
}
function NoticeGroups({
  rows,
  busy,
  act,
}: {
  rows: Notice[];
  busy: boolean;
  act: (row: Notice, undo: boolean) => void;
}) {
  const groups = new Map<string, Notice[]>();
  for (const n of rows) {
    const entries = groups.get(n.mailbox_id);
    if (entries) entries.push(n);
    else groups.set(n.mailbox_id, [n]);
  }
  return Array.from(groups, ([id, entries]) => (
    <section key={id} className="notice-group">
      <h2>
        <Inbox size={15} aria-hidden="true" />
        {entries[0].address}
      </h2>
      <ul>
        {entries.map((n) => (
          <li key={n.audit_id}>
            <strong>{n.rule_name || actionLabel(n)}</strong>
            <p>
              {n.name}
              {n.rule_name && " · " + actionLabel(n)}
            </p>
            <time dateTime={new Date(n.at).toISOString()}>{stamp.format(n.at)}</time>
            <div className="notice-actions">
              <button type="button" className="quiet" disabled={busy} onClick={() => act(n, false)}>
                <Check size={14} />
                Acknowledge
              </button>
              {!!n.reversible && (
                <button
                  type="button"
                  className="quiet"
                  disabled={busy}
                  onClick={() => act(n, true)}
                >
                  {n.op.startsWith("webhook_") ? "Disable webhook" : "Undo change"}
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  ));
}

export function DeliveryActivity() {
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const client = useQueryClient();
  const q = useQuery({
    queryKey: ["egress-notices"],
    refetchInterval: 30000,
    queryFn: async () => z.array(notice).parse(await api("notices")),
  });
  const rows = q.data ?? [];
  const count = rows.length > 30 ? "30+" : String(rows.length);
  const label = rows.length
    ? count + (rows.length === 1 ? " pending delivery change" : " pending delivery changes")
    : "Delivery changes";
  async function act(n: Notice, undo: boolean) {
    setBusy(true);
    setError("");
    try {
      if (undo) {
        await api("mailboxes/" + n.mailbox_id + "/activity/" + n.audit_id, {});
        for (const key of ["rules", "webhooks", "activity"])
          void client.invalidateQueries({ queryKey: [key, n.mailbox_id] });
      }
      await api("notices/" + n.audit_id + "/ack", {});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update this change");
    } finally {
      await q.refetch();
      setBusy(false);
    }
  }
  return (
    <>
      <button
        className="notice-trigger"
        type="button"
        title={label}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setError("");
          setOpen(true);
        }}
      >
        <Bell size={18} aria-hidden="true" />
        {!!rows.length && <span className="notice-count">{count}</span>}
      </button>
      {open &&
        createPortal(
          <WorkspaceDialog title="Delivery changes" onClose={() => setOpen(false)}>
            <div className="delivery-activity">
              {(error || q.error) && <p role="alert">{error || q.error?.message}</p>}
              {q.isPending && <p role="status">Loading changes…</p>}
              {q.data && (
                <p className="notice-summary" role="status">
                  {rows.length > 30
                    ? "Showing the latest 30 pending changes"
                    : rows.length
                      ? rows.length +
                        (rows.length === 1 ? " change to review" : " changes to review")
                      : "No pending delivery changes"}
                </p>
              )}
              <NoticeGroups
                rows={rows.slice(0, 30)}
                busy={busy}
                act={(n, undo) => void act(n, undo)}
              />
            </div>
          </WorkspaceDialog>,
          document.body,
        )}
    </>
  );
}
