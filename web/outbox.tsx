import { Clock3, Send } from "lucide-react";
import { MailFolder } from "./mail-folder";
import { useQuery } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api, type Box } from "./api";
import { WorkRow } from "./work-row";
import { QueuedActions, useQueueActions } from "./queued-actions";
import { useWorkFilter, WorkFilter } from "./work-filter";

const schema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      subject: z.string(),
      recipient: z.optional(z.string()),
      state: z.string(),
      created_at: z.string(),
      can_reopen: z.optional(z.number()),
      schedule_revision: z.nullish(z.number()),
      awaiting_approval: z.optional(z.number()),
      due_ms: z.number(),
      scheduled_for: z.nullable(z.number()),
      error_code: z.nullable(z.string()),
      provider: z.string(),
    }),
  ),
});
const statuses: Record<string, string> = {
  uncertain: "May have been sent",
  deferred: "Delivery delayed",
  claimed: "Sending",
  cancelled: "Cancelled",
  failed: "Failed",
  sent: "Sent",
};
function deliveryLabel(item: z.infer<typeof schema>["items"][number]) {
  if (item.awaiting_approval) return "Awaiting your approval";
  if (item.state === "held") return item.scheduled_for ? "Scheduled" : "Waiting to send";
  if (item.state === "sent" && item.provider === "capture") return "Captured";
  return statuses[item.state] ?? item.state;
}
const pending = (item: { state: string }) => ["held", "deferred", "claimed"].includes(item.state);

export function Outbox({ box, scheduled = false }: { box: Box; scheduled?: boolean }) {
  const filter = useWorkFilter();
  const actions = useQueueActions();
  const path = "mailboxes/" + box.id + "/outbox";
  const q = useQuery({
    queryKey: ["outbox", box.id, scheduled],
    queryFn: async () => schema.parse(await api(scheduled ? path + "/scheduled" : path)),
    refetchInterval: (query) => {
      const due = query.state.data?.items.filter(pending).map((item) => item.due_ms);
      return due?.length ? Math.max(2000, Math.min(60000, Math.min(...due) - Date.now())) : false;
    },
  });
  const rows = q.data?.items.filter((item) =>
    filter.match(item.subject, item.recipient, deliveryLabel(item)),
  );
  return (
    <MailFolder
      title={scheduled ? "Scheduled" : "Outbox"}
      mailbox={box.address}
      refresh={() => void q.refetch()}
      filter={<WorkFilter {...filter.input} />}
    >
      {actions.error && <p role="alert">{actions.error.message}</p>}
      {!rows ? (
        <p role="status">{q.error?.message || "Loading…"}</p>
      ) : rows.length === 0 ? (
        <p className="empty">
          {filter.active
            ? "No matches in this list."
            : scheduled
              ? "No scheduled messages."
              : "Your outbox is empty."}
        </p>
      ) : (
        rows.map((item) => {
          const restored =
            item.state === "cancelled" && item.error_code === "user_undo" && !!item.can_reopen;
          const cancel = restored || item.state === "held" || item.state === "deferred";
          return (
            <WorkRow
              key={item.id}
              icon={item.scheduled_for ? Clock3 : Send}
              title={item.subject}
              recipient={item.recipient}
              status={deliveryLabel(item)}
              stamp={pending(item) ? item.due_ms : item.created_at}
              detail={item.error_code === "user_undo" ? undefined : item.error_code}
              actions={
                cancel && (
                  <QueuedActions
                    {...{ actions, cancel, restored }}
                    revision={item.schedule_revision}
                    item={{
                      box: box.id,
                      id: item.id,
                      reopen: item.can_reopen,
                      due: item.due_ms,
                      scheduled: !!item.scheduled_for,
                    }}
                  />
                )
              }
            />
          );
        })
      )}
    </MailFolder>
  );
}
