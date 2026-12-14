// Each resource module calls registerHandlers({ 'operation-id': handler, ... }) / registerList(...).
// Implemented: every operation (projects, phases, tasks, users, fields, companies, time entries, time-offs, allocations, spaces, space documents, budgets, rev-rec configs, invoices).
// Later stages add: spaces, space-documents, time-entries, time-offs, resource-allocations, budgets,
// rev-rec-configs, invoices (create the module, import it here, and use registerList for list/search operations).
import './projects.js';
import './phases.js';
import './tasks.js';
import './users.js';
import './fields.js';
import './companies.js';
import './time-entries.js';
import './time-offs.js';
import './resource-allocations.js';
import './spaces.js';
import './space-documents.js';
import './budgets.js';
import './rev-rec-configs.js';
import './invoices.js';
