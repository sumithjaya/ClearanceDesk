import Link from "next/link";
import "../workspace.css";
import { WorkspaceIcon } from "@/components/workspace-icon";
import { Sidebar, type NavigationGroup } from "@/components/sidebar";
import { has, requireMember } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const member = await requireMember();
  const groups: NavigationGroup[] = [
    {
      title: "Workspace",
      items: [
        { title: "Dashboard", href: "/" },
        { title: "My Work", href: "/work" },
        { title: "Approvals", href: "/approvals" },
        { title: "Account Security", href: "/account" },
      ],
    },

    {
      title: "Customs & Freight Clearance",
      items: [
        { title: "Clearance Jobs", href: "/records/job" },
        { title: "CusDec Declarations", href: "/customs/cusdec" },
        { title: "ASYCUDA & ASYHUB", href: "/customs/integrations" },
        { title: "Transport Expenses", href: "/records/transport" },
        { title: "Job Payment Requests", href: "/records/payment-requests" },
        { title: "Job Expenses & Payments", href: "/records/job-expenses" },
        { title: "Field Cash Advances", href: "/records/cash-advances" },
        ...(has(member,"finance","finance_approver") ? [{ title: "Job Settlements", href: "/records/job-settlements" }] : []),
      ],
    },
    {
      title: "Cash & Payment Management",
      items: [
        { title: "Payment Vouchers", href: "/records/voucher" },
        { title: "Customer Receipts", href: "/records/receipt" },
        ...(has(member,"finance","finance_approver") ? [{ title: "Petty Cash", href: "/finance/petty-cash" }] : []),
        { title: "Petty Cash Top-ups", href: "/finance/petty-cash/top-ups" },
      ],
    },

    {
      title: "Clients & Suppliers",
      items: [
        { title: "Client Register", href: "/parties/client" },
        { title: "Supplier Register", href: "/parties/supplier" },
      ],
    },
  ];
  if (has(member, "finance", "finance_approver"))
    groups.push({
      title: "Accounts",
      items: [
        { title: "Client Invoices", href: "/records/invoice" },
        { title: "Supplier Bills", href: "/records/bill" },
        { title: "Chart of Accounts", href: "/accounts/chart" },
        { title: "Journal Entries", href: "/records/journal" },
        { title: "General Ledger", href: "/accounts/ledger" },
        { title: "Receivables", href: "/accounts/receivables" },
        { title: "Payables", href: "/accounts/payables" },
        { title: "Staff IOUs & Advances", href: "/accounts/advances" },
        { title: "Bank Reconciliation", href: "/accounts/bank" },
        { title: "Financial Reports", href: "/accounts/reports" },
        { title: "Email Reminders", href: "/accounts/reminders" },
      ],
    });
  groups.push({
    title: "My HR",
    items: [
      { title: "My Profile", href: "/hr/profile" },
      { title: "My Leave", href: "/records/leave" },
      { title: "My Attendance", href: "/hr/my-attendance" },
      { title: "My Payslips", href: "/hr/payslips" },
    ],
  });
  if (has(member, "hr", "hr_approver", "payroll", "payroll_approver")) {
    const items: NavigationGroup["items"] = [];
    if (has(member, "hr", "hr_approver"))
      items.push(
        { title: "Employees", href: "/hr/employees" },
        { title: "Leave Register", href: "/hr/leave" },
        { title: "Attendance & CSV Import", href: "/hr/attendance" },
      );
    if (has(member, "payroll", "payroll_approver"))
      items.push(
        { title: "Payroll Runs", href: "/records/payroll" },
        { title: "Leave & Pay Settings", href: "/hr/pay-settings" },
      );
    groups.push({ title: "HR & Payroll", items });
  }
  if (has(member, "admin"))
    groups.push({
      title: "Administration",
      items: [
        { title: "Document & Approval Settings", href: "/admin/settings" },
        { title: "Users & Roles", href: "/admin/users" },
        { title: "Audit Log", href: "/admin/audit" },
      ],
    });
  return (
    <div className="workspace">
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Sidebar groups={groups} user={member.name} />
      <div className="workspace-body">
        <header className="workspace-topbar">
          <form action="/records/job" className="workspace-search">
            <WorkspaceIcon name="search" />
            <input
              name="q"
              aria-label="Search jobs"
              placeholder="Search jobs, shipment or customs reference…"
            />
            <button type="submit">Search</button>
          </form>
          <div className="workspace-identity">
            <span className="workspace-avatar">
              {member.name
                .split(" ")
                .map((part) => part[0])
                .slice(0, 2)
                .join("")}
            </span>
            <div>
              <strong>{member.name}</strong>
              <small>Clearance Desk workspace</small>
            </div>
            <Link href="/account" aria-label="Account security">
              <WorkspaceIcon name="shield" />
            </Link>
          </div>
        </header>
        <main className="main" id="main">
          {children}
        </main>
      </div>
    </div>
  );
}
