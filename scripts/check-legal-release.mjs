// The validated local toolchain is Node 26 with native type stripping.
import { parseLegalInformation } from "../lib/legal/information.ts";
const result = parseLegalInformation(process.env.AYALVI_LEGAL_INFORMATION_JSON);
if (!result.information) {
  // Only field identifiers, never operator details or configuration contents.
  console.error(`Legal release blocked: ${result.issues.join(", ")}`);
  process.exitCode = 1;
} else {
  console.log(
    "Legal configuration structure approved; legal and deployment review still required.",
  );
}
