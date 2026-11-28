import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { legalConfiguration } from "@/lib/legal/configuration";
export const metadata: Metadata = { title: "Contact" };
export const dynamic = "force-dynamic";
export default function Contact() {
  const { information } = legalConfiguration();
  if (!information) notFound();
  return (
    <main id="main" className="document wrap">
      <h1>Contact Ayalvi</h1>
      <p>
        <a href={`mailto:${information.contacts.support}`}>Support</a>
      </p>
      <p>
        <a href={`mailto:${information.contacts.privacy}`}>Privacy requests</a>
      </p>
      <p>
        <a href={`mailto:${information.contacts.safety}`}>Safety concerns</a>
      </p>
    </main>
  );
}
