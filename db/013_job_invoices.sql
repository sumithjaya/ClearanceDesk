-- Every existing client job receives a reviewable invoice draft.
INSERT INTO entries(kind,job_id,party_id,creator,title,entry_date,due_on,amount,details)
SELECT 'invoice',j.id,j.party_id,j.creator,
       'Client invoice for JOB-' || lpad(j.serial::text,6,'0'),
       (now() AT TIME ZONE 'Asia/Colombo')::date,
       (now() AT TIME ZONE 'Asia/Colombo')::date+p.terms_days,
       coalesce(c.amount,0),
       jsonb_build_object('generatedInvoice',true,'invoiceLines',coalesce(c.lines,'[]'::jsonb))
FROM entries j JOIN parties p ON p.id=j.party_id
LEFT JOIN LATERAL (
  SELECT sum(e.amount) AS amount,
    jsonb_agg(jsonb_build_object('source',e.id,'description',upper(e.kind)||'-'||e.serial||' · '||e.title,'amount',e.amount::text) ORDER BY e.serial) AS lines
  FROM entries e WHERE e.job_id=j.id AND e.status='approved'
    AND (e.kind IN ('bill','petty_cash','settlement') OR (e.kind='voucher' AND e.subtype='Direct Job Expense')
      OR (e.kind='transport' AND coalesce((e.details->>'billable')::boolean,false)))
    AND NOT EXISTS (SELECT 1 FROM entries t WHERE t.id=e.source_id AND t.kind='transport' AND coalesce((t.details->>'billable')::boolean,false))
) c ON true
WHERE j.kind='job' AND NOT EXISTS (SELECT 1 FROM entries i WHERE i.kind='invoice' AND i.job_id=j.id);
