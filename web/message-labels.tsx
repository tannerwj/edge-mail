import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, type Box, type detailSchema } from "./api";
import { refreshMail } from "./triage-notice";

export function MessageLabels({
  box,
  message,
}: {
  box: Box;
  message: ReturnType<typeof detailSchema.parse>;
}) {
  const client = useQueryClient();
  const remove = useMutation({
    mutationFn: (label: string) =>
      api("mailboxes/" + box.id + "/messages/" + message.id, { field: "unlabel", value: label }),
    onSuccess: () => refreshMail(client),
  });
  return (
    <div className="thread-labels" role="group" aria-label="Message labels">
      <span className="tag folder-tag">{message.folder}</span>
      {message.labels.map((label) =>
        box.can_edit ? (
          <button
            type="button"
            className="tag"
            key={label}
            aria-label={"Remove label " + label}
            disabled={remove.isPending}
            onClick={() => remove.mutate(label)}
          >
            {label} ×
          </button>
        ) : (
          <span className="tag" key={label}>
            {label}
          </span>
        ),
      )}
      {remove.error && <small role="alert">{remove.error.message}</small>}
    </div>
  );
}
