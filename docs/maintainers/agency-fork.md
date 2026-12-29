# Agency fork: what it is and where the work stands

Last updated 2026-12-29.

This repository is a fork of OpenSEO (`every-app/open-seo`) run by an SEO agency. The team signs in, works on many client sites at once, and sends clients reports on the work done and the results. Clients do not sign in. The fork adds automated link building on top of OpenSEO's research, rank tracking and reporting.

This page is the starting point for picking the work back up. It says what is built, what is live, what comes next, and what each next step is waiting on.

## Where things stand

| Piece                                                                                | State                                                                                |
| ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Hosting on Cloudflare at zoeklink.com                                                | Live. Password sign-in, sign-up closed, admin account created.                       |
| Link building part 1: link targets table, page and agent tools                       | Live. Merged in pull request #1 and deployed 2026-12-29.                             |
| Link building part 2: business profile and Synup directory submissions               | Not started. Needs a plan and the Synup API key.                                     |
| Link building part 3: outreach campaigns through Smartlead                           | Not started. Needs a plan, a Smartlead plan with API access, and outreach mailboxes. |
| Link building part 4: weekly check that live links are still live                    | Not started.                                                                         |
| Content writing                                                                      | Not started, not yet designed.                                                       |
| Cloudflare email for client reports, invitations and password resets                 | Not started, not yet designed.                                                       |
| Team setup: invite teammates, one project per client, monthly client report template | Not started.                                                                         |
| Google Search Console and Analytics sign-in                                          | Skipped for now. Needs a Google OAuth client.                                        |
| Google Maps key (local SEO)                                                          | Skipped for now.                                                                     |

The deployed code is `main` at the merge of pull request #1. `main` on the fork is one merge ahead of upstream `main` (`326d0561`).

## What to do first when resuming

1. Sign in at zoeklink.com, open a project, and open **Link building** in the sidebar. Nobody has yet looked at the deployed page while signed in.
2. In a client project, ask the agent to find link prospects. No real agent has followed the updated link prospecting skill, because the OpenRouter key was only added just before the deploy. Check that the targets appear on the page.
3. Invite one teammate as a viewer and confirm they see the table with no Approve button. The viewer role was only simulated during the build.
4. Then plan part 2 from the design record.

## The design

The design record is `docs/maintainers/specs/0025-link-building.md`. In short:

- **Synup** submits and tracks directory listings.
- **Smartlead** sends outreach from a shared pool of mailboxes on separate outreach domains, with one campaign per client. There is no per-client email address.
- **Cloudflare email** carries client reports, invitations and password resets, and receives directory verification mail on the main domain. It is never used for outreach.
- **OpenSEO's built-in agent** finds targets, writes and reviews outreach emails, pushes approved work to Synup and Smartlead, and keeps the table and client reports current.

Rules that hold across all parts:

- Link building exists only on self-hosted installs. On hosted OpenSEO and Every App the page is not found and the tools are not registered.
- No agent tool approves, submits or sends. A team member approves.
- Outreach has a real sender, a signature with a postal address, an opt-out, a do-not-contact list shared across the organization, and daily caps.
- Out of scope for good: bulk creation of free email accounts, captcha breaking, fake identities and mass link posting.

## What part 1 added

- **Table** `link_targets`: one row per project, kind (`directory` or `outreach`) and site. Statuses are `found`, `approved`, `needs_person`, `live` and `declined`.
- **Page** at `/p/<project>/link-building`, after Reports in the sidebar. Members approve in bulk, decline, flag "needs a person", record the live link and keep notes. Viewers read only.
- **Agent tools** `save_link_targets`, `list_link_targets` and `update_link_target`. The agent can change status only on targets that are `found` or `needs_person`, and cannot approve or mark live.
- **Skill** `link-prospecting` now saves targets to the page and replies with counts. It still writes a report when asked or where the page does not exist.
- **Reports** can count targets found, approved and live in a period and list live links.

Where the code lives:

| Layer                                  | Path                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Schema (SQLite and Postgres)           | `src/db/link-building.schema.ts`, `src/db/pg/link-building.schema.ts`                                         |
| Migrations                             | `drizzle/sqlite/0096_daffy_jubilee.sql`, `drizzle/pg/0074_yummy_sir_ram.sql`                                  |
| Shared types and limits                | `src/types/schemas/link-building.ts`                                                                          |
| Service, repository, availability gate | `src/server/features/link-building/`                                                                          |
| Server functions                       | `src/serverFunctions/linkBuilding.ts`                                                                         |
| Agent and MCP tools                    | `src/server/mcp/tools/link-building-tools.ts`, registered in `src/server/mcp/catalog.ts`                      |
| Page                                   | `src/routes/_app/p/$projectId/link-building.tsx`, `src/client/features/link-building/`                        |
| Skill                                  | `.agents/skills/link-prospecting/SKILL.md` (copied to `plugins/openseo/skills/` by `pnpm sync-plugin-skills`) |

