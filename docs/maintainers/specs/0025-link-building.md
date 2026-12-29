# Link building

## Status

Proposed.

## Why

An agency runs OpenSEO for many clients and only its own team signs in. Today the agent can research link prospects, but the result is a one-off report: nothing remembers a prospect afterwards, nothing submits or sends, and nothing shows a client what was done. The team wants directory listings and outreach to run with little manual work per client, and wants the work and its results to appear in client reports.

## Goals

- One place per project that holds every link target and where it stands.
- Directory listings submitted and tracked through Synup.
- Outreach emails written, reviewed, sent, followed up and tracked through Smartlead.
- Links that go live are detected without anyone checking by hand.
- A client report can state what was found, submitted, sent and won in a period.

## Non-goals

- Finding prospects on a schedule. Prospecting starts from a chat with the agent, because the agent cannot run without a signed-in member.
- Creating mailboxes or domains. The sending mailboxes are bought, warmed and capped in Smartlead.
- Filling in directory forms in a browser. Directories outside Synup's network go to a person.
- A sender address per client. Outreach comes from a shared pool under the agency's name.
- Emailing reports, invitations or password resets. That is a separate change.
- The multi-tenant hosted app and Every App. One install is one agency, with one Synup account, one Smartlead account and one sender pool, so the feature exists only on a self-hosted install. That also means none of its model or backlink calls pass through hosted credit checks.

## Anti-goals

- Anything is sent or submitted before a member approved it.
- Someone who opted out, bounced or was marked do-not-contact is emailed again, for any client.
- A listing is submitted with business details nobody confirmed.
- An email hides who is writing or which business it is for.

## What it does

- Each project has a Link building page with a table of targets. A target is a directory listing or an outreach prospect, with its site, contact, the reason it is relevant, its status and its live link.
- The agent's link-prospecting workflow saves what it finds to this table. It no longer ends in a report.
- Each project has a business profile: name, address, phone, website, category and description. It can be prefilled from the project's Google Business Profile lookup. A member confirms it once and either picks the client's existing Synup location or creates a new one. That confirmation submits the business to Synup's directory network. Saving a later edit publishes it again.
- Each project has one outreach campaign: an email template with follow-ups, a signature, and a limit on new contacts per day. The signature names the person writing, the agency and its postal address, and a campaign cannot be approved without it. A member approves the campaign and the targets to contact. From then on the app writes each email, has a second model review it, hands it to Smartlead, and tracks what happens. Targets found later wait until a member approves them, which can be done for many at once.
- Editing the template, follow-ups or signature returns the campaign to unapproved. No new contact is added until a member approves it again. The daily limit can change freely. A member can pause a campaign at any time, which stops sending and leaves queued targets queued.
- A member can mark a target do-not-contact, for its address or its whole site. That applies to every project in the organization.
- Statuses move by themselves: a directory listing from submitted to live, failed or needs a person; an outreach target from found to approved, queued, sent, replied, and then live, declined, bounced or unsubscribed.
- A "needs a person" filter collects what automation could not finish: a directory outside Synup, a listing Synup says needs action, an email the reviewer rejected twice, a target with no contact.
- Viewers see the page and cannot change it. Approving a campaign or a business profile needs the right to work in the project.
- Reports can include a link building section with counts and the links won in a period.

## How it works

**Where it runs.** The page, tools, workflow and webhook are absent when the app runs as the hosted service or under Every App.

**Providers.** Synup and Smartlead each have one API key for the whole install, read like the other optional provider keys. Without a key, that half of the page says it is not configured. A project's Synup location and Smartlead campaign are stored as indexed columns, so provider callbacks resolve a project from an ID OpenSEO stored, never from one in the payload.

**Data.** `link_targets` has one row per project and site, with its kind, URLs, contact and the page the contact was found on, status, provider IDs, the drafted subject and opening, and a timestamp for each step it has passed. Those timestamps are what a report counts. A project cannot hold the same site twice for the same kind. `link_business_profiles` and `link_campaigns` have one row per project. `link_suppressions` belongs to the organization and holds addresses and domains that must not be contacted.

**Agent tools.** Three tools join the shared catalog, so the in-app agent and MCP clients both get them: save targets, list targets with counts by status and period, and update a target's notes or mark it declined. No tool approves, submits or sends. Only a member's click does, as with website changes.

**Directories.** Confirming the business profile links the chosen Synup location, or creates one outside any Synup client, and queues publishing. A sync then reads the location's directories and writes one directory target per publisher, with Synup's status and live URL. A listing counts as live when Synup returns its URL.

