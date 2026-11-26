# ClearanceDesk MVP acceptance record

Updated 26 November 2026. This records evidence and open work; it is not a production acceptance sign-off.

## Agreed launch scope

On 26 November, the user selected: **Launch with manual fields and CSV import**. PDF/native Excel invoice extraction and live HS-code/duty checks are excluded from this MVP launch. Customs declaration fields remain manually entered and reviewed; CSV imports validated structured goods rows. This does not claim live ASYCUDA connectivity.

## Sidebar route review

- Clearance Jobs remains `/records/job` for customer operations, with an Advances & Settlements tab on each job. CusDec remains `/customs/cusdec` with preparation links for editable drafts and separate internal approval / clearance progress columns.
- Browser test created a job-linked voucher with 100 base plus 5 additional cost, submitted it, approved it as a separate reviewer, and confirmed it disappeared from pending requests while remaining Approved in Job Expenses & Payments. Screenshot: `artifacts/job-payments-approved-preview.jpg`.

- Added the missing sidebar destinations for job payment requests, job expenses/payments, staff cash advances, job settlements, CusDec declarations and petty-cash top-ups. Petty Cash resolves to the existing accounting page.
- New-payment actions preselect the correct voucher subtype. Registers support search, status filters and pagination, and link back to the existing editable records and job references.
- Finance-only records are excluded for staff without finance access; settlement and petty-cash menu items follow their page permissions. Client invoices and supplier bills now appear in Accounts.
- ASYCUDA/ASYHUB shows the actual disconnected status and manual workflow; live external connectivity remains unimplemented.
- Browser check saved an expense with 100.10 base, 5.25 additional and 105.35 total, and verified the saved breakdown. Screenshot: `artifacts/expense-breakdown-preview.jpg`.

## Document and approval settings

- Administrators can configure each document type's prefix, separator, minimum digits, year inclusion and next sequence. Existing numbers are immutable; sequences cannot move backwards and do not automatically reset each year.
- Approval defaults to enabled. Disabled approval finalizes future draft submissions through the same validation and accounting posting logic. Already-submitted entries still require review. Settings changes and automatic finalization are audited.
- Migrations 015–016 applied locally. Full regression suite passed 12/12, including administrator authorization, stale settings rejection, number preservation, automatic posting, duplicate submission rejection and restoring separate approval.
- Follow-up workflow checks passed for automatic-finalization reversal/reposting, credit-limit rollback and explicit overrides, and preservation of pending separate approvals. Detail and print views distinguish finalization from separate approval.

## Requested scope

| Requirement | Current implementation / evidence | Remaining acceptance work |
| --- | --- | --- |
| PostgreSQL ERP for a clearance agency | Next.js application and PostgreSQL migrations 001–016; local database migrated | Run the same release on the Namecheap VPS |
| Password login and administrator | Better Auth; provisioned agency administrator; password change and role administration; authentication regression checks | Production HTTPS login |
| Role permissions, drafts and separate approval | Entry permissions, transitions, revision snapshots, approval locks and audit trail; workflow regression checks; separate-reviewer browser approval for payments, IOUs, cash counts, leave and payroll | Production role assignments |
| Job-based receipts, vouchers, attachments and transport expenses | Linked records, attachment upload/download and history, transport cost mapping, job invoice generation; isolated regression checks | Browser acceptance of a complete job-to-payment cycle |
| Sri Lanka import job entry, item-wise | Declaration headers, parties, transport, invoice/valuation, item HS/procedure/weights/packages, taxes, units, containers, vehicles and supporting references; browser draft save/reload and validation tests | Review representative real import declarations with agency staff. Current customs code catalogs and live ASYCUDA validation are not integrated |
| Reference-style Job Entry options | Five tabs, draft/create actions, reset, live summary and working links/actions; validated CSV import saved and reopened in browser | Manual fields and CSV agreed for launch; PDF/native Excel extraction and live HS/duty checks deferred by user |
| Clients, credit limits and periods | Party registers and terms; credit checks with recorded overrides; allocation/workflow tests | Production configuration of actual client accounts |
| Petty cash and IOUs | Cash counts, staff advances, settlements, balances and due lists; approval and payment-reminder checks; IOU full settlement and petty-cash count browser checks with separate creator and finance reviewer | Agency review of opening cash and advance balances |
| Accounts, new accounts and ledger | Chart of accounts, journals, balanced postings, account movements and statements; ledger/statement tests | Production opening balances and chart review |
| Receivables and payables | Invoice/bill open balances, partial allocations, advance applications and refunds; regression checks; client and supplier full settlement verified in browser with separate approval | Agency review using actual opening balances |
| Trial balance, profit and loss, balance sheet | Report pages backed by postings; production rendering checks | Agency review of opening balances and report classification |
| Bank reconciliation | CSV import, matching, outstanding entries, cutoff and balance checks, finalization; isolated tests | Initial bank reconciliation with agency data |
| Employee records, leave and attendance entry/import | HR registers, employee-linked login, attendance CSV, leave checks; browser approval of a two-day annual request and employee balance of 12 days from 14 verified | Agency review of leave entitlements and policies |
| Payroll with configurable earnings/deductions and manual statutory amounts | Pay components, payroll revisions, payslips, accounting postings; payroll workflow tests | Payroll creation, separate approval and employee payslip verified in browser; agency payroll figures review remains |
| Automatic receivable email reminders | Schedule settings, holds, queue/worker, retry/idempotency; locally intercepted delivery tests | Configure a verified sender/provider and verify one explicitly addressed test delivery |
| Modern branded login and dashboard | Existing ship mark, freight imagery, responsive blue/white workspace, live metrics, search and sidebar; desktop/mobile browser screenshots | Production deployment |
| Namecheap VPS hosting | Compose, Caddy, persistent database/uploads, migrations, worker and deployment instructions | Server/domain/access details needed. Docker CLI exists locally but its Linux engine is not running |
| Backup and recovery | Snapshot-based database/files backup, checksums and isolated restoration checks | Rehearse on the actual VPS and configure protected off-server storage |

