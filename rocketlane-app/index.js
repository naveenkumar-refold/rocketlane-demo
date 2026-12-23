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
    name: "jiraAdminEmail",
    label: "Jira admin email",
    description: "Email of a Jira user with the Jira Administrators permission. The app creates the Jira webhook that sends Jira changes to Refold (Jira settings → System → Webhooks) as this user.",
    type: "TEXT",
    required: true,
  },
  {
    name: "jiraAdminApiToken",
    label: "Jira admin API token",
    description: "That user's Atlassian API token (id.atlassian.com → Security → API tokens). Stored securely; used only for the webhook.",
    type: "TEXT",
    required: true,
    secure: true,
  },
];


module.exports = {
  version: "0.3.14",
  widgets,
  serverActions,
  eventHandlers,
  installationFields,
};
