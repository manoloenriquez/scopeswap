import { MessagePage } from "@/components/ui/message-page";

export default function LinkNotFound() {
  return (
    <MessagePage title="This link isn't active">
      The proposal may have been withdrawn, or the studio may have replaced its link. Ask whoever sent it to you for the current one.
    </MessagePage>
  );
}
