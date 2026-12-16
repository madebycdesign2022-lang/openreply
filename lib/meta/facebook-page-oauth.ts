import { getMetaGraphApiVersion, requireEnv } from "@/lib/env";
import { FACEBOOK_PAGE_SCOPES } from "@/lib/meta/client";

// Facebook Pages connect through Facebook Login on the same Meta app: the app's
// own ID (App settings > Basic) and FACEBOOK_APP_SECRET. META_APP_ID is the
// same number, so either name works.
export function getFacebookAppId(): string {
  return process.env.FACEBOOK_APP_ID || requireEnv("META_APP_ID");
}

const FACEBOOK_PAGE_OAUTH_ENV = [
  "FACEBOOK_APP_SECRET",
  "ENCRYPTION_KEY",
  "NEXTAUTH_SECRET",
] as const;

export function getMissingFacebookPageOAuthEnv(): string[] {
  const missing: string[] = FACEBOOK_PAGE_OAUTH_ENV.filter(
    (name) => !process.env[name]
  );
  if (!process.env.FACEBOOK_APP_ID && !process.env.META_APP_ID) {
    missing.unshift("FACEBOOK_APP_ID");
  }
  return missing;
}

export function getFacebookPageAuthorizationUrl(
  redirectUri: string,
  state: string
): string {
  const params = new URLSearchParams({
    client_id: getFacebookAppId(),
    redirect_uri: redirectUri,
    scope: FACEBOOK_PAGE_SCOPES.join(","),
    response_type: "code",
    state,
  });
  return `https://www.facebook.com/${getMetaGraphApiVersion()}/dialog/oauth?${params.toString()}`;
}

/** Exchange the login code for a short-lived Facebook user token. */
export async function exchangeFacebookCodeForUserToken(
  code: string,
  redirectUri: string
): Promise<string> {
  const url = new URL(
    `https://graph.facebook.com/${getMetaGraphApiVersion()}/oauth/access_token`
  );
  url.searchParams.set("client_id", getFacebookAppId());
  url.searchParams.set("client_secret", requireEnv("FACEBOOK_APP_SECRET"));
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("code", code);
  const response = await fetch(url.toString());
  const data = await response.json();
  if (!response.ok || !data.access_token) {
    throw new Error(
      `Token exchange failed: ${data.error?.message || JSON.stringify(data)}`
    );
  }
  return data.access_token as string;
}
