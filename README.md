# ClearanceDesk

Customs clearance ERP built with Next.js, PostgreSQL and Better Auth. The application includes job records, approvals, receipts and vouchers, accounting registers, bank statement matching, employee records, attendance, leave, payroll and receivables reminders.

## Local setup

1. Install Node.js 22 and PostgreSQL 17.
2. Run `npm ci`.
3. Copy `.env.example` to `.env` and set the database connection, agency currency, time zone, authentication URL and a randomly generated authentication secret.
4. Run `npm run migrate`.
5. Set `BOOTSTRAP_ADMIN_EMAIL` and `ADMIN_CREDENTIAL_FILE` in your environment, then run `node --env-file=.env scripts/provision-admin.mjs`. This creates an administrator with module permissions and writes a generated password to the chosen local file. Use a filename ending in `.credentials.txt` to keep it excluded from source and Docker builds.
6. Run `npm run dev` and sign in. Administrators create staff accounts and initial passwords through Users & Roles.

Staff can replace their initial password in Workspace → Account Security. The current password is required, new passwords must contain 12–128 characters, and a successful change signs out other sessions.

For the current Windows workspace, local preview configuration is in the ignored `.env.local` file. Commands that need that configuration can use `node --env-file=.env.local scripts/migrate.mjs`.

## Namecheap VPS

Configure Docker Compose on the VPS and point the ERP domain to its address. Copy the application source and configure `.env` from the example. Set `VPS_DATABASE_URL` to connect to the Compose service named `postgres`, using the same password as `POSTGRES_PASSWORD`. Set `BETTER_AUTH_URL` to the HTTPS URL and `ERP_DOMAIN` to its hostname.

Run `docker compose up -d --build`. The migration service applies schema changes before the web and reminder services start. Caddy serves HTTPS. PostgreSQL and uploaded files use persistent volumes.

Provision the first administrator with `scripts/provision-admin.mjs` inside the application container, using a writable mounted directory for its credential file. Admin provisioning preserves an existing password and reports an error if credentials already exist.

For application updates, run `docker compose build`, `docker compose run --rm migrate`, then `docker compose up -d`.

## Email reminders

Set `RESEND_API_KEY`, `EMAIL_FROM` and `PAYMENT_INSTRUCTIONS`. Configure and enable automatic client emails in Accounts → Email Reminders → Reminder Settings. Compose starts the reminder worker. For local operation, run `npm run worker` with the appropriate environment.

## Backup and restoration

The backup commands require Node.js 22, PostgreSQL 17 client tools, database connectivity and read access to the upload directory. Set `PG_BIN` if `pg_dump` and `pg_restore` are not on PATH. On this Windows workspace it is `C:\Program Files\PostgreSQL\17\bin`. The current web container does not include PostgreSQL client tools; run these commands from a maintenance environment with the prerequisites and access to the database and uploads.

Run `node --env-file=.env.local scripts/backup.mjs`. It creates a unique directory under `.backups` (or `BACKUP_DIR`) containing `database.dump`, uploaded files and `manifest.json`. Database records, table counts and attachment metadata use one exported PostgreSQL snapshot. Current and removed-history attachments are included. A directory without a manifest is incomplete and must not be restored. Backups contain confidential business data and login hashes; keep them private and copy completed backups to separate protected storage.

Run `node --env-file=.env.local scripts/verify-backup.mjs <backup-directory>` to validate checksums and restore into a new, uniquely named temporary database. The database user must be allowed to create databases. It verifies restored table counts, attachment references and balanced postings, then drops only the temporary database it created. It never restores over the working ERP database. `scripts/verify-backup-workflow.mjs` additionally exercises backup and restoration with current and removed-history attachment fixtures.

For disaster recovery, first verify the backup. Stop application and reminder writes, restore `database.dump` into a new empty database with PostgreSQL 17 `pg_restore --no-owner --no-acl --exit-on-error`, and restore the backup's `uploads` directory to the configured upload volume. An empty target must not already contain the public schema created by the dump. Reconfigure `DATABASE_URL`/`VPS_DATABASE_URL` to that restored database, preserve the agency settings and authentication secret, and verify login, documents and ledger totals before resuming service. Live VPS recovery remains to be rehearsed in its hosting environment.

