import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { isReservedUserName } from "@/lib/reserved-user-names";
import { pickForTonightCacheTag } from "@/lib/pick-for-tonight/bucket";
import {
  parsePreferencesUpdate,
  resolveGenreConflicts,
  touchesTaste,
} from "@/lib/user-preferences-update";

function isUniqueViolation(error: unknown) {
  return (error as { code?: string } | null)?.code === "P2002";
}

type ClerkUser = {
  username?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  image_url?: string | null;
  primary_email_address_id?: string | null;
  email_addresses?: { id?: string; email_address?: string }[];
};

export async function POST(
  request: NextRequest
): Promise<NextResponse<{ success: boolean; preferences: unknown } | { error: string }>> {
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = parsePreferencesUpdate(body);
    if (parsed.ok === false) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    // Find or create user
    let user = await db.user.findUnique({
      where: { clerkId: userId },
      include: { preferences: true },
    });

    if (!user) {
      const clerkResponse = await fetch(`https://api.clerk.com/v1/users/${userId}`, {
        headers: {
          Authorization: `Bearer ${process.env.CLERK_SECRET_KEY}`,
        },
      });
      if (!clerkResponse.ok) {
        console.error("Preferences API: Clerk lookup failed with status", clerkResponse.status);
        return NextResponse.json({ error: "Could not load your account. Please try again." }, { status: 502 });
      }
      const clerkUser = (await clerkResponse.json()) as ClerkUser;

      const username = clerkUser.username || null;
      const fullName = [clerkUser.first_name, clerkUser.last_name].filter(Boolean).join(" ");
      const displayName = fullName || username;
      if (isReservedUserName(username) || isReservedUserName(displayName)) {
        return NextResponse.json(
          { error: "Username or display name is not allowed. Please choose a different name." },
          { status: 400 }
        );
      }

      const emails = clerkUser.email_addresses ?? [];
      const email = emails.find((e) => e.id === clerkUser.primary_email_address_id) ?? emails[0];

      try {
        user = await db.user.create({
          data: {
            clerkId: userId,
            email: email?.email_address || "",
            displayName,
            username,
            avatarUrl: clerkUser.image_url || null,
          },
          include: { preferences: true },
        });
      } catch (error) {
        // The Clerk webhook may have created the user in the meantime.
        if (!isUniqueViolation(error)) throw error;
        user = await db.user.findUnique({
          where: { clerkId: userId },
          include: { preferences: true },
        });
        if (!user) throw error;
      }
    }

    const update = resolveGenreConflicts(parsed.update, user.preferences);
    const save = () =>
      db.userPreferences.upsert({
        where: { userId: user.id },
        create: { userId: user.id, ...update },
        update: { ...update, updatedAt: new Date() },
      });

    let preferences;
    try {
      preferences = await save();
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      preferences = await save();
    }

    if (touchesTaste(update)) {
      try {
        revalidateTag(pickForTonightCacheTag(user.id), { expire: 0 });
      } catch (error) {
        console.error("Could not refresh cached picks:", error);
      }
    }

    return NextResponse.json({ success: true, preferences });
  } catch (error) {
    console.error("Preferences API error:", error);
    return NextResponse.json({ error: "Failed to save preferences" }, { status: 500 });
  }
}

export async function GET(): Promise<NextResponse<{ preferences: unknown } | { error: string }>> {
  try {
    const { userId } = await auth();

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await db.user.findUnique({
      where: { clerkId: userId },
      include: { preferences: true },
    });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    return NextResponse.json({
      preferences: user.preferences || null,
    });
  } catch (error) {
    console.error("Get preferences API error:", error);
    return NextResponse.json({ error: "Failed to fetch preferences" }, { status: 500 });
  }
}
