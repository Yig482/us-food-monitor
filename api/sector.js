import { buildSector } from "../lib/sec.js";

// SEC asks automated clients to identify themselves with a contact address in
// the User-Agent. Set SEC_USER_AGENT in Vercel, e.g. "US Food Monitor you@example.com".
const UA = process.env.SEC_USER_AGENT || "us-food-sector-monitor/1.0";

export default async function handler(req, res) {
  try {
    const data = await buildSector({ userAgent: UA });
    if (!data.companies.length) {
      res.status(502).json({ error: "No data returned from SEC EDGAR", details: data.errors });
      return;
    }
    // Cache at Vercel's CDN for 6 hours; serve stale for up to a day while refreshing in the background.
    res.setHeader("Cache-Control", "public, s-maxage=21600, stale-while-revalidate=86400");
    res.status(200).json(data);
  } catch (e) {
    res.status(500).json({ error: String(e && e.message ? e.message : e) });
  }
}
