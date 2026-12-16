# UI guidelines (stage 6 refresh)

The first UI copied the Rocketlane screenshots pixel for pixel, including dozens of controls that do nothing. Stage 6 keeps the **idea** of the product (projects, phases, tasks, a task pane, settings, and the Advanced Jira integration), but makes it feel alive and keeps only what works.

## 1. The one rule

**Every visible control must do something real.** A button, tab, icon, menu item, filter or link that has no behaviour gets removed. Don't disable it or leave it as a placeholder. The same goes for cards that show static fake content. If a screen would be empty after pruning, remove the screen and its route.

The product exists to exercise three things. Everything on screen should serve one of them:

1. **Work management:** projects, phases, tasks and subtasks, fields, templates and team. This is the data that syncs and that the API exposes.
2. **Advanced Jira:** connect, map, link, sync, logs and per-object controls.
3. **Developer surface:** API keys, webhooks, automations, delivery logs and the dev panel.

## 2. What stays and what goes

| Area | Keep | Remove |
|---|---|---|
| Global nav | Home, Projects, Tasks, Templates, **Integrations (Advanced Jira)**, Settings, Dev panel; the user menu | Search, Notifications, Dashboards, Customers, People, What's new, Help (no behaviour) |
| Project tabs | Overview, Plan (board + timeline), List, Board | Financials, Spaces, Chat, Project updates, Form responses, All files, Sheets, the ⋮ overflow, the header eye and sliders icons if they do nothing |
| Project settings | General, Team, Jira | Visibility, Slack |
| Settings | Integrations, API keys, Webhooks, Automations, Project fields, Task fields | Every other entry in the settings nav, plus `GenericSettingsScreen` and the `*` catch-all inside settings |
| Integrations page | The Refold project itself: header, its apps (the Jira card, tagged "Advanced sync", has "Set up sync" to `/settings/integrations/jira`), config fields and workflows; links to Webhooks and API | The grid of static third-party cards; the old static "Jira" page (`JiraExistingScreen`) and its route |
| Task pane More actions | Items that change data: milestone, at risk, private, move to phase, duplicate, follow, delete, and the Jira items | Add task to sprint, Rearrange tasks, Request approval, Add spotlight, Manage followers (unless it works), anything disabled |
| Task pane | Title, assignees, dates, status, description, private note, subtasks, dependencies, Additional info fields, Jira section, conversations | "Add attachment", "Add form", header icons that do nothing |
| Overview | KPIs, phase progress, project info, project hours | Business goals and Customer portal cards (static) |
| New project | Basic info form | Tabs with no behaviour |
| Templates | Template list and the editor's list view | Timeline and Dynamic views ("not available"), client-only folders if they don't persist |
| Plan / List / All tasks | Views and filters that filter | Budget, Responsible, saved-view sections that are always empty ("My saved views", "Shared views"), column/export icons with no behaviour |
| Dev-only | Dev panel at `/__dev` | `/__gallery` and `screens/gallery/**` |

Check every screen yourself. The table names the known cases, but the rule in §1 decides.

## 3. Visual direction

The aim is calm, modern and colourful where colour carries meaning. Think Linear or Height rather than an enterprise grid.

- **Canvas:** a soft neutral background (`--bg: #f6f7f9`). Content sits in white **cards** with a 12px radius, a 1px `#eceef2` border and a very soft shadow. Drop the grey stage with one giant white panel.
- **Accent:** a single brand accent, indigo `--accent: #5b5bd6` (hover `#4a4ac4`, soft `#eef0ff`), for primary buttons, active nav, focus rings, links and selected states. Primary buttons are accent-filled, not black. Secondary buttons are white with a border. Ghost buttons are for toolbars. Buttons are colour-coded by meaning, see §3a.
- **Status colours carry meaning everywhere:** To do is slate `#64748b`, In progress is blue `#3b82f6`, Blocked or at risk is amber `#f59e0b`, Done is green `#16a34a`, Overdue is red `#e5484d`. Use them as soft pills (tinted background, darker text) and as small dots or rings.
- **Phases** get a stable colour from a 6-colour palette (by phase position): `#6366f1 #0ea5e9 #10b981 #f59e0b #ec4899 #8b5cf6`. Use it on phase chips, board column tops and timeline bars.
- **Typography:** system UI stack. 13–14px body, page titles 22px semibold, section titles 15px semibold, muted text `#6b7280`. Use tabular numbers for metrics.
- **Density:** comfortable. Rows are 44px. Use generous gaps (16–24px) between cards.
- **Avatars:** coloured initials (stable colour per user) with stacked overlap.
- **Motion:** short (120–180ms) transitions on hover, on panes and drawers sliding in, and on menus. Show skeleton loaders while data loads, not a blank screen.
- **Empty states:** a tinted icon in a circle, one line of explanation and the primary action. No dead illustrations.
- **Feedback:** every mutation shows a toast ("Task moved to Done"), and errors show the server's message.
- **Icons:** lucide-react only, 16px in UI and 18px in nav.

