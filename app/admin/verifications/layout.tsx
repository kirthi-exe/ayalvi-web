import { ReviewerSessionBoundary } from "@/components/reviewer/session-boundary";
export default function ReviewerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <ReviewerSessionBoundary />
      {children}
    </>
  );
}
