# Freight Dashboard — Security Review & Architecture

## Executive Summary

The original dashboard is a single HTML file that calls a Power Automate Flow URL
directly from the browser. This exposes a sensitive, unauthenticated API endpoint
to anyone who can open DevTools. The refactored solution introduces a thin Node.js
proxy that hides the Flow URL server-side, validates data, and returns clean JSON
to a hardened frontend.

---

## Security Analysis (original code)

| # | Risk | Severity | Detail |
|---|------|----------|--------|
| 1 | **Flow URL exposed in JS source** | 🔴 HIGH | The Power Automate trigger URL contains a shared-access signature (`sp=`, `sv=`, `sig=` params). Anyone who opens DevTools can copy it and call your Flow directly — bypassing any business rules, extracting data, or triggering actions. |
| 2 | **No authentication on the frontend** | 🔴 HIGH | Any user on the network (or internet if not behind a firewall) can load the page and call the Flow. |
| 3 | **CSV parsed with a fragile block-of-6 assumption** | 🟠 MEDIUM | If the Flow returns one extra blank line, `i += 6` misaligns every subsequent record silently. |
| 4 | **No input validation on numeric/date fields** | 🟠 MEDIUM | `Number(grupo[2].replace(",","."))` silently produces `NaN` for empty or malformed values with no user feedback. |
| 5 | **`alert()` for error reporting** | 🟡 LOW | Blocks the UI thread; leaks internal error messages to end-users. |
| 6 | **No CORS policy** | 🟡 LOW | The Flow accepts POST from any origin; no same-origin enforcement. |
| 7 | **No Content Security Policy header** | 🟡 LOW | Inline `<script>` without a CSP allows XSS escalation if the page is ever served from a web server. |

---

## Improved Architecture

```
┌─────────────────────────┐         ┌──────────────────────────┐         ┌─────────────────────────┐
│                         │  HTTP   │                          │  HTTPS  │                         │
│   Browser / Frontend    │ ──────► │  Node.js Proxy API       │ ──────► │  Power Automate Flow    │
│   (index.html)          │         │  (Express — port 3001)   │         │  (hidden from browser)  │
│                         │ ◄────── │                          │ ◄────── │                         │
└─────────────────────────┘  JSON   └──────────────────────────┘   CSV   └─────────────────────────┘
         │                                      │
         │  No Flow URL                         │  POWER_AUTOMATE_FLOW_URL
         │  No secrets                          │  stored in .env (never in code)
         ▼                                      ▼
   Public static file                  API_KEY auth middleware
   (served by nginx or                 CORS allowlist
    Live Server / VS Code)             Structured JSON logging
                                       Input validation
```

**Data flow:**
1. User clicks "Atualizar" → browser calls `GET /api/freight` with `Authorization: Bearer <key>`
2. Express middleware validates the key
3. `flowClient.js` calls the Power Automate URL (server-to-server, never visible to browser)
4. Response (CSV or JSON wrapper) is parsed and validated by `csvParser.js`
5. Clean, validated JSON is returned to the browser
6. Frontend renders a table with BRL-formatted currency

---

## File Structure

```
freight-dashboard/
├── frontend/
│   └── index.html          ← Clean HTML/JS, no secrets, table UI
└── backend/
    ├── package.json
    ├── .env.example         ← Template — copy to .env, never commit .env
    └── src/
        ├── server.js        ← Express app, routes, CORS, error handling
        ├── auth.js          ← API key middleware
        ├── flowClient.js    ← Isolated HTTP call to Power Automate
        ├── csvParser.js     ← Robust CSV parser (tabular + block format)
        └── logger.js        ← Structured JSON logging to stdout
```

---

## Deployment Instructions

### Option A — Internal Windows/Linux server (no Azure, no cloud)

```bash
# 1. Install Node.js 18+ on the server
# 2. Copy the backend/ folder to the server
cd backend
npm install --omit=dev

# 3. Create .env from example
cp .env.example .env
# Edit .env — set POWER_AUTOMATE_FLOW_URL, API_KEY, ALLOWED_ORIGINS

# 4. Run with PM2 (keeps it alive after reboot)
npm install -g pm2
pm2 start src/server.js --name freight-api
pm2 save
pm2 startup   # follow the printed command to enable on boot

# 5. Serve frontend
# Option A1: put frontend/index.html behind nginx
# Option A2: use VS Code Live Server for a quick internal demo
```

### Option B — Docker (portable, works on any server)

```dockerfile
# backend/Dockerfile
FROM node:20-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
EXPOSE 3001
CMD ["node", "src/server.js"]
```

```bash
docker build -t freight-api .
docker run -d --env-file .env -p 3001:3001 --name freight-api freight-api
```

### Access restriction options

| Layer | Approach | Effort |
|-------|----------|--------|
| **Network** | Bind the API to a specific NIC (`0.0.0.0` → `192.168.x.x`) so it's unreachable from the internet | Low |
| **Firewall** | Windows Firewall / iptables rule: only allow port 3001 from known IP ranges | Low |
| **VPN** | Require users to be on the corporate VPN | Medium |
| **API key** | Already implemented — set a strong key in `.env` | Done |
| **Basic Auth** | Add `express-basic-auth` if you want a browser login prompt | Low |
| **LDAP/AD SSO** | Use `passport-ldapauth` for Windows domain auth | Medium |

---

## Next Improvements

1. **Rate limiting** — add `express-rate-limit` to prevent Flow quota exhaustion
2. **Response caching** — cache the Flow response for N minutes (avoid hitting Flow on every refresh)
3. **Export to Excel** — add a `/api/freight/export` route that returns XLSX using `exceljs`
4. **Pagination** — return data in pages if record count grows large
5. **Column filters/sorting** — add client-side filtering by transportadora, destino, date range
6. **CI/CD** — GitHub Actions pipeline: lint → test → deploy to internal server via SSH
7. **HTTPS** — put nginx with a self-signed cert (or Let's Encrypt if internet-facing) in front of the Node server
8. **Audit log** — log which user (IP / API key fingerprint) fetched data and when
