export function canCustomizeTitleArtwork(user: {
  role?: string | null;
  isForumAdmin?: boolean | null;
} | null | undefined) {
  if (!user) return false;
  return user.role === "ADMIN" || user.role === "SUPER_ADMIN" || user.isForumAdmin === true;
}

export function isTmdbImagePath(value: unknown): value is string {
  return typeof value === "string" && /^\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/i.test(value);
}
