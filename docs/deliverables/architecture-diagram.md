# BorrowLoop: Architecture diagram

Used in the Demo Day architecture section (1:00–3:00). Script: [demo-day-script.md](demo-day-script.md).

Two lanes: **build time** (where the AI lives) and **runtime** (the app, which makes no AI calls). Paste into the slide as Mermaid, or render it at mermaid.live and export a PNG.

```mermaid
graph LR
  subgraph BUILD["Build time: where AI fits"]
    direction LR
    CC["Claude Code<br/>CLAUDE.md + 4 docs"] --> GUARD["Hooks · Skills · Subagents<br/>Playwright / GitHub MCP"]
    GUARD --> HUMAN["Human commits<br/>(all Git by people)"]
    HUMAN --> GH["GitHub PR<br/>/review-pr + human review"]
    GH --> CI["GitHub Actions<br/>lint · type-check · build"]
  end

  subgraph RUN["Runtime: no AI calls"]
    direction LR
    U["Browser<br/>React 19 Server + Client Components"] --> PX["proxy.ts<br/>sign-in redirect (UX only)"]
    PX --> SA["Server Actions + Route handlers<br/>Next.js 16 App Router"]
    SA --> G["Auth + Zod + guards<br/>member / admin / owner / participant"]
    G --> DAL["Data access layer<br/>scoped queries (Prisma)"]
    DAL --> DB[("PostgreSQL")]
    SA --> CLD["Cloudinary<br/>item photos"]
    SA --> AUTH["Auth.js<br/>Google OAuth"]
    VERCEL["Vercel hosting<br/>+ daily cron 08:00"] -->|loan reminders| SA
    U -. "chat poll every 3 s" .-> SA
  end

  CI -->|deploy| VERCEL
```

What each box backs up, in case of questions:

| Box | Where it lives |
| --- | --- |
| `proxy.ts` | `src/proxy.ts`. Optimistic redirect only. Every page and action checks again on the server. |
| Guards | `src/server/auth/guards.ts`, `community-access.ts` |
| Data access layer | `src/server/dal/*`. Every query filters by the user's membership in the query itself. |
| Pure domain logic | `src/server/domain/*`: loan state machine, date overlap, trust score, search parsing |
| Upload check | `src/server/images/validate-upload.ts`. JPEG/PNG by magic bytes, under 5 MB, before Cloudinary. |
| Chat polling | `GET /api/c/<communityId>/requests/<requestId>/messages?after=<id>` |
| Reminders | `vercel.json` cron → `/api/cron/loan-reminders` |
| CI | `.github/workflows/ci.yml`: lint, type-check, build |
