/** SSRF-safe job description scrape from a public HTML URL. */
import { BadRequestException } from "@nestjs/common";

const PRIVATE =
  /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|0\.|169\.254\.|::1|fc|fd|fe80)/i;

function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BadRequestException("Enter a valid HTTP(S) URL.");
  }
  if (!/^https?:$/i.test(url.protocol))
    throw new BadRequestException("Only HTTP(S) URLs are supported.");
  if (url.username || url.password)
    throw new BadRequestException("URLs cannot contain credentials.");
  if (PRIVATE.test(url.hostname) || url.hostname.endsWith(".local"))
    throw new BadRequestException("That host is not allowed.");
  return url;
}

function decodeHtml(value: string) {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function meta(html: string, key: string): string {
  const patterns = [
    new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`,
      "i",
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`,
      "i",
    ),
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) return decodeHtml(m[1].trim());
  }
  return "";
}

function stripToText(html: string): string {
  return decodeHtml(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<\/(p|div|h[1-6]|li|br|tr|section|article)>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " ")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .replace(/[ \t]{2,}/g, " ")
      .trim(),
  );
}

function extractJsonLdJobs(html: string): string {
  const blocks = [
    ...html.matchAll(
      /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi,
    ),
  ];
  const texts: string[] = [];
  for (const block of blocks) {
    try {
      const parsed = JSON.parse(block[1]);
      const nodes = Array.isArray(parsed)
        ? parsed
        : parsed?.["@graph"]
          ? parsed["@graph"]
          : [parsed];
      for (const node of nodes) {
        if (!node || typeof node !== "object") continue;
        const type = String(node["@type"] || "");
        if (!/JobPosting/i.test(type)) continue;
        const desc = String(node.description || "");
        const title = String(node.title || "");
        const company = String(
          node.hiringOrganization?.name || node.hiringOrganization || "",
        );
        texts.push([title, company, stripToText(desc)].filter(Boolean).join("\n"));
      }
    } catch {
      /* ignore bad json-ld */
    }
  }
  return texts.sort((a, b) => b.length - a.length)[0] || "";
}

function extractLinkedInDescription(html: string): string {
  const patterns = [
    /class="[^"]*description__text[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    /class="[^"]*show-more-less-html__markup[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    /data-test-id="job-details-description"[^>]*>([\s\S]*?)<\/div>/i,
  ];
  for (const re of patterns) {
    const m = html.match(re);
    if (m?.[1]) {
      const text = stripToText(m[1]);
      if (text.length >= 120) return text;
    }
  }
  return "";
}

function looksLikeLinkedInTeaser(text: string) {
  return (
    text.length < 400 ||
    /see responsibilities, qualifications, and similar jobs on linkedin/i.test(
      text,
    ) ||
    /^apply for .+ at .+ on linkedin/i.test(text.trim())
  );
}

export async function scrapeJobDescription(rawUrl: string): Promise<{
  url: string;
  title: string;
  company: string;
  description: string;
}> {
  const url = assertPublicHttpUrl(rawUrl);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      redirect: "follow",
      signal: AbortSignal.timeout(15000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
      },
    });
  } catch {
    throw new BadRequestException("Could not reach that job URL.");
  }
  if (!response.ok)
    throw new BadRequestException(`URL returned HTTP ${response.status}.`);
  const type = response.headers.get("content-type") || "";
  if (!/text\/html|application\/xhtml|text\/plain/i.test(type))
    throw new BadRequestException("URL did not return an HTML page.");
  const html = (await response.text()).slice(0, 1_200_000);
  const title =
    meta(html, "og:title") ||
    meta(html, "twitter:title") ||
    (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || "").trim();
  const company =
    meta(html, "og:site_name") || meta(html, "application-name") || "";

  const candidates = [
    extractLinkedInDescription(html),
    extractJsonLdJobs(html),
    meta(html, "og:description"),
    meta(html, "twitter:description"),
    meta(html, "description"),
  ].filter(Boolean);

  const bodyMatch =
    html.match(
      /<(?:article|main|div)[^>]*(?:job|description|posting|content)[^>]*>[\s\S]{200,}?<\/(?:article|main|div)>/i,
    ) || html.match(/<body[^>]*>[\s\S]*<\/body>/i);
  if (bodyMatch) candidates.push(stripToText(bodyMatch[0]));

  let description = candidates.sort((a, b) => b.length - a.length)[0] || "";
  description = description.slice(0, 50000).trim();

  const linkedIn = /linkedin\.com/i.test(url.hostname);
  if (
    description.length < 40 ||
    (linkedIn && looksLikeLinkedInTeaser(description))
  ) {
    throw new BadRequestException(
      linkedIn
        ? "LinkedIn only shared a short teaser. Paste the full job description text into Resume Studio (About the job section), then Generate."
        : "Could not extract a usable job description. Paste the JD text instead.",
    );
  }

  return {
    url: url.toString(),
    title: decodeHtml(title).slice(0, 200),
    company: decodeHtml(company).slice(0, 200),
    description,
  };
}

export { assertPublicHttpUrl, looksLikeLinkedInTeaser };
