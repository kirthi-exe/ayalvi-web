export function safeSiteOrigin(value: string) {
  const url = new URL(value);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/" ||
    (url.protocol !== "https:" &&
      !(
        url.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(url.hostname)
      ))
  )
    throw new Error("Invalid public site configuration");
  return url.origin;
}
export const siteUrl = safeSiteOrigin(
  process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
);
export const genderOptions = [
  "Woman",
  "Man",
  "Non-binary",
  "Prefer not to say",
] as const;
export const interestOptions = [
  "Women",
  "Men",
  "Everyone",
  "Prefer not to say",
] as const;
export const description =
  "Modern Tamil dating and genuine friendship across Switzerland, Germany and Austria. Meet people through shared interests and culture, with private photos.";
