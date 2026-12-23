"use client";
import { Button } from "@/components/ui/button";
import { MessagePage } from "@/components/ui/message-page";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <MessagePage title="Something went wrong" action={<Button variant="primary" onClick={reset}>Try again</Button>}>
      <p>Your saved work is safe. Try again, and if it keeps happening, check the terminal where ScopeSwap is running.</p>
      {error.digest && <p className="mt-2 text-sm text-ink-3">Error {error.digest}</p>}
    </MessagePage>
  );
}
