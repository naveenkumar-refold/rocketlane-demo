// Rocketlane Marketplace app manifest (CommonJS; `rli build` bundles it with webpack into rli-dist/rli-server.js).
// The server code is apps/server/src/rl-app, prebuilt by `npm run build:rl-app` (repo root) into server-actions/lib/jira-server.cjs.
const { jiraApi, onAppInstall, onAppUninstall } = require("./server-actions/jira-api");

const widgets = [
  {
    location: ["left_nav"],
    identifier: "jira-settings",
    name: "Jira",
    description: "Connect Jira and set up how projects, phases, tasks and fields sync",
    icon: "widgets/public/icon.svg",
    entrypoint: { html: "dist/index.html" },
  },
  {
    // A "Jira" tab in each project: link the project to its own Jira space and set up its mapping, when the workspace uses
    // "Each project connects to its own space". Same bundle; the entry tells the two apart by widgetId.
    location: ["project_tab"],
    identifier: "jira-project",
    name: "Jira",
    description: "Link this project to its own Jira space and set up how it syncs",
    icon: "widgets/public/icon.svg",
    entrypoint: { html: "dist/index.html" },
  },
];

const serverActions = [
  {
    name: "jiraApi",
    description:
      "The Jira settings API: payload { method, path, body? } for /app/refold/jira/*, /app/refold/applications* and /app/rl/*; returns { status, body }.",
    run: jiraApi,
  },
];

const eventHandlers = {
  onAppInstall: { run: onAppInstall },
  onAppUninstall: { run: onAppUninstall },
};

const installationFields = [
  {
    name: "refoldApiKey",
    label: "Refold API key",
    description: "Org API key of your Refold workspace (starts with pk for production or tk for test). Stored securely.",
    type: "TEXT",
    required: true,
    secure: true,
  },
  {
    name: "refoldBaseUrl",
    label: "Refold base URL",
    description: "Base URL of the Refold API.",
    type: "TEXT",
    required: false,
    defaultValue: "https://app.refold.ai",
  },
  {
    name: "refoldProject",
    label: "Refold project",
    description: "ID or name of the Refold project that holds the Jira integration's config fields and workflows.",
    type: "TEXT",
    required: false,
    defaultValue: "Rocketlane - Jira Integration",
  },
  {
    name: "refoldLinkedAccountId",
    label: "Refold linked account ID",
    description:
      "Optional. The Refold linked account that holds this workspace's Jira connection. Leave empty to use rl-<your Rocketlane account id>, created on install.",
    type: "TEXT",
    required: false,
  },
  {
    name: "rocketlaneApiKey",
    label: "Rocketlane API key",
    description:
      "Optional. A Rocketlane API key (Settings → API), so project owners can link an existing Jira work item: the app saves it in the project field \"Jira Work Item ID\". Stored securely.",
    type: "TEXT",
    required: false,
    secure: true,
  },
  {
    name: "rocketlaneApiBaseUrl",
    label: "Rocketlane API base URL",
    description: "Base URL of Rocketlane's API (https://api.eu.rocketlane.com/api for the EU region).",
    type: "TEXT",
    required: false,
    defaultValue: "https://api.rocketlane.com/api",
  },
  {
    name: "jiraWebhookUrl",
    label: "Jira webhook URL",
    description:
      "Where Jira sends its events (e.g. your Refold sync workflow's webhook trigger). Put {linkedAccountId} (or YOUR-LINKED-ACCOUNT-ID) where the linked account id goes. Empty: no webhook is created. Needs the Jira admin email and API token below.",
    type: "TEXT",
    required: false,
  },
  {
    name: "jiraWebhookJql",
    label: "Jira webhook JQL",
    description: "Which issues the webhook covers, e.g. project = KAN. Empty: every issue in every space.",
    type: "TEXT",
    required: false,
  },
  {
    name: "jiraAdminEmail",
    label: "Jira admin email",
    description: "Email of a Jira user with the Jira Administrators permission. The app creates the Jira webhook (Jira settings → System → Webhooks) as this user.",
    type: "TEXT",
    required: false,
  },
  {
    name: "jiraAdminApiToken",
    label: "Jira admin API token",
    description: "That user's Atlassian API token (id.atlassian.com → Security → API tokens). Stored securely; used only for the webhook.",
    type: "TEXT",
    required: false,
    secure: true,
  },
  {
    name: "jiraSiteUrl",
    label: "Jira site URL",
    description: "e.g. https://your-company.atlassian.net. Empty: the site of the Jira connection.",
    type: "TEXT",
    required: false,
  },
];


module.exports = {
  version: "0.3.8",
  widgets,
  serverActions,
  eventHandlers,
  installationFields,
};
