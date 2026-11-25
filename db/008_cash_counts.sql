CREATE TABLE cash_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES accounts(id),
  counted_on date NOT NULL,
  counted bigint NOT NULL CHECK (counted >= 0),
  expected bigint NOT NULL,
  notes text NOT NULL DEFAULT '',
  creator text NOT NULL REFERENCES members(email),
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','approved')),
  approved_by text REFERENCES members(email),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by<>creator),
  CHECK ((status='approved') = (approved_by IS NOT NULL))
);
