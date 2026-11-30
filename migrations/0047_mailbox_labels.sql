CREATE TABLE mailbox_labels(
 mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
 label TEXT NOT NULL,
 PRIMARY KEY(mailbox_id,label)
);
INSERT INTO mailbox_labels SELECT DISTINCT mailbox_id,label FROM message_labels;
CREATE TRIGGER remember_message_label AFTER INSERT ON message_labels BEGIN
 INSERT INTO mailbox_labels VALUES(NEW.mailbox_id,NEW.label) ON CONFLICT DO NOTHING;
END;
CREATE TRIGGER remember_rule_label AFTER INSERT ON rule_versions
WHEN NEW.scope='mailbox' AND json_extract(NEW.document,'$.enabled')=1 BEGIN
 INSERT INTO mailbox_labels SELECT NEW.scope_id,json_extract(value,'$.value') FROM json_each(NEW.document,'$.actions')
 WHERE json_extract(value,'$.kind')='label' AND EXISTS(SELECT 1 FROM mailboxes WHERE id=NEW.scope_id)
 ON CONFLICT DO NOTHING;
END;
CREATE TRIGGER snapshot_mailbox_labels_insert AFTER INSERT ON mailbox_labels
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'mailbox_labels',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='mailbox_labels' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_mailbox_labels_update AFTER UPDATE ON mailbox_labels
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'mailbox_labels',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'label',OLD.label) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='mailbox_labels' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_mailbox_labels_delete AFTER DELETE ON mailbox_labels
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'mailbox_labels',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'label',OLD.label) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='mailbox_labels' AND seq=OLD.rowid);
END;
