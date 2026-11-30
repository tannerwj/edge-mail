import { ProtectedSent } from "./protected-sent";
import { PgpMessage } from "./pgp-entry";
import { Conversation } from "./conversation";
import { Claim } from "./claim";
import { MarkOnOpen } from "./mark-on-open";
import { RecipientHeader } from "./recipient-header";
import { ArrowLeft } from "lucide-react";
import { LeaveList } from "./leave-list";
import { DraftRequest } from "./draft-request";
import { ThreadDrafts } from "./thread-drafts";
import React from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { api, detailSchema, type Box } from "./api";
import { attachmentRoute, destination, type MailView } from "./navigation";
import { NewDraft } from "./drafts";
import { Actions } from "./triage";
import { Reminders } from "./reminders";
import { FormattedBody } from "./formatted";
import { Attachments } from "./attachments";
import { Status } from "./mail-display";
function backLabel(view: MailView) {
  if (view.q) return "Search";
  return view.view === "unified"
    ? view.domain
      ? "Domain inbox"
      : view.folder === "sent"
        ? "All sent"
        : "All inboxes"
    : view.folder
      ? view.folder[0].toUpperCase() + view.folder.slice(1)
      : "Inbox";
}
export function Reader({ box, id, view }: { box: Box; id: string; view: MailView }) {
  const fromAttachments = useLocation({ select: (l) => l.state.returnToAttachments });
  const q = useQuery({
    queryKey: ["message", box.id, id],
    queryFn: () =>
      api("mailboxes/" + box.id + "/messages/" + id).then((v) => detailSchema.parse(v)),
  });
  if (!q.data) return <Status error={q.error} />;
  const m = q.data;
  return (
    <article className="mail-reading">
      <div className="reading-toolbar">
        {fromAttachments ? (
          <Link className="back attachment-return" to={attachmentRoute}>
            <ArrowLeft size={16} />
            <span>Attachments</span>
          </Link>
        ) : (
          <Link className="back" {...destination({ ...view, box: box.id, message: undefined })}>
            <ArrowLeft size={16} /> <span>{backLabel(view)}</span>
          </Link>
        )}
        {!box.can_edit && <small>Read-only mailbox</small>}
        {!!box.can_edit && <MarkOnOpen key={id} id={id} box={box.id} unread={!m.is_read} />}
        <Actions
          view={view}
          key={"actions:" + id}
          box={box}
          message={m}
          extra={m.thread && <Reminders key={m.thread.thread_id} box={box} state={m.thread} />}
        />
      </div>
      {m.thread && (!!m.thread.shared || !!m.thread.claimed_by) && (
        <Claim box={box} state={m.thread} />
      )}
      <div className="letter">
        <h1>{m.subject || "(No subject)"}</h1>
        {m.protection === "signed" && <p>Signed (not verified)</p>}
        {m.protection === "encrypted" && <p>Encrypted, not supported</p>}
        <RecipientHeader m={m} />
        {m.deliveries.some((d) => d.envelope_to.toLowerCase() !== box.address.toLowerCase()) && (
          <p className="delivery-context">
            Delivered to {Array.from(new Set(m.deliveries.map((d) => d.envelope_to))).join(", ")}
          </p>
        )}
        {m.conversation.length > 1 && <Conversation key={id} box={box} view={view} message={m} />}
        {m.protectedMail && (
          <ProtectedSent key={m.id} box={box.id} id={m.id} {...m.protectedMail} />
        )}
        <MessageContent message={m} box={box} />
        {m.deliveryStatus.length > 0 && (
          <div aria-label="Delivery status">
            {m.deliveryStatus.map((row) => (
              <p key={row.kind}>
                {row.kind === "bounced" || row.kind === "failed" || row.kind === "rejected"
                  ? "Message not delivered"
                  : row.kind === "complained"
                    ? "Spam complaint"
                    : row.kind.charAt(0).toUpperCase() + row.kind.slice(1)}{" "}
                · {row.recipients} {row.recipients === 1 ? "recipient" : "recipients"}
              </p>
            ))}
          </div>
        )}
        {m.unsubscribeHost && (
          <LeaveList key={m.id} box={box.id} id={m.id} host={m.unsubscribeHost} />
        )}
      </div>
      {!!box.can_edit && m.protection !== "pgp" && (
        <ReplyTools
          box={box}
          id={id}
          thread={m.thread?.thread_id}
          requestable={m.folder !== "sent"}
        />
      )}
    </article>
  );
}

function MessageContent({
  message: m,
  box,
}: {
  message: ReturnType<typeof detailSchema.parse>;
  box: Box;
}) {
  const id = m.id;
  return m.protection === "pgp" ? (
    <PgpMessage key={id} box={box.id} id={id} />
  ) : (
    <>
      <FormattedBody
        key={"formatted:" + m.id}
        box={box.id}
        id={m.id}
        enabled={m.formatted}
        text={m.body}
      />
      {m.attachment_count > 0 && (
        <Attachments
          edit={!!box.can_edit}
          key={"files:" + m.id}
          box={box.id}
          id={m.id}
          count={m.attachment_count}
        />
      )}
    </>
  );
}

function ReplyTools({
  box,
  id,
  thread,
  requestable,
}: {
  box: Box;
  id: string;
  thread?: string;
  requestable: boolean;
}) {
  return (
    <>
      <div className="compose-actions">
        {["reply", "reply-all", "forward"].map((mode, i) => (
          <NewDraft
            key={id + mode}
            box={box}
            parent={id}
            mode={mode}
            title={["Reply", "Reply all", "Forward"][i]}
          />
        ))}
      </div>
      {thread && <ThreadDrafts box={box} thread={thread} />}
      {requestable && thread && (
        <DraftRequest key={thread} box={box.id} thread={thread} message={id} />
      )}
    </>
  );
}
