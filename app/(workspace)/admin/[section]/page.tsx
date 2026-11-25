import Link from "next/link";
import { notFound } from "next/navigation";
import { saveUser } from "@/app/directory-actions";
import { ActionForm } from "@/components/action-form";
import { PageHeader } from "@/components/records";
import { requireMember, roles, type Member } from "@/lib/auth";
import { pool } from "@/lib/db";
import { DocumentSettings } from "@/components/document-settings";

export default async function Admin({ params, searchParams }: {
  params: Promise<{ section: string }>; searchParams: Promise<{ edit?: string }>;
}) {
  const [{ section }, { edit }] = await Promise.all([params, searchParams, requireMember("admin")]);
  if (section === "settings") return <><PageHeader title="Document & Approval Settings"/><DocumentSettings/></>;
  if (section === "audit") {
    const { rows } = await pool.query<{ id: string; actor: string; action: string; created_at: Date; revision: number }>(
      "SELECT id,actor,action,created_at,revision FROM audit_events ORDER BY id DESC LIMIT 200",
    );
    return <><PageHeader title="Audit Log" /><div className="table-wrap"><table>
      <thead><tr><th>Date (UTC)</th><th>Actor</th><th>Action</th><th>Revision</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><td>{row.created_at.toISOString()}</td><td>{row.actor}</td>
        <td>{row.action}</td><td>{row.revision ?? "—"}</td></tr>)}</tbody></table></div></>;
  }
  if (section !== "users") notFound();
  const { rows } = await pool.query<Member & { active: boolean }>("SELECT email,name,roles,active FROM members ORDER BY name,email");
  const selected = rows.find(row => row.email === edit);
  const editing = selected || edit === "new";
  return <><PageHeader title="Users & Roles" action={<Link href="/admin/users?edit=new" className="button primary">New User</Link>} />
    {editing && <section className="panel"><h2>{selected ? "Edit user" : "Provision user"}</h2>
      <ActionForm action={saveUser.bind(null, selected?.email)}>
        <div className="grid-two">
          <label>Name<input name="name" defaultValue={selected?.name} required /></label>
          <label>Agency email<input name="email" type="email" defaultValue={selected?.email} readOnly={!!selected} required /></label>
          <label>{selected ? "New password (leave blank to keep current)" : "Initial password"}
            <input name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} required={!selected} />
          </label>
        </div>
        <div className="grid-three">{roles.map(role => <label className="inline" key={role}>
          <input name="roles" value={role} type="checkbox" defaultChecked={selected?.roles.includes(role) ?? role === "staff"} />
          {role.replaceAll("_", " ")}
        </label>)}</div>
        <label className="inline"><input name="active" type="checkbox" defaultChecked={selected?.active ?? true} /> Active</label>
        <div className="actions"><button className="button primary">Save User</button><Link href="/admin/users" className="button">Close</Link></div>
      </ActionForm>
    </section>}
    <div className="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Roles</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.email}><td>{row.name}</td><td>{row.email}</td><td>{row.roles.join(", ")}</td>
        <td>{row.active ? "Active" : "Disabled"}</td><td><Link href={`/admin/users?edit=${encodeURIComponent(row.email)}`}>Edit</Link></td>
      </tr>)}</tbody></table></div>
  </>;
}
