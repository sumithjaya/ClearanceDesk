"use client";

import { startTransition, useActionState, type ReactNode } from "react";
import type { FormState } from "@/app/actions";

export function ActionForm({ action, children, className = "stack", onReset, onInvalid }: {
  action: (state: FormState, data: FormData) => Promise<FormState>;
  children: ReactNode;
  className?: string;
  onReset?: () => void;
  onInvalid?: () => void;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  return <form action={formAction} className={className} onReset={onReset} onInvalid={onInvalid} onSubmit={event => {
    event.preventDefault();
    const { submitter } = event.nativeEvent as SubmitEvent;
    const form = new FormData(event.currentTarget, submitter);
    startTransition(() => formAction(form));
  }}>
    {state.error && <p role="alert" className="form-error">{state.error}</p>}
    {state.success && <p role="status" className="notice">{state.success}</p>}
    <fieldset disabled={pending} className="form-fields">{children}</fieldset>
  </form>;
}
