import { useState, type ReactNode } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { api, conversationSchema, type detailSchema, type Box } from "./api";
import { destination, type MailView } from "./navigation";
import { formatDate, SenderAvatar, Status } from "./mail-display";
import { MarkOnOpen } from "./mark-on-open";
import { displaySubject, messageQuery, useMessageIntent, useWarmMessage } from "./message-query";
import { PlainBody } from "./formatted";

type Detail = ReturnType<typeof detailSchema.parse>;
type Row = Detail["conversation"][number];

function EarlierMessage({
  box,
  view,
  row,
  subject,
}: {
  box: Box;
  view: MailView;
  row: Row;
  subject: string;
}) {
  const [open, setOpen] = useState(false);
  const intent = useMessageIntent(box.id, row.id);
  const different = displaySubject(row.subject) !== subject;
  return (
    <section className="history-message">
      <button
        type="button"
        className="history-summary"
        {...intent}
        aria-expanded={open}
        aria-label={
          (open ? "Collapse message from " : "Expand message from ") +
          (row.sender_name || row.sender || "unknown sender") +
          ", " +
          new Date(row.received_at).toLocaleString()
        }
        onClick={() => setOpen(!open)}
      >
        <SenderAvatar sender={row.sender} />
        <span className="history-preview">
          <strong title={row.sender}>{row.sender_name || row.sender || "Unknown sender"}</strong>
          {different && <span className="history-subject">{displaySubject(row.subject)}</span>}
          {!open && <span className="history-snippet">{row.snippet}</span>}
        </span>
        <time dateTime={row.received_at} title={new Date(row.received_at).toLocaleString()}>
          {formatDate(row.received_at)}
        </time>
      </button>
      {open && <HistoryBody box={box} view={view} id={row.id} />}
    </section>
  );
}

function HistoryBody({ box, view, id }: { box: Box; view: MailView; id: string }) {
  const q = useQuery(messageQuery(box.id, id));
  return (
    <div className="history-body">
      {q.data ? (
        <>
          {!!box.can_edit && <MarkOnOpen id={id} box={box.id} unread={!q.data.is_read} />}
          <PlainBody text={q.data.body || "(No plain-text body)"} />
        </>
      ) : (
        <Status error={q.error} />
      )}
      <Link {...destination({ ...view, box: box.id, message: id })}>Open message</Link>
    </div>
  );
}

export function Conversation({
  box,
  view,
  message,
  children,
}: {
  box: Box;
  view: MailView;
  message: Detail;
  children: ReactNode;
}) {
  const [all, setAll] = useState(false);
  const older = useInfiniteQuery({
    queryKey: ["conversation", box.id, message.id, message.conversation_next],
    enabled: false,
    initialPageParam: message.conversation_next || "",
    queryFn: async ({ pageParam }) =>
      conversationSchema.parse(
        await api(
          "mailboxes/" +
            box.id +
            "/conversation/" +
            message.id +
            "?before=" +
            encodeURIComponent(pageParam),
        ),
      ),
    getNextPageParam: (p) => p.conversation_next,
  });
  const rows: Row[] = [
    ...message.conversation,
    ...(older.data?.pages.flatMap((p) => p.conversation) || []),
  ].reverse();
  if (!rows.some((r) => r.id === message.id)) rows.unshift(message);
  useWarmMessage(box.id, message.conversation.find((r) => r.id !== message.id)?.id);
  if (rows.length === 1) return <>{children}</>;
  const visible = (i: number) =>
    all || i === 0 || i >= rows.length - 2 || rows[i].id === message.id;
  const hidden = rows.filter((_, i) => !visible(i)).length;
  const firstHidden = rows.findIndex((_, i) => !visible(i));
  const more = older.data ? older.hasNextPage : message.conversation_next;
  return (
    <section className="thread-history" aria-label="Conversation history">
      {message.latest_unread && message.latest_unread !== message.id && (
        <Link
          className="thread-jump"
          {...destination({ ...view, box: box.id, message: message.latest_unread })}
        >
          Jump to latest unread
        </Link>
      )}
      {more && (
        <button
          type="button"
          className="history-more"
          disabled={older.isFetching}
          onClick={() => {
            setAll(true);
            void older.fetchNextPage();
          }}
        >
          Load earlier replies
        </button>
      )}
      {older.error && <p role="alert">{older.error.message}</p>}
      {rows.map((r, i) =>
        visible(i) ? (
          r.id === message.id ? (
            <section key={r.id} className="current-message">
              {children}
            </section>
          ) : (
            <EarlierMessage
              key={r.id}
              box={box}
              view={view}
              row={r}
              subject={displaySubject(message.subject)}
            />
          )
        ) : (
          i === firstHidden && (
            <button type="button" className="history-more" key={r.id} onClick={() => setAll(true)}>
              Show {hidden} more {hidden === 1 ? "message" : "messages"}
            </button>
          )
        ),
      )}
    </section>
  );
}
