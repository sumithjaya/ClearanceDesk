ALTER TABLE audit_events ADD COLUMN cash_count_id uuid REFERENCES cash_counts(id);
CREATE INDEX audit_events_cash_count_idx ON audit_events(cash_count_id,created_at);
UPDATE audit_events a SET cash_count_id=c.id FROM cash_counts c
WHERE a.action IN ('Created cash count','Edited cash count','Cash count submit','Cash count approve','Cash count return')
  AND split_part(a.reason,' ',1)=c.id::text;
