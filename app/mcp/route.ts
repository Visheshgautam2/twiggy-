import { createMcpHandler, OAuthError, OAuthErrorCode, requireBearerAuth } from "@modelcontextprotocol/server";
import { readToken } from "@/lib/auth";
import { buildServer } from "@/lib/mcp";

export const maxDuration = 60;

const authenticate = requireBearerAuth({
  verifier: {
    async verifyAccessToken(token) {
      const found = await readToken(token);
      if (!found) throw new OAuthError(OAuthErrorCode.InvalidToken, "This token is unknown or has expired.");
      return { token, clientId: found.userId, scopes: [], expiresAt: Math.floor(found.expiresAt.getTime() / 1000) };
    },
  },
});

// One endpoint for both the July 2026 protocol and older clients. The user comes from the token alone.
const mcp = createMcpHandler((ctx) => buildServer(ctx.authInfo!.clientId));

async function handle(req: Request): Promise<Response> {
  const auth = await authenticate(req);
  return auth instanceof Response ? auth : mcp.fetch(req, { authInfo: auth });
}

export { handle as DELETE, handle as GET, handle as POST };
