import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { MessagePage } from "@/components/ui/message-page";

export default function NotFound() {
  return (
    <MessagePage title="Page not found" action={<Link href="/dashboard" className={buttonClass("primary")}>Go to proposals</Link>}>
      The page may have moved, or the proposal was deleted.
    </MessagePage>
  );
}
