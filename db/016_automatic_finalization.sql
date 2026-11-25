ALTER TABLE entries ADD COLUMN automatically_finalized boolean NOT NULL DEFAULT false;
ALTER TABLE entries DROP CONSTRAINT entries_check;
ALTER TABLE entries ADD CONSTRAINT entries_separate_approval CHECK (
  approved_by IS NULL OR automatically_finalized OR (approved_by <> creator AND approved_by <> submitter)
);
ALTER TABLE entries ADD CONSTRAINT entries_automatic_finalization CHECK (
  NOT automatically_finalized OR (status='approved' AND approved_by=submitter)
);
