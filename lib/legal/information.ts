// Contract v1 matches the mobile LegalInformation adapter. Public business
// details only; no credentials, private founder details or invented defaults.
export const documentIds = ["privacy", "terms", "legalNotice"] as const;
export const privacySections = [
  "purposes",
  "categories",
  "legalGrounds",
  "recipients",
  "transfers",
  "retention",
  "rights",
  "complaints",
] as const;
export type LegalDocumentId = (typeof documentIds)[number];
export type LegalSection = { id: string; title: string; body: string };
export type LegalInformation = {
  schemaVersion: 1;
  publicationApproved: true;
  operationalReviewApproved: true;
  version: string;
  effectiveDate: string;
  operator: {
    name: string;
    address: string;
    legalForm: "individual" | "soleProprietor" | "legalEntity";
  };
  contacts: { support: string; privacy: string; safety: string };
  documents: Record<LegalDocumentId, { url: string; sections: LegalSection[] }>;
};
const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
const text = (v: unknown): v is string =>
  typeof v === "string" && v.trim().length > 0 && v.length <= 20000;
export function safeLegalUrl(value: unknown): boolean {
  if (typeof value !== "string" || value.length > 2048 || /[\s\\]/.test(value))
    return false;
  try {
    const u = new URL(value);
    return (
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      !value.includes("?") &&
      !value.includes("#") &&
      /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(u.hostname) &&
      !/^\d+(?:\.\d+){3}$/.test(u.hostname) &&
      !u.hostname.endsWith(".localhost") &&
      !u.hostname.endsWith(".local")
    );
  } catch {
    return false;
  }
}
export function parseLegalInformation(source: string | undefined): {
  information: LegalInformation | null;
  issues: string[];
} {
  let d: Record<string, unknown>;
  try {
    d = object(JSON.parse(source ?? ""));
  } catch {
    return { information: null, issues: ["configuration"] };
  }
  const issues: string[] = [];
  const require = (ok: boolean, key: string) => {
    if (!ok) issues.push(key);
  };
  require(d.schemaVersion === 1, "schemaVersion");
  require(d.publicationApproved === true, "publicationApproved");
  require(d.operationalReviewApproved === true, "operationalReviewApproved");
  require(text(d.version), "version");
  require(typeof d.effectiveDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(d.effectiveDate) &&
    !Number.isNaN(Date.parse(d.effectiveDate)) &&
    new Date(d.effectiveDate).toISOString().slice(0, 10) ===
      d.effectiveDate, "effectiveDate");
  const operator = object(d.operator);
  for (const key of ["name", "address"])
    require(text(operator[key]), `operator.${key}`);
  require(["individual", "soleProprietor", "legalEntity"].includes(
    String(operator.legalForm),
  ), "operator.legalForm");
  const contacts = object(d.contacts);
  for (const role of ["support", "privacy", "safety"]) {
    require(typeof contacts[role] === "string" &&
      /^[A-Za-z0-9._+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(
        contacts[role] as string,
      ), `contacts.${role}`);
  }
  const documents = object(d.documents);
  let documentHost: string | undefined;
  for (const id of documentIds) {
    const doc = object(documents[id]);
    require(safeLegalUrl(doc.url), `documents.${id}.url`);
    if (safeLegalUrl(doc.url)) {
      const u = new URL(doc.url as string);
      documentHost ??= u.hostname;
      require(u.hostname === documentHost &&
        u.pathname ===
          `/${id === "legalNotice" ? "legal" : id}`, `documents.${id}.location`);
    }
    require(Array.isArray(doc.sections) &&
      doc.sections.length > 0, `documents.${id}.sections`);
    const ids = new Set<string>();
    if (Array.isArray(doc.sections))
      for (const value of doc.sections) {
        const s = object(value);
        const valid =
          text(s.id) && text(s.title) && text(s.body) && !ids.has(s.id);
        require(valid, `documents.${id}.section`);
        if (valid) ids.add(s.id as string);
      }
    if (id === "privacy")
      for (const key of privacySections)
        require(ids.has(key), `documents.privacy.${key}`);
  }
  return {
    information: issues.length ? null : (d as LegalInformation),
    issues,
  };
}
