import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot } from "lucide-react";
import * as z from "zod/mini";
import { api } from "./api";

const request = z.nullable(
  z.object({
    id: z.string(),
    message_id: z.string(),
    has_draft: z.optional(z.number()),
    state: z.enum(["waiting", "working", "ready", "skipped", "failed"]),
    agent: z.nullable(z.string()),
  }),
);
const labels = {
  waiting: "Waiting for an agent",
  working: "Agent is preparing a reply",
  ready: "Draft prepared",
  skipped: "No reply needed",
  failed: "Agent could not prepare a reply",
};

export function DraftRequest({
  box,
  thread,
  message,
}: {
  box: string;
  thread: string;
  message: string;
}) {
  const path = "mailboxes/" + box + "/draft-request/" + thread;
  const client = useQueryClient();
  const key = ["draft-request", box, thread];
  const query = useQuery({
    queryKey: key,
    queryFn: async () => request.parse(await api(path)),
    refetchInterval: 5000,
  });
  const save = useMutation({
    mutationFn: async (action: string) => request.parse(await api(path, { action, message })),
    onSuccess: (data) => {
      client.setQueryData(key, data);
    },
  });
  const status = query.data?.state;
  if (query.error || !query.isSuccess) return null;
  const finished = status === "ready" || status === "skipped" || status === "failed";
  const newer = finished && query.data?.message_id !== message && !query.data?.has_draft;
  const retry = !newer && (status === "skipped" || status === "failed");
  return (
    <div className="draft-request">
      {status && (
        <small role="status">
          {labels[status]}
          {query.data?.agent && " · " + query.data.agent}
        </small>
      )}
      {(!status || retry || newer) && (
        <button
          type="button"
          className="quiet"
          disabled={save.isPending}
          onClick={() => save.mutate(retry ? "retry" : "request")}
        >
          <Bot size={15} /> {retry ? "Retry request" : "Request a draft"}
        </button>
      )}
      {save.error && <p role="alert">{save.error.message}</p>}
    </div>
  );
}
