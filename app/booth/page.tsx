import type { Metadata } from "next";
import { BoothExperience } from "@/components/booth/booth-experience";
import { PageTransition } from "@/components/page-transition";

export const metadata: Metadata = {
  title: "The Booth",
  description: "Strike four poses together and print your photostrip.",
};

export default function BoothPage() {
  return (
    <PageTransition>
      <BoothExperience />
    </PageTransition>
  );
}
