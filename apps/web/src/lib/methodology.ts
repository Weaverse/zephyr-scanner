interface Source {
  label: string;
  href: string;
}

interface Item {
  id: string;
  name: string;
  weight?: string;
  checks: string;
  why: string;
  sources: Source[];
}

const src = {
  ucpSpec: { label: "UCP specification", href: "https://ucp.dev/latest/specification/overview/" },
  ucpReleases: { label: "UCP releases", href: "https://github.com/Universal-Commerce-Protocol/ucp/releases" },
  shopifyCart: { label: "Shopify: build a cart with UCP", href: "https://shopify.dev/docs/agents/get-started/build-a-cart" },
  hydrogenChangelog: {
    label: "Hydrogen changelog",
    href: "https://github.com/Shopify/hydrogen/blob/main/packages/hydrogen/CHANGELOG.md",
  },
  handleShopifyRoutes: {
    label: "Hydrogen: handleShopifyRoutes",
    href: "https://shopify.dev/docs/api/hydrogen/latest/request-handling/handle-shopify-routes",
  },
  structuredData: {
    label: "Shopify: structured_data filter",
    href: "https://shopify.dev/docs/api/liquid/filters/structured_data",
  },
  googleVariants: {
    label: "Google: product variant structured data",
    href: "https://developers.google.com/search/docs/appearance/structured-data/product-variants",
  },
  permalinks: {
    label: "Shopify: cart and checkout permalinks",
    href: "https://shopify.dev/docs/agents/carts-and-checkout/permalinks",
  },
  rfc9309: { label: "RFC 9309: Robots Exclusion Protocol", href: "https://www.rfc-editor.org/rfc/rfc9309" },
  openaiBots: { label: "OpenAI crawlers", href: "https://developers.openai.com/api/docs/bots" },
  anthropicBots: { label: "Anthropic crawlers", href: "https://support.claude.com/en/articles/8896518" },
  perplexityBots: {
    label: "Perplexity crawlers",
    href: "https://docs.perplexity.ai/docs/resources/perplexity-crawlers",
  },
  googleAgent: {
    label: "Google-Agent",
    href: "https://developers.google.com/crawling/docs/crawlers-fetchers/allow-google-agent",
  },
  amazonBots: { label: "Amazon crawlers", href: "https://developer.amazon.com/amazonbot" },
  metaBots: { label: "Meta crawlers", href: "https://developers.facebook.com/docs/sharing/webmasters/web-crawlers" },
  contentSignals: { label: "Content Signals", href: "https://contentsignals.org/" },
  catalog: {
    label: "Shopify Help Center: agentic storefronts",
    href: "https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts",
  },
  catalogRequirements: {
    label: "Shopify Help Center: Shopify Catalog requirements",
    href: "https://help.shopify.com/en/manual/shopify-catalog/requirements",
  },
  sitemaps: { label: "Sitemaps protocol", href: "https://www.sitemaps.org/protocol.html" },
  agentsMd: {
    label: "Shopify: llms.txt, llms-full.txt and agents.md",
    href: "https://shopify.dev/changelog/posts/customize-llmstxt-llms-fulltxt-and-agentsmd",
  },
  webmcp: { label: "Chrome: WebMCP", href: "https://developer.chrome.com/docs/ai/webmcp" },
  shopifyWebmcp: {
    label: "Shopify: WebMCP on Liquid and Hydrogen storefronts",
    href: "https://shopify.dev/changelog/posts/webmcp-liquid-hydrogen",
  },
  markdown: {
    label: "Cloudflare: Markdown for Agents",
    href: "https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/",
  },
  ogp: { label: "The Open Graph protocol", href: "https://ogp.me/" },
  sep2127: { label: "MCP SEP-2127: server cards", href: "https://modelcontextprotocol.io/seps/2127-mcp-server-cards" },
  chatgptMerchants: { label: "OpenAI: ChatGPT for merchants", href: "https://chatgpt.com/merchants/" },
  acp: {
    label: "Agentic Commerce Protocol",
    href: "https://github.com/agentic-commerce-protocol/agentic-commerce-protocol",
  },
  x402: {
    label: "Linux Foundation: x402 Foundation",
    href: "https://www.linuxfoundation.org/press/linux-foundation-is-launching-the-x402-foundation-and-welcoming-the-contribution-of-the-x402-protocol",
  },
  mpp: { label: "Stripe: machine payments", href: "https://docs.stripe.com/payments/machine" },
  ard: { label: "Agentic Resource Discovery", href: "https://agenticresourcediscovery.org/spec/" },
  agentSkills: {
    label: "Agent Skills discovery draft",
    href: "https://github.com/cloudflare/agent-skills-discovery-rfc",
  },
  ap2: {
    label: "UCP: AP2 mandates extension",
    href: "https://ucp.dev/2026-08-25/specification/payment/extensions/ap2-mandates/",
  },
  webBotAuth: { label: "OpenAI: agent access", href: "https://developers.openai.com/commerce/agent-access" },
};

