// The Jira server action and lifecycle handlers, from the prebuilt bundle of apps/server/src/rl-app (npm run build:rl-app).
const lib = require("./lib/jira-server.cjs");

module.exports = { jiraApi: lib.jiraApi, onAppInstall: lib.onAppInstall, onAppUninstall: lib.onAppUninstall, refreshJiraWebhook: lib.refreshJiraWebhook };
