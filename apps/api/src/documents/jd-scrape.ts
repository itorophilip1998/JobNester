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
    .replace(/&#39;/g, "'");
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
      signal: AbortSignal.timeout(10000),
      headers: {
        "User-Agent": "JobNesterResumeStudio/1.0",
        Accept: "text/html,application/xhtml+xml",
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
  const html = (await response.text()).slice(0, 800_000);
  const title =
    meta(html, "og:title") ||
    meta(html, "twitter:title") ||
    (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || "").trim();
  const company =
    meta(html, "og:site_name") ||
    meta(html, "application-name") ||
    "";
  let description =
    meta(html, "og:description") ||
    meta(html, "twitter:description") ||
    meta(html, "description");
  const bodyMatch =
    html.match(
      /<(?:article|main|div)[^>]*(?:job|description|posting|content)[^>]*>[\s\S]{200,}?<\/(?:article|main|div)>/i,
    ) || html.match(/<body[^>]*>[\s\S]*<\/body>/i);
  const bodyText = bodyMatch ? stripToText(bodyMatch[0]) : stripToText(html);
  if (bodyText.length > (description?.length || 0) + 80)
    description = bodyText;
  description = (description || "").slice(0, 50000).trim();
  if (description.length < 40)
    throw new BadRequestException(
      "Could not extract a usable job description. Paste the JD text instead.",
    );
  return {
    url: url.toString(),
    title: decodeHtml(title).slice(0, 200),
    company: decodeHtml(company).slice(0, 200),
    description,
  };
}

export { assertPublicHttpUrl };
