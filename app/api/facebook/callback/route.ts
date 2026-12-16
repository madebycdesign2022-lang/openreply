import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/client";
import { getBaseUrl, requireEnv } from "@/lib/env";
import { canConnectInstagramAccount } from "@/lib/instagram-accounts";
import {
  getLongLivedFacebookUserToken,
  getManagedFacebookPages,
  subscribeFacebookPageToWebhooks,
} from "@/lib/meta/client";
import { encryptToken, verifyOAuthState } from "@/lib/meta/oauth";
import {
  exchangeFacebookCodeForUserToken,
  getFacebookAppId,
} from "@/lib/meta/facebook-page-oauth";
import { canManageWorkspace } from "@/lib/workspace-access";

/**
 * Facebook Login callback for Pages. Every Page the person picked in the login
 * dialog is connected as its own account (metaLogin FACEBOOK_PAGE): the Page ID
 * stands where an Instagram account ID would, and the Page access token is
 * stored encrypted. Page tokens read with a long-lived user token do not
 * expire, so these accounts need no refresh.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const error = request.nextUrl.searchParams.get("error");
  const state = verifyOAuthState(request.nextUrl.searchParams.get("state"));
  const baseUrl = getBaseUrl();

  if (error) {
    return NextResponse.redirect(`${baseUrl}/settings?facebook=denied`);
  }
  if (!code || !state) {
    return NextResponse.redirect(`${baseUrl}/settings?facebook=invalid`);
  }

  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.redirect(`${baseUrl}/login`);
  }

  const membership = await prisma.workspaceMember.findFirst({
    where: { workspaceId: state.workspaceId, userId: session.user.id },
  });
  if (!membership || !canManageWorkspace(membership.role)) {
    return NextResponse.redirect(`${baseUrl}/settings?facebook=forbidden`);
  }

  try {
    const redirectUri = `${baseUrl}/api/facebook/callback`;
    const shortLived = await exchangeFacebookCodeForUserToken(code, redirectUri);
    const appId = getFacebookAppId();
    const appSecret = requireEnv("FACEBOOK_APP_SECRET");
    const userToken = await getLongLivedFacebookUserToken(
      shortLived,
      appId,
      appSecret
    );
    const pages = await getManagedFacebookPages(userToken, { appId, appSecret });
    if (!pages.length) {
      return NextResponse.redirect(`${baseUrl}/settings?facebook=no_pages`);
    }

    let connected = 0;
    for (const page of pages) {
      const connection = await canConnectInstagramAccount({
        workspaceId: state.workspaceId,
        instagramId: page.id,
      });
      if (!connection.allowed) continue;

      let webhookSubscribed = false;
      try {
        const subscription = await subscribeFacebookPageToWebhooks(
          page.id,
          page.access_token
        );
        webhookSubscribed = Boolean(subscription.success);
      } catch (subscriptionError) {
        console.warn(
          "[Facebook Callback] Webhook subscription failed:",
          subscriptionError
        );
      }

      const data = {
        username: page.name,
        name: page.name,
        accessToken: encryptToken(page.access_token),
        tokenExpiresAt: null,
        webhookSubscribed,
        metaLogin: "FACEBOOK_PAGE",
      } as const;
      const existing = await prisma.instagramAccount.findUnique({
        where: { instagramId: page.id },
      });
      if (existing) {
        const updated = await prisma.instagramAccount.updateMany({
          where: { id: existing.id, workspaceId: state.workspaceId, provider: "META" },
          data,
        });
        if (!updated.count) continue;
      } else {
        await prisma.instagramAccount.create({
          data: {
            ...data,
            workspaceId: state.workspaceId,
            instagramId: page.id,
            provider: "META",
          },
        });
      }
      connected++;
    }

    if (!connected) {
      return NextResponse.redirect(`${baseUrl}/settings?facebook=already_connected`);
    }
    return NextResponse.redirect(`${baseUrl}/settings?facebook=connected`);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    console.error("[Facebook Callback] Error:", err);
    await prisma.operationalEvent
      .create({
        data: {
          source: "SYSTEM",
          level: "ERROR",
          workspaceId: state.workspaceId,
          message: "Facebook Page connection failed",
          payload: { reason: message },
        },
      })
      .catch(() => {});
    return NextResponse.redirect(
      `${baseUrl}/settings?facebook=failed&reason=${encodeURIComponent(
        message.slice(0, 200)
      )}`
    );
  }
}