export const scored: Item[] = [
  {
    id: "ucp-profile",
    name: "UCP profile",
    weight: "Critical (3)",
    checks:
      'Whether /.well-known/ucp serves the UCP 2026-08-25 profile (a ucp object with version, services and payment_handlers), with a released version, an MCP or REST service endpoint, the core capabilities (catalog search and lookup, cart, checkout, order, permalink and Ask), and a rel="ucp" link on the homepage.',
    why: "AI agents read the UCP profile to find a store's shopping services and what they can do. Shopify uses it to connect agents to catalogs, carts and checkout. The rel=\"ucp\" link follows Shopify's implementation.",
    sources: [src.ucpSpec, src.ucpReleases, src.shopifyCart, src.hydrogenChangelog],
  },
  {
    id: "headless-wiring",
    name: "Headless storefront wiring",
    weight: "Critical (3)",
    checks:
      'On the store\'s own domain: the UCP profile loads, rel="ucp" is advertised, and the /buy permalink from the profile reaches checkout. A failure comes with the fix for Hydrogen, Oxygen, Next.js or other storefronts.',
    why: "Shopify themes get all three by default. Headless storefronts have to wire them (on Oxygen, Shopify serves the profile), and when they don't, agents can't find the store's services or hand a cart to checkout.",
    sources: [src.handleShopifyRoutes, src.hydrogenChangelog, src.permalinks],
  },
  {
    id: "product-jsonld",
    name: "Product structured data",
    weight: "Critical (3)",
    checks:
      "Whether a product page from your sitemap has a Product or ProductGroup in JSON-LD with name, image, description and offers (offers are also read from each variant in hasVariant). Extra points for brand, a GTIN, MPN or SKU, and return or shipping policy markup.",
    why: "Agents read structured product data for price, availability and identity. Shopify's structured_data filter outputs a ProductGroup for products with variants.",
    sources: [src.structuredData, src.googleVariants],
  },
  {
    id: "product-variants",
    name: "Variants, pricing and availability",
    weight: "Important (2)",
    checks: "Whether every offer, including the offers of each variant in a ProductGroup, has a price and an availability.",
    why: "Agents skip products when they can't tell the price or whether a variant is in stock.",
    sources: [src.googleVariants, src.structuredData],
  },
  {
    id: "cart-permalink",
    name: "Cart permalink",
    weight: "Important (2)",
    checks:
      "Takes a real variant from the sampled product page and requests the permalink endpoint from your UCP profile ({endpoint}/{variant_id}:1), falling back to /cart/{variant_id}:1. It passes when the store redirects to a cart or checkout. The scanner doesn't follow the redirect.",
    why: "A permalink is how an agent hands a ready-made cart to checkout. Shopify implements UCP permalinks as its /buy endpoint.",
    sources: [src.permalinks],
  },
  {
    id: "robots-txt",
    name: "robots.txt allows AI agents",
    weight: "Important (2)",
    checks:
      "Reads robots.txt the way the robots.txt standard describes and checks whether these agents may reach / and /products/, through their own rules or User-agent: *. Search agents: OAI-SearchBot, Claude-SearchBot, PerplexityBot, Amzn-SearchBot, Meta-WebIndexer. User-triggered agents: ChatGPT-User, Claude-User, Perplexity-User, Google-Agent, Amzn-User, meta-externalfetcher. Training crawlers (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, CCBot, meta-externalagent) and any Content-Signal line are shown but not scored.",
    why: "Agents that follow robots.txt skip pages they're blocked from. Blocking training crawlers is a content choice and doesn't stop shopping agents.",
    sources: [
      src.rfc9309,
      src.openaiBots,
      src.anthropicBots,
      src.perplexityBots,
      src.googleAgent,
      src.amazonBots,
      src.metaBots,
      src.contentSignals,
    ],
  },
  {
    id: "catalog-eligibility",
    name: "Shopify Catalog eligibility",
    weight: "Important (2)",
    checks:
      "Whether the terms of service, privacy and refund policies are published at /policies/{handle}, on your domain or on the Shopify store your UCP profile hands carts to, and whether a storefront password page stands in the way. A redirect from /policies/{handle} to your own page for the policy counts when it stays on your site and the page's title or heading names the policy.",
    why: "Shopify's AI channels, such as ChatGPT, require all three policies, and Shopify Catalog, which supplies their products, leaves out products behind a storefront password.",
    sources: [src.catalog, src.catalogRequirements],
  },
  {
    id: "sitemap-xml",
    name: "sitemap.xml",
    weight: "Important (2)",
    checks: "Whether /sitemap.xml is a valid XML sitemap. The scanner also uses it to pick a product page to check.",
    why: "Agents and crawlers find product URLs through the sitemap, and Shopify's agents.md points agents to it.",
    sources: [src.sitemaps, src.agentsMd],
  },
  {
    id: "agents-md",
    name: "agents.md or llms.txt",
    weight: "Nice to have (1)",
    checks:
      "Looks for /agents.md, then /llms.txt. The file must be Markdown or plain text, not an HTML page, and earns points for pointing agents to your UCP profile, your policies and your sitemap.",
    why: "Shopify serves /agents.md as the agent-facing description of a store and mirrors it at /llms.txt.",
    sources: [src.agentsMd],
  },
  {
    id: "webmcp",
    name: "WebMCP tools",
    weight: "Nice to have (1)",
    checks:
      "Whether the homepage registers tools for browser agents: Shopify's WebMCP adapter, a modelContext.registerTool() call, or a form with a toolname attribute. Hydrogen storefronts that render ShopifyScripts load Shopify's tools in the browser, which an HTTP scan can't see, so the check is left out of their score.",
    why: "Browser agents use WebMCP tools to search, add to cart and check out on a page instead of guessing at buttons.",
    sources: [src.webmcp, src.shopifyWebmcp],
  },
  {
    id: "markdown-nego",
    name: "Markdown for agents",
    weight: "Nice to have (1)",
    checks:
      "Whether the homepage and the sampled product page answer Accept: text/markdown with a Markdown body. A text/markdown header on an HTML page doesn't count.",
    why: "Markdown is smaller and simpler for agents to read than a full HTML page.",
    sources: [src.markdown],
  },
  {
    id: "og-twitter",
    name: "Open Graph and Twitter cards",
    weight: "Nice to have (1)",
    checks: "Whether the product page has og:title, og:description, og:image and og:type, plus Twitter card tags.",
    why: "These tags describe a product when a link to it is shared. Kept at the lowest weight because evidence that shopping agents rely on them is thin.",
    sources: [src.ogp],
  },
];

