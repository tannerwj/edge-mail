import { Paperclip } from "lucide-react";
import { Fragment, lazy, Suspense } from "react";
import { useQuery } from "@tanstack/react-query";
import * as z from "zod/mini";
import { FileActions } from "./file-actions";
import { api } from "./api";
const Calendar = lazy(() => import("./calendar"));
const list = z.object({
  files: z.array(
    z.object({
      part: z.number(),
      name: z.string(),
      size: z.number(),
      risk: z.boolean(),
      preview: z.optional(z.nullable(z.string())),
      calendar: z.optional(z.boolean()),
    }),
  ),
});
export function Attachments({
  box,
  id,
  count,
  edit,
}: {
  box: string;
  id: string;
  count: number;
  edit: boolean;
}) {
  const path = "mailboxes/" + box + "/attachments/" + id;
  const q = useQuery({
    queryKey: ["attachments", box, id],
    queryFn: async () => list.parse(await api(path)),
  });
  return (
    <section className="message-files" aria-label="Attachments">
      <h2>
        Attachments <small>{count}</small>
      </h2>
      {q.error && <p role="alert">{q.error.message}</p>}
      {q.isLoading && <p role="status">Reading attachments…</p>}
      {q.data?.files.map((f) => (
        <Fragment key={f.part}>
          {(f.calendar ?? /\.ics$/i.test(f.name)) && (
            <Suspense fallback={null}>
              <Calendar edit={edit} part={f.part} box={box} id={id} />
            </Suspense>
          )}
          <div className="message-file">
            <Paperclip size={16} aria-hidden="true" />
            <div>
              <strong>{f.name}</strong>
              <small>
                {f.size.toLocaleString()} bytes{f.risk ? " · Potentially unsafe file" : ""}
              </small>
            </div>
            <FileActions box={box} id={id} file={f} />
          </div>
        </Fragment>
      ))}
    </section>
  );
}
