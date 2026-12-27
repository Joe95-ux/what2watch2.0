export function isTmdbImagePath(value: unknown): value is string {
  return typeof value === "string" && /^\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(value);
}
