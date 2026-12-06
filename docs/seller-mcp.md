# SellYourBrick MCP for sellers

## Enable on the server

The common MCP address is `https://sellyourbrick.com/mcp`. For a deployment with a different public HTTPS origin, set `MCP_PUBLIC_ORIGIN` without a path. Set `MCP_TOKEN_KEY` to a private 32-byte key generated with `openssl rand -hex 32`. Configure `FRONTEND_URL` with the public site origin so the OAuth flow can open the seller’s dashboard. Apply the Prisma migrations and restart the server. The proxy must forward `/mcp`, `/mcp/personal/*`, `/mcp/oauth/*` and the MCP discovery routes under `/.well-known/` to Express. Redact the credential segment of `/mcp/personal/*` in ingress access logs, monitoring and traces.

## Connect an assistant

In **Seller dashboard → Plugins**, select an assistant in the carousel, choose **Connect**, and then select **Create personal link**. Copy the URL into that assistant’s custom MCP server settings and select the option without sign-in if asked. The URL already grants read access to the seller who created it. It expires after 30 days and can be revoked from the card. Treat it like a credential and paste it only into the trusted assistant’s settings. If you prefer to sign in during setup, expand **Connect with OAuth** and copy the common URL.

- Claude opens [Connectors](https://claude.ai/customize/connectors).
- ChatGPT opens [Plugins](https://chatgpt.com/plugins). Availability depends on the subscription or workspace settings. [OpenAI Help](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
- Google Gemini opens [Connected Apps](https://gemini.google.com/apps). Google currently limits this option to eligible personal accounts in the US using the English interface. [Gemini Apps Help](https://support.google.com/gemini/answer/17209137?hl=en)

Gemini CLI can connect using an entry in `~/.gemini/settings.json`. Replace the sample URL with your personal URL and keep the settings file private. The `/mcp auth sellyourbrick` command is available when you configure the common OAuth URL. [Gemini CLI documentation](https://geminicli.com/docs/tools/mcp-server/)

```json
{
  "mcpServers": {
    "sellyourbrick": { "httpUrl": "https://sellyourbrick.com/mcp" }
  }
}
```

## Available tools

| Tool | Result |
| --- | --- |
| `list_seller_properties` | Listings, prices, moderation statuses and auction end dates |
| `list_seller_bids` | Bids received on the seller’s listings, including amount, currency and timestamp |
| `get_seller_booking_summary` | Test-drive booking totals by status, active count and dates |

All three tools read the authenticated seller’s data. Use `property_id` together with `property_table` to filter by a listing. Use `next_offset` to request the next page. Active test-drive bookings have status `pending`, `paid` or `approved` and an end date of today or later.

The PostgreSQL integration test uses `SELLER_MCP_TEST_DATABASE_URL` and creates a temporary schema. Use a dedicated test database.
