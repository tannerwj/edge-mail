import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api } from "./api";
import { useDraftLink } from "./navigation";
import { ChangeSchedule } from "./change-schedule";

type Queued = { box: string; id: string; reopen?: number; due: number; scheduled: boolean };
export function useQueueActions() {
  const client = useQueryClient();
  const navigate = useNavigate();
  const draft = useDraftLink();
  return useMutation({
    mutationFn: async ({ box, id, reopen }: Queued) => {
      const result = await api("mailboxes/" + box + "/outbox/" + id, {
        action: reopen ? "undo" : "cancel",
      });
      if (reopen) await navigate(draft(box, z.object({ id: z.string() }).parse(result).id));
    },
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ["outbox"] }),
        client.invalidateQueries({ queryKey: ["drafts"] }),
      ]);
    },
  });
}

export function QueuedActions({
  item,
  revision,
  cancel,
  restored,
  actions,
}: {
  item: Queued;
  revision?: number | null;
  cancel: boolean;
  restored?: boolean;
  actions: ReturnType<typeof useQueueActions>;
}) {
  return (
    <>
      {revision != null && (
        <ChangeSchedule box={item.box} id={item.id} due={item.due} revision={revision} />
      )}
      {cancel && (
        <button
          type="button"
          className="quiet"
          disabled={actions.isPending}
          onClick={() => actions.mutate(item)}
        >
          {restored
            ? "Open restored draft"
            : !item.scheduled
              ? "Undo send"
              : item.reopen
                ? "Cancel & edit"
                : "Cancel scheduled send"}
        </button>
      )}
    </>
  );
}
