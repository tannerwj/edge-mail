CREATE TABLE agent_audit_targets(
 audit_id TEXT PRIMARY KEY REFERENCES agent_audit(id) ON DELETE CASCADE,
 target TEXT NOT NULL,
 object_id TEXT NOT NULL
);
CREATE TRIGGER snapshot_agent_audit_targets_insert AFTER INSERT ON agent_audit_targets
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'agent_audit_targets',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='agent_audit_targets' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_agent_audit_targets_update AFTER UPDATE ON agent_audit_targets
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'agent_audit_targets',OLD.rowid,json_object('audit_id',OLD.audit_id,'target',OLD.target,'object_id',OLD.object_id) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='agent_audit_targets' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_agent_audit_targets_delete AFTER DELETE ON agent_audit_targets
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'agent_audit_targets',OLD.rowid,json_object('audit_id',OLD.audit_id,'target',OLD.target,'object_id',OLD.object_id) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='agent_audit_targets' AND seq=OLD.rowid);
END;
