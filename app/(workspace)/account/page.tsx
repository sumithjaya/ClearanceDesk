import { requireMember } from "@/lib/auth";
import { PageHeader } from "@/components/records";
import { ChangePassword } from "@/components/change-password";

export default async function AccountSecurity() {
  const member=await requireMember();
  return <><PageHeader title="Account Security" description={member.email} />
    <section className="panel"><h2>Change your password</h2><ChangePassword /></section>
  </>;
}