## Verification status

Run all twelve database and authentication regression checks with `npm run verify` (using `.env`) or `node --env-file=.env.local scripts/verify.mjs` in this Windows workspace. The runner reports each failure and exits unsuccessfully if any check fails. These tests use isolated schemas or rollback transactions; reminder email requests are intercepted locally.

After `node node_modules/next/dist/bin/next build --webpack`, run `node --env-file=.env.local scripts/verify-production.mjs` for a local production check. It uses `admin.credentials.txt`, starts its own server on an available loopback port, verifies sign-in and 55 module pages, signs out its test session and stops that server. Existing preview processes remain untouched. Update the local credential file if the administrator has changed its password.

TypeScript checks pass. Administrator password login, incorrect-password rejection and access to user administration have been tested against local PostgreSQL. The login layout has been checked at desktop and mobile widths.

Run `node --env-file=.env.local scripts/verify-auth.mjs` to exercise the application's actual authentication handler in an isolated database schema. Checks cover password changes, required current passwords, session rotation and revocation, old-password rejection, disabled staff and disabled public signup. The existing administrator account is not modified.

Run `node --env-file=.env.local scripts/verify-ledger.mjs` for rollback-only PostgreSQL regression checks of partial receipt allocation, reopening, corrected reapproval, credit limits, and balanced journal postings. The test loads the application ledger implementation and rolls back its test records.

Run `node --env-file=.env.local scripts/verify-reminders.mjs` to check reminder retries, duplicate prevention, disabling automatic delivery, manual requests and invoice holds. This test creates and removes its own database schema and intercepts every email request locally. Retry payloads are saved before delivery and reused with the same provider idempotency key.

Run `node --env-file=.env.local scripts/verify-bank.mjs` for isolated database checks of statement imports, duplicate references and matches, account and amount validation, ending dates, outstanding cheques, closing-balance validation, and finalized statement protection. Bank reconciliation shows the ledger balance through the ending date and subtracts outstanding transactions before comparing it with the bank closing balance. Earlier reconciliations must be finalized first; initialize existing cleared balances with an opening statement matched to the opening journal.

The full ERP acceptance audit is still in progress. The remaining browser workflows require further end-to-end verification before production use.

Customer and supplier Statements show ledger movements with date filters, opening balances, running balances and closing balances. Advances and reversal postings are included. Run `node --env-file=.env.local scripts/verify-statements.mjs` to verify both statement types against PostgreSQL using test records that are rolled back afterward.

Use receipt type **Client Advance Allocation** or voucher type **Supplier Advance Allocation** to apply an approved advance to open invoices or bills. Select the original advance and allocate the full amount; this creates no new cash or bank movement. Client and supplier refunds must also reference the original advance. Approval checks the remaining balance, including prior allocations and refunds. Reopen linked allocations/refunds before correcting the original advance. These paths are covered by `scripts/verify-workflow.mjs`.

The general ledger provides 100-line pages, running balances by account, and full-period debit and credit totals. Selecting an account also shows its opening and closing balance. Run `node --env-file=.env.local scripts/verify-general-ledger.mjs` to check more than 300 transactions across pages, date boundaries, credit balances, empty periods and page bounds. Test records are rolled back afterward.

Attachments accept PDF, PNG and JPEG files up to 4 MiB. Limits are enforced while reading the actual request body, including streamed uploads. Approved records cannot be changed; files removed from a later draft remain available to authorized users in revision history. Run `node --env-file=.env.local scripts/verify-attachments.mjs` for isolated checks of uploads and downloads, malformed and oversized requests, access restrictions, approval locks and attachment audit history. This creates and removes its own database schema and temporary upload directory.

Submitted petty-cash counts appear in Approvals for a separate finance approver and contribute to the dashboard's pending-review count. Returned counts show the last return reason in Petty Cash. Cash-count audit events are linked to the count. Run `node --env-file=.env.local scripts/verify-cash-counts.mjs` to verify ownership, submission, returns, corrections, separate approval, concurrent approval attempts and approved-record locks in an isolated database schema.

