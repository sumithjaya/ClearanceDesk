import Image from "next/image";
import { LoginForm } from "@/components/login-form";
import { LoginIcon } from "@/components/login-icon";
import "./login.css";

export default function LoginPage() {
  return <main className="freight-login">
    <section className="freight-card" aria-labelledby="sign-in-title">
      <div className="freight-brand">
        <Image src="/login/clearance-mark.webp" width={384} height={226} alt="" unoptimized priority />
        <div className="freight-wordmark">
          <div>Clearance <span>Desk</span></div>
          <p>Customs &amp; Freight ERP</p>
        </div>
      </div>
      <header className="freight-heading">
        <h1 id="sign-in-title">Sign In to Your Account</h1>
        <p>Access your Clearance Desk workspace</p>
      </header>
      <LoginForm />
      <p className="freight-help">Need access? Contact your agency administrator.</p>
      <ul className="freight-features" aria-label="Workspace features">
        <li><LoginIcon name="shield" />Secure sign-in</li>
        <li><LoginIcon name="users" />Role-based access</li>
        <li><LoginIcon name="layers" />Audit history</li>
      </ul>
    </section>
  </main>;
}

