// Cloudflare Pages Function: GET /api/scan?url=https://example.com
// Fetches a public website and runs simple checks that affect phone calls and leads.
// Optional: set an ANTHROPIC_API_KEY secret in Cloudflare to add a short AI-written summary.

const MAX_BYTES = 2_000_000;

export async function onRequestGet({ request, env }) {
  const target = new URL(request.url).searchParams.get("url") || "";
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(target) ? target : "https://" + target);
  } catch {
    return json({ error: "That doesn't look like a website address." }, 400);
  }
  if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname)) {
    return json({ error: "That address can't be scanned." }, 400);
  }

  let res, html, bytes;
  try {
    res = await fetch(url.toString(), {
      redirect: "follow",
      headers: { "User-Agent": "AbovonSiteCheck/1.0 (+https://abovon-site.pages.dev)" },
      signal: AbortSignal.timeout(12000),
    });
    const full = await res.text();
    bytes = new TextEncoder().encode(full).length;
    html = full.slice(0, MAX_BYTES);
  } catch {
    return json({ error: "The site didn't respond." }, 502);
  }

  const checks = analyze(html, res.url || url.toString(), bytes, res.status);
  const passed = checks.filter((c) => c.pass).length;
  // The scan can only grade what it can read in the code, so it is worth at most
  // SCAN_POINTS. The rest needs a person to review design, speed, SEO and accessibility.
  const score = Math.round((passed / checks.length) * SCAN_POINTS);

  let summary = "";
  if (env.ANTHROPIC_API_KEY) summary = await aiSummary(env.ANTHROPIC_API_KEY, url.hostname, checks);

  return json({ url: res.url, score, scanPoints: SCAN_POINTS, reviewPoints: 100 - SCAN_POINTS, checks, review: REVIEW, summary });
}

const SCAN_POINTS = 70;

// Things a code scan can't grade. Shown with a question mark until Tuan reviews the site.
export const REVIEW = [
  { id: "seo", label: "Local search ranking", detail: "Where you show up on Google and Maps for your services and cities." },
  { id: "realspeed", label: "Real load speed on phones", detail: "How fast the page actually appears on a phone with a normal signal." },
  { id: "design", label: "Design and first impression", detail: "Whether the site looks trustworthy in the first few seconds." },
  { id: "layout", label: "Layout and call buttons", detail: "Whether the call button and quote form are where people look first." },
  { id: "read", label: "Readability", detail: "Text size, contrast and wording a customer can skim on a phone." },
  { id: "ada", label: "ADA accessibility", detail: "Whether people using screen readers or keyboards can use the site." },
  { id: "trust", label: "Reviews and proof", detail: "Reviews, licenses, real photos and past work where customers decide." },
  { id: "gbp", label: "Google Business Profile", detail: "Whether your profile is complete and points people to your site." },
];

