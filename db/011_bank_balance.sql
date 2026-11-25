ALTER TABLE bank_statements ADD COLUMN ending_on date;
UPDATE bank_statements s SET ending_on = (
  SELECT max(booked_on) FROM bank_statement_lines WHERE statement_id=s.id
);
UPDATE bank_statements SET ending_on=created_at::date WHERE ending_on IS NULL;
ALTER TABLE bank_statements ALTER COLUMN ending_on SET NOT NULL;
