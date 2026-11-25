
"use client";

import { useEffect, useState, type FormEvent } from "react";
import { LoginIcon } from "./login-icon";

const REMEMBER_EMAIL_KEY = "clearancedesk_remember_email";

export function LoginForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [visible, setVisible] = useState(false);

  const [email, setEmail] = useState("");
  const [remember, setRemember] = useState(true);

  // Restore saved email when the login page loads
  useEffect(() => {
    try {
      const savedEmail = localStorage.getItem(
        REMEMBER_EMAIL_KEY
      );

      if (savedEmail) {
        setEmail(savedEmail);
        setRemember(true);
      }
    } catch {
      // Storage may be unavailable in restricted browsers
    }
  }, []);

  function handleRememberChange(checked: boolean) {
    setRemember(checked);

    if (!checked) {
      try {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      } catch {
        // Ignore unavailable storage
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (busy) return;

    const values = new FormData(event.currentTarget);
    const normalizedEmail = email.trim().toLowerCase();

    setBusy(true);
    setError("");

    try {
      const response = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        body: JSON.stringify({
          email: normalizedEmail,
          password: String(values.get("password") ?? ""),
          rememberMe: remember,
        }),
      });

      if (!response.ok) {
        throw new Error(
          "Unable to sign in. Check your email and password."
        );
      }

      // Save only the email, never the password or token
      try {
        if (remember) {
          localStorage.setItem(
            REMEMBER_EMAIL_KEY,
            normalizedEmail
          );
        } else {
          localStorage.removeItem(REMEMBER_EMAIL_KEY);
        }
      } catch {
        // Authentication still works without email storage
      }

      window.location.assign("/");
    } catch (problem) {
      setError(
        problem instanceof Error
          ? problem.message
          : "Sign-in failed."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="freight-form" onSubmit={submit}>
      <label className="freight-input">
        <span className="login-sr-only">Agency email</span>
        <LoginIcon name="mail" />
        <input
          name="email"
          type="email"
          placeholder="Agency email"
          required
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>

      <label className="freight-input">
        <span className="login-sr-only">Password</span>
        <LoginIcon name="lock" />
        <input
          name="password"
          type={visible ? "text" : "password"}
          placeholder="Password"
          required
          autoComplete="current-password"
        />
      </label>

      <div className="freight-options">
        <label className="inline">
          <input
            name="remember"
            type="checkbox"
            checked={remember}
            onChange={(e) =>
              handleRememberChange(e.target.checked)
            }
          />
          Remember me
        </label>

        <button
          type="button"
          aria-pressed={visible}
          onClick={() => setVisible((prev) => !prev)}
        >
          {visible ? "Hide password" : "Show password"}
        </button>
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <button
        type="submit"
        className="freight-submit"
        disabled={busy}
      >
        <LoginIcon name="enter" />
        {busy ? "Signing in…" : "Sign In"}
      </button>
    </form>
  );
}

export function SignOut() {
  const [busy, setBusy] = useState(false);

  async function signOut() {
    if (busy) return;

    setBusy(true);

    try {
      const response = await fetch("/api/auth/sign-out", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        credentials: "same-origin",
        body: "{}",
      });

      if (!response.ok) {
        throw new Error("Sign-out failed");
      }

      // Keep remembered email for the next login
      window.location.assign("/login");
    } catch {
      setBusy(false);
      alert("Unable to sign out. Please try again.");
    }
  }

  return (
    <button
      type="button"
      className="sidetext"
      disabled={busy}
      onClick={signOut}
    >
      {busy ? "Signing out…" : "Sign out"}
    </button>
  );
}
