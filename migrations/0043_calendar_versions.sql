-- Organizer revisions keep older invitations and cancellations consistent across recovery.
CREATE TABLE calendar_versions(
 mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
 message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 series TEXT NOT NULL,
 event TEXT NOT NULL,
 sequence INTEGER NOT NULL,
 stamp TEXT NOT NULL,
 cancelled INTEGER NOT NULL CHECK(cancelled IN (0,1)),
 PRIMARY KEY(mailbox_id,message_id,event)
);
CREATE INDEX calendar_latest ON calendar_versions(mailbox_id,series,event,sequence DESC,stamp DESC,cancelled DESC);
CREATE INDEX outbox_calendar ON outbox(mailbox_id,json_extract(letter,'$.rsvp.event'),created_at DESC,id DESC)
 WHERE json_extract(letter,'$.rsvp.event') IS NOT NULL;
CREATE TRIGGER snapshot_calendar_versions_insert AFTER INSERT ON calendar_versions
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'calendar_versions',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='calendar_versions' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_calendar_versions_update AFTER UPDATE ON calendar_versions
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'calendar_versions',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'message_id',OLD.message_id,'series',OLD.series,'event',OLD.event,'sequence',OLD.sequence,'stamp',OLD.stamp,'cancelled',OLD.cancelled) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='calendar_versions' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_calendar_versions_delete AFTER DELETE ON calendar_versions
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'calendar_versions',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'message_id',OLD.message_id,'series',OLD.series,'event',OLD.event,'sequence',OLD.sequence,'stamp',OLD.stamp,'cancelled',OLD.cancelled) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='calendar_versions' AND seq=OLD.rowid);
END;
