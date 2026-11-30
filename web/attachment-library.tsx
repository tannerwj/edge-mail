import { FileActions } from "./file-actions";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { File, RefreshCw } from "lucide-react";
import * as z from "zod/mini";
import { api } from "./api";
import { allMessageRoute } from "./navigation";
import { Status } from "./mail-display";

const file = z.object({
  id: z.string(),
  mailbox_id: z.string(),
  address: z.string(),
  received_at: z.string(),
  subject: z.string(),
  part: z.number(),
  name: z.string(),
  mime: z.string(),
  size: z.number(),
  risk: z.boolean(),
  preview: z.nullable(z.string()),
});
const page = z.object({
  files: z.array(file),
  unavailable: z.number(),
  next: z.nullable(z.string()),
});
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
function AttachmentRow({ item }: { item: z.infer<typeof file> }) {
  return (
    <li className="file-library-row">
      <div className="file-library-name">
        <File size={19} aria-hidden="true" />
        <div>
          <strong>{item.name}</strong>
          <Link
            to={allMessageRoute}
            params={{ box: item.mailbox_id, message: item.id }}
            state={{ returnToAttachments: true }}
          >
            {item.subject || "(No subject)"}
          </Link>
          <small>{item.address}</small>
          {item.risk && <small>Potentially unsafe file</small>}
        </div>
      </div>
      <span className="file-library-type">
        {item.mime}
        <small>{item.size.toLocaleString()} bytes</small>
      </span>
      <time dateTime={item.received_at}>{dateFormat.format(new Date(item.received_at))}</time>
      <FileActions box={item.mailbox_id} id={item.id} file={item} />
    </li>
  );
}

export function AttachmentLibrary() {
  const q = useInfiniteQuery({
    queryKey: ["attachment-library"],
    initialPageParam: "",
    queryFn: async ({ pageParam }) =>
      page.parse(await api("attachments?before=" + encodeURIComponent(pageParam))),
    getNextPageParam: (last) => last.next,
  });
  const pages = q.data?.pages ?? [];
  const files = pages.flatMap((result) => result.files);
  const unavailable = pages.reduce((sum, result) => sum + result.unavailable, 0);
  return (
    <section className="settings file-library">
      <header>
        <h1>Attachments</h1>
        <button
          type="button"
          className="quiet"
          aria-label="Refresh attachments"
          title="Refresh"
          disabled={q.isFetching}
          onClick={() => void q.refetch()}
        >
          <RefreshCw size={17} />
        </button>
      </header>
      {q.isPending && <Status error={null} />}
      {q.error && <p role="alert">{q.error.message}</p>}
      {!!unavailable && (
        <p role="status">
          Could not list attachments for {unavailable} {unavailable === 1 ? "message" : "messages"}.
        </p>
      )}
      {!!files.length && (
        <>
          <div className="file-library-labels" aria-hidden="true">
            <span>File</span>
            <span>Type and size</span>
            <span>Message date</span>
            <span>Actions</span>
          </div>
          <ul aria-label="Files">
            {files.map((item) => (
              <AttachmentRow key={item.mailbox_id + "/" + item.id + "/" + item.part} item={item} />
            ))}
          </ul>
        </>
      )}
      {!q.isPending && !files.length && !q.hasNextPage && !unavailable && !q.error && (
        <p>No attachments in your mailboxes yet.</p>
      )}
      {q.hasNextPage && (
        <button
          type="button"
          className="quiet"
          disabled={q.isFetching}
          onClick={() => void q.fetchNextPage()}
        >
          {q.isFetchingNextPage ? "Loading…" : "Load older files"}
        </button>
      )}
    </section>
  );
}
