import { createHash } from "node:crypto";
import { calendarAddress, calendarLimit, calendarRevision, parseCalendar } from "../calendar";

const digest = (parts: string[]) =>
  createHash("sha256").update(JSON.stringify(parts)).digest("hex");
type Revision = ReturnType<typeof calendarRevision>;
export function calendarKeys(revision: Revision, sender: string) {
  const author = calendarAddress("mailto:" + sender);
  if (!revision.organizer || !author) return null;
  const series = digest([revision.organizer, revision.uid, author]);
  return { series, event: revision.recurrence ? digest([series, revision.recurrence]) : series };
}
export function rememberCalendar(
  db: D1Database,
  box: string,
  id: string,
  sender: string,
  revision: Revision,
) {
  const key = calendarKeys(revision, sender);
  if (!key || (!revision.cancelled && !revision.stamp)) return [];
  return [
    db
      .prepare(`INSERT INTO calendar_versions
      SELECT ?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM messages WHERE mailbox_id=? AND id=?)
      ON CONFLICT(mailbox_id,message_id,event) DO UPDATE SET
      sequence=excluded.sequence,stamp=excluded.stamp,cancelled=excluded.cancelled
      WHERE (excluded.sequence,excluded.stamp,excluded.cancelled)>(sequence,stamp,cancelled)`)
      .bind(
        box,
        id,
        key.series,
        key.event,
        revision.sequence,
        revision.stamp,
        Number(revision.cancelled),
        box,
        id,
      ),
  ];
}
export function calendarParts(
  parts: {
    mimeType: string;
    filename: string | null;
    content: ArrayBuffer | Uint8Array | string;
  }[],
) {
  return parts
    .filter(
      (part) =>
        part.mimeType === "text/calendar" ||
        part.mimeType === "application/ics" ||
        /\.ics$/i.test(part.filename || ""),
    )
    .slice(0, 8)
    .flatMap((part) => {
      if (typeof part.content === "string" || part.content.byteLength > calendarLimit) return [];
      try {
        const parsed = parseCalendar(new TextDecoder().decode(part.content));
        if (!parsed || !["REQUEST", "CANCEL"].includes(parsed.method)) return [];
        return parsed.events.map((event) => calendarRevision(parsed, event));
      } catch {
        return [];
      }
    })
    .slice(0, 32);
}

// The highest organizer revision wins, with cancellation winning equal revisions.
export const latestInvite = `SELECT message_id,cancelled FROM calendar_versions
 WHERE mailbox_id=?1 AND event=?2 ORDER BY sequence DESC,stamp DESC,cancelled DESC,message_id DESC LIMIT 1`;
export const rsvpCurrent = `EXISTS(SELECT 1 FROM calendar_versions cv
 WHERE cv.mailbox_id=outbox.mailbox_id AND cv.message_id=outbox.parent
 AND cv.event=json_extract(outbox.letter,'$.rsvp.event') AND cv.cancelled=0 AND NOT EXISTS(
   SELECT 1 FROM calendar_versions newer WHERE newer.mailbox_id=cv.mailbox_id AND
   (newer.event=cv.event OR (newer.event=cv.series AND newer.cancelled=1)) AND
   (newer.sequence,newer.stamp,newer.cancelled,newer.message_id)>(cv.sequence,cv.stamp,cv.cancelled,cv.message_id)
 ))`;
