CREATE TABLE members (
  email text PRIMARY KEY CHECK (email = lower(email)),
  name text NOT NULL,
  roles text[] NOT NULL CHECK (
    cardinality(roles) > 0 AND
    roles <@ ARRAY['staff','approver','finance','finance_approver','hr','hr_approver','payroll','payroll_approver','admin']::text[]
  ),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('client','supplier')),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  email text,
  phone text,
  address text,
  credit_limit bigint NOT NULL DEFAULT 0 CHECK (credit_limit >= 0),
  terms_days integer NOT NULL DEFAULT 0 CHECK (terms_days BETWEEN 0 AND 365),
  reminders_paused boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  class text NOT NULL CHECK (class IN ('asset','liability','equity','income','expense')),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE REFERENCES members(email),
  employee_no text NOT NULL UNIQUE,
  full_name text NOT NULL,
  department text NOT NULL DEFAULT '',
  title text NOT NULL DEFAULT '',
  started_on date NOT NULL,
  ended_on date CHECK (ended_on >= started_on),
  leave_allowance numeric(5,1) NOT NULL DEFAULT 0 CHECK (leave_allowance >= 0),
  base_pay bigint NOT NULL DEFAULT 0 CHECK (base_pay >= 0)
);

CREATE TABLE entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  serial bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  kind text NOT NULL CHECK (kind IN (
    'job','receipt','voucher','invoice','bill','transport','petty_cash',
    'settlement','journal','leave','payroll'
  )),
  job_id uuid REFERENCES entries(id),
  party_id uuid REFERENCES parties(id),
  employee_id uuid REFERENCES employees(id),
  source_id uuid REFERENCES entries(id),
  creator text NOT NULL REFERENCES members(email),
  submitter text REFERENCES members(email),
  approved_by text REFERENCES members(email),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','approved')),
  progress text NOT NULL DEFAULT 'opened' CHECK (progress IN ('opened','filed','cleared','closed')),
  revision integer NOT NULL DEFAULT 1,
  version integer NOT NULL DEFAULT 1,
  title text NOT NULL CHECK (length(btrim(title)) > 0),
  subtype text,
  entry_date date NOT NULL,
  due_on date,
  amount bigint NOT NULL DEFAULT 0 CHECK (amount >= 0),
  notes text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}',
  payment_hold boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR (approved_by <> creator AND approved_by <> submitter)),
  CHECK (status <> 'approved' OR approved_by IS NOT NULL)
);
CREATE INDEX entries_queue_idx ON entries(status, kind, updated_at);
CREATE INDEX entries_job_idx ON entries(job_id, kind);
CREATE INDEX entries_party_idx ON entries(party_id, kind, status);

CREATE TABLE entry_editors (
  entry_id uuid NOT NULL REFERENCES entries(id),
  revision integer NOT NULL,
  email text NOT NULL REFERENCES members(email),
  PRIMARY KEY (entry_id, revision, email)
);

CREATE TABLE audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id uuid REFERENCES entries(id),
  actor text NOT NULL REFERENCES members(email),
  action text NOT NULL,
  revision integer,
  reason text,
  snapshot jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_entry_idx ON audit_events(entry_id, id DESC);

CREATE TABLE attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES entries(id),
  revision_added integer NOT NULL,
  revision_removed integer,
  filename text NOT NULL,
  media_type text NOT NULL,
  byte_count integer NOT NULL CHECK (byte_count BETWEEN 1 AND 4194304),
  added_by text NOT NULL REFERENCES members(email)
);
CREATE INDEX attachments_entry_idx ON attachments(entry_id);

CREATE TABLE postings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES entries(id),
  revision integer NOT NULL,
  posted_on date NOT NULL,
  reversal_of uuid UNIQUE REFERENCES postings(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX postings_source_once ON postings(entry_id, revision) WHERE reversal_of IS NULL;
CREATE INDEX postings_date_idx ON postings(posted_on);

CREATE TABLE posting_lines (
  posting_id uuid NOT NULL REFERENCES postings(id),
  line_no integer NOT NULL,
  account_id uuid NOT NULL REFERENCES accounts(id),
  debit bigint NOT NULL DEFAULT 0,
  credit bigint NOT NULL DEFAULT 0,
  PRIMARY KEY (posting_id, line_no),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
);
CREATE INDEX posting_lines_account_idx ON posting_lines(account_id);

CREATE TABLE allocations (
  posting_id uuid NOT NULL REFERENCES postings(id),
  target_id uuid NOT NULL REFERENCES entries(id),
  amount bigint NOT NULL CHECK (amount > 0),
  PRIMARY KEY (posting_id, target_id)
);
CREATE INDEX allocations_target_idx ON allocations(target_id);

CREATE VIEW open_entries AS
SELECT e.id, e.amount - coalesce(sum(a.amount) FILTER (
  WHERE p.id IS NOT NULL AND r.id IS NULL
), 0) AS balance
FROM entries e
LEFT JOIN allocations a ON a.target_id = e.id
LEFT JOIN postings p ON p.id = a.posting_id
LEFT JOIN postings r ON r.reversal_of = p.id
WHERE e.status = 'approved' AND e.kind IN ('invoice','bill')
GROUP BY e.id;

CREATE TABLE attendance (
  employee_id uuid NOT NULL REFERENCES employees(id),
  work_date date NOT NULL,
  state text NOT NULL CHECK (state IN ('present','absent','leave','holiday')),
  worked_minutes integer NOT NULL CHECK (worked_minutes BETWEEN 0 AND 1440),
  PRIMARY KEY (employee_id, work_date)
);

CREATE TABLE reminder_rules (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  days_before integer NOT NULL DEFAULT 3 CHECK (days_before BETWEEN 0 AND 90),
  repeat_days integer NOT NULL DEFAULT 7 CHECK (repeat_days BETWEEN 1 AND 90),
  enabled boolean NOT NULL DEFAULT false
);
INSERT INTO reminder_rules DEFAULT VALUES;

CREATE TABLE reminder_delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES entries(id),
  milestone text NOT NULL,
  recipient text NOT NULL,
  subject text NOT NULL,
  body text NOT NULL,
  state text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued','sending','sent','failed','skipped','unknown')),
  first_attempt timestamptz,
  attempted_at timestamptz,
  provider_id text,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entry_id, milestone)
);
