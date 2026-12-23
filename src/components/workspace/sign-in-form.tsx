"use client";
import { useActionState } from "react";
import { signInAction } from "@/app/actions/workspace";
import { Button } from "../ui/button";
import { Field } from "../ui/field";

export function SignInForm() {
  const [state, action, pending] = useActionState(signInAction, null);
  return (
    <form action={action} className="mt-4 space-y-4">
      <Field label="Passphrase" error={state?.message}>
        {(p) => <input {...p} name="passphrase" type="password" className="field" autoComplete="current-password" required autoFocus />}
      </Field>
      <Button type="submit" variant="primary" pending={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
