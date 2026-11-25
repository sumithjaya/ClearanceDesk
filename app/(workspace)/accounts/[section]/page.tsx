import { notFound } from "next/navigation";
import { Advances, Chart, FinancialReports, Ledger, OpenItems } from "@/components/finance";
import { Reminders } from "@/components/reminders";
import { Bank } from "@/components/bank";
import { PettyCash } from "@/components/petty-cash";
import { requireMember } from "@/lib/auth";

export default async function Accounts({ params, searchParams }: {
  params: Promise<{ section: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [{ section }, filters, member] = await Promise.all([params, searchParams, requireMember("finance", "finance_approver")]);
  switch (section) {
    case "chart": return <Chart filters={filters} />;
    case "ledger": return <Ledger filters={filters} />;
    case "reports": return <FinancialReports filters={filters} />;
    case "receivables": return <OpenItems filters={filters} payable={false} />;
    case "payables": return <OpenItems filters={filters} payable />;
    case "advances": return <Advances />;
    case "reminders": return <Reminders filters={filters} />;
    case "bank": return <Bank selected={filters.statement} />;
    case "petty-cash": return <PettyCash member={member} />;
    default: notFound();
  }
}
