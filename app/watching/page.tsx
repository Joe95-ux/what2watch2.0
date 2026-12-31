import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Old invite links used `/watching`; the live page is `/dashboard/watching`. */
export default async function WatchingInviteRedirect({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (typeof value === "string") query.set(key, value);
    else if (Array.isArray(value)) value.forEach((item) => query.append(key, item));
  }
  const suffix = query.toString();
  redirect(suffix ? `/dashboard/watching?${suffix}` : "/dashboard/watching");
}
