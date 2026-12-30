import { NextResponse, type NextRequest } from "next/server";

// Host-based routing so each subdomain lands on its own portal, even though
// School + Judge live in one Next.js app:
//   school.nmao.us/*    ->  /school/*   (school owner portal)
//   judge.nmao.us/      ->  /judge      (judge app; /login and /apply are already root-level)
//   sponsor.nmao.us/    ->  /sponsor    (public sponsor signup; /sponsor/return is root-level)
//   join.nmao.us/       ->  /join.html  (public school marketing landing, static)
//   play.nmao.us/       ->  /compete.html (public competitor marketing landing, static)
// (compete.nmao.us is a SEPARATE GitHub Pages host for the app's deep links — not us.)
// Any other host (localhost, the raw *.vercel.app) is left untouched, so local
// dev and preview URLs keep working with the normal /school + /judge paths.
export function middleware(req: NextRequest) {
  const host = (req.headers.get("host") || "").toLowerCase();
  const { pathname } = req.nextUrl;

  if (host.startsWith("school.")) {
    if (!pathname.startsWith("/school")) {
      const url = req.nextUrl.clone();
      url.pathname = `/school${pathname === "/" ? "" : pathname}`;
      return NextResponse.rewrite(url);
    }
  } else if (host.startsWith("amb.")) {
    // Ambassador portal — same shape as school: everything maps under /partner.
    if (!pathname.startsWith("/partner")) {
      const url = req.nextUrl.clone();
      url.pathname = `/partner${pathname === "/" ? "" : pathname}`;
      return NextResponse.rewrite(url);
    }
  } else if (host.startsWith("judge.")) {
    // The judge routes (/judge, /login, /apply, /judge/score/[id]) are already at
    // the root; only the bare landing needs to map to the app.
    if (pathname === "/") {
      const url = req.nextUrl.clone();
      url.pathname = "/judge";
      return NextResponse.rewrite(url);
    }
  } else if (host.startsWith("sponsor.")) {
    // /sponsor and /sponsor/return are already root-level; map the bare landing.
    if (pathname === "/") {
      const url = req.nextUrl.clone();
      url.pathname = "/sponsor";
      return NextResponse.rewrite(url);
    }
  } else if (host.startsWith("join.")) {
    // Serve the static marketing landing (web/public/join.html) at the bare root.
    if (pathname === "/") {
      const url = req.nextUrl.clone();
      url.pathname = "/join.html";
      return NextResponse.rewrite(url);
    }
  } else if (host.startsWith("league.")) {
    // Bare root -> static competitor landing (/rubric.html and other files serve directly).
    if (pathname === "/") {
      const url = req.nextUrl.clone();
      url.pathname = "/compete.html";
      return NextResponse.rewrite(url);
    }
  } else if (host.startsWith("consent.")) {
    // Guardian consent page (Duel Path B). Everything maps under /consent, so
    // consent.nmao.us/c?token=… -> /consent/c?token=…
    if (!pathname.startsWith("/consent")) {
      const url = req.nextUrl.clone();
      url.pathname = `/consent${pathname === "/" ? "" : pathname}`;
      return NextResponse.rewrite(url);
    }
  }
  return NextResponse.next();
}

// Skip static assets + Next internals so only real page requests are routed.
export const config = {
  matcher: ["/((?!_next/|favicon.ico|.*\\.[^/]+$).*)"],
};
