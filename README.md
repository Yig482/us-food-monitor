# US Packaged Food Monitor

Live benchmark of ten US packaged-food companies (General Mills, Kraft Heinz, Mondelez, Hershey,
Conagra, Campbell's, Hormel, J.M. Smucker, McCormick, Post), computed from their SEC filings.

- `lib/sec.js`: pulls XBRL company facts from SEC EDGAR (data.sec.gov) and computes TTM, annual and quarterly metrics
- `api/sector.js`: Vercel function serving the computed data, cached at the CDN for 6 hours
- `index.html`, `app.js`, `styles.css`: the dashboard (static, Chart.js)
- `data/snapshot.json`: fallback copy used if the live API is unreachable

## Deploy on Vercel
1. Import the repo, Framework Preset **Other**, no build command.
2. Add an environment variable `SEC_USER_AGENT` = `US Food Monitor your-email@example.com`
   (the SEC asks automated clients to identify themselves with a contact address).

## Run locally
```
npm run dev        # http://localhost:3000
npm run snapshot   # refresh data/snapshot.json
```
