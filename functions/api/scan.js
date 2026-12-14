// Cloudflare Pages Function: GET /api/scan?url=https://example.com
// Fetches a public website and runs checks that affect phone calls and leads.
// Optional: set an ANTHROPIC_API_KEY secret in Cloudflare to add a short AI-written summary.

const MAX_BYTES = 2_000_000;
const SCAN_POINTS = 70;
const UA = "AbovonSiteCheck/1.1 (+https://abovon-site.pages.dev)";

// Things a code scan can't grade. Shown with a question mark until Tuan reviews the site.
export const REVIEW = [
  { id: "seo", label: "Local search ranking", detail: "Where you show up on Google and Maps for your services and cities." },
  { id: "realspeed", label: "Real load speed on phones", detail: "How fast the page actually appears on a phone with a normal signal." },
  { id: "design", label: "Design and first impression", detail: "Whether the site looks trustworthy in the first few seconds." },
  { id: "layout", label: "Layout and call buttons", detail: "Whether the call button and quote form are where people look first." },
  { id: "photoq", label: "Photo quality", detail: "Blurry, dark or stock photos that make a business look less real." },
  { id: "read", label: "Readability", detail: "Text size, contrast and wording a customer can skim on a phone." },
  { id: "ada", label: "Full ADA accessibility", detail: "Color contrast, keyboard use and screen reader flow, checked by hand." },
  { id: "gbp", label: "Google Business Profile", detail: "Whether your profile is complete and points people to your site." },
];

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

  let res, full;
  try {
    res = await fetch(url.toString(), { redirect: "follow", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(12000) });
    full = (await res.text()).slice(0, MAX_BYTES);
  } catch {
    return json({ error: "The site didn't respond." }, 502);
  }

  const finalUrl = res.url || url.toString();
  if (isPrivateHost(new URL(finalUrl).hostname)) return json({ error: "That address can't be scanned." }, 400);

  // Never grade an error or bot-block page as if it were the real site.
  if (res.status >= 400) {
    return json({ error: res.status === 403 || res.status === 429 || res.status >= 520 ? "That site blocks automatic scanners, so it can't be graded here." : `That site returned an error (${res.status}).` }, 502);
  }
  const page = parse(full, finalUrl);
  if (page.text.split(" ").length < 25 && /<script\b[^>]*\bsrc\s*=/i.test(page.html)) {
    return json({ error: "That site builds its page with JavaScript, so the scanner can't read it." }, 502);
  }
  const extra = await probe(page, finalUrl);
  const checks = analyze(page, { finalUrl, bytes: full.length, status: res.status, ...extra });

  const known = checks.filter((c) => c.pass !== null);
  const passed = known.filter((c) => c.pass).length;
  // The scan can only grade what it can read, so it is worth at most SCAN_POINTS.
  // The rest needs a person to review design, real speed, SEO and accessibility.
  const score = known.length ? Math.round((passed / known.length) * SCAN_POINTS) : 0;

  let summary = "";
  if (env.ANTHROPIC_API_KEY) summary = await aiSummary(env.ANTHROPIC_API_KEY, url.hostname, checks);

  return json({ url: finalUrl, score, scanPoints: SCAN_POINTS, reviewPoints: 100 - SCAN_POINTS, passed, total: known.length, checks, review: REVIEW, summary });
}

// ---------- parsing (one pass over the page) ----------

