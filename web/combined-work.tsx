import { Clock3, FilePenLine } from "lucide-react";
import { useInfiniteQuery } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api, type Box } from "./api";
import { useDraftLink } from "./navigation";
import { MailFolder } from "./mail-folder";
import { WorkRow } from "./work-row";
import { QueuedActions, useQueueActions } from "./queued-actions";
import { useWorkFilter, WorkFilter } from "./work-filter";

const item = z.object({
  id: z.string(),
  mailbox_id: z.string(),
  subject: z.string(),
  stamp: z.union([z.number(), z.string()]),
  recipient: z.nullish(z.string()),
  reopen: z.optional(z.number()),
  schedule_revision: z.nullish(z.number()),
  state: z.optional(z.string()),
});
const page = z.object({ items: z.array(item), next: z.nullable(z.string()) });
export function CombinedWork({ folder, boxes }: { folder: "drafts" | "scheduled"; boxes: Box[] }) {
  const drafts = folder === "drafts";
  const link = useDraftLink();
  const filter = useWorkFilter();
  const actions = useQueueActions();
  const list = useInfiniteQuery({
    queryKey: [drafts ? "drafts" : "outbox", "combined"],
    initialPageParam: "",
    queryFn: async ({ pageParam }) =>
      page.parse(await api("inboxes/" + folder + "?before=" + encodeURIComponent(pageParam))),
    getNextPageParam: (p) => p.next,
    refetchInterval: 15000,
  });
  const labels = new Map(boxes.map((box) => [box.id, box.address]));
  const rows = list.data?.pages
    .flatMap((p) => p.items)
    .filter((row) => filter.match(row.subject, row.recipient, labels.get(row.mailbox_id)));
  const count = boxes.filter((box) => box.can_edit).length;
  return (
    <MailFolder
      title={drafts ? "All drafts" : "All scheduled"}
      mailbox={count === 1 ? "1 mailbox" : count + " mailboxes"}
      refresh={() => void list.refetch()}
      filter={<WorkFilter {...filter.input} />}
    >
      {(list.error || actions.error) && (
        <p role="alert">{(list.error || actions.error)?.message}</p>
      )}
      {!rows && !list.error && <p role="status">Loading…</p>}
      {rows?.length === 0 && (
        <p className="empty">
          {filter.active
            ? "No matches in this list."
            : drafts
              ? "No drafts yet."
              : "No scheduled messages."}
        </p>
      )}
      {rows?.map((row) => (
        <WorkRow
          key={row.id}
          title={row.subject}
          icon={drafts ? FilePenLine : Clock3}
          recipient={row.recipient}
          mailbox={labels.get(row.mailbox_id)}
          stamp={row.stamp}
          status={drafts ? undefined : row.state === "deferred" ? "Delivery delayed" : "Scheduled"}
          href={drafts ? link(row.mailbox_id, row.id) : undefined}
          actions={
            drafts ? undefined : (
              <QueuedActions
                actions={actions}
                cancel
                revision={row.schedule_revision}
                item={{
                  box: row.mailbox_id,
                  id: row.id,
                  reopen: row.reopen,
                  due: Number(row.stamp),
                  scheduled: true,
                }}
              />
            )
          }
        />
      ))}
      {list.hasNextPage && (
        <button
          className="quiet"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Load more
        </button>
      )}
    </MailFolder>
  );
}
