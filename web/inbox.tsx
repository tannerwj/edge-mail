import { displaySubject, useMessageIntent, useWarmNextMessage } from "./message-query";
import { MailListHeader } from "./mail-folder";
import { ListActions } from "./list-actions";
import { messagePerson } from "./recipient-header";
import { RefreshCw, Paperclip, UserRoundCheck } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { api, inboxSchema, type Box, type Workspace } from "./api";
import { destination, type MailView } from "./navigation";
import { clearSearch, QuickFilters } from "./mail-search";
import { BulkActions, useSelection } from "./bulk-actions";
import { Reader } from "./reader";
import { ConversationList } from "./conversation-list";
import { useListWidth } from "./pane-divider";
import { useMailGestures } from "./gestures";
import { EmptyReader, SenderAvatar, Status, formatDate } from "./mail-display";

const emptyFolders: Record<string, string> = {
  starred: "No starred messages. Star a message to keep it here.",
  archive: "No archived messages. Messages you archive appear here.",
  snoozed: "No snoozed conversations. Choose Snooze in a conversation to bring it back later.",
  unread: "All caught up. No unread messages.",
  sent: "No sent messages yet.",
  spam: "No messages in Spam.",
  trash: "Trash is empty.",
  "follow-ups": "No follow-ups due.",
};
function listHeading(box: Box | undefined, view: MailView, scope: Box[]) {
  const unified = view.view === "unified";
  const scopeName = view.domain ? scope[0]?.address.split("@")[1] || "Domain inbox" : "All inboxes";
  const title = view.q
    ? "Search results"
    : unified
      ? view.folder === "sent"
        ? "All sent"
        : scopeName
      : (view.folder || "Inbox").replace(/^./, (c) => c.toUpperCase());
  const mailboxes = scope.length + (scope.length === 1 ? " mailbox" : " mailboxes");
  const unread = scope.reduce((n, b) => n + (b.unread || 0), 0);
  const caption = unified
    ? view.folder === "sent"
      ? mailboxes
      : mailboxes + " · " + unread + " unread"
    : box?.display_name;
  return {
    title,
    caption,
  };
}
function useConversations(box: Box | undefined, view: MailView, unified: boolean) {
  return useInfiniteQuery({
    queryKey: unified
      ? ["unified-inbox", view.domain, view.q, view.folder]
      : ["inbox", box?.id, view.q, view.folder],
    initialPageParam: "",
    refetchInterval: 15000,
    queryFn: ({ pageParam }) =>
      api(
        unified
          ? "inbox?" +
              new URLSearchParams({
                ...(view.folder ? { folder: view.folder } : {}),
                domain: view.domain || "",
                before: pageParam,
                q: view.q || "",
              })
          : "mailboxes/" +
              box?.id +
              "/messages?group=thread&before=" +
              encodeURIComponent(pageParam) +
              (view.q ? "&q=" + encodeURIComponent(view.q) : "") +
              (view.folder ? "&folder=" + encodeURIComponent(view.folder) : ""),
      ).then((v) => inboxSchema.parse(v)),
    getNextPageParam: (page) => page.next,
  });
}
function ConversationLink({
  m,
  box,
  view,
  mailbox,
}: {
  m: ReturnType<typeof inboxSchema.parse>["messages"][number];
  box?: Box;
  view: MailView;
  mailbox?: string;
}) {
  const selected = view.message;
  const target = m.mailbox_id || box?.id;
  const intent = useMessageIntent(target, m.id);
  if (!target) return null;
  const person = messagePerson(m);
  const time = new Date(m.received_at);
  return (
    <Link
      {...destination({ ...view, box: target, message: m.id })}
      {...intent}
      className={"item " + (selected === m.id ? "selected" : "")}
      data-unread={m.is_read ? undefined : true}
      aria-current={selected === m.id ? "page" : undefined}
    >
      <span className="row-sender">
        {!m.is_read && <span className="row-unread" role="img" aria-label="Unread" />}
        <SenderAvatar sender={m.folder === "sent" ? person.slice(3) : person} />
      </span>
      <span className="message-text">
        <span className="row">
          <strong>{person}</strong>
          {m.attachment_count > 0 && (
            <span role="img" aria-label={m.attachment_count + " attachments"}>
              <Paperclip size={13} />
            </span>
          )}
          <time dateTime={m.received_at} title={time.toLocaleString()}>
            {formatDate(m.received_at)}
          </time>
        </span>
        <b className={m.is_read ? "" : "unread"}>
          {m.claimed_by && (
            <small className="claim-label" title={"Claimed by " + m.claimed_by}>
              <UserRoundCheck size={13} aria-hidden="true" />
              <span>{m.claimed_by}</span>
            </small>
          )}
          {m.starred ? "★ " : ""}
          {displaySubject(m.subject, m.message_count > 1)}
          {m.message_count > 1 ? " · " + m.message_count : ""}
        </b>
        <MessagePreview message={m} mailbox={mailbox} />
      </span>
    </Link>
  );
}
function MessagePreview({
  message: { snippet, delivery_issues: issue },
  mailbox,
}: {
  message: { snippet: string; delivery_issues?: { complaint: number; failed: number } };
  mailbox?: string;
}) {
  if (!snippet && !mailbox && !issue?.complaint && !issue?.failed) return null;
  return (
    <span className="row-preview">
      {!!issue?.failed && <small className="row-mailbox delivery-issue">Delivery failed</small>}
      {!!issue?.complaint && <small className="row-mailbox delivery-issue">Spam complaint</small>}
      {mailbox && (
        <small className="row-mailbox" title={mailbox}>
          {mailbox}
        </small>
      )}
      {snippet && <span className="snippet">{snippet}</span>}
    </span>
  );
}
export function Inbox({ box, view, space }: { box?: Box; view: MailView; space: Workspace }) {
  const unified = view.view === "unified";
  const scope = space.mailboxes.filter((b) => !view.domain || b.domain_id === view.domain);
  const owners = new Map(scope.map((mailbox) => [mailbox.id, mailbox]));
  const names = new Map<string, number>();
  for (const mailbox of scope)
    names.set(mailbox.display_name, (names.get(mailbox.display_name) ?? 0) + 1);
  const { title, caption } = listHeading(box, view, scope);
  const navigate = useNavigate(),
    pane = useListWidth();
  const selected = view.message;
  const q = useConversations(box, view, unified);
  const gestures = useMailGestures(() => void q.refetch());
  const messages = useMemo(() => q.data?.pages.flatMap((p) => p.messages) || [], [q.data]);
  useWarmNextMessage(messages, selected, box);
  const loaded = messages
    .filter((m) => !unified || owners.get(m.mailbox_id || "")?.can_edit)
    .map((m) => m.id);
  const selection = useSelection(loaded);
  useEffect(() => {
    async function move(direction: number) {
      const index = Math.max(0, messages.findIndex((m) => m.id === selected) + direction);
      const next =
        messages[index] ??
        (q.hasNextPage && index === messages.length
          ? (await q.fetchNextPage()).data?.pages.at(-1)?.messages[0]
          : undefined);
      const target = next?.mailbox_id || box?.id;
      if (next && target) await navigate(destination({ ...view, box: target, message: next.id }));
    }
    function moveMessage(event: Event) {
      if (event instanceof CustomEvent) void move(event.detail === 1 ? 1 : -1);
    }
    window.addEventListener("mail-move-message", moveMessage);
    return () => window.removeEventListener("mail-move-message", moveMessage);
  }, [box, messages, navigate, q, selected, view]);
  return (
    <div
      data-list-width={pane.width}
      {...gestures}
      className={"panes " + (selected ? "reading" : "")}
    >
      <section className="list" id="mail-conversations">
        <MailListHeader
          title={title}
          caption={
            view.q
              ? undefined
              : caption + (!unified && box && !box.can_edit ? " · Read-only mailbox" : "")
          }
        >
          <button
            className="quiet"
            onClick={() => void q.refetch()}
            aria-label="Refresh inbox"
            title="Refresh inbox"
            disabled={q.isRefetching}
          >
            <RefreshCw size={15} />
          </button>
        </MailListHeader>
        {box && (
          <>
            <QuickFilters view={view} />
            {selection.active && (
              <div className="list-tools">
                <BulkActions selection={selection} loaded={loaded} />
              </div>
            )}
          </>
        )}
        {!q.data ? (
          <Status error={q.error} />
        ) : !messages.length ? (
          view.q && box ? (
            <div className="empty">
              <p>No messages match this search.</p>
              <Link {...clearSearch(view, box.id)}>Clear search</Link>
            </div>
          ) : (
            <p className="empty">{emptyFolders[view.folder || ""] || "No messages yet."}</p>
          )
        ) : (
          <ConversationList rows={messages} selected={selected}>
            {(m) => {
              const owner = unified ? owners.get(m.mailbox_id || "") : box;
              const mailbox =
                unified && owner
                  ? names.get(owner.display_name) === 1
                    ? owner.display_name
                    : owner.address
                  : undefined;
              return <InboxRow {...{ m, owner, mailbox, view, selection }} />;
            }}
          </ConversationList>
        )}
        {q.hasNextPage && (
          <button className="quiet" onClick={() => void q.fetchNextPage()}>
            Load older messages
          </button>
        )}
      </section>
      {pane.divider}
      <section className="reader">
        {selected && box ? (
          <Reader box={box} id={selected} view={view} />
        ) : messages.length > 0 ? (
          <EmptyReader search={true} />
        ) : null}
      </section>
    </div>
  );
}

function InboxRow({
  m,
  owner,
  view,
  mailbox,
  selection,
}: {
  m: ReturnType<typeof inboxSchema.parse>["messages"][number];
  owner?: Box;
  view: MailView;
  mailbox?: string;
  selection: ReturnType<typeof useSelection>;
}) {
  const row = <ConversationLink m={m} box={owner} view={view} mailbox={mailbox} />;
  return (
    <div className="message-row" data-selected={selection.ids.includes(m.id) || undefined}>
      {!!owner?.can_edit && (
        <label className="message-select">
          <input
            type="checkbox"
            aria-label={"Select message " + (m.subject || "(No subject)")}
            checked={selection.ids.includes(m.id)}
            onChange={(e) =>
              selection.toggle(m.id, e.nativeEvent instanceof MouseEvent && e.nativeEvent.shiftKey)
            }
          />
        </label>
      )}
      {owner?.can_edit &&
      !selection.active &&
      !view.q &&
      (view.folder ?? "inbox") === "inbox" &&
      m.folder === "inbox" ? (
        <ListActions box={owner.id} thread={m.thread_id}>
          {row}
        </ListActions>
      ) : (
        row
      )}
    </div>
  );
}
