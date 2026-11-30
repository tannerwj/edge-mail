import { useState } from "react";
import { DraftReview } from "./draft-review";
import { UndoNotice, type Notice } from "./compose-feedback";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api, type Box } from "./api";
import { useDraftLink } from "./navigation";

const previews = z.array(
  z.object({
    id: z.string(),
    subject: z.string(),
    sender: z.string(),
    recipient: z.string(),
    agent: z.nullable(z.string()),
    cc: z.string(),
    bcc: z.string(),
    preview: z.string(),
  }),
);

export function ThreadDrafts({ box, thread }: { box: Box; thread: string }) {
  const [selected, setSelected] = useState<z.infer<typeof previews>[number]>();
  const [notice, setNotice] = useState<Notice>();
  const open = useDraftLink();
  const q = useQuery({
    queryKey: ["drafts", box.id, "thread", thread],
    queryFn: async () =>
      previews.parse(await api("mailboxes/" + box.id + "/thread-drafts/" + thread)),
    refetchInterval: 10000,
  });
  if (!q.data?.length && !notice && !selected)
    return q.error ? <p role="status">Drafts could not be loaded.</p> : null;
  return (
    <section className="thread-drafts" aria-label="Your drafts in this conversation">
      {q.data?.map((draft) => (
        <div key={draft.id}>
          <h2>{draft.subject || "Untitled draft"}</h2>
          <small>{draft.agent ? "Draft by " + draft.agent : "Private draft"}</small>
          <p>
            {draft.sender ? "From " + draft.sender : "No sending address"}
            {draft.recipient && <> · To {draft.recipient}</>}
            {draft.cc && <> · Cc {draft.cc}</>}
            {draft.bcc && <> · Bcc {draft.bcc}</>}
          </p>
          {draft.preview && <p className="draft-excerpt">{draft.preview}</p>}
          <div className="thread-draft-actions">
            <Link {...open(box.id, draft.id)}>Continue editing</Link>
            <button type="button" className="quiet" onClick={() => setSelected(draft)}>
              Review draft
            </button>
          </div>
        </div>
      ))}
      {notice && <UndoNotice notice={notice} clear={() => setNotice(undefined)} />}
      {selected && (
        <DraftReview
          id={selected.id}
          box={box}
          close={() => setSelected(undefined)}
          finish={(item) => {
            setSelected(undefined);
            setNotice(item);
          }}
        />
      )}
    </section>
  );
}
