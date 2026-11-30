ALTER TABLE instance_policy ADD COLUMN workspace_name TEXT NOT NULL DEFAULT 'Edge Mail';
DROP TRIGGER snapshot_instance_policy_update;
CREATE TRIGGER snapshot_instance_policy_update AFTER UPDATE ON instance_policy
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'instance_policy',OLD.rowid,json_object('id',OLD.id,'monthly_cap',OLD.monthly_cap,'agent_writes',OLD.agent_writes,'workspace_name',OLD.workspace_name) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='instance_policy' AND seq=OLD.rowid);
END;
DROP TRIGGER snapshot_instance_policy_delete;
CREATE TRIGGER snapshot_instance_policy_delete AFTER DELETE ON instance_policy
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'instance_policy',OLD.rowid,json_object('id',OLD.id,'monthly_cap',OLD.monthly_cap,'agent_writes',OLD.agent_writes,'workspace_name',OLD.workspace_name) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='instance_policy' AND seq=OLD.rowid);
END;
CREATE TABLE compose_template_formats(
 template_id TEXT PRIMARY KEY NOT NULL REFERENCES compose_templates(id) ON DELETE CASCADE,
 format TEXT NOT NULL
);
CREATE TRIGGER snapshot_compose_template_formats_insert AFTER INSERT ON compose_template_formats
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'compose_template_formats',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='compose_template_formats' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_compose_template_formats_update AFTER UPDATE ON compose_template_formats
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'compose_template_formats',OLD.rowid,json_object('template_id',OLD.template_id,'format',OLD.format) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='compose_template_formats' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_compose_template_formats_delete AFTER DELETE ON compose_template_formats
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'compose_template_formats',OLD.rowid,json_object('template_id',OLD.template_id,'format',OLD.format) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='compose_template_formats' AND seq=OLD.rowid);
END;
