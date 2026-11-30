/** Safe Open Graph / meta clip for project URLs (no private-network SSRF). */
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

function decodeHtml(value: string) {
  return value
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export async function clipProjectUrl(rawUrl: string): Promise<{
  url: string;
  title: string;
  description: string;
  image: string;
  repositoryUrl: string;
}> {
  const url = assertPublicHttpUrl(rawUrl);
  let response: Response;
  try {
    response = await fetch(url.toString(), {
      redirect: "follow",
      signal: AbortSignal.timeout(8000),
      headers: {
        "User-Agent": "JobNesterPortfolioClip/1.0",
        Accept: "text/html,application/xhtml+xml",
      },
    });
  } catch {
    throw new BadRequestException("Could not reach that URL.");
  }
  if (!response.ok)
    throw new BadRequestException(`URL returned HTTP ${response.status}.`);
  const type = response.headers.get("content-type") || "";
  if (!/text\/html|application\/xhtml/i.test(type))
    throw new BadRequestException("URL did not return an HTML page.");
  const html = (await response.text()).slice(0, 500_000);
  const title =
    meta(html, "og:title") ||
    meta(html, "twitter:title") ||
    (html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1] || "").trim();
  const description =
    meta(html, "og:description") ||
    meta(html, "twitter:description") ||
    meta(html, "description");
  let image =
    meta(html, "og:image") ||
    meta(html, "twitter:image") ||
    meta(html, "twitter:image:src");
  if (image) {
    try {
      image = new URL(image, url).toString();
    } catch {
      image = "";
    }
  }
  const href = url.toString();
  return {
    url: /github\.com/i.test(href) ? "" : href,
    repositoryUrl: /github\.com/i.test(href) ? href : "",
    title: title.slice(0, 200),
    description: description.slice(0, 5000),
    image: image.slice(0, 2000),
  };
}