Run `node --env-file=.env.local scripts/verify-workflow.mjs` to exercise the actual save and transition functions in an isolated database schema. Coverage includes parent job approval, self-approval rejection, concurrent approval attempts, locked approved records, corrected receipt postings, payroll correction history, overlapping leave and leave allowance checks. These checks pass locally. Local backup restoration is also verified. Browser acceptance of those workflows, live email delivery and VPS deployment remain pending.


### Dashboard and Sri Lanka import job entry

The workspace uses the existing Clearance Desk ship mark, a light icon sidebar, job-reference search, live operational cards and a responsive freight banner. A browser preview is saved in `artifacts/dashboard-preview.jpg` (isolated test account and empty test database).

Import Job Entry has Job Information, Cargo & Invoice, Documents, Charges & Costing, and Approvals & Notes tabs. It stores declaration details, item descriptions and HS codes, origin/procedure, packages, weights, values, supplementary units, assessed taxes, supporting references, containers and vehicles. Drafts may be incomplete; completion/submission checks required fields, numeric formats, weight relationships and declaration/item totals. Saved declarations are available to reviewers in the Import Declaration tab and retained in entry revisions.

Customs codes and rates are manually entered. This is data capture, not a certified ASYCUDA integration: live tariff checks, direct ASYCUDA submission, and PDF/Excel invoice extraction are not implemented. Attachments and linked expense/receipt records are managed after saving the job.

Validation: production webpack build, TypeScript, all 11 regression scripts (three accounting checks rerun after migration 014), desktop/mobile dashboard visual review, and browser save/reload of an incomplete import draft with item details.


## Local test accounts and sample data

Run `node --env-file=.env.local scripts/seed-demo.mjs --apply` to populate the configured working database with fictional TEST records. This is explicit opt-in, not part of startup or VPS deployment. The setup runs in one database transaction through the application's save/approval functions, preserves existing passwords and records, and skips already-seeded data. Do not use a live business database for demonstrations.

Ten logins cover staff, approver, finance, finance approver, HR, HR approver, payroll, payroll approver, administrator, and a full-access test manager. Their generated passwords are stored in ignored `test-accounts.credentials.txt`. Each role account is named `test.<role>@example.test`; the full-access account is `test.manager@example.test`. The agency administrator is unchanged.

Sample data includes three clients/suppliers, three employees, fifteen attendance rows, three jobs with draft/submitted/approved examples and customs items, invoices and bills, allocations and partial payments, transport costs, petty cash, IOUs and settlements, leave, payroll, balanced opening funds, a draft bank statement, cash count, an attachment and reminder examples. All 23 application tables contain data. Authentication session and verification-token tables are intentionally managed by the authentication system; migration metadata is managed by migrations. Test parties have reminders paused and the sample delivery is skipped.

Run `node --env-file=.env.local scripts/verify-demo.mjs` to verify all ten logins, role permissions, table coverage and balanced postings. This checker signs out its temporary login sessions. Setup has also been rerun to confirm it creates no duplicate sample records.


### Client/supplier creation and expense breakdowns

Authorized finance users and administrators can create clients and suppliers from their registers and relevant entry forms. The sidebar links to both registers. Entry-form shortcuts open a new tab; after saving, use Refresh list to select the new party without clearing the entry.

Transport, supplier bills, petty cash, IOU settlements, and expense/reimbursement vouchers support base amount plus additional cost. The sum is the saved expense amount used by postings, advance limits and job invoice charges. Detail/print views retain the breakdown. Payment allocations and advances do not add extra expense amounts. Existing expenses use their previous amount as base with zero additional cost.

### Goods-item CSV import

In New Job → Cargo & Invoice → Import goods from CSV, download the template or export matching columns from Excel as CSV UTF-8. Select the file, preview validated rows, then add them to the job and save. Existing items are preserved. The import requires description, hsCode, quantity, unit and invoiceFob; any other named customs item field may be included. Dot-formatted HS codes are converted to digits and origin codes to uppercase. Unknown or duplicate headers, invalid numbers/weights and excess rows are rejected. Limit: 512 KiB per file and 500 total items per job. Supporting documents, taxes and containers remain editable in the item form. PDF and native XLSX extraction are not implemented.

`node scripts/verify-customs-csv.mjs` checks quoted descriptions, multiline text, HS leading zeroes, decimal precision, malformed/invalid data and item limits. Server-side declaration validation still applies when saving or submitting the job.