**Writing and review.** For each approved outreach target a background step makes two model calls through OpenRouter. The first writes a subject and a short personal opening from the project's positioning and what is known about the target's page. The second, a different model, checks it against fixed rules: it names the sender and the client, makes no false claim, fits the target, and reads as written to one person. A rejected draft is rewritten once with the reviewer's reasons. A second rejection sends the target to a person. Each role has its own model setting and defaults to the agent's model. The writer and reviewer are given the campaign's signature and the client's name, so the opening cannot contradict who is writing. The template, not the model, is what puts the sender, the client and the opt-out line in every email.

**Sending.** The campaign's first step is a shared template with the subject and opening as merge fields, followed by the campaign's pitch, signature and an opt-out line. Follow-ups are shared steps. The app adds each reviewed target to the Smartlead campaign as a lead with its merge fields. A target is claimed before it is pushed and marked with the lead's ID after, so a retry cannot add it twice. Smartlead's own block and unsubscribe lists stay on, and they cover every campaign on the account, so a contact who unsubscribes from one client's emails stops receiving another's. The app also checks `link_suppressions` when a target is approved and again before it is pushed. Pace is Smartlead's: the campaign's schedule and new contacts per day, and each mailbox's daily limit.

**Tracking.** Smartlead calls a webhook for sent, replied, bounced and unsubscribed. The operator registers one webhook for the whole Smartlead account, turns on its signing secret, and gives the secret to the app. Smartlead signs in the standard-webhooks scheme the app already verifies for other senders. The handler verifies the signature against the raw body, ignores repeats, and updates the target. With no secret configured it refuses every call. A bounce or unsubscribe also writes a suppression for that address. A declined target is not a suppression: the site said no to one client. The webhook is served only where the app handles its own sign-in. In every mode a daily sync reads the same state from Smartlead, so nothing depends on the webhook arriving. Synup is read by the same sync.

**Live links.** Once a week, for each project with open outreach targets, the app reads the project's backlinks, including low-quality ones and lost ones, and matches them to targets by site. A match marks the target live and records the linking page. When the backlink index has nothing for a target that replied, the app fetches the target's page and looks for a link to the project. That fetch goes through the same public-address checks as a crawl, on every redirect.

**When a project ends.** Archiving or deleting a project pauses its Smartlead campaign, so no follow-up goes out for a client who has left. The Synup location is left alone, because archiving it takes the client's listings down, and that is the operator's decision to make in Synup.

**Scheduling.** A project's campaign row carries its next sync time. The existing five-minute trigger claims due rows and starts a workflow per project, the way rank checks do.

**Reports.** A report is HTML the agent writes once. The list tool gives it the counts and links for the period, and the report guidance describes the section. Nothing in the report renderer changes.

## Alternatives considered

- Keeping the one-off prospecting report: nothing to build, but no status, no sending and nothing to show a client.
- Sending through mailboxes the app drives itself: lower running cost, but warm-up, pacing, follow-ups, reply detection and opt-outs all become code to write and keep working.
- Sending through an email service built for apps: simplest to connect, but those services allow only mail the recipient expects, and outreach to someone new is not that.
- A sender address per client: reads as the client's own voice, but adds mail setup for every client and does not change how many mailboxes the volume needs.
- Filling in directory forms with a cloud browser: reaches directories Synup lacks, but forms change, many ask for a captcha or an emailed code, and each failure needs a person anyway.
- Letting the agent send from the chat: less to build, but a model would decide what counts as approval, and text on a prospect's page could talk it into sending.
- Approving every email: safest, but it does not hold up across many clients. Approving the campaign and the list keeps a person in charge of who is contacted and what is said.
- One model writing with no review: half the model cost, but the email goes out unread by anyone.
- Relying on webhooks alone: faster updates, but they cannot reach an install that sits behind another login, and a missed call would leave a status wrong for good.
- Checking each target's page directly instead of the backlink index: sees a new link sooner, but means fetching many third-party pages every week. It is kept as the second check.

## Left to the builder

- Column types and index names, the page's layout within Optic, and the exact status list.
- How long a merge field Smartlead accepts. If the opening does not fit, split it across fields.
- Smartlead's field for new contacts per day, and whether its status call takes `START` or `ACTIVE`. Its guides and reference disagree.
- Whether Synup needs a country and category on create, which its docs state two ways, and how opening hours are set. Hours can wait for a later change.
- Which Smartlead mailboxes a campaign uses. Default to every mailbox on the account that is not suspended.
- How often the daily sync runs for a project with nothing open.
