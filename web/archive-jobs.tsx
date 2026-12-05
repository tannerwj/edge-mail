import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api } from "./api";

const size = 4 * 1024 * 1024;
const job = z.object({
  id: z.string(),
  name: z.string(),
  state: z.string(),
  uploaded: z.number(),
  size: z.number(),
  imported: z.number(),
  skipped: z.number(),
  failed: z.number(),
  error: z.nullable(z.string()),
});
const path = (box: string) => "mailboxes/" + box + "/imports";
export async function startArchives(box: string, files: File[], status: (s: string) => void) {
  const batch = crypto.randomUUID();
  for (const file of files) {
    if (!file.size || file.size > 2 ** 30) throw Error("Choose a file between 1 byte and 1 GiB");
    status("Checking " + file.name + "…");
    const manifest = new Uint8Array(32 * Math.ceil(file.size / size));
    for (let at = 0; at < file.size; at += size) {
      const data = await file.slice(at, at + size).arrayBuffer();
      manifest.set(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (32 * at) / size);
    }
    const digest = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", manifest)),
      (v) => v.toString(16).padStart(2, "0"),
    ).join("");
    const row = job.parse(
      await api(path(box), {
        batch,
        size: file.size,
        name: file.name,
        digest,
        kind: /\.eml$/i.test(file.name) ? "eml" : "mbox",
      }),
    );
    for (let at = row.uploaded; at < file.size; at += size) {
      status("Uploading " + file.name + " · " + Math.floor((100 * at) / file.size) + "%");
      const response = await fetch("/api/" + path(box) + "/" + row.id + "/" + at, {
        method: "PUT",
        body: file.slice(at, at + size),
        redirect: "error",
      });
      if (!response.ok) throw Error((await response.json()).error || "Upload interrupted");
    }
    await api(path(box) + "/" + row.id + "/finish", {});
  }
  return batch;
}
export function ArchiveProgress({ box, batch }: { box: string; batch: string }) {
  const client = useQueryClient();
  const list = useQuery({
    queryKey: ["archive-jobs", box],
    queryFn: async () => z.array(job).parse(await api(path(box))),
    refetchInterval: (q) =>
      q.state.data?.some((x) => ["uploading", "queued"].includes(x.state)) ? 1500 : false,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => api(path(box) + "/" + id + "/cancel", {}),
    onSuccess: () => client.invalidateQueries({ queryKey: ["archive-jobs", box] }),
  });
  const group = useQuery({
    queryKey: ["archive-batch", box, batch],
    enabled: !!batch,
    queryFn: async () =>
      z
        .object({
          files: z.number(),
          active: z.number(),
          complete: z.number(),
          messages: z.number(),
        })
        .parse(await api(path(box) + "?batch=" + batch)),
    refetchInterval: (q) => (q.state.data?.active ? 1500 : false),
  });
  return (
    <div>
      {list.error && <p role="alert">{list.error.message}</p>}
      {group.data && group.data.files > 0 && group.data.complete === group.data.files && (
        <p role="status">Import complete · {group.data.messages} messages</p>
      )}
      {list.data?.map((x) => (
        <div key={x.id} className="import-progress">
          <strong>{x.name}</strong>
          <span>
            {x.state} · {x.imported} imported · {x.skipped} skipped · {x.failed} failed
          </span>
          {x.state === "uploading" && (
            <small>
              {Math.floor((100 * x.uploaded) / x.size)}% uploaded. Select the same file to resume.
            </small>
          )}
          {x.state === "queued" && <small>Indexing continues after you close this tab.</small>}
          {x.error && <p role="alert">{x.error}</p>}
          {["queued", "uploading"].includes(x.state) && (
            <button disabled={cancel.isPending} onClick={() => cancel.mutate(x.id)}>
              Cancel import
            </button>
          )}
        </div>
      ))}
      {cancel.error && <p role="alert">{cancel.error.message}</p>}
    </div>
  );
}