export function analyze(html, finalUrl, bytes, status) {
  const lower = html.toLowerCase();
  const text = lower.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ");
  const tels = [...html.matchAll(/href=["']tel:([^"']+)["']/gi)].map((m) => m[1].replace(/\D/g, ""));
  const badTels = tels.filter((d) => !(d.length === 10 || (d.length === 11 && d.startsWith("1"))));
  const title = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]?.trim() || "";
  const years = [...text.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/g)].map((m) => +m[1]);
  const thisYear = new Date().getFullYear();
  const placeholder = /(lorem ipsum|slide title|write your caption|your text here|sample page|hello world!)/.exec(text);
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const noAlt = imgs.filter((t) => !/\balt\s*=/i.test(t)).length;
  const desc = (html.match(/<meta[^>]+name=["']description["'][^>]*>/i) || [])[0] || "";
  const descText = (desc.match(/content=["']([^"']*)["']/i) || [])[1]?.trim() || "";
  const h1s = (html.match(/<h1\b/gi) || []).length;
  const lang = /<html[^>]*\blang\s*=\s*["']?[a-z]/i.test(html);
  const kb = Math.round(bytes / 1024);

  return [
    { id: "ok", label: "Site loads", pass: status < 400, detail: status < 400 ? "The page loaded without an error." : `The page returned an error (${status}).` },
    { id: "https", label: "Secure https address", pass: finalUrl.startsWith("https://"), detail: finalUrl.startsWith("https://") ? "Browsers show it as secure." : "Browsers may label it \"Not secure\" and scare visitors off." },
    { id: "mobile", label: "Built for phones", pass: /<meta[^>]+name=["']viewport["']/i.test(html), detail: /<meta[^>]+name=["']viewport["']/i.test(html) ? "The page is set up to fit phone screens." : "No mobile setting found, so phones may show a tiny desktop page." },
    { id: "tel", label: "Tap-to-call link", pass: tels.length > 0 && badTels.length === 0, detail: tels.length === 0 ? "No tap-to-call link found. Phone visitors have to copy your number by hand." : badTels.length ? `${badTels.length} phone link${badTels.length > 1 ? "s" : ""} won't dial a full number.` : "Phone links dial a full number." },
    { id: "form", label: "Way to request a quote", pass: /<form\b/i.test(html) || /mailto:/i.test(html), detail: /<form\b/i.test(html) || /mailto:/i.test(html) ? "Visitors can reach you without calling." : "No contact form or email link found." },
    { id: "weight", label: "Light page code", pass: kb <= 500, detail: kb <= 500 ? `The page code is about ${kb} KB, which is reasonable.` : `The page code is about ${kb} KB before images, which can make phones wait.` },
    { id: "desc", label: "Search result description", pass: descText.length >= 50 && descText.length <= 170, detail: !descText ? "No description, so Google picks random text from the page." : descText.length < 50 ? "The description is too short to sell the click." : descText.length > 170 ? "The description is long, so Google will cut it off." : "Google has a clear description to show under your title." },
    { id: "h1", label: "One main headline", pass: h1s === 1, detail: h1s === 1 ? "The page has one main headline that tells Google what it's about." : h1s === 0 ? "No main headline found, which makes the page harder for Google to understand." : `Found ${h1s} main headlines, which muddies what the page is about.` },
    { id: "lang", label: "Language set for screen readers", pass: lang, detail: lang ? "Screen readers know which language to read the page in." : "No page language set, a basic accessibility miss." },
    { id: "title", label: "Search result title", pass: title.length >= 10 && title.length <= 70, detail: title ? `Google shows: "${title.slice(0, 70)}"` : "No page title, so Google has to guess what to show." },
    { id: "fresh", label: "Looks up to date", pass: !years.length || Math.max(...years) >= thisYear - 1, detail: years.length && Math.max(...years) < thisYear - 1 ? `The footer still says ${Math.max(...years)}.` : "No outdated copyright year found." },
    { id: "placeholder", label: "No leftover template text", pass: !placeholder, detail: placeholder ? `Found "${placeholder[1]}" on the page.` : "No placeholder text found." },
    { id: "alt", label: "Images described for Google", pass: imgs.length === 0 || noAlt / imgs.length <= 0.3, detail: imgs.length ? `${imgs.length - noAlt} of ${imgs.length} images have descriptions.` : "No images found on the page." },
  ];
}

async function aiSummary(key, host, checks) {
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: "claude-haiku-5-5",
        max_tokens: 160,
        messages: [{
          role: "user",
          content: `You write for a local contractor, in plain friendly words, no jargon, no em dashes. In 2 short sentences, tell the owner of ${host} the most important problem below and why it could cost them calls. If nothing failed, say the code basics look good but design, real phone speed, search ranking and accessibility still need a person to review. Checks: ${JSON.stringify(checks.map(({ label, pass, detail }) => ({ label, pass, detail })))}`,
        }],
      }),
      signal: AbortSignal.timeout(10000),
    });
    const d = await r.json();
    return d?.content?.[0]?.text?.trim() || "";
  } catch {
    return "";
  }
}

function isPrivateHost(h) {
  return h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.includes(":");
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
