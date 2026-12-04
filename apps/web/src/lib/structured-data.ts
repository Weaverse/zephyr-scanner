import { SITE_ORIGIN } from "@agent-ready/discovery";

/** schema.org JSON-LD for the site's pages. No rating or review markup. */

const CONTEXT = "https://schema.org";
const ORGANIZATION_ID = "https://weaverse.io/#organization";
const WEBSITE_ID = `${SITE_ORIGIN}/#website`;

export interface Crumb {
  name: string;
  path: string;
}

/** Home page: Weaverse as publisher, the website, and the scanner as a free web app. */
export function homeStructuredData(description: string) {
  return {
    "@context": CONTEXT,
    "@graph": [
      { "@type": "Organization", "@id": ORGANIZATION_ID, name: "Weaverse", url: "https://weaverse.io" },
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        name: "Agent Ready",
        alternateName: "isyourstoreagentready.com",
        url: `${SITE_ORIGIN}/`,
        description,
        inLanguage: "en",
        publisher: { "@id": ORGANIZATION_ID },
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_ORIGIN}/#app`,
        name: "Agent Ready",
        url: `${SITE_ORIGIN}/`,
        description,
        applicationCategory: "BusinessApplication",
        operatingSystem: "Any",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        publisher: { "@id": ORGANIZATION_ID },
      },
    ],
  };
}

/** Home, then `crumbs` (each with its path on the site). */
export function breadcrumbList(crumbs: Crumb[]) {
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Home", path: "/" }, ...crumbs].map((crumb, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: crumb.name,
      item: `${SITE_ORIGIN}${crumb.path}`,
    })),
  };
}

/** A store's result page: a web page about the store's website, as of its latest scan. */
export function resultPageStructuredData(page: {
  url: string;
  name: string;
  description: string;
  storeHost: string;
  scannedAt: string;
}) {
  return {
    "@context": CONTEXT,
    "@type": "WebPage",
    "@id": page.url,
    url: page.url,
    name: page.name,
    description: page.description,
    dateModified: page.scannedAt,
    about: { "@type": "WebSite", name: page.storeHost, url: `https://${page.storeHost}/` },
    isPartOf: { "@type": "WebSite", "@id": WEBSITE_ID, name: "Agent Ready", url: `${SITE_ORIGIN}/` },
  };
}

/** JSON for a <script type="application/ld+json">, safe inside HTML. */
export function jsonLdScript(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
