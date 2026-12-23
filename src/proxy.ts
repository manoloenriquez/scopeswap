import { createServerClient, type SetAllCookies } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isTemporary, readSupabaseConfig, sessionCookie, sessionFetch } from "@/server/supabase/config";

/**
 * Renews an expiring Supabase session before a page reads it, because pages can't write cookies.
 * It decides nothing about access: `openWorkspace` does that. With SQLite it does nothing.
 */
export async function proxy(request: NextRequest) {
  const config = readSupabaseConfig();
  if (!config) return NextResponse.next({ request });
  let changes: Parameters<SetAllCookies> | null = null;
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookieOptions: sessionCookie(request.headers),
    global: { fetch: sessionFetch },
    cookies: { getAll: () => request.cookies.getAll(), setAll: (...args) => void (changes = args) },
  });
  const { error } = await supabase.auth.getClaims();
  if (!changes) return NextResponse.next({ request });
  const [list, headers] = changes as Parameters<SetAllCookies>;
  // On a temporary error only a renewed session counts, which can happen when the check after it fails.
  if (isTemporary(error) && !list.some((c) => c.value)) return NextResponse.next({ request });

  for (const { name, value } of list) request.cookies.set(name, value);
  const response = NextResponse.next({ request });
  for (const { name, value, options } of list) response.cookies.set(name, value, options);
  // Without these a shared cache could hand one person's session to another.
  for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
  return response;
}

/** Everything that can read a session. Client links (/p/…) have none, and `/_next` is static. */
export const config = { matcher: ["/((?!p/|_next/|icon.svg).*)"] };
