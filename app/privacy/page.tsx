import type { Metadata } from "next";
import { LegalDocument } from "@/components/layout/legal-document";
export const metadata: Metadata = {
  title: "Privacy Policy",
  robots: { index: false },
};
export const dynamic = "force-dynamic";
export default function Privacy() {
  return <LegalDocument id="privacy" title="Privacy Policy" />;
}
