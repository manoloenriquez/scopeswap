"use client";
import { useActionState } from "react";
import { signInAction } from "@/app/actions/workspace";
import { Button } from "../ui/button";
import { Field } from "../ui/field";

/** An account signs in with an email and password. A local workspace has one passphrase and no users. */
export function SignInForm({ account }: { account: boolean }) {
  const [state, action, pending] = useActionState(signInAction, null);
  return (
    <form action={action} className="mt-4 space-y-4">
      {account && (
        <Field label="Email">
          {(p) => <input {...p} name="email" type="email" className="field" autoComplete="username" required autoFocus />}
        </Field>
      )}
      <Field label={account ? "Password" : "Passphrase"} error={state?.message}>
        {(p) => <input {...p} name={account ? "password" : "passphrase"} type="password" className="field" autoComplete="current-password" required autoFocus={!account} />}
      </Field>
      <Button type="submit" variant="primary" pending={pending}>{pending ? "Signing in…" : "Sign in"}</Button>
    </form>
  );
}
