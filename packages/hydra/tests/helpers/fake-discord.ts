export type DiscordPost = {
  authorization: string | null;
  body: { allowed_mentions?: unknown; content?: string };
  path: string;
  userAgent: string | null;
};

export type DiscordReply = (post: DiscordPost, index: number) => Response | undefined;

export type FakeDiscord = { posts: DiscordPost[]; stop(): Promise<void>; url: string };

const LOOPBACK = "127.0.0.1";
const FIRST_MESSAGE_ID = 1_300_000_000_000_000_000n;

export const WEBHOOK_ID = "1234567890123456789";
export const WEBHOOK_TOKEN = "fake-webhook-token_for-tests";
export const WEBHOOK_URL = `https://discord.com/api/webhooks/${WEBHOOK_ID}/${WEBHOOK_TOKEN}`;
export const BOT_TOKEN = "fake.bot-token_for-tests";
export const CHANNEL_ID = "9876543210987654321";

export function fakeDiscord(reply: DiscordReply = () => undefined): FakeDiscord {
  const posts: DiscordPost[] = [];
  const server = Bun.serve({
    async fetch(request) {
      const url = new URL(request.url);
      const post: DiscordPost = {
        authorization: request.headers.get("authorization"),
        body: await request.json(),
        path: url.pathname + url.search,
        userAgent: request.headers.get("user-agent"),
      };
      posts.push(post);
      const id = (FIRST_MESSAGE_ID + BigInt(posts.length)).toString();
      return reply(post, posts.length - 1) ?? Response.json({ content: post.body.content, id });
    },
    hostname: LOOPBACK,
    port: 0,
  });
  return { posts, stop: () => server.stop(true), url: `http://${LOOPBACK}:${server.port}/api/v10` };
}
