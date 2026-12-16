# Facebook Page comment-to-DM

OpenReply can run the same campaigns on a Facebook Page as on Instagram.

- Someone comments a keyword on a Page post (a chosen post, or any post).
- They get a private reply in Messenger.
- Optionally, their comment also gets a public reply.

Instagram accounts keep working as before.

It uses only Meta's official APIs:

| What | API |
| --- | --- |
| New comments | Page webhook, field `feed` (`item: comment`, `verb: add`) |
| Private reply | Messenger Send API: `POST /{page-id}/messages` with `recipient.comment_id` |
| Button taps and DMs | Page webhook fields `messages`, `messaging_postbacks`, `message_reads` |
| Public reply | `POST /{comment-id}/comments` |
| Post picker | `GET /{page-id}/posts` |

## Meta rules to know

- A private reply can be sent **once per comment**, within **7 days** of the comment.
- **Follow-gating does not apply to Pages.** Messenger cannot tell whether someone follows a Page, so the link is always delivered.
- The analytics pages (insights, follower charts) are Instagram only.

## Setup (the same Meta app you already use)

1. **Add the products.** Open the app in developers.facebook.com:
   - Add **Facebook Login for Business** (or Facebook Login).
   - Add **Messenger**.
2. **Valid OAuth Redirect URIs.** Under Facebook Login, Settings, add `https://YOUR-DOMAIN/api/facebook/callback`.
3. **Page webhook.** Under Webhooks, choose the **Page** object (not Instagram).
   - Callback URL: `https://YOUR-DOMAIN/api/webhook`. This is the same URL Instagram uses.
   - Verify token: the same `WEBHOOK_VERIFY_TOKEN`.
   - Subscribe to `feed`, `messages`, `messaging_postbacks`, and `message_reads`.
4. **Environment variables.**
   - Nothing new is required when `META_APP_ID` and `FACEBOOK_APP_SECRET` are already set.
   - Otherwise set `FACEBOOK_APP_ID` (App settings > Basic, App ID) and `FACEBOOK_APP_SECRET`.
5. **Deploy.** The migration `20261216120000_facebook_page` runs on deploy (`vercel-build` runs `prisma migrate deploy`).
6. **Connect.** Go to Settings and click **Connect a Facebook Page**.
   - Pick the Page and accept every permission.
   - Each Page you pick is connected and subscribed to the webhook automatically.
7. **Create a campaign.** Choose the Page in the account picker, then pick a post (or any post) and set the keywords. The DM message and the optional public reply work as they do for Instagram.

### Permissions requested

`pages_show_list`, `pages_manage_metadata`, `pages_read_engagement`, `pages_read_user_content`, `pages_manage_engagement`, `pages_messaging`.

In Development mode these work for people who have a role on the app, which covers your own Pages. To run on Pages of people without a role on the app, the app needs Advanced Access for these permissions through App Review.
