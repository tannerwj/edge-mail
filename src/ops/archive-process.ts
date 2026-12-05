import { delimiters, entry } from "../../web/mbox";
import { Problem, type Bindings } from "../env";
import { importOriginal } from "./portability";
import { partKey, partSize, type ArchiveJob } from "./archive-jobs";
import { owner } from "./destinations";
import { MAX_RAW } from "./receipt";

function stagedReader(env: Bindings, job: ArchiveJob) {
  let cachedIndex = -1,
    cached: Blob;
  return async (start: number, length: number) => {
    const pieces: Blob[] = [];
    for (let at = start; at < start + length;) {
      const index = Math.floor(at / partSize);
      if (index !== cachedIndex) {
        const obj = await env.MAIL.get(partKey(job, index));
        if (!obj) throw Error("Staged upload unavailable");
        cached = new Blob([await obj.arrayBuffer()]);
        cachedIndex = index;
      }
      const offset = at % partSize,
        piece = cached.slice(offset, offset + start + length - at);
      if (!piece.size) throw Error("Incomplete archive part");
      pieces.push(piece);
      at += piece.size;
    }
    return new Blob(pieces);
  };
}
async function nextEntry(job: ArchiveJob, read: ReturnType<typeof stagedReader>) {
  const remaining = job.size - job.cursor;
  if (job.kind === "eml")
    return { body: await read(0, remaining), next: job.size, from: "", date: "" };
  let length = Math.min(65536, remaining);
  while (true) {
    const file = await read(job.cursor, length),
      bounds = delimiters(file, 65536);
    const first = (await bounds.next()).value;
    if (!first || first.start !== 0) throw new Problem(422, "Expected an mbox From delimiter");
    const second = (await bounds.next()).value;
    if (second || length === remaining) {
      const end = second?.start ?? length;
      try {
        return { ...(await entry(file, first, end)), next: job.cursor + end };
      } catch {
        return { next: job.cursor + end, body: null, date: "", from: "" };
      }
    }
    if (length >= MAX_RAW + 2048) throw new Problem(413, "Archived message exceeds 25 MiB");
    length = Math.min(length * 2, remaining, MAX_RAW + 2048);
  }
}
async function importEntry(
  env: Bindings,
  user: Parameters<typeof importOriginal>[1],
  job: ArchiveJob,
  item: Awaited<ReturnType<typeof nextEntry>>,
) {
  if (!item.body) return "failed";
  try {
    const result = await importOriginal(
      env,
      user,
      job.mailbox_id,
      new Uint8Array(await item.body.arrayBuffer()),
      { from: item.from, fallbackDate: item.date, source: job.id + "/" + job.cursor },
    );
    return result.skipped ? "skipped" : "imported";
  } catch (e) {
    if (e instanceof Problem && [400, 413, 415, 422].includes(e.status)) return "failed";
    throw e;
  }
}
export async function processArchive(env: Bindings, id: string) {
  const lease = Date.now() + 120000;
  const job = await env.DB.prepare(
    "UPDATE archive_jobs SET lease=? WHERE id=? AND state='queued' AND lease<? RETURNING *",
  )
    .bind(lease, id, Date.now())
    .first<ArchiveJob>();
  if (!job) return;
  const read = stagedReader(env, job),
    user = { id: job.actor, role: "member", kind: "user" } as const;
  try {
    await owner(env, user, job.mailbox_id);
    for (let i = 0; i < 4 && job.cursor < job.size; i++) {
      const current = await env.DB.prepare(
        "SELECT 1 FROM archive_jobs WHERE id=? AND state='queued' AND lease=?",
      )
        .bind(id, lease)
        .first();
      if (!current) return;
      const item = await nextEntry(job, read);
      const outcome = await importEntry(env, user, job, item);
      const moved = await env.DB.prepare(
        "UPDATE archive_jobs SET cursor=?,attempts=0," +
          outcome +
          "=" +
          outcome +
          "+1, updated=? WHERE id=? AND lease=? AND state='queued' AND cursor=? RETURNING id",
      )
        .bind(item.next, Date.now(), id, lease, job.cursor)
        .first();
      if (!moved) return;
      job.cursor = item.next;
    }
    const done = job.cursor === job.size;
    await env.DB.prepare(
      "UPDATE archive_jobs SET state=?,lease=0 WHERE id=? AND state='queued' AND lease=?",
    )
      .bind(done ? "complete" : "queued", id, lease)
      .run();
    if (!done) await env.INGEST.send("import:" + id);
  } catch (e) {
    if (!(e instanceof Problem)) {
      const retried = await env.DB.prepare(
        "UPDATE archive_jobs SET attempts=attempts+1 WHERE id=? AND lease=? AND state='queued' RETURNING attempts",
      )
        .bind(id, lease)
        .first<number>("attempts");
      if (!retried || retried < 4) throw e;
    }
    await env.DB.prepare(
      "UPDATE archive_jobs SET state='failed',error=?,failed=failed+1,lease=0,updated=? WHERE id=? AND state='queued' AND lease=?",
    )
      .bind(
        e instanceof Problem ? e.message : "Could not index this archive after four attempts",
        Date.now(),
        id,
        lease,
      )
      .run();
  }
}
export async function sweepArchives(env: Bindings) {
  const now = Date.now(),
    day = 86400000;
  await env.DB.prepare(
    "UPDATE archive_jobs SET state='cancelled',updated=? WHERE state='uploading' AND updated<?",
  )
    .bind(now, now - day)
    .run();
  const ready = await env.DB.prepare(
    "SELECT id FROM archive_jobs WHERE state='queued' AND lease<? ORDER BY updated LIMIT 4",
  )
    .bind(now)
    .all<{ id: string }>();
  for (const job of ready.results) await env.INGEST.send("import:" + job.id);
  const expired = await env.DB.prepare(
    "SELECT * FROM archive_jobs WHERE state IN ('cancelled','complete','failed') AND cleaned=0 AND lease<? AND updated<? ORDER BY updated LIMIT 4",
  )
    .bind(now, now - 120000)
    .all<ArchiveJob>();
  for (const job of expired.results) {
    const page = await env.MAIL.list({ prefix: partKey(job, 0).slice(0, -1), limit: 256 });
    if (page.objects.length) await env.MAIL.delete(page.objects.map((o) => o.key));
    if (!page.truncated)
      await env.DB.prepare("UPDATE archive_jobs SET cleaned=1 WHERE id=?").bind(job.id).run();
  }
  await env.DB.prepare("DELETE FROM archive_jobs WHERE cleaned=1 AND updated<?")
    .bind(now - 7 * day)
    .run();
}
