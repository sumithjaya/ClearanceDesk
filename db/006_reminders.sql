ALTER TABLE reminder_delivery ADD COLUMN requested_by text REFERENCES members(email);
ALTER TABLE reminder_delivery ADD COLUMN next_attempt timestamptz NOT NULL DEFAULT now();
CREATE INDEX reminder_queue_idx ON reminder_delivery(state,next_attempt);

CREATE TABLE internal_reminders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id uuid NOT NULL REFERENCES entries(id),
  milestone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(entry_id,milestone)
);