export const emerging: Item[] = [
  {
    id: "mcp-card",
    name: "MCP server card",
    checks:
      "Looks for a server card at the MCP endpoint your UCP profile advertises ({endpoint}/server-card).",
    why: "The final server card proposal places cards at the MCP endpoint rather than under /.well-known, and Shopify's MCP endpoints don't publish one today.",
    sources: [src.sep2127],
  },
  {
    id: "acp",
    name: "Agentic Commerce Protocol (ACP)",
    checks: "Looks for an ACP discovery document at /.well-known/acp.json.",
    why: "OpenAI is moving away from standalone Instant Checkout, and Shopify catalogs reach ChatGPT without setup, so nothing ACP-specific is expected on a Shopify store's domain.",
    sources: [src.chatgptMerchants, src.acp],
  },
  {
    id: "x402",
    name: "x402 and MPP",
    checks: "Nothing to check on a store's domain.",
    why: "Both are for agents that pay per request for APIs and content, not for storefront shopping.",
    sources: [src.x402, src.mpp],
  },
  {
    id: "ard-manifest",
    name: "ARD manifest",
    checks: "Looks for /.well-known/ard.json.",
    why: "Agentic Resource Discovery is still a proposal.",
    sources: [src.ard],
  },
  {
    id: "agent-skills",
    name: "Agent Skills index",
    checks:
      "Looks for /.well-known/agent-skills/index.json, and notes when agents.md points agents to a skill instead, as Shopify's does.",
    why: "The index format is a draft.",
    sources: [src.agentSkills],
  },
  {
    id: "ap2",
    name: "AP2 mandates through UCP",
    checks: "Reads the UCP profile's capabilities for an AP2 mandate extension.",
    why: "AP2 reaches stores as a UCP payment extension. We haven't confirmed its details, so it is shown for reference only.",
    sources: [src.ap2],
  },
  {
    id: "web-bot-auth",
    name: "Signed agents (Web Bot Auth)",
    checks: "Not checked.",
    why: "Agents sign their requests and your CDN or bot protection verifies them. That can't be seen from outside the store.",
    sources: [src.webBotAuth],
  },
  {
    id: "hreflang",
    name: "hreflang",
    checks: "Counts the language and region alternates on the homepage.",
    why: "Shown for reference. We found no evidence that shopping agents rely on it.",
    sources: [],
  },
];
