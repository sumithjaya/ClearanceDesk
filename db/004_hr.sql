CREATE TABLE pay_components (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('earning','deduction','statutory')),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (name, kind)
);
INSERT INTO pay_components (name,kind) VALUES
  ('Allowance','earning'), ('Other deduction','deduction'), ('Statutory withholding','statutory');

CREATE TABLE payroll_rows (
  entry_id uuid NOT NULL REFERENCES entries(id),
  employee_id uuid NOT NULL REFERENCES employees(id),
  employee_name text NOT NULL,
  base bigint NOT NULL CHECK (base >= 0),
  earnings bigint NOT NULL CHECK (earnings >= 0),
  deductions bigint NOT NULL CHECK (deductions >= 0),
  statutory bigint NOT NULL CHECK (statutory >= 0),
  items jsonb NOT NULL,
  CHECK (base + earnings >= deductions + statutory),
  PRIMARY KEY (entry_id,employee_id)
);
CREATE UNIQUE INDEX one_approved_payroll_period ON entries(entry_date)
  WHERE kind='payroll' AND status='approved';
