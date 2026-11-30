CREATE TABLE sidebar_layouts(
 actor TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 version TEXT NOT NULL,
 layout TEXT NOT NULL
);
CREATE TRIGGER snapshot_sidebar_layouts_insert AFTER INSERT ON sidebar_layouts
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'sidebar_layouts',NEW.rowid,NULL WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='sidebar_layouts' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_sidebar_layouts_update AFTER UPDATE ON sidebar_layouts
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'sidebar_layouts',OLD.rowid,json_object('actor',OLD.actor,'version',OLD.version,'layout',OLD.layout) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='sidebar_layouts' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_sidebar_layouts_delete AFTER DELETE ON sidebar_layouts
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows')) BEGIN
 INSERT INTO snapshot_original SELECT 'sidebar_layouts',OLD.rowid,json_object('actor',OLD.actor,'version',OLD.version,'layout',OLD.layout) WHERE NOT EXISTS
 (SELECT 1 FROM snapshot_original WHERE source='sidebar_layouts' AND seq=OLD.rowid);
END;
