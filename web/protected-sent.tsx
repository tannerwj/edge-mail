import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "./api";
import { WorkspaceDialog } from "./workspace-dialog";

export function ProtectedSent({
  box,
  id,
  state,
  expires,
}: {
  box: string;
  id: string;
  state: "active" | "revoked" | "expired";
  expires: number | null;
}) {
  const cache = useQueryClient();
  const [confirm, setConfirm] = useState(false);
  const revoke = useMutation({
    mutationFn: () => api("mailboxes/" + box + "/protected/" + id, {}),
    onSuccess: async () => {
      await cache.invalidateQueries({ queryKey: ["message", box, id] });
      setConfirm(false);
    },
  });
  return (
    <section className="invite-card" aria-label="Protected message delivery">
      <strong>
        {state === "active" && expires
          ? "Link expires " +
            new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(
              expires,
            )
          : state === "revoked"
            ? "Link revoked"
            : "Link expired"}
      </strong>
      {state === "active" && (
        <button type="button" className="quiet" onClick={() => setConfirm(true)}>
          Revoke link
        </button>
      )}
      {confirm && (
        <WorkspaceDialog
          title="Revoke protected message?"
          compact
          onClose={() => setConfirm(false)}
        >
          <p>The link will stop opening the message immediately.</p>
          {revoke.error && <p role="alert">{revoke.error.message}</p>}
          <div className="pgp-actions">
            <button type="button" className="quiet" onClick={() => setConfirm(false)}>
              Cancel
            </button>
            <button type="button" disabled={revoke.isPending} onClick={() => revoke.mutate()}>
              Revoke link now
            </button>
          </div>
        </WorkspaceDialog>
      )}
    </section>
  );
}
