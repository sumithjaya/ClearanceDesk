CREATE TABLE document_number_settings (
  kind text PRIMARY KEY CHECK (kind IN ('job','receipt','voucher','invoice','bill','transport','petty_cash','settlement','journal','leave','payroll')),
  prefix text NOT NULL CHECK (prefix ~ '^[A-Za-z0-9]{1,20}$'),
  separator text NOT NULL DEFAULT '-' CHECK (separator IN ('-','/','')),
  digits integer NOT NULL DEFAULT 6 CHECK (digits BETWEEN 1 AND 12),
  include_year boolean NOT NULL DEFAULT false,
  next_number bigint NOT NULL DEFAULT 1 CHECK (next_number BETWEEN 1 AND 9000000000000000),
  version integer NOT NULL DEFAULT 1
);
INSERT INTO document_number_settings(kind,prefix,next_number)
SELECT v.kind,v.prefix,coalesce((SELECT max(serial)+1 FROM entries WHERE kind=v.kind),1)
FROM (VALUES ('job','JOB'),('receipt','RCT'),('voucher','PV'),('invoice','INV'),('bill','BILL'),('transport','TRN'),('petty_cash','PC'),('settlement','STL'),('journal','JRN'),('leave','LV'),('payroll','PAY')) v(kind,prefix);
ALTER TABLE entries ADD COLUMN document_number text;
UPDATE entries e SET document_number=s.prefix||'-'||lpad(e.serial::text,greatest(6,length(e.serial::text)),'0')
FROM document_number_settings s WHERE s.kind=e.kind;
ALTER TABLE entries ALTER COLUMN document_number SET NOT NULL;
ALTER TABLE entries ADD CONSTRAINT entries_document_number_unique UNIQUE(document_number);

CREATE FUNCTION assign_document_number() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE settings document_number_settings%ROWTYPE; candidate text; counter bigint;
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.document_number IS DISTINCT FROM OLD.document_number OR NEW.kind<>OLD.kind OR NEW.serial<>OLD.serial THEN
      RAISE EXCEPTION 'An existing entry keeps its original document number and type.';
    END IF;
    RETURN NEW;
  END IF;
  SELECT * INTO STRICT settings FROM document_number_settings WHERE kind=NEW.kind FOR UPDATE;
  counter:=settings.next_number;
  LOOP
    candidate:=settings.prefix||settings.separator||
      CASE WHEN settings.include_year THEN extract(year FROM NEW.entry_date)::text||settings.separator ELSE '' END||
      lpad(counter::text,greatest(settings.digits,length(counter::text)),'0');
    EXIT WHEN NOT EXISTS (SELECT 1 FROM entries WHERE document_number=candidate);
    counter:=counter+1;
  END LOOP;
  NEW.document_number:=candidate;
  UPDATE document_number_settings SET next_number=counter+1,version=version+1 WHERE kind=NEW.kind;
  RETURN NEW;
END;
$$;
CREATE TRIGGER entries_document_number BEFORE INSERT OR UPDATE ON entries FOR EACH ROW EXECUTE FUNCTION assign_document_number();
