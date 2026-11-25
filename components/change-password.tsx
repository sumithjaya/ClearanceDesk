"use client";

import { useState, type FormEvent } from "react";

export function ChangePassword() {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget;
    const data=new FormData(form);
    const currentPassword=String(data.get("currentPassword") || "");
    const newPassword=String(data.get("newPassword") || "");
    setError("");setSuccess("");
    if(newPassword !== data.get("confirmPassword")) {setError("The new passwords do not match.");return;}
    if(newPassword === currentPassword) {setError("Choose a password different from your current password.");return;}
    setBusy(true);
    try {
      const response=await fetch("/api/auth/change-password",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({currentPassword,newPassword,revokeOtherSessions:true}),
      });
      if(!response.ok) {
        if(response.status===401)throw new Error("Your session has expired. Sign in again before changing your password.");
        if(response.status===429)throw new Error("Too many attempts. Please wait before trying again.");
        throw new Error("Password could not be changed. Check your current password and try again.");
      }
      form.reset();setSuccess("Your password has been changed. Other sessions have been signed out.");
    } catch(problem) {setError(problem instanceof Error ? problem.message : "Password could not be changed.");}
    finally {setBusy(false);}
  }
  return <form className="stack" onSubmit={submit}>
    <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} /></label>
    <label>New password<input name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
    <label>Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} /></label>
    <p className="hint">Use 12–128 characters. Changing your password signs out your other sessions.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {success && <p role="status">{success}</p>}
    <div><button className="button primary" disabled={busy}>{busy ? "Changing password…" : "Change Password"}</button></div>
  </form>;
}
