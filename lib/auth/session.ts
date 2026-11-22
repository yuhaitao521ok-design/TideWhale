import type { User } from "@supabase/supabase-js";

/** Public-safe user shape returned to the browser. */
export interface SessionUser {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
}

export function toSessionUser(user: User): SessionUser {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const fullName = typeof metadata.full_name === "string" ? metadata.full_name : "";
  const name = typeof metadata.name === "string" ? metadata.name : "";
  const avatar =
    typeof metadata.avatar_url === "string"
      ? metadata.avatar_url
      : typeof metadata.picture === "string"
        ? metadata.picture
        : null;

  return {
    id: user.id,
    email: user.email ?? "",
    displayName: fullName || name || user.email?.split("@")[0] || "User",
    avatarUrl: avatar,
  };
}