Limits: 100 targets per save, 5,000 per project, reason 500 characters, name and contact name 200, notes 2,000, addresses 2,048.

## Known gaps in part 1

Fix before part 3 ships:

- A link marked live by mistake, undone, then won later keeps its first live date, so it lands in the wrong month's report.
- Approving can overwrite a decline made at the same moment.
- Phones hide the page, contact and reason columns, so a member approves without seeing them.

Smaller, open:

- Approving triggers nothing yet; later parts act on it.
- Members cannot add a target by hand. Only the agent can.
- The list tool has no paging past 200 rows, and many long notes can overflow its text limit.
- The contact email has no length cap.
- A trailing-dot host makes a second row. An address with a port and no scheme is refused.
- The public docs page for the link prospecting skill does not mention the new page.
- Postgres and the MCP isolation end-to-end suite were not run against this feature. The three link tools were removed from that suite's matrix on the belief that it runs in hosted mode; that was not confirmed.

The full list is in pull request #1 on the fork.

## What the later parts need

**Part 2, business profile and Synup.** Tables `link_business_profiles` per the design record. One Synup location per client, published to directories, with each directory's live address synced back into `link_targets`. Synup webhooks are signed. Needs the Synup API key in `.env.selfhost`. Also needs a way to receive directory verification mail.

**Part 3, outreach.** Tables `link_campaigns` and `link_suppressions`. A writer model drafts and a reviewer model checks each email. A campaign must be approved again after its template changes. One operator-registered Smartlead webhook with a signing secret records sends, replies, bounces and unsubscribes. Archiving a project pauses its campaign. Needs a Smartlead plan with API access, outreach domains and mailboxes.

**Part 4, live link check.** A weekly job confirms each live link still exists and flags the ones that vanished.

Each part gets its own implementation plan before any code. The part 1 plan is in `tmp/plans/` on the machine that built it (not in Git) and is a good template.

## How this install is run

- **Remotes:** `origin` is the fork, `upstream` is `every-app/open-seo`.
- **Deploy:** `pnpm deploy:selfhost`, run non-interactively with a Cloudflare API token and `CI=1`. Without `CI=1` the deploy tool stops at an interactive prompt and holds a lock that blocks later runs. Never use `wrangler deploy` directly.
- **Configuration:** app settings and provider keys are in `.env.selfhost`; the Cloudflare token is in `.env.cloudflare`. Both are git-ignored and must stay out of Git.
- **Health check:** `/api/health` on the site lists which providers are configured.
- **Keys set:** DataForSEO, OpenRouter. **Not set:** Google OAuth, Google Maps, Synup, Smartlead.

## Merging upstream

The fork will conflict with upstream regularly, mainly in the migration journals, `src/server/mcp/catalog.ts`, `src/server/features/agent/tools.ts`, the link prospecting skill and the plugin manifests.

**Never rename or regenerate the fork's migration files.** The database tracks applied migrations by file name. If upstream adds a migration with the same number, keep the fork's file as it is and give the incoming one a new number. See `sqlite-migrations.md`.

## The rest of the codebase, briefly

OpenSEO is a TanStack Start app on Cloudflare Workers with a D1 database (Postgres optional), written in TypeScript.

- `src/routes/` are the pages and API routes. `src/client/features/` holds the screens by feature: keywords, rank tracking, audit, backlinks, local SEO, AI visibility, reports, dashboard, team, settings and others.
- `src/server/features/` holds the matching back-end features. New back-end work follows server function, then service, then repository.
- `src/db/` holds the schemas, with a SQLite and a Postgres version of each. `drizzle/` holds the migrations for both.
- `src/server/mcp/` is the tool catalog the agent and outside MCP clients use. `src/server/features/agent/` is the in-app agent, which runs on OpenRouter and only inside a chat; it cannot run on a schedule by itself.
- `src/server/workflows/` and `src/audit-worker.ts` hold background jobs and the site audit Worker.
- `.agents/skills/` is the source for agent skills. `plugins/openseo/` is the packaged plugin.
- `docs/maintainers/specs/` holds the design records. `AGENTS.md` holds the engineering and testing rules.
