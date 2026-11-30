-- Preserve the delivery_events row shape so the previous Worker can still ingest queue events.
CREATE TABLE delivery_reasons(
  event_id TEXT PRIMARY KEY REFERENCES delivery_events(event_id) ON DELETE CASCADE,
  reason TEXT NOT NULL
);

CREATE VIEW delivery_event_details AS
  SELECT e.*,r.reason FROM delivery_events e LEFT JOIN delivery_reasons r USING(event_id);

CREATE TRIGGER delivery_event_details_insert INSTEAD OF INSERT ON delivery_event_details
BEGIN
  INSERT INTO delivery_events(event_id,provider,domain,provider_id,recipient,kind,at,smtp_code)
    VALUES(NEW.event_id,NEW.provider,NEW.domain,NEW.provider_id,NEW.recipient,NEW.kind,NEW.at,NEW.smtp_code)
    ON CONFLICT(event_id) DO NOTHING;
  INSERT INTO delivery_reasons(event_id,reason)
    SELECT NEW.event_id,NEW.reason WHERE changes()=1 AND NEW.reason IS NOT NULL;
END;

CREATE TRIGGER snapshot_delivery_reasons_insert AFTER INSERT ON delivery_reasons
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows'))
BEGIN
  INSERT INTO snapshot_original SELECT 'delivery_reasons',NEW.rowid,NULL WHERE NOT EXISTS
    (SELECT 1 FROM snapshot_original WHERE source='delivery_reasons' AND seq=NEW.rowid);
END;
CREATE TRIGGER snapshot_delivery_reasons_update AFTER UPDATE ON delivery_reasons
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows'))
BEGIN
  INSERT INTO snapshot_original SELECT 'delivery_reasons',OLD.rowid,json_object('event_id',OLD.event_id,'reason',OLD.reason) WHERE NOT EXISTS
    (SELECT 1 FROM snapshot_original WHERE source='delivery_reasons' AND seq=OLD.rowid);
END;
CREATE TRIGGER snapshot_delivery_reasons_delete AFTER DELETE ON delivery_reasons
WHEN EXISTS(SELECT 1 FROM snapshot_runs WHERE phase IN ('starting','rows'))
BEGIN
  INSERT INTO snapshot_original SELECT 'delivery_reasons',OLD.rowid,json_object('event_id',OLD.event_id,'reason',OLD.reason) WHERE NOT EXISTS
    (SELECT 1 FROM snapshot_original WHERE source='delivery_reasons' AND seq=OLD.rowid);
END;
