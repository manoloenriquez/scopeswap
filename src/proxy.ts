import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabaseConfig, sessionCookie } from "@/server/supabase/config";

/**
 * Renews an expiring Supabase session before a page reads it, because pages can't write cookies.
 * It decides nothing about access: `openWorkspace` does that. With SQLite it does nothing.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const config = readSupabaseConfig();
  if (!config) return response;
  const supabase = createServerClient(config.url, config.publishableKey, {
    cookieOptions: sessionCookie(request.headers),
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(list, headers) {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        // Without these a shared cache could hand one person's session to another.
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      },
    },
  });
  await supabase.auth.getClaims();
  return response;
}

/** Everything that can read a session. Client links (/p/…) have none, and `/_next` is static. */
export const config = { matcher: ["/((?!p/|_next/|icon.svg).*)"] };
