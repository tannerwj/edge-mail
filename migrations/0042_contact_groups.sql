CREATE TABLE contact_groups(
 mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
 name TEXT NOT NULL COLLATE NOCASE,
 addresses TEXT NOT NULL CHECK(json_valid(addresses) AND json_type(addresses)='array'),
 PRIMARY KEY(mailbox_id,name)
);
CREATE TRIGGER snapshot_contact_groups_insert AFTER INSERT ON contact_groups
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'contact_groups',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='contact_groups' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_contact_groups_update AFTER UPDATE ON contact_groups
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'contact_groups',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'name',OLD.name,'addresses',OLD.addresses) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='contact_groups' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_contact_groups_delete AFTER DELETE ON contact_groups
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'contact_groups',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'name',OLD.name,'addresses',OLD.addresses) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='contact_groups' AND seq=OLD.rowid);
END;
