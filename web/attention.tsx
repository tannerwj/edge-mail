import { useQuery } from "@tanstack/react-query";
import { AlarmClock, Hourglass } from "lucide-react";
import * as z from "zod/mini";
import { api, type Workspace } from "./api";
import { Approvals } from "./approvals";
import { WorkRow } from "./work-row";
import { destination } from "./navigation";

const rows = z.array(
  z.object({
    id: z.string(),
    mailbox_id: z.string(),
    subject: z.string(),
    folder: z.string(),
    stamp: z.number(),
  }),
);
export function Attention({ space }: { space: Workspace }) {
  const query = useQuery({
    queryKey: ["attention"],
    refetchInterval: 30000,
    queryFn: async () => z.object({ due: rows, waiting: rows }).parse(await api("attention")),
  });
  return (
    <section className="settings attention">
      <h1>Needs attention</h1>
      {query.error && <p role="alert">{query.error.message}</p>}
      {query.isLoading && <p role="status">Loading follow-ups…</p>}
      {query.data &&
        (["due", "waiting"] as const).map((key) => (
          <section key={key}>
            <h2>{key === "due" ? "Due follow-ups" : "Waiting for a reply"}</h2>
            {query.data[key].length === 0 && (
              <p>{key === "due" ? "No follow-ups due." : "No pending reply reminders."}</p>
            )}
            {query.data[key].map((row) => (
              <WorkRow
                key={row.id}
                title={row.subject}
                status="Follow up"
                stamp={row.stamp}
                icon={key === "due" ? AlarmClock : Hourglass}
                mailbox={space.mailboxes.find((b) => b.id === row.mailbox_id)?.address}
                href={destination({ box: row.mailbox_id, folder: row.folder, message: row.id })}
              />
            ))}
          </section>
        ))}
      <Approvals />
    </section>
  );
}
