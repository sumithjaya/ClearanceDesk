import { notFound } from "next/navigation";
import { z } from "zod";
import { EntryEditor } from "@/components/entry-editor";
import { PayrollEditor } from "@/components/payroll";
import { PageHeader } from "@/components/records";
import { requireMember } from "@/lib/auth";
import { businessToday, documentTypes, isKind, kinds, type Kind } from "@/lib/domain";
import { editorProps } from "@/lib/editor";
import { getEntry } from "@/lib/entries";
import { canCreate } from "@/lib/permissions";

export default async function NewRecord({ params, searchParams }: {
  params: Promise<{ kind: string }>; searchParams: Promise<{ job?: string; month?: string; subtype?:string }>;
}) {
  const [{ kind }, { job, month, subtype }, member] = await Promise.all([params, searchParams, requireMember()]);
  if (!isKind(kind) || !canCreate(member, kind)) notFound();
  if (kind === "payroll") {
    const requested = z.iso.date().safeParse(month + "-01");
    return <><PageHeader title="New Payroll Run" eyebrow="HR & Payroll" />
      <PayrollEditor month={requested.success ? requested.data : businessToday().slice(0,7) + "-01"} /></>;
  }
  const selectedJob = job ? await getEntry(job, member) : undefined;
  if (job && selectedJob?.kind !== "job") notFound();
  const props=await editorProps(kind, undefined, selectedJob);
  if(subtype && (documentTypes as Partial<Record<Kind,string[]>>)[kind]?.includes(subtype))props.initial.subtype=subtype;
  return <><PageHeader title={`New ${kinds[kind].label}`} eyebrow={kinds[kind].plural} />
    <EntryEditor {...props} /></>;
}
