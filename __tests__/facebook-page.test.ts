/**
 * Facebook Page comment-to-DM: feed webhook parsing and the Messenger calls.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseCommentEvents,
  parseMessageEvents,
  parsePostbackEvents,
} from "../lib/meta/webhook";
import {
  getUserFollowStatus,
  sendCommentReply,
  sendPrivateReply,
} from "../lib/meta/client";

const PAGE_ID = "1111";
const page = { accessToken: "page-token", unifiedLogin: true, facebookPage: true };

function feed(value: Record<string, unknown>) {
  return {
    object: "page",
    entry: [{ id: PAGE_ID, time: 1, changes: [{ field: "feed", value }] }],
  };
}

describe("Facebook Page feed comments", () => {
  it("turns a new comment into a comment event keyed by the post", () => {
    const events = parseCommentEvents(
      feed({
        item: "comment",
        verb: "add",
        comment_id: "2222_3333",
        post_id: "1111_2222",
        parent_id: "1111_2222",
        message: "skill please",
        from: { id: "4444", name: "Amy Lee" },
      })
    );
    expect(events).toEqual([
      {
        instagramAccountId: PAGE_ID,
        commentId: "2222_3333",
        commentText: "skill please",
        commenterId: "4444",
        commenterName: "Amy Lee",
        mediaId: "1111_2222",
      },
    ]);
  });

  it("skips the Page's own comments, edits, removals and non-comment items", () => {
    const base = {
      comment_id: "2222_3333",
      post_id: "1111_2222",
      message: "skill",
      from: { id: "4444" },
    };
    expect(parseCommentEvents(feed({ ...base, item: "comment", verb: "add", from: { id: PAGE_ID } }))).toEqual([]);
    expect(parseCommentEvents(feed({ ...base, item: "comment", verb: "edited" }))).toEqual([]);
    expect(parseCommentEvents(feed({ ...base, item: "comment", verb: "remove" }))).toEqual([]);
    expect(parseCommentEvents(feed({ ...base, item: "reaction", verb: "add" }))).toEqual([]);
  });

  it("reads Messenger DMs and button taps from page webhooks", () => {
    const payload = {
      object: "page",
      entry: [
        {
          id: PAGE_ID,
          time: 1,
          messaging: [
            { sender: { id: "4444" }, recipient: { id: PAGE_ID }, message: { mid: "m1", text: "skill" } },
            { sender: { id: "4444" }, recipient: { id: PAGE_ID }, postback: { mid: "m2", payload: "reveal:abc" } },
          ],
        },
      ],
    };
    expect(parseMessageEvents(payload)).toHaveLength(1);
    expect(parsePostbackEvents(payload)).toEqual([
      { instagramAccountId: PAGE_ID, userId: "4444", payload: "reveal:abc", mid: "m2" },
    ]);
  });

  it("reads button taps delivered under standby, but not standby DMs", () => {
    const payload = {
      object: "instagram",
      entry: [
        {
          id: "1784",
          time: 1,
          standby: [
            { sender: { id: "5555" }, recipient: { id: "1784" }, message: { mid: "m3", text: "skill" } },
            { sender: { id: "5555" }, recipient: { id: "1784" }, postback: { mid: "m4", payload: "reveal:xyz" } },
          ],
        },
      ],
    };
    expect(parseMessageEvents(payload)).toHaveLength(0);
    expect(parsePostbackEvents(payload)).toEqual([
      { instagramAccountId: "1784", userId: "5555", payload: "reveal:xyz", mid: "m4" },
    ]);
  });
});

describe("Messenger calls for a Facebook Page", () => {
  const fetchMock = vi.fn();
  afterEach(() => {
    fetchMock.mockReset();
    vi.unstubAllGlobals();
  });

  function ok(body: unknown) {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(body), { status: 200 })
    );
    vi.stubGlobal("fetch", fetchMock);
  }

  it("sends the private reply through the Page's messages edge on graph.facebook.com", async () => {
    ok({ recipient_id: "4444", message_id: "m" });
    await sendPrivateReply(page, PAGE_ID, "2222_3333", "here you go");
    expect(fetchMock.mock.calls[0][0]).toMatch(
      /^https:\/\/graph\.facebook\.com\/v[\d.]+\/1111\/messages$/
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      recipient: { comment_id: "2222_3333" },
      message: { text: "here you go" },
    });
  });

  it("answers a Facebook comment publicly by commenting on it", async () => {
    ok({ id: "c" });
    await sendCommentReply(page, "2222_3333", "check your inbox");
    expect(fetchMock.mock.calls[0][0]).toMatch(/\/2222_3333\/comments$/);
  });

  it("keeps Instagram public replies on /replies", async () => {
    ok({ id: "c" });
    await sendCommentReply("ig-token", "999", "check your inbox");
    expect(fetchMock.mock.calls[0][0]).toMatch(/graph\.instagram\.com\/.*\/999\/replies$/);
  });

  it("does not follow-gate a Page", async () => {
    vi.stubGlobal("fetch", fetchMock);
    expect(await getUserFollowStatus(page, "4444")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