export function parse(raw, finalUrl) {
  // Read tracking code and business data first, then empty out big inline styles and
  // scripts so the remaining checks run fast on heavy pages (free plan CPU limit).
  const analyticsRaw = /googletagmanager\.com|google-analytics\.com|gtag\(|fbq\(|clarity\.ms|plausible\.io|hotjar|callrail|ga\.js|analytics\.js/i.test(raw);
  const ldjson = [...raw.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join(" ").slice(0, 200000);
  const html = raw
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "<style></style>")
    .replace(/<script\b(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/gi, "<script></script>");
  const head = (html.match(/<head[\s\S]*?<\/head>/i) || [""])[0];
  const body = html.slice(head.length ? html.indexOf(head) + head.length : 0);
  const text = body
    .replace(/<(script|style|svg|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;|&#160;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
  const attr = (tag, name) => (tag.match(new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i")) || []).slice(1).find((v) => v !== undefined);
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const metas = [...head.matchAll(/<meta\b[^>]*>/gi)].map((m) => m[0]);
  const meta = (key) => { const t = metas.find((m) => new RegExp(`(?:name|property)\\s*=\\s*["']${key}["']`, "i").test(m)); return t ? (attr(t, "content") || "").trim() : ""; };
  const links = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((m) => ({ tag: m[1], inner: m[2], href: attr("<a " + m[1], "href") || "" }));
  return { html, head, text, lower: text.toLowerCase(), attr, imgs, meta, links, ldjson, analyticsRaw, finalUrl };
}

// ---------- network checks (run in parallel, each with a short timeout) ----------

async function probe(page, finalUrl) {
  const base = new URL(finalUrl);
  const photos = pickPhotos(page, base).slice(0, 5);
  const internal = [...new Set(page.links
    .map((l) => { try { return new URL(l.href, base); } catch { return null; } })
    .filter((u) => u && u.host === base.host && /^https?:$/.test(u.protocol) && !/\.(pdf|jpe?g|png|gif|webp|zip)$/i.test(u.pathname))
    .map((u) => (u.hash = "", u.toString()))
    .filter((u) => u !== base.toString()))].slice(0, 8);

  const [imgDims, linkStatus, sitemap, favicon] = await Promise.all([
    Promise.all(photos.map((p) => imageSize(p.url).then((d) => ({ ...p, ...d })))),
    Promise.all(internal.map((u) => linkCheck(u).then((s) => ({ url: u, status: s })))),
    hasSitemap(base),
    /<link[^>]+rel=["'][^"']*icon[^"']*["']/i.test(page.head) ? Promise.resolve(true) : quickOk(new URL("/favicon.ico", base).toString()),
  ]);
  return { photos, imgDims, linkStatus, sitemap, favicon };
}

function pickPhotos(page, base) {
  const out = [];
  for (const tag of page.imgs) {
    const alt = page.attr(tag, "alt") || "";
    let src = page.attr(tag, "data-src") || page.attr(tag, "data-lazy-src") || page.attr(tag, "src") || "";
    const srcset = page.attr(tag, "srcset") || page.attr(tag, "data-srcset") || "";
    if (srcset) {
      // the browser would pick the biggest candidate on a large screen, so check that one
      const best = srcset.split(",").map((s) => s.trim().split(/\s+/)).map(([u, d]) => ({ u, w: parseFloat(d) || 0 })).sort((a, b) => b.w - a.w)[0];
      if (best && best.u) src = best.u;
    }
    if (!src || /^data:/i.test(src) || /\.svg(\?|$)/i.test(src)) continue;
    if (/logo|icon|badge|sprite|avatar|pixel|spacer|seal|award|bbb|payment/i.test(src + " " + alt)) continue;
    const w = parseInt(page.attr(tag, "width") || "0", 10);
    if (w && w < 120) continue;
    try { out.push({ url: new URL(src, base).toString() }); } catch {}
  }
  return out;
}

async function imageSize(u) {
  try {
    if (isPrivateHost(new URL(u).hostname)) return {};
    const r = await fetch(u, { headers: { Range: "bytes=0-65535", "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
    if (!r.ok && r.status !== 206) return {};
    const reader = r.body.getReader();
    let buf = new Uint8Array(0);
    while (buf.length < 65536) {
      const { done, value } = await reader.read();
      if (done) break;
      const n = new Uint8Array(buf.length + value.length); n.set(buf); n.set(value, buf.length); buf = n;
    }
    reader.cancel().catch(() => {});
    return dims(buf);
  } catch { return {}; }
}

// Reads width and height from the start of a JPEG, PNG, GIF or WebP file.
export function dims(b) {
  const u16 = (i) => (b[i] << 8) | b[i + 1];
  const u32 = (i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const le16 = (i) => b[i] | (b[i + 1] << 8);
  if (b[0] === 0x89 && b[1] === 0x50) return { w: u32(16), h: u32(20) };
  if (b[0] === 0x47 && b[1] === 0x49) return { w: le16(6), h: le16(8) };
  if (b[0] === 0x52 && b[8] === 0x57 && b[9] === 0x45) {
    const t = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (t === "VP8 ") return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
    if (t === "VP8L") return { w: 1 + (((b[22] & 0x3f) << 8) | b[21]), h: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)) };
    if (t === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: u16(i + 7), h: u16(i + 5) };
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      i += 2 + u16(i + 2);
    }
  }
  return {};
}

async function linkCheck(u) {
  try {
    let r = await fetch(u, { method: "HEAD", redirect: "follow", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
    if (r.status === 405 || r.status === 403) r = await fetch(u, { headers: { Range: "bytes=0-0", "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
    return r.status;
  } catch { return 0; }
}

async function quickOk(u) {
  try { const r = await fetch(u, { method: "HEAD", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5000) }); return r.ok; } catch { return false; }
}

async function hasSitemap(base) {
  for (const p of ["/sitemap.xml", "/sitemap_index.xml", "/wp-sitemap.xml"]) {
    try {
      const r = await fetch(new URL(p, base), { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5000) });
      if (r.ok && /<(urlset|sitemapindex)\b/i.test((await r.text()).slice(0, 4000))) return true;
    } catch {}
  }
  try {
    const r = await fetch(new URL("/robots.txt", base), { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(5000) });
    if (r.ok && /^\s*sitemap:/im.test((await r.text()).slice(0, 20000))) return true;
  } catch {}
  return false;
}

// ---------- the checks ----------

const LOCAL_TYPES = /"@type"\s*:\s*\[?[^\]]*"(LocalBusiness|HomeAndConstructionBusiness|GeneralContractor|RoofingContractor|HVACBusiness|Plumber|Electrician|HousePainter|Locksmith|MovingCompany|ProfessionalService|AutoRepair|LegalService|Dentist|Restaurant|Store|MedicalBusiness|Organization)"/i;

export function analyze(p, x) {
  const { html, head, text, lower, attr, imgs, meta, links, ldjson, analyticsRaw } = p;
  const { finalUrl, bytes, status } = x;
  const https = finalUrl.startsWith("https://");
  const words = text ? text.split(" ").length : 0;
  const kb = Math.max(1, Math.round(bytes / 1024));

  // calls and leads
  const tels = links.filter((l) => /^tel:/i.test(l.href)).map((l) => l.href.replace(/\D/g, ""));
  const badTels = tels.filter((d) => !(d.length === 10 || (d.length === 11 && d.startsWith("1"))));
  const phoneRe = /\(?\b\d{3}\)?[\s.\-]\d{3}[\s.\-]\d{4}\b/;
  const topText = text.slice(0, 1500);
  const forms = [...html.matchAll(/<form\b[\s\S]*?<\/form>/gi)].map((m) => m[0]).filter((f) => !/role=["']search|type=["']search|name=["']s["']|newsletter|subscribe/i.test(f));
  const leadForm = forms.some((f) => (f.match(/<(input|textarea|select)\b/gi) || []).length >= 2) || /hsforms|jotform|typeform|gravityforms|wpforms|formstack|calendly|housecallpro|jobber|servicetitan|book online|request (a )?(quote|estimate)/i.test(html);
  const mailtoOnly = !leadForm && links.some((l) => /^mailto:/i.test(l.href));

  // trust
  const reviews = /\b(reviews?|testimonials?|rated \d|5[- ]star|five[- ]star)\b|★/i.test(text);
  const trust = /\b(licensed|insured|bonded|certified|warranty|guarantee[ds]?|bbb|accredited|years (of )?experience|family[- ]owned)\b/i.test(text);
  const area = /\b(serving|service areas?|areas? we serve|proudly serv|we serve)\b/i.test(text);

  // photos
  const photoCount = imgs.filter((t) => !/logo|icon|badge|sprite|\.svg|data:image/i.test(t)).length;
  const sized = (x.imgDims || []).filter((d) => d.w);
  const low = sized.filter((d) => d.w < 400);
  const heroLow = sized.length && sized[0] === (x.imgDims || []).find((d) => d.w) && sized[0].w < 1000 ? sized[0] : null;
  const raster = (html.match(/\.(jpe?g|png)(\?|["'\s])/gi) || []).length;
  const modern = (html.match(/\.(webp|avif)(\?|["'\s])/gi) || []).length;
  const noAlt = imgs.filter((t) => !/\balt\s*=/i.test(t)).length;

  // google
  const ent = (v) => v.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d)).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const title = ent(((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "").trim());
  const desc = ent(meta("description"));
  const h1s = (html.match(/<h1\b/gi) || []).length;
  const schema = LOCAL_TYPES.test(ldjson) || /itemtype=["'][^"']*schema\.org\/(LocalBusiness|HomeAndConstructionBusiness|GeneralContractor|RoofingContractor|HVACBusiness|Plumber|Electrician)/i.test(html);
  const og = meta("og:title") && meta("og:image");
  const noindex = /noindex/i.test(meta("robots"));

  // accessibility
  const lang = /<html[^>]*\blang\s*=\s*["']?[a-z]/i.test(html);
  const vp = meta("viewport");
  const noZoom = /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i.test(vp);
  const labelFor = new Set([...html.matchAll(/<label\b[^>]*\bfor\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1]));
  const wrapped = [...html.matchAll(/<label\b[\s\S]*?<\/label>/gi)].map((m) => [m.index, m.index + m[0].length]);
  const inputs = [...html.matchAll(/<(input|textarea|select)\b[^>]*>/gi)].filter((m) => !/type\s*=\s*["']?(hidden|submit|button|image|reset)/i.test(m[0]));
  const unlabeled = inputs.filter((m) => {
    const t = m[0];
    if (/aria-label(ledby)?\s*=|\btitle\s*=/i.test(t)) return false;
    const id = attr(t, "id");
    if (id && labelFor.has(id)) return false;
    return !wrapped.some(([a, b]) => m.index > a && m.index < b);
  }).length;
  const unnamed = links.filter((l) => {
    if (/aria-label(ledby)?\s*=|\btitle\s*=/i.test(l.tag)) return false;
    const inner = l.inner.replace(/<img\b[^>]*\balt\s*=\s*["'][^"']+["'][^>]*>/gi, "x").replace(/<[^>]+>/g, "").replace(/&nbsp;|\s/g, "");
    return !inner;
  }).length;

  // security and basics
  const insecure = https && (/\b(src|srcset)\s*=\s*["']http:\/\//i.test(html) || /<link[^>]+stylesheet[^>]+href=["']http:\/\//i.test(html));
  const scripts = (html.match(/<script\b[^>]*\bsrc\s*=/gi) || []).length;
  const analytics = analyticsRaw || /googletagmanager\.com|google-analytics\.com|clarity\.ms|plausible\.io|hotjar|callrail/i.test(html);
  const years = [...lower.matchAll(/(?:©|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/g)].map((m) => +m[1]);
  const thisYear = new Date().getFullYear();
  const placeholder = /(lorem ipsum|slide title|write your caption|your text here|sample page|hello world!|just another wordpress site|coming soon|add your text|click to edit|insert text here)/.exec(lower);
  const broken = (x.linkStatus || []).filter((l) => l.status === 404 || l.status === 410 || l.status >= 500);

  const C = (group, id, label, pass, detail) => ({ group, id, label, pass, detail });
  return [
    // Calls and leads
    C("Calls and leads", "tel", "Tap-to-call link", tels.length > 0 && badTels.length === 0, tels.length === 0 ? "No tap-to-call link. Phone visitors have to copy your number by hand." : badTels.length ? `${badTels.length} phone link${badTels.length > 1 ? "s" : ""} won't dial a full number.` : "Phone links dial a full number."),
    C("Calls and leads", "phonetop", "Phone number near the top", phoneRe.test(topText), phoneRe.test(topText) ? "Your number shows up early on the page." : "Your number isn't near the top, where people look first."),
    C("Calls and leads", "form", "Quote or booking form", leadForm, leadForm ? "Visitors can ask for a quote without calling." : mailtoOnly ? "Only an email link. Most people won't open their email app to reach you." : "No quote form found. People who don't want to call have no way in."),
    C("Calls and leads", "area", "Service area listed", area, area ? "The page says where you work." : "The page doesn't say which cities you serve."),
    // Trust
    C("Trust", "reviews", "Reviews on the page", reviews, reviews ? "Reviews or testimonials appear on the page." : "No reviews on the page, where people decide who to call."),
    C("Trust", "trust", "Licensed, insured or guaranteed", trust, trust ? "The page mentions licensing, insurance, a warranty or experience." : "Nothing about licensing, insurance or a guarantee."),
    C("Trust", "photos", "Real photos of your work", photoCount >= 4, photoCount >= 4 ? `Found ${photoCount} photos on the page.` : `Only ${photoCount} photo${photoCount === 1 ? "" : "s"} found. People want to see your crew and finished jobs.`),
    C("Trust", "fresh", "Looks up to date", !years.length || Math.max(...years) >= thisYear - 1, years.length && Math.max(...years) < thisYear - 1 ? `The footer still says ${Math.max(...years)}, so the site looks abandoned.` : "No outdated copyright year found."),
    C("Trust", "placeholder", "No leftover template text", !placeholder, placeholder ? `Found "${placeholder[1]}" on the page.` : "No placeholder text found."),
    // Photos and speed
    C("Photos and speed", "sharp", "Sharp main photos", sized.length ? !heroLow && low.length === 0 : null, !sized.length ? "Couldn't read your main photos. Checked by hand on the call." : heroLow ? `Your top photo is only ${heroLow.w} pixels wide, so it looks soft or blurry on laptops and big phones.` : low.length ? `${low.length} of ${sized.length} photos are under 400 pixels wide (smallest is ${Math.min(...low.map((d) => d.w))}px), so they look blurry if shown bigger than a thumbnail.` : `Checked ${sized.length} photos. They're big enough to look sharp.`),
    C("Photos and speed", "modern", "Modern image formats", raster <= 3 || modern > 0, raster <= 3 || modern > 0 ? "Images use light formats or there are few of them." : `${raster} images use older JPG or PNG files that load slower than WebP.`),
    C("Photos and speed", "weight", "Light page code", kb <= 500, kb <= 500 ? `The page code is about ${kb} KB, which is reasonable.` : `The page code is about ${kb} KB before images, which can make phones wait.`),
    C("Photos and speed", "scripts", "Not overloaded with scripts", scripts <= 25, scripts <= 25 ? `${scripts} script files load with the page.` : `${scripts} script files load with the page, which slows it down on phones.`),
    C("Photos and speed", "mobile", "Built for phones", !!vp, vp ? "The page is set up to fit phone screens." : "No mobile setting found, so phones may show a tiny desktop page."),
    // Google search
    C("Google search", "title", "Search result title", title.length >= 10 && title.length <= 70, title ? `Google shows: "${title.slice(0, 70)}"` : "No page title, so Google has to guess what to show."),
    C("Google search", "desc", "Search result description", desc.length >= 50 && desc.length <= 170, !desc ? "No description, so Google picks random text from the page." : desc.length < 50 ? "The description is too short to sell the click." : desc.length > 170 ? "The description is long, so Google will cut it off." : "Google has a clear description to show under your title."),
    C("Google search", "h1", "One main headline", h1s === 1, h1s === 1 ? "The page has one main headline that tells Google what it's about." : h1s === 0 ? "No main headline, which makes the page harder for Google to understand." : `Found ${h1s} main headlines, which muddies what the page is about.`),
    C("Google search", "words", "Enough text for Google", words >= 300, words >= 300 ? `About ${words} words of text on the page.` : `Only about ${words} words. Google needs more to rank you for your services.`),
    C("Google search", "schema", "Business info for Google", schema, schema ? "The page tells Google your business type and details." : "No business data for Google (schema), which helps you show up in local results."),
    C("Google search", "sitemap", "Sitemap for Google", !!x.sitemap, x.sitemap ? "Google can find all your pages from a sitemap." : "No sitemap found, so Google may miss some of your pages."),
    C("Google search", "indexable", "Visible to Google", !noindex, noindex ? "The page tells Google not to list it in search results." : "Nothing blocks Google from listing the page."),
    C("Google search", "alt", "Images described for Google", imgs.length === 0 || noAlt / imgs.length <= 0.3, imgs.length ? `${imgs.length - noAlt} of ${imgs.length} images have descriptions.` : "No images found on the page."),
    C("Google search", "og", "Link preview when shared", !!og, og ? "Texted or shared links show a title and picture." : "Shared links show no picture or title, so fewer people tap them."),
    // Accessibility
    C("Accessibility", "lang", "Language set for screen readers", lang, lang ? "Screen readers know which language to read the page in." : "No page language set, a basic accessibility miss."),
    C("Accessibility", "zoom", "Lets people zoom in", !noZoom, noZoom ? "The page blocks zooming, which fails accessibility rules." : "People can pinch to zoom."),
    C("Accessibility", "labels", "Form fields have labels", unlabeled === 0, unlabeled ? `${unlabeled} form field${unlabeled > 1 ? "s have" : " has"} no label, so screen readers can't say what to type.` : inputs.length ? "Every form field has a label." : "No form fields to check."),
    C("Accessibility", "names", "Links and buttons have names", unnamed === 0, unnamed ? `${unnamed} link${unnamed > 1 ? "s have" : " has"} no text, so screen readers just say "link".` : "Every link has readable text."),
    // Security and basics
    C("Security and basics", "ok", "Site loads", status < 400, status < 400 ? "The page loaded without an error." : `The page returned an error (${status}).`),
    C("Security and basics", "https", "Secure https address", https, https ? "Browsers show it as secure." : "Browsers may label it \"Not secure\" and scare visitors off."),
    C("Security and basics", "mixed", "No insecure content", !insecure, insecure ? "Some files load over plain http, which can trigger browser warnings." : "All files load securely."),
    C("Security and basics", "links", "No broken links", (x.linkStatus || []).length ? broken.length === 0 : null, !(x.linkStatus || []).length ? "No other pages linked to check." : broken.length ? `${broken.length} of ${x.linkStatus.length} links checked lead to an error page.` : `Checked ${x.linkStatus.length} links and all of them work.`),
    C("Security and basics", "favicon", "Browser tab icon", !!x.favicon, x.favicon ? "The site has a tab icon." : "No tab icon, which looks unfinished in browser tabs and bookmarks."),
    C("Security and basics", "analytics", "Tracks visitors", analytics, analytics ? "Visitor tracking is set up, so you can see what works." : "No visitor tracking, so there's no way to know where calls come from."),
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
          content: `You write for a local contractor, in plain friendly words, no jargon, no em dashes. In 2 short sentences, tell the owner of ${host} the most important problem below and why it could cost them calls. If nothing failed, say the code basics look good but design, real phone speed, search ranking and accessibility still need a person to review. Checks: ${JSON.stringify(checks.filter((c) => c.pass !== null).map(({ label, pass, detail }) => ({ label, pass, detail })))}`,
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
