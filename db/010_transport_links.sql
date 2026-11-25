CREATE UNIQUE INDEX transport_cost_posted_once ON entries(source_id)
WHERE status='approved' AND (kind IN ('bill','petty_cash') OR (kind='voucher' AND subtype='Direct Job Expense'));
