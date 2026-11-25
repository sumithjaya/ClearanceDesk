"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";

export function PartyCreateLinks({client = true, supplier = true}:{client?:boolean;supplier?:boolean}) {
  const router = useRouter();
  return <div><div className="actions">
    {client && <Link className="button" href="/parties/client?edit=new" target="_blank" rel="noopener noreferrer">+ New Client ↗</Link>}
    {supplier && <Link className="button" href="/parties/supplier?edit=new" target="_blank" rel="noopener noreferrer">+ New Supplier ↗</Link>}
    <button type="button" className="button" onClick={()=>router.refresh()}>Refresh list</button>
  </div><small>Create in the new tab, then refresh this list to select the saved record.</small></div>;
}
