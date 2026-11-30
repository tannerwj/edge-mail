CREATE TABLE mailbox_sending_identities(
 mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
 sender TEXT NOT NULL,
 PRIMARY KEY(mailbox_id,sender)
);
CREATE TRIGGER snapshot_mailbox_sending_identities_insert AFTER INSERT ON mailbox_sending_identities
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'mailbox_sending_identities',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='mailbox_sending_identities' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_mailbox_sending_identities_update AFTER UPDATE ON mailbox_sending_identities
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'mailbox_sending_identities',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'sender',OLD.sender) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='mailbox_sending_identities' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_mailbox_sending_identities_delete AFTER DELETE ON mailbox_sending_identities
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'mailbox_sending_identities',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'sender',OLD.sender) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='mailbox_sending_identities' AND seq=OLD.rowid);
END;
