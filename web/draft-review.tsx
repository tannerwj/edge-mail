import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api, type Box } from "./api";
import { WorkspaceDialog } from "./workspace-dialog";
import { recipientsReady } from "./recipients";
import { mentionsAttachment } from "./draft-actions";
import type { Notice } from "./compose-feedback";

const preview = z.object({
  revision: z.number(),
  sender: z.string(),
  content: z.object({
    subject: z.string(),
    body: z.string(),
    to: z.string(),
    cc: z.string(),
    bcc: z.string(),
    files: z.optional(z.array(z.object({ id: z.string(), name: z.string() }))),
  }),
});
type Preview = z.infer<typeof preview>;

async function submitReview(
  box: string,
  id: string,
  revision: number,
  discard: boolean,
): Promise<Notice> {
  const path = "mailboxes/" + box + (discard ? "/drafts/" : "/outbox/") + id;
  if (discard) {
    const result = z
      .object({ discarded_until: z.number(), revision: z.number() })
      .parse(await api(path, { action: "discard", revision }));
    return { box, id, kind: "discard", until: result.discarded_until, revision: result.revision };
  }
  const result = z
    .object({ due_ms: z.number() })
    .parse(await api(path, { action: "send", revision, undoSeconds: 10, reopen: true }));
  return { box, id, kind: "send", until: result.due_ms };
}

function ReviewContent({
  review,
  box,
  disabled,
  submit,
}: {
  review: Preview;
  box: Box;
  disabled: boolean;
  submit: (discard: boolean) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const { content, sender } = review;
  const canSend = !!(
    sender &&
    box.send_from &&
    recipientsReady(content) &&
    content.subject.trim() &&
    content.body.trim()
  );
  return (
    <>
      <h2>{content.subject || "(No subject)"}</h2>
      <p className="draft-addresses">
        {[
          ["From", sender],
          ["To", content.to],
          ["Cc", content.cc],
          ["Bcc", content.bcc],
        ]
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <span key={label}>
              <b>{label}</b> {value}
            </span>
          ))}
      </p>
      <p className="draft-excerpt">{content.body}</p>
      {!!content.files?.length && (
        <ul aria-label="Attachments">
          {content.files.map((file) => (
            <li key={file.id + file.name}>{file.name}</li>
          ))}
        </ul>
      )}
      {confirm && <p role="alert">This draft mentions an attachment. Send without one?</p>}
      <div className="draft-review-actions">
        <button
          type="button"
          className="primary"
          disabled={!canSend || disabled}
          onClick={() => {
            if (
              !confirm &&
              !content.files?.length &&
              mentionsAttachment(content.subject + "\n" + content.body)
            )
              setConfirm(true);
            else submit(false);
          }}
        >
          {confirm ? "Send anyway" : box.capture ? "Send to capture" : "Send"}
        </button>
        <button type="button" disabled={disabled} onClick={() => submit(true)}>
          Discard
        </button>
      </div>
    </>
  );
}

export function DraftReview({
  id,
  box,
  close,
  finish,
}: {
  id: string;
  box: Box;
  close: () => void;
  finish: (notice: Notice) => void;
}) {
  const client = useQueryClient();
  const review = useQuery({
    queryKey: ["review-draft", box.id, id],
    queryFn: async () => preview.parse(await api("mailboxes/" + box.id + "/draft-review/" + id)),
    refetchOnWindowFocus: false,
    gcTime: 0,
  });
  const submit = useMutation({
    mutationFn: ({ revision, discard }: { revision: number; discard: boolean }) =>
      submitReview(box.id, id, revision, discard),
    onSuccess: (notice) => {
      void client.invalidateQueries({ queryKey: ["drafts"] });
      void client.invalidateQueries({ queryKey: ["outbox"] });
      finish(notice);
    },
  });
  async function reload() {
    if ((await review.refetch()).isSuccess) submit.reset();
  }
  const data = review.data;
  const error = review.error || submit.error;
  return (
    <WorkspaceDialog title="Review draft" onClose={close}>
      <div className="draft-review">
        {review.isPending && <p role="status">Opening draft…</p>}
        {data && (
          <ReviewContent
            key={review.dataUpdatedAt}
            box={box}
            review={data}
            disabled={submit.isPending || review.isFetching || !!error}
            submit={(discard) => submit.mutate({ revision: data.revision, discard })}
          />
        )}
        {error && (
          <p role="alert">
            {error.message}{" "}
            <button type="button" onClick={() => void reload()}>
              Review latest draft
            </button>
          </p>
        )}
      </div>
    </WorkspaceDialog>
  );
}
