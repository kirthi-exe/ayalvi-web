import { notFound } from "next/navigation";
import { legalConfiguration } from "@/lib/legal/configuration";
import type { LegalDocumentId } from "@/lib/legal/information";

export function LegalDocument({
  id,
  title,
}: {
  id: LegalDocumentId;
  title: string;
}) {
  const { information } = legalConfiguration();
  // Never serve drafts or unresolved operator information as a legal notice.
  if (!information) notFound();
  return (
    <main id="main" className="document wrap">
      <h1>{title}</h1>
      <p>
        Version {information.version} · Effective {information.effectiveDate}
      </p>
      <h2>Responsible operator</h2>
      <p>{information.operator.name}</p>
      <p>{information.operator.address}</p>
      <p>
        <a href={`mailto:${information.contacts.privacy}`}>Privacy contact</a>
      </p>
      {information.documents[id].sections.map((section) => (
        <section key={section.id} aria-labelledby={`legal-${section.id}`}>
          <h2 id={`legal-${section.id}`}>{section.title}</h2>
          <p style={{ whiteSpace: "pre-line" }}>{section.body}</p>
        </section>
      ))}
    </main>
  );
}
