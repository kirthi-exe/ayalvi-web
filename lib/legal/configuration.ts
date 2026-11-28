import "server-only";
import { parseLegalInformation } from "./information";

export function legalConfiguration() {
  return parseLegalInformation(process.env.AYALVI_LEGAL_INFORMATION_JSON);
}
