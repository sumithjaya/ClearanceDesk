import { betterAuth } from "better-auth";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { pool } from "./db";

export const roles = [
  "staff", "approver", "finance", "finance_approver",
  "hr", "hr_approver", "payroll", "payroll_approver", "admin",
] as const;
export type Role = typeof roles[number];
export type Member = { email: string; name: string; roles: Role[] };

export function has(member: Member, ...wanted: Role[]) {
  return wanted.some(role => member.roles.includes(role));
}

async function activeMember(email: string): Promise<Member | undefined> {
  const result = await pool.query<Member>(
    "SELECT email, name, roles FROM members WHERE email = $1 AND active", [email.toLowerCase()],
  );
  return result.rows[0];
}

function createAuth() {
  return betterAuth({
    database: pool,
    baseURL: process.env.BETTER_AUTH_URL,
    secret: process.env.BETTER_AUTH_SECRET,
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: 12 },
    databaseHooks: {
      session: {
        create: {
          before: async session => {
            const result = await pool.query(
              'SELECT 1 FROM "user" u JOIN members m ON m.email=u.email WHERE u.id=$1 AND m.active',
              [session.userId],
            );
            return result.rowCount ? { data: session } : false;
          },
        },
      },
      user: {
        create: {
          before: async user => {
            const member = await activeMember(user.email);
            return member ? { data: { ...user, name: member.name } } : false;
          },
        },
      },
    },

  });
}

let auth: ReturnType<typeof createAuth> | undefined;
export function getAuth() {
  return auth ??= createAuth();
}

export async function currentMember() {
  const session = await getAuth().api.getSession({ headers: await headers() });
  return session ? activeMember(session.user.email) : undefined;
}

export async function requireMember(...wanted: Role[]) {
  const member = await currentMember();
  if (!member) redirect("/login");
  if (wanted.length && !has(member, ...wanted)) notFound();
  return member;
}
