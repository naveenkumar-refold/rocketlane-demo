// Each resource module calls registerHandlers({ 'operation-id': handler, ... }) / registerList(...).
// Implemented: projects, phases, tasks, users, fields, companies.
// Later stages add: spaces, space-documents, time-entries, time-offs, resource-allocations, budgets,
// rev-rec-configs, invoices (create the module, import it here, and use registerList for list/search operations).
import './projects.js';
import './phases.js';
import './tasks.js';
import './users.js';
import './fields.js';
import './companies.js';
