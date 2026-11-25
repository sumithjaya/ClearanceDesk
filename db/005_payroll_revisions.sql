ALTER TABLE payroll_rows ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE payroll_rows DROP CONSTRAINT payroll_rows_pkey;
ALTER TABLE payroll_rows ADD PRIMARY KEY (entry_id, revision, employee_id);
