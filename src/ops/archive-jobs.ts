import { Buffer } from "node:buffer";
import { archiveTransfer } from "./portability";
import { ulid } from "ulid";
import { Problem, type Bindings } from "../env";
import type { User } from "./access";
import { owner } from "./destinations";
import { readJson } from "../request-json";

export const partSize = 4 * 1024 * 1024;
export type ArchiveJob = {
  id: string;
  mailbox_id: string;
  actor: string;
  name: string;
  kind: string;
  size: number;
  uploaded: number;
  state: string;
  cursor: number;
  lease: number;
  imported: number;
  skipped: number;
  failed: number;
  error: string | null;
};
export const partKey = (job: ArchiveJob, n: number) =>
  "temporary/imports/" + job.mailbox_id + "/" + job.id + "/" + n;
const listing = "id,name,kind,state,size,uploaded,cursor,imported,skipped,failed,error";
function jobInput({ size, name, digest, kind, batch }: Record<string, unknown>) {
  if (
    (batch !== undefined && (typeof batch !== "string" || !/^[a-f0-9-]{36}$/.test(batch))) ||
    typeof size !== "number" ||
    !Number.isSafeInteger(size) ||
    size < 1 ||
    size > 2 ** 30 ||
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 255 ||
    typeof digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(digest) ||
    (kind !== "mbox" && kind !== "eml") ||
    (kind === "eml" && size > 25 * 1024 * 1024)
  )
    throw new Problem(400, "Choose an archive up to 1 GiB or an EML up to 25 MiB");
  return { size, name, digest, kind, batch };
}
async function createJob(req: Request, db: D1Database, user: User, box: string) {
  const { size, name, digest, kind, batch } = jobInput(await readJson(req, 2048));
  await db
    .prepare(
      "INSERT OR IGNORE INTO archive_jobs(id,mailbox_id,actor,name,digest,size,kind,updated,batch) SELECT ?,?,?,?,?,?,?,?,? WHERE (SELECT coalesce(sum(size),0) FROM archive_jobs WHERE mailbox_id=? AND cleaned=0)+?<=4294967296",
    )
    .bind(ulid(), box, user.id, name, digest, size, kind, Date.now(), batch ?? null, box, size)
    .run();
  const job = await db
    .prepare(
      "SELECT " +
        listing +
        " FROM archive_jobs WHERE actor=? AND mailbox_id=? AND digest=? AND kind=? AND state='uploading'",
    )
    .bind(user.id, box, digest, kind)
    .first();
  if (!job)
    throw new Problem(
      409,
      "Staged imports have reached the 4 GiB mailbox limit. Retry after cleanup.",
    );
  if (job.size !== size) throw new Problem(409, "The archive changed");
  if (batch)
    await db
      .prepare("UPDATE archive_jobs SET batch=? WHERE id=? AND state='uploading'")
      .bind(batch, job.id)
      .run();
  return Response.json(job);
}
async function storePart(req: Request, env: Bindings, job: ArchiveJob, start: number) {
  const db = env.DB,
    id = job.id;
  const length = Math.min(partSize, job.size - start);
  if (
    start !== job.uploaded ||
    start % partSize !== 0 ||
    length <= 0 ||
    Number(req.headers.get("content-length")) !== length ||
    !req.body
  )
    throw new Problem(409, "Reload the import to resume at its current offset");
  const key = partKey(job, start / partSize);
  const bytes = await req.arrayBuffer();
  if (bytes.byteLength !== length) throw new Problem(400, "Incomplete upload");
  const checksum = await crypto.subtle.digest("SHA-256", bytes);
  const saved = await env.MAIL.put(key, bytes, {
    onlyIf: { etagDoesNotMatch: "*" },
    sha256: checksum,
  });
  if (!saved) {
    const old = await env.MAIL.head(key);
    if (!old?.checksums.sha256 || !Buffer.from(old.checksums.sha256).equals(Buffer.from(checksum)))
      throw new Problem(409, "Uploaded part differs. Cancel and restart the import.");
  }
  await db
    .prepare(
      "UPDATE archive_jobs SET uploaded=?,updated=? WHERE id=? AND state='uploading' AND uploaded=?",
    )
    .bind(start + length, Date.now(), id, start)
    .run();
  return Response.json({ uploaded: start + length });
}
async function listJobs(req: Request, db: D1Database, user: User, box: string) {
  const batch = new URL(req.url).searchParams.get("batch");
  if (batch)
    return Response.json(
      await db
        .prepare(
          "SELECT count(*) AS files, count(*) FILTER (WHERE state IN ('queued','uploading')) AS active,count(*) FILTER(WHERE state='complete') AS complete,coalesce(sum(imported+skipped+failed),0) AS messages FROM archive_jobs WHERE actor=? AND mailbox_id=? AND batch=?",
        )
        .bind(user.id, box, batch)
        .first(),
    );

  return Response.json(
    (
      await db
        .prepare(
          "SELECT " +
            listing +
            " FROM archive_jobs WHERE mailbox_id=? AND actor=? ORDER BY state IN ('uploading','queued') DESC,updated DESC LIMIT 20",
        )
        .bind(box, user.id)
        .all()
    ).results,
  );
}
async function archiveJobs(
  req: Request,
  env: Bindings,
  user: User,
  box: string,
  id?: string,
  action?: string,
) {
  await owner(env, user, box);
  const db = env.DB;
  if (!id && req.method === "GET") return listJobs(req, db, user, box);
  if (!id && req.method === "POST") {
    return createJob(req, db, user, box);
  }
  const job = await db
    .prepare("SELECT * FROM archive_jobs WHERE id=? AND mailbox_id=? AND actor=?")
    .bind(id ?? "", box, user.id)
    .first<ArchiveJob>();
  if (!job) throw new Problem(404, "Import unavailable");
  if (req.method === "POST" && action === "cancel") {
    await db
      .prepare(
        "UPDATE archive_jobs SET state='cancelled',updated=? WHERE id=? AND state IN ('uploading','queued')",
      )
      .bind(Date.now(), id)
      .run();
    return Response.json({ id });
  }
  if (req.method === "POST" && action === "finish") {
    if (!["queued", "complete", "uploading"].includes(job.state))
      throw new Problem(409, "Import is closed");
    if (job.uploaded !== job.size) throw new Problem(409, "Upload all parts first");
    const ready = await db
      .prepare(
        "UPDATE archive_jobs SET state='queued',updated=? WHERE id=? AND state='uploading' RETURNING id",
      )
      .bind(Date.now(), id)
      .first();
    if (ready) await env.INGEST.send("import:" + id);
    return Response.json({ id });
  }
  if (req.method !== "PUT" || !action || !/^\d+$/.test(action) || job.state !== "uploading")
    throw new Problem(409, "Import is not accepting this part");
  return storePart(req, env, job, Number(action));
}

export function archiveRequest(
  req: Request,
  env: Bindings,
  user: User,
  url: URL,
  checkOrigin: (req: Request) => void,
) {
  const job =
    /^\/api\/mailboxes\/([0-9A-HJKMNP-TV-Z]{26})\/imports(?:\/([0-9A-HJKMNP-TV-Z]{26})\/(finish|cancel|\d+))?$/.exec(
      url.pathname,
    );
  if (job) {
    if (req.method !== "GET") checkOrigin(req);
    return archiveJobs(req, env, user, job[1], job[2], job[3]);
  }
  const archive =
    /^\/api\/mailboxes\/([0-9A-HJKMNP-TV-Z]{26})\/archive(?:\/([0-9A-HJKMNP-TV-Z]{26}))?$/.exec(
      url.pathname,
    );
  if (archive) {
    if (req.method !== "GET") checkOrigin(req);
    return archiveTransfer(req, env, user, archive[1], archive[2], url);
  }
  return undefined;
}
