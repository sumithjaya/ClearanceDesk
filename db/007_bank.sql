CREATE TABLE bank_statements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  reference text NOT NULL,
  opening bigint NOT NULL,
  closing bigint NOT NULL,
  imported_by text NOT NULL REFERENCES members(email),
  finalized_by text REFERENCES members(email),
  finalized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(account_id,reference)
);
CREATE TABLE bank_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  statement_id uuid NOT NULL REFERENCES bank_statements(id),
  transaction_ref text NOT NULL,
  booked_on date NOT NULL,
  description text NOT NULL,
  amount bigint NOT NULL CHECK (amount <> 0),
  posting_id uuid,
  line_no integer,
  FOREIGN KEY(posting_id,line_no) REFERENCES posting_lines(posting_id,line_no),
  CHECK ((posting_id IS NULL) = (line_no IS NULL)),
  UNIQUE(posting_id,line_no),
  UNIQUE(statement_id,transaction_ref)
);
