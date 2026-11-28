import type { Metadata } from "next";
export const metadata: Metadata = {
  title: "Waitlist privacy",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};
export default function PrivacyLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
