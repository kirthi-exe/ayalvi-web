import "server-only";
import { legalConfiguration } from "./configuration";

// Approval and the collection switch are independent. Rendering a notice alone
// must never silently turn collection on. Rights requests remain available.
export function waitlistCollectionEnabled() {
  return (
    process.env.WAITLIST_COLLECTION_ENABLED === "true" &&
    legalConfiguration().information !== null
  );
}
