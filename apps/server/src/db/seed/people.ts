import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema, nextId, ts, T_NOW, type DB, type SeedRefs } from './helpers.js';
import { hashKey } from '../../api/auth.js';

/** Default dev API key, documented in README so testers can call the API right away. */
export const DEV_API_KEY = 'rl-mock-dev-key';

interface P { key: string; first: string; last: string; email: string; type: 'TEAM_MEMBER' | 'PARTNER' | 'CUSTOMER'; company: string; role?: string; perm?: string; color: string; status?: string }

const PEOPLE: P[] = [
  { key: 'shrey', first: 'Shrey', last: 'Jariwala', email: 'shrey.jariwala@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Project Manager', perm: 'Account Admin', color: '#F0616D' },
  { key: 'karthik', first: 'Karthik', last: 'Ramaiah', email: 'karthik.ramaiah@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Implementation Consultant', perm: 'Team Member (Full Access)', color: '#6FCF97' },
  { key: 'rachel', first: 'Rachel', last: '', email: 'rachel@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Customer Success', perm: 'Team Member (Full Access)', color: '#BB6BD9' },
  { key: 'richard', first: 'Richard', last: 'Knox', email: 'richard.knox@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Implementation Consultant', perm: 'Team Member (Full Access)', color: '#2F80ED' },
  { key: 'paul', first: 'Paul', last: '', email: 'paul@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Project Manager', perm: 'Team Member (Full Access)', color: '#F2994A' },
  { key: 'arnav', first: 'Arnav', last: 'Saxena', email: 'arnav.saxena@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Engineer', perm: 'Account Admin', color: '#56CCF2' },
  { key: 'amit', first: 'Amit', last: 'Mishra', email: 'amitmishra@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Engineer', perm: 'Account Admin', color: '#E0B000' },
  { key: 'priya', first: 'Priya', last: 'Raman', email: 'priya.raman@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Engineer', perm: 'Team Member (Full Access)', color: '#EB5757' },
  { key: 'sam', first: 'Sam', last: 'Kumar', email: 'sam.kumar@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Implementation Consultant', perm: 'Team Member (Full Access)', color: '#27AE60' },
  { key: 'safwaan', first: 'Safwaan', last: 'C', email: 'safwaan@refold.example', type: 'TEAM_MEMBER', company: 'refold', role: 'Engineer', perm: 'Team Member (Full Access)', color: '#9B51E0' },
  { key: 'nina', first: 'Nina', last: 'Patel', email: 'nina.patel@partnerco.example', type: 'PARTNER', company: 'PartnerCo', role: 'Implementation Consultant', perm: 'Collaborator', color: '#00A3A3' },
  { key: 'leo', first: 'Leo', last: 'Brandt', email: 'leo.brandt@partnerco.example', type: 'PARTNER', company: 'PartnerCo', role: 'Engineer', perm: 'Collaborator', color: '#C77D2E' },
  { key: 'jordan', first: 'Jordan', last: 'Lee', email: 'jordan.lee@acme.example', type: 'CUSTOMER', company: 'Acme', perm: 'Customer', color: '#4C6EF5' },
  { key: 'maya', first: 'Maya', last: 'Chen', email: 'maya.chen@acme.example', type: 'CUSTOMER', company: 'Acme', perm: 'Customer', color: '#F06595' },
  { key: 'omar', first: 'Omar', last: 'Haddad', email: 'omar.haddad@modert.example', type: 'CUSTOMER', company: 'Modert', perm: 'Customer', color: '#20C997' },
  { key: 'elena', first: 'Elena', last: 'Ruiz', email: 'elena.ruiz@globex.example', type: 'CUSTOMER', company: 'Globex', perm: 'Customer', color: '#FD7E14', status: 'INVITED' },
];

const COMPANIES: Array<{ key: string; name: string; url?: string; owner: string; account?: boolean }> = [
  { key: 'refold', name: 'refold', owner: 'shrey', account: true },
  { key: 'PartnerCo', name: 'PartnerCo', url: 'https://partnerco.example', owner: 'shrey' },
  { key: 'Acme', name: 'Acme', url: 'https://acme.example', owner: 'karthik' },
  { key: 'Modert', name: 'Modert', url: 'https://modert.example', owner: 'rachel' },
  { key: 'Globex', name: 'Globex', url: 'https://globex.example', owner: 'priya' },
  { key: 'Sally Supervisor', name: 'Sally Supervisor', url: 'https://sallysupervisor.example', owner: 'shrey' },
];

export async function seedPeople(db: DB, refs: SeedRefs) {
  const created = ts(2026, 1, 5);
  // Companies first (owners are set after the users exist).
  for (const c of COMPANIES) {
    const id = await nextId(db);
    refs.companies[c.key] = id;
    await db.insert(schema.companies).values({
      id, name: c.name, url: c.url ?? null, visibility: 'EVERYONE', isAccountCompany: !!c.account, createdAt: created, updatedAt: created,
    });
  }
  for (const p of PEOPLE) {
    const id = await nextId(db);
    refs.users[p.key] = id;
    await db.insert(schema.users).values({
      id, email: p.email, firstName: p.first, lastName: p.last, type: p.type, status: p.status ?? 'ACTIVE',
      roleId: p.role ? refs.roles[p.role] : refs.roles['Customer'], permissionId: refs.roles['perm:' + p.perm],
      companyId: refs.companies[p.company], capacityMinutes: p.type === 'TEAM_MEMBER' ? 2400 : null,
      holidayCalendarId: refs.roles['cal:' + (p.key === 'priya' || p.key === 'amit' || p.key === 'arnav' ? 'India Holiday Calendar' : 'US Holiday Calendar')],
      avatarColor: p.color, createdAt: created, updatedAt: created, createdBy: refs.users.shrey ?? id, updatedBy: refs.users.shrey ?? id,
    });
  }
  for (const c of COMPANIES) {
    await db.update(schema.companies).set({ accountOwnerId: refs.users[c.owner], createdBy: refs.users.shrey, updatedBy: refs.users.shrey }).where(eq(schema.companies.id, refs.companies[c.key]));
  }

  // API keys: the dev key (Shrey) plus two display keys with random, unknown secrets.
  const keys: Array<[string, string, string, number]> = [
    ['Default (mock)', DEV_API_KEY, 'shrey', T_NOW],
    ['Refold', 'rl-' + randomBytes(16).toString('hex'), 'arnav', ts(2026, 10, 7)],
    ['SalesforceIntegration', 'rl-' + randomBytes(16).toString('hex'), 'amit', ts(2026, 12, 11)],
  ];
  for (const [name, key, owner, createdAt] of keys) {
    await db.insert(schema.apiKeys).values({ id: await nextId(db), name, keyHash: hashKey(key), keyPrefix: key.slice(0, 6), userId: refs.users[owner], createdAt });
  }
}
