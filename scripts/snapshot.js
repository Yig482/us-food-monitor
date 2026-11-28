// Writes data/snapshot.json: a fallback copy the page uses if the live API is unreachable.
// Run with: SEC_USER_AGENT="Your Name you@example.com" npm run snapshot
import { writeFile } from "node:fs/promises";
import { buildSector } from "../lib/sec.js";

const data = await buildSector({ userAgent: process.env.SEC_USER_AGENT || "us-food-sector-monitor/1.0" });
await writeFile(new URL("../data/snapshot.json", import.meta.url), JSON.stringify(data));
console.log(`snapshot: ${data.companies.length} companies, ${data.errors.length} errors`, data.errors);
