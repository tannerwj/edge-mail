CREATE TABLE draft_requests(
 id TEXT PRIMARY KEY NOT NULL,
 mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
 actor TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 thread_id TEXT NOT NULL,
 message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
 state TEXT NOT NULL CHECK(state IN ('waiting','working','ready','skipped','failed')),
 lease TEXT,
 lease_until INTEGER,
 agent TEXT,
 updated INTEGER NOT NULL,
 UNIQUE(mailbox_id,actor,thread_id)
);
CREATE INDEX draft_request_work ON draft_requests(mailbox_id,actor,state,updated);
CREATE TRIGGER snapshot_draft_requests_insert AFTER INSERT ON draft_requests
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'draft_requests',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='draft_requests' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_draft_requests_update AFTER UPDATE ON draft_requests
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'draft_requests',OLD.rowid,json_object('id',OLD.id,'mailbox_id',OLD.mailbox_id,'actor',OLD.actor,'thread_id',OLD.thread_id,'message_id',OLD.message_id,'state',OLD.state,'lease',OLD.lease,'lease_until',OLD.lease_until,'agent',OLD.agent,'updated',OLD.updated) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='draft_requests' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_draft_requests_delete AFTER DELETE ON draft_requests
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'draft_requests',OLD.rowid,json_object('id',OLD.id,'mailbox_id',OLD.mailbox_id,'actor',OLD.actor,'thread_id',OLD.thread_id,'message_id',OLD.message_id,'state',OLD.state,'lease',OLD.lease,'lease_until',OLD.lease_until,'agent',OLD.agent,'updated',OLD.updated) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='draft_requests' AND seq=OLD.rowid);
END;

ALTER TABLE saved_searches ADD COLUMN name TEXT;
DROP TRIGGER snapshot_saved_searches_update;
CREATE TRIGGER snapshot_saved_searches_update AFTER UPDATE ON saved_searches
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'saved_searches',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'actor',OLD.actor,'query',OLD.query,'name',OLD.name) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='saved_searches' AND seq=OLD.rowid);
END;
DROP TRIGGER snapshot_saved_searches_delete;
CREATE TRIGGER snapshot_saved_searches_delete AFTER DELETE ON saved_searches
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'saved_searches',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'actor',OLD.actor,'query',OLD.query,'name',OLD.name) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='saved_searches' AND seq=OLD.rowid);
END;