## Latest verification

- Full regression suite rerun on 26 November against the current implementation: 12/12 passed, covering goods import, job invoices, authentication, approval/settings, ledger, bank reconciliation, statements, cash counts, attachments and reminder behavior. Email delivery remains intercepted in these tests.

- All twelve database/authentication regression scripts passed after additional-cost support and migrations 015–016.
- A production webpack build and TypeScript checks passed for the redesigned dashboard and declaration form.
- Browser checks covered desktop/mobile dashboard rendering and saving/reloading an incomplete import draft with goods details.
- Production page checks passed 55 routes, including the new sidebar destinations, active-job filtering, search, invoices, bills, journals and employee self-service. Linked job settlement rendering, petty-cash redirect, protected-page redirect and administrator sign-in also passed.
- Backup/restore rehearsal on 25 November restored 25 tables and verified two current/historical attachment files plus balanced postings in a separate temporary database. Local PG_BIN now points to the installed PostgreSQL 17 tools.
- Local test-preview server was stopped and its temporary schema removed.

Do not infer full workflow acceptance from successful page rendering. Do not claim delivery of real emails, live ASYCUDA integration, or a VPS deployment from local tests.


### Additional acceptance evidence

- Corrected Petty Cash → Create Replenishment to preselect Petty Cash Replenishment instead of opening the default voucher type. Reviewed the top-up, field-advance and job-payment shortcuts; these already carry their intended subtype.

- Petty-cash browser acceptance on 26 November: a creator saved and submitted a 9,500 cash count against the posted 9,500 balance. A separate finance reviewer approved it; the count displayed Approved with zero difference and no review controls. Screenshot: `artifacts/petty-cash-approved-preview.jpg`. The disposable fixture was removed afterward.

- IOU browser acceptance on 26 November: recorded a job-linked settlement of 2,800 base plus 200 additional cost against the 3,000 remaining on a 5,000 staff advance. A separate reviewer approved it. Staff IOUs & Advances then showed Settled and LKR 0.00 outstanding. Screenshot: `artifacts/iou-settled-preview.jpg`. Disposable test data was removed afterward.

- Production checks rerun on 26 November after supplier payment-status display changes: all 55 module pages, authentication redirect/login, job settlement links, payment allocation overview/print and restricted invoice references for staff passed.

- Supplier bill registers now display payment status alongside approval status, using the same Pending / Due / Overdue / Paid rules as client invoices. Bill details also show the applied paid amount. TypeScript and the existing isolated invoice/payment-status checks passed on 26 November.

- Mobile navigation browser acceptance on 26 November at 390 × 844 verified the hamburger opens the sidebar, the close button hides it, and selecting Clearance Jobs reaches `/records/job` while collapsing the menu. Screenshot: `artifacts/mobile-jobs-navigation-preview.jpg`. The viewport was restored and disposable fixture removed afterward.

- Goods CSV browser acceptance on 26 November completed upload, preview, append and draft save, then opened the saved Import Declaration. Both items persisted with HS codes 52081100 / 62046200, quantities 100 / 50, FOB values 1,250 / 2,250 and declared USD 3,500. Screenshot: `artifacts/csv-import-saved-preview.jpg`. The isolated test fixture was removed afterward.

- Supplier settlement browser acceptance completed on 26 November: a 7,000 payment was submitted and separately approved against the 12,000 test bill with an existing 5,000 allocation. The bill displayed LKR 0.00 outstanding. Screenshot: `artifacts/supplier-bill-settled-preview.jpg`. This used a disposable fixture; no actual bank transfer was made.

- Leave browser acceptance on 25 November approved the seeded 1–2 December request as a separate HR reviewer. The employee's own profile then showed 12 remaining annual days from the 14-day allowance. The disposable test schema was removed afterward; no working employee records were changed. Screenshot: `artifacts/leave-balance-preview.jpg`.

- HR browser test created an employee with a linked login, saved 480 minutes of attendance and imported a second 420-minute row after preview. Payroll with 55,000 gross, 1,000 other deductions, 4,000 statutory deductions and 50,000 net was submitted, approved by another user, and shown on the employee's payslip.
- Finance browser test settled a 25,000 invoice with an existing 10,000 partial receipt and a new 15,000 receipt. Separate approval produced Paid status and zero outstanding.
- The finance test found missing allocation details on review screens. Overview and print now include invoice/bill references, descriptions, individual allocations and totals, with finance-access restrictions on target document details.
- Ten persistent local demo accounts cover all nine roles. The demo seed populates 23 application tables; all logins and permission combinations passed verification. Session/token rows are managed by authentication. The local demo data is separate from disposable browser fixtures.
