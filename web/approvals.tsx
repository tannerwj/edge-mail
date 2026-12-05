import { Link } from "@tanstack/react-router";
import { ApprovalDetail } from "./approval-detail";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api } from "./api";
const review = z.object({
  id: z.string(),
  kind: z.string(),
  reason: z.string(),
  name: z.string(),
  subject: z.nullable(z.string()),
});
function Review({ row }: { row: z.infer<typeof review> }) {
  const [open, setOpen] = useState(false),
    [key, setKey] = useState("");
  const client = useQueryClient(),
    path = "approvals/" + row.id;
  const detail = useQuery({
    queryKey: ["approval", row.id],
    enabled: open,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () => api(path),
  });
  const message = z
    .object({ subject: z.string(), body: z.string(), revision: z.number(), editable: z.boolean() })
    .safeParse(detail.data);
  const [editing, setEditing] = useState(false);
  const save = useMutation({
    mutationFn: (form: FormData) =>
      api(path + "/edit", {
        revision: message.data?.revision,
        subject: form.get("subject"),
        body: form.get("body"),
      }),
    onSuccess: async () => {
      await detail.refetch();
      setEditing(false);
      await client.invalidateQueries({ queryKey: ["approvals"] });
    },
  });
  const decide = useMutation({
    mutationFn: (approve: boolean) => api(path, { approve, revision: message.data?.revision }),
    onSuccess: async (v) => {
      const result = z.object({ secret: z.optional(z.string()) }).parse(v);
      if (result.secret) {
        setKey(result.secret);
        return;
      }
      await client.invalidateQueries({ queryKey: ["approvals"] });
    },
  });
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {row.subject || row.reason} · {row.name}
      </summary>
      {detail.isLoading && <p>Loading request…</p>}
      {detail.error && <p role="alert">{detail.error.message}</p>}
      {editing && message.success && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(new FormData(e.currentTarget));
          }}
        >
          <label>
            Subject
            <input name="subject" defaultValue={message.data.subject} required />
          </label>
          <label>
            Message
            <textarea aria-label="Message" name="body" defaultValue={message.data.body} required />
          </label>
          <button disabled={save.isPending}>Save for review</button>
          <button type="button" onClick={() => setEditing(false)}>
            Cancel edit
          </button>
          {save.error && <p role="alert">{save.error.message}</p>}
        </form>
      )}
      {detail.data !== undefined && !editing && (
        <>
          <ApprovalDetail data={detail.data} />
          {message.data?.editable && <button onClick={() => setEditing(true)}>Edit message</button>}
          <button disabled={decide.isPending || !!key} onClick={() => decide.mutate(true)}>
            Approve request
          </button>{" "}
          <button disabled={decide.isPending || !!key} onClick={() => decide.mutate(false)}>
            Decline request
          </button>
        </>
      )}
      {decide.error && (
        <p role="alert">
          {decide.error.message}{" "}
          <button
            onClick={() => {
              void detail.refetch();
              decide.reset();
            }}
          >
            Reload review
          </button>
        </p>
      )}
      {key && (
        <label>
          Signing key for the receiver
          <input readOnly autoComplete="off" value={key} />
          <button
            onClick={() => {
              setKey("");
              void client.invalidateQueries({ queryKey: ["approvals"] });
            }}
          >
            I saved the key
          </button>
        </label>
      )}
    </details>
  );
}
function useApprovalRequests() {
  return useQuery({
    queryKey: ["approvals"],
    queryFn: async () => z.array(review).parse(await api("approvals")),
    refetchInterval: 60000,
  });
}
export function ApprovalsLink() {
  const q = useApprovalRequests();
  return q.data?.length ? <Link to="/approvals">Approvals · {q.data.length}</Link> : null;
}
export function Approvals() {
  const q = useApprovalRequests();
  return (
    <details open={q.data?.length ? true : undefined}>
      <summary>Agent approval requests{q.data?.length ? " · " + q.data.length : ""}</summary>
      {q.error && <p role="alert">{q.error.message}</p>}
      {q.data?.length === 0 && <p>No pending requests.</p>}
      {q.data?.map((r) => (
        <Review key={r.id} row={r} />
      ))}
    </details>
  );
}