### 3a. Button colours

Use the `variant` prop of `ui/Button`; never restyle a button per screen.

| Variant | Look | Use for |
|---|---|---|
| `primary` | indigo fill | The main action of a view: Connect, Save, Create, Continue |
| `success` | green fill | Positive confirmations: Add connection, Push to Refold, a passing Test connection |
| `warning` | amber tint, dark amber text | Reconnect and other "needs attention" actions |
| `danger-outline` | white, red text and border | Destructive actions in lists and toolbars: Disconnect, Unlink, Delete |
| `danger` | red fill | The confirming button of a destructive dialog |
| `secondary` | white with border | Cancel, Configure, Retry and other neutral actions |
| `ghost` / `link` | no chrome | Toolbars and inline text actions |

Rules: one filled button per view or dialog footer; icons (lucide, 13-16px) help scanning (Plug for Connect, RefreshCw for Reconnect, Unplug for Disconnect, Plus for Add, Settings2 for Configure, UploadCloud for Push). Text contrast meets WCAG AA (4.5:1) in every state, every variant has a visible focus ring plus hover, active and disabled states, and colour is never the only signal (the label always says what the button does).

The Settings second-column nav collapses to a 56px icon rail with a toggle (`rl.settingsNavCollapsed` in localStorage); collapsed items keep their name as `title` and `aria-label`.

## 4. Layout

- **Sidebar** (expanded, 232px, collapsible to icons; the state persists in localStorage): workspace name at top; nav items with icon and label; the active item has an accent-soft background and accent text. Bottom: Settings, Dev panel, user. Under Projects, show the 5 most recent projects as sub-items with their colour dot.
- **Page header:** title (with icon or project avatar), a one-line subtitle, and primary actions on the right. Under it go the tabs (underline style, accent).
- **Project header:** project avatar (customer initial on a coloured square), name, customer, status pill, a progress ring with %, the due date, team avatars, and **a Jira chip when the project is linked** (key and status, linking to the project's Jira settings).
- **Panes:** the task and phase panes slide in from the right over a dimmed backdrop. Keep the two-column task pane (details | conversations).

## 5. Make the core use case visible

- Linked objects show a small **Jira key chip** (blue Jira diamond and key) in lists, board cards, plan cards and the pane. A sync-state dot shows green for synced, amber for skipped and red for failed.
- The Advanced Jira screens use a **stepper** for first-time setup: Connect, then Choose setup, then Map, then Link a project. The current step is highlighted, and finished steps show a check.
- The Logs view uses colour-coded result pills and relative times ("2 min ago"). Failed rows have an inline Retry.
- Home shows "My tasks" and a small "Integration health" card: connection status, linked projects, and errors in the last 24 hours, linking to Logs.

## 6. Engineering rules

- Tokens live in `apps/web/src/tokens.css`. Use variables, not hard-coded colours.
- Shared components live in `apps/web/src/ui/`. Extend them rather than restyling per screen.
- Remove dead code with the UI: routes, screens, CSS, nav entries and unused components. Don't leave orphan files.
- **The Playwright suite (`npm run test:e2e`) must stay green.** If you rename visible text that a spec relies on, update the spec's selector without weakening what it asserts. Prefer adding `data-testid` to fragile spots.
- Server tests, `npm run typecheck` and `npm run build -w apps/web` must stay green.
- Check your screens with `node scripts/screenshot.mjs` (repo root) at 1394×868 and look at them.
