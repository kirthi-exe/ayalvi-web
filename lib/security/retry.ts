export function retrySeconds(value: unknown): number | undefined {
  if (typeof value !== "string" || !/^[1-9][0-9]{0,2}$/.test(value))
    return undefined;
  const seconds = Number(value);
  return seconds <= 900 ? seconds : undefined;
}
export function retryMessage(seconds: number) {
  return `Please wait ${seconds} seconds before trying again.`;
}
