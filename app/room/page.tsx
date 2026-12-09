import type { Metadata } from "next";
import { PageTransition } from "@/components/page-transition";
import { RoomGate } from "@/components/room/room-gate";

export const metadata: Metadata = {
  title: "Private booth",
  description: "A private photobooth for two, wherever you both are.",
  // Invitation pages should never be indexed.
  robots: { index: false, follow: false },
};

/**
 * Static shell: the room id and invite token live in the URL fragment and are
 * read on the client, so they never reach the server or its logs.
 */
export default function RoomPage() {
  return (
    <PageTransition>
      <RoomGate />
    </PageTransition>
  );
}
