import type { Metadata } from "next";
import { LegalDocument } from "@/components/layout/legal-document";
export const metadata: Metadata = { title: "Terms", robots: { index: false } };
export const dynamic = "force-dynamic";
export default function Terms() {
  return <LegalDocument id="terms" title="Terms" />;
}
