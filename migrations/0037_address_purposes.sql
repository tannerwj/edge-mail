CREATE TABLE address_purposes(
 mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
 address TEXT NOT NULL,
 purpose TEXT NOT NULL,
 PRIMARY KEY(mailbox_id,address)
);
CREATE TRIGGER remove_alias_purpose AFTER DELETE ON addresses BEGIN
 DELETE FROM address_purposes WHERE mailbox_id=OLD.mailbox_id AND address=OLD.canonical;
END;
CREATE TRIGGER snapshot_address_purposes_insert AFTER INSERT ON address_purposes
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'address_purposes',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='address_purposes' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_address_purposes_update AFTER UPDATE ON address_purposes
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'address_purposes',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'address',OLD.address,'purpose',OLD.purpose) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='address_purposes' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_address_purposes_delete AFTER DELETE ON address_purposes
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'address_purposes',OLD.rowid,json_object('mailbox_id',OLD.mailbox_id,'address',OLD.address,'purpose',OLD.purpose) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='address_purposes' AND seq=OLD.rowid);
END;
