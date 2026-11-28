import type { Metadata } from "next";
import { LegalDocument } from "@/components/layout/legal-document";
export const metadata: Metadata = {
  title: "Legal Notice",
  robots: { index: false },
};
export const dynamic = "force-dynamic";
export default function LegalNotice() {
  return <LegalDocument id="legalNotice" title="Legal Notice" />;
}
