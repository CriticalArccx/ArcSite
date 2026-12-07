/**
 * Pre-Arc core: the task/decision catalogue and every rule that turns the PIM answers into a
 * schedule (which tasks are needed, their status, working-day dates back from SR-0, owners,
 * proof rules and Google Workspace automations).
 *
 * This file is deliberately self-contained (no imports) and framework-free, because the SAME file
 * is used in two places:
 *   - the browser:  src/pages/arcapp/prearc/core.ts (the original)
 *   - the server:   supabase/functions/prearc-automations/core.ts (a verbatim copy, so the Edge
 *                   Function can work out recipients, due dates and digests from the stored data
 *                   instead of trusting the browser)
 * After changing it, copy it over:  cp src/pages/arcapp/prearc/core.ts supabase/functions/prearc-automations/core.ts
 *
 * Ported from the "ArcSite — ArcLab redesign" PreArc screen (DATA.items, needed(), status(),
 * shift(), AUTO_RULES ...). Task ids are the task names, exactly as in the design, because they
 * are also the keys stored in Supabase (arcapp_prearc_tasks.task_id etc.).
 */

// ---------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------

export type Item = {
  id: string
  /** Owner groups (keys of WHO). */
  who: string[]
  /** Workstream / flow-chart lane. */
  ws: string
  /** What it waits on (task or PIM item ids). */
  blk: string[]
  /** Conditional dependencies: blocker id → a human description. "is no" / "don't host" means the
   * dependency keeps this task only when that decision is answered No. */
  cond?: Record<string, string>
  decision?: boolean
  /** Answered at the Project Initiation Meeting rather than worked as a task. */
  pim?: boolean
  /** Happens after SR-0 (start counts forward instead of back). */
  post?: boolean
  /** Working days. */
  dur?: number
  /** Working days before SR-0 the task starts (after SR-0 for post tasks). */
  start?: number
  /** On the critical path. */
  crit?: boolean
  anchor?: boolean
  /** A client-requirement option switched on in the "Client-specific requirements" card. */
  clientOpt?: boolean
  /** Generated "Ask later" follow-up: the decision it follows up. */
  follow?: string
  /** Generated client requirement task. */
  req?: boolean
  /** Generated safety gear / equipment / office supply task: the GEAR key. */
  gear?: string
}

export type Answer = 'yes' | 'no' | 'later'
export type Member = { name: string; email?: string }
export type TaskStatus = 'doing' | 'done'
export type ProofKind = 'text' | 'link' | 'code' | 'auto'

/** Per-task settings, one row per task in arcapp_prearc_tasks. Null/undefined = default. */
export type TaskSettings = {
  status?: TaskStatus | null
  assignee?: string | null
  autoOff?: boolean | null
  proofRequired?: boolean | null
  proofType?: ProofKind | null
  proofLabel?: string | null
}

/** A note or a proof-of-completion entry (arcapp_prearc_entries). */
export type Entry = { id: string; taskId: string; kind: 'note' | 'proof'; text: string; link: string; code: string; by: string; at: string }

/** One automation run (arcapp_prearc_runs), written only by the prearc-automations function. */
export type AutoRun = {
  id: string
  taskId: string | null
  rule: string
  service: string
  /** sent = Google did it · manual = someone still has to finish it by hand · failed · skipped */
  outcome: 'sent' | 'manual' | 'failed' | 'skipped'
  summary: string
  recipients: string
  detail: string
  runBy: string
  at: string
}

export type PreArcState = {
  ans: Record<string, Answer>
  /** Questions that were once marked "Ask later" (their follow-up task stays on the board). */
  asked: Record<string, boolean>
  sr0: string
  kick: string
  team: string
  reqs: string[]
  members: Record<string, Member[]>
  gear: Record<string, string[]>
  /** "Always on" automations switched off. */
  stdOff: Record<string, boolean>
  tasks: Record<string, TaskSettings>
  notes: Record<string, Entry[]>
  proofs: Record<string, Entry[]>
  runs: AutoRun[]
  config: { driveFolder: string; rtftTemplate: string }
}

export function emptyState(): PreArcState {
  return { ans: {}, asked: {}, sr0: '', kick: '', team: '', reqs: [], members: {}, gear: {}, stdOff: {}, tasks: {}, notes: {}, proofs: {}, runs: [], config: { driveFolder: '', rtftTemplate: '' } }
}

// ---------------------------------------------------------------------------------------------
// Groups (WHO), roles and constants
// ---------------------------------------------------------------------------------------------

export const PIM = 'Project Initiation Meeting (PIM)'
export const EXT = 'External Team (Client/GC/etc.)'
export const CLIENT_Q = 'Client specific requirements? (not already covered)'
export const LP_Q = 'LaunchPad app to be used?'

/** Group key → [short label, colour]. */
export const WHO: Record<string, [string, string]> = {
  [PIM]: ['PIM', '#3e6a8a'],
  PreCx: ['PreCx', '#46744f'],
  'PreCx Lead': ['PreCx Lead', '#2f5d3a'],
  'Site team': ['Site team', '#9a7220'],
  'PreCx Liaisons': ['PreCx Liaisons', '#6f5585'],
  'ArcTech Lead': ['ArcTech Lead', '#3d4f9a'],
  'ArcTech Champion(s)': ['ArcTech Champions', '#2c7873'],
  [EXT]: ['External (Client/GC)', '#a2483a'],
}
export const whoLabel = (w: string): string => (WHO[w] ? WHO[w][0] : w)
export const whoColor = (w: string): string => (WHO[w] ? WHO[w][1] : '#888888')

export const ROLE_DESC: Record<string, string> = {
  [PIM]: 'The Project Initiation Meeting. Scope decisions, key dates and the initial team are settled here, and the answers decide which pre-arc tasks happen.',
  'PreCx Lead': 'Leads the pre-commissioning effort for the project. Names the PreCx team at the PIM, follows up on anything marked Ask later, and reviews key outputs such as the Cx Plan.',
  PreCx: 'The pre-commissioning team that gets the project ready before arrival: builds the asset list, localizes checklist and test templates, sets up the Cx software, LaunchPad, BlueBeam and ArcSite, and names the other groups.',
  'Site team': 'The commissioning personnel who will be on site. They help load drawings and specs, review the asset list and templates, and pick up the work once they arrive.',
  'PreCx Liaisons': 'Site personnel who work closely with the PreCx team. They facilitate procedures such as the external review meetings and handle hand-offs from PreCx to site members.',
  'ArcTech Lead': 'Leads ArcTech on the project. Picks the ArcTech Champions, gets client access such as API keys, and owns the Gemini and GEM tools.',
  'ArcTech Champion(s)': 'The technical experts on site. They make sure the tools and technology are used correctly and that procedures are followed with them, including setting up the ArcSite teams and training site staff.',
  [EXT]: 'The client, GC and other outside parties. They review deliverables such as the asset list, templates and SOPs, and provide schedules and access. Listed as contacts only; they are not assigned tasks.',
}

/** Groups listed as contacts only (email addresses, never assigned tasks). */
export const CONTACT_ONLY = [EXT]
/** Groups nobody has to be named for. */
export const OPTIONAL_GROUPS = [EXT]

/** Text questions answered on the checklist → the state field holding the answer. */
export const TEXTQ: Record<string, 'team' | 'sr0' | 'kick'> = {
  'Who are the initial site team members?': 'team',
  'When will personnel be fully on site?': 'sr0',
  'When is the QCx Site Kickoff?': 'kick',
}

/** "Assign X team members" PIM items → the group they name. */
export const ASSIGN_PIM: Record<string, string> = {
  'Assign PreCx team members': 'PreCx',
  'Assign Site team members': 'Site team',
  'Assign PreCx Liaisons team members': 'PreCx Liaisons',
  'Assign ArcTech Lead team members': 'ArcTech Lead',
  'Assign External (Client/GC) team members': EXT,
}

/** Safety gear / equipment / site office supplies: each chosen item becomes its own task. */
export type GearCat = { key: string; q: string | null; inTask?: string; gen: string; verb: string; suffix?: string; title: string; sub: string; presets: string[] }
export const GEAR: GearCat[] = [
  {
    key: 'safety', q: 'Does safety gear need to be ordered?', gen: 'Order safety gear', verb: 'Order', title: 'Safety gear to order',
    sub: 'Pick from the list or add a site-specific item. Each item becomes a task for PreCx and PreCx Liaisons.',
    presets: ['Lanyards', 'Safety vests', 'Hard hats', 'Gloves', 'Safety glasses', 'Hearing protection', 'Harnesses'],
  },
  {
    key: 'equip', q: 'Does other equipment need to be bought / delivered to site?', gen: 'Buy and deliver site equipment', verb: 'Buy and deliver', title: 'Equipment to buy or deliver to site',
    sub: 'Pick from the list or add a site-specific item. Each item becomes a task for PreCx and PreCx Liaisons.',
    presets: ['Tablets', 'Two-way radios', 'Label printer', 'Ladders', 'Thermal imaging camera', 'Multimeters'],
  },
  {
    key: 'office', q: null, inTask: 'Determine additional supplies for the site office', gen: 'Deliver additional supplies to the site office', verb: 'Deliver', suffix: ' to the site office', title: 'Supplies for the site office',
    sub: 'Based on the space agreed with the client. Each item becomes a delivery task for PreCx and PreCx Liaisons.',
    presets: ['Desks and chairs', 'Printer and paper', 'Wi-Fi / network equipment', 'Monitors', 'Whiteboard', 'Refrigerator', 'Coffee maker', 'First aid kit', 'Trash and recycling bins'],
  },
]

/** Tasks that build something need proof of completion by default. */
export const BUILD_RE = /^(Build |Develop |Set up |Convert |Program |Localize |Gather |Upload |Make |Fill out |Create |CHK\/TST Instance Creation|Gemini LM|Asset Attribute Collection Gemini|Submittal Reviewer GEM|ArcSite Submittal Review|ArcSite Attribute Collector OCR|BlueBeam Site |CxAlloy project creation|LaunchPad setup|LaunchPad API Sheet|Tamper Seal SOP (Development|Publish|Internal Corrections|External Corrections)|External Asset List Corrections|Enter Bridge upload|Get API key)|review edits$|Corrections$/i

export type CodeSpec = { label: string; ph: string; re: RegExp; err: string; fmt: (m: RegExpMatchArray) => string }
/** Tasks whose proof is a code with a fixed format. */
export const PROOF_SPEC: Record<string, CodeSpec> = {
  'BlueBeam Site Session Built': {
    label: 'BlueBeam Session ID', ph: '123-456-789', re: /^\s*(\d{3})[-\s]?(\d{3})[-\s]?(\d{3})\s*$/,
    err: 'Enter the 9-digit BlueBeam Session ID, like 123-456-789.', fmt: (m) => m[1] + '-' + m[2] + '-' + m[3],
  },
}

export type Service = 'Chat' | 'Gmail' | 'Calendar' | 'Drive' | 'Sheets'
/** Google Workspace automations: [match, service, what it does, trigger, completes the task]. */
export const AUTO_RULES: Array<[RegExp, Service, string, string, boolean]> = [
  [/^Build out site team google chat/i, 'Chat', 'Creates the project Google Chat space and adds the initial site team named at the PIM.', 'When the initial site team is named', true],
  [/^Add team full team members to Google site chat/i, 'Chat', 'Adds every named team member to the project Google Chat space.', 'At SR-1, and again whenever someone joins a group', true],
  [/^Invite initial members to BlueBeam Session/i, 'Gmail', 'Emails the BlueBeam session link and Session ID to the initial site team.', 'When the BlueBeam session is built', true],
  [/^Invite initial users to CxAlloy project/i, 'Gmail', 'Emails CxAlloy project invitations to the initial site team.', 'When the CxAlloy project is created', true],
  [/^Invite initial users to ArcSite/i, 'Gmail', 'Gives the initial site team ArcSite access to the project and emails them a sign-in invitation.', 'When ArcSite is developed', true],
  [/External Review|External LaunchPad Bridge review|External Asset List Review/, 'Gmail', 'Emails the review package to the client and GC contacts, puts the due date on their calendar, and sends a reminder two days before it is due.', 'When the item is ready for external review', false],
  [/meeting$/i, 'Calendar', 'Sends a Google Calendar invite with a Meet link to everyone involved.', 'As soon as the meeting is ready to book', false],
  [/training/i, 'Calendar', 'Books the training on Google Calendar and invites the attendees.', 'As soon as the training is ready to book', false],
  [/^PreCx\/ArcTech Lead site visit/i, 'Calendar', 'Adds the site visit to the attendees’ Google Calendars.', 'As soon as the visit is ready to book', false],
  [/^Upload requirements to project drive/i, 'Drive', 'Creates the General Requirements folder in the project Drive and shares it with PreCx.', 'When the matrix is gathered', true],
  [/^Gather Right the First Time sheet/i, 'Sheets', 'Copies the Right the First Time template into the project Drive as a Google Sheet.', 'When the requirement is selected', true],
  [/^Build out drive and connections for NETA requirements/i, 'Drive', 'Creates the NETA folder and tracker sheet in the project Drive and links it to ArcSite.', 'When the NETA procedure is agreed', false],
  [/^Ask later: /, 'Gmail', 'Emails the PreCx Lead a reminder to get the answer and adds it to their Google Tasks.', 'When a question is marked Ask later', false],
  [/^(Order |Buy and deliver |Deliver .* to the site office$)/, 'Gmail', 'Emails a purchase request for the item, with delivery needed by SR-0, to the PreCx Liaisons.', 'When the task is ready', false],
]

export const SVC_CLS: Record<string, string> = { Chat: 'sv-chat', Gmail: 'sv-mail', Calendar: 'sv-cal', Drive: 'sv-drive', Sheets: 'sv-drive' }

/** "Always on" automations: [key, service, name, description]. */
export const STD_AUTOS: Array<[string, Service, string, string]> = [
  ['tasks', 'Gmail', 'Google Tasks sync', 'Every task assigned to a person also appears in their Google Tasks, and completions sync both ways.'],
  ['welcome', 'Gmail', 'Welcome email', 'When someone is added to a group, they get an email with their role description and a link to their tasks.'],
  ['crit', 'Chat', 'Critical-path alerts', 'Posts to the project Google Chat space when a critical-path task becomes overdue.'],
  ['cal', 'Calendar', 'Milestone calendar', 'Adds the PIM, QCx Site Kickoff and SR-0 to the project calendar, and moves them when the dates change.'],
  ['digest', 'Gmail', 'Weekly digest', 'Every Monday, emails each person their Ready, In progress and overdue Pre-Arc tasks.'],
]

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// ---------------------------------------------------------------------------------------------
// The catalogue (from the design's DATA.items; flow-chart lane order in LANES)
// ---------------------------------------------------------------------------------------------

export const LANES: string[] = ["Team Assignment","CxSoftware","Cx Plan","Client Requirements","BlueBeam / Gemini","Asset List","Asset List (provided)","Checklist Instances","Scripts","i2 Checklists","i3 Checklists","L2 Checklists","L3 Checklists","L4 Checklists","L5 Checklists","Site Team Google Chat","Site Mobilization","Safety & Equipment","Site Office","Tamper Seals","LaunchPad","Submittal Review","Asset Attributes","ArcSite","ArcTech Champions"]

export const CATALOG: Item[] = [
  {"id":"Assign PreCx team members","who":["Project Initiation Meeting (PIM)"],"ws":"Team Assignment","blk":[],"pim":true,"crit":true},
  {"id":"Assign Site team members","who":["Project Initiation Meeting (PIM)"],"ws":"Team Assignment","blk":["Assign PreCx team members"],"pim":true},
  {"id":"Assign PreCx Liaisons team members","who":["Project Initiation Meeting (PIM)"],"ws":"Team Assignment","blk":["Assign PreCx team members"],"pim":true},
  {"id":"Assign ArcTech Lead team members","who":["Project Initiation Meeting (PIM)"],"ws":"Team Assignment","blk":["Assign PreCx team members"],"pim":true},
  {"id":"Assign External (Client/GC) team members","who":["Project Initiation Meeting (PIM)"],"ws":"Team Assignment","blk":["Assign PreCx team members"],"pim":true},
  {"id":"Hosting Cx Software?","who":["Project Initiation Meeting (PIM)"],"ws":"CxSoftware","blk":[],"decision":true,"pim":true,"crit":true},
  {"id":"Build Asset List Scope?","who":["Project Initiation Meeting (PIM)"],"ws":"Asset List","blk":[],"decision":true,"pim":true},
  {"id":"Asset List Review","who":["PreCx","PreCx Liaisons"],"ws":"Asset List (provided)","blk":["Build Asset List Scope?","Initial PreCx ArcSite training","Assign PreCx Liaisons team members"],"cond":{"Build Asset List Scope?":"only if Build Asset List Scope? is no"},"dur":3,"start":25},
  {"id":"Build asset list","who":["PreCx"],"ws":"Asset List","blk":["BlueBeam Site Drawings Uploaded","Build Asset List Scope?"],"cond":{"Build Asset List Scope?":"only if Build Asset List Scope? is yes"},"dur":5,"start":47},
  {"id":"Internal Asset List Review","who":["Site team"],"ws":"Asset List","blk":["Build asset list"],"dur":3,"start":42},
  {"id":"Script development meeting","who":["PreCx","PreCx Liaisons"],"ws":"Scripts","blk":["Initial PreCx ArcSite training","Assign PreCx Liaisons team members"],"dur":1,"start":47},
  {"id":"i2 Localization required?","who":["Project Initiation Meeting (PIM)"],"ws":"i2 Checklists","blk":[],"decision":true,"pim":true},
  {"id":"i2 Localize checklist/test templates","who":["PreCx","Site team"],"ws":"i2 Checklists","blk":["i2 Localization required?","Script development meeting","Assign Site team members"],"dur":10,"start":46},
  {"id":"i2 External Review checklist/test template localization","who":["External Team (Client/GC/etc.)"],"ws":"i2 Checklists","blk":["i2 Localize checklist/test templates","Assign External (Client/GC) team members"],"dur":10,"start":36},
  {"id":"i2 external template review meeting","who":["PreCx Liaisons"],"ws":"i2 Checklists","blk":["i2 External Review checklist/test template localization"],"dur":1,"start":26},
  {"id":"i2 External checklist/test template review edits","who":["PreCx Liaisons"],"ws":"i2 Checklists","blk":["i2 external template review meeting"],"dur":3,"start":25},
  {"id":"i3 Localization required?","who":["Project Initiation Meeting (PIM)"],"ws":"i3 Checklists","blk":[],"decision":true,"pim":true},
  {"id":"i3 Localize checklist/test templates","who":["PreCx","Site team"],"ws":"i3 Checklists","blk":["i3 Localization required?","Script development meeting","Assign Site team members"],"dur":10,"start":46},
  {"id":"i3 External Review checklist/test template localization","who":["External Team (Client/GC/etc.)"],"ws":"i3 Checklists","blk":["i3 Localize checklist/test templates","Assign External (Client/GC) team members"],"dur":10,"start":36},
  {"id":"i3 external template review meeting","who":["PreCx Liaisons"],"ws":"i3 Checklists","blk":["i3 External Review checklist/test template localization"],"dur":1,"start":26},
  {"id":"i3 External checklist/test template review edits","who":["PreCx Liaisons"],"ws":"i3 Checklists","blk":["i3 external template review meeting"],"dur":3,"start":25},
  {"id":"L2 Localization required?","who":["Project Initiation Meeting (PIM)"],"ws":"L2 Checklists","blk":[],"decision":true,"pim":true},
  {"id":"L2 Localize checklist/test templates","who":["PreCx","Site team"],"ws":"L2 Checklists","blk":["L2 Localization required?","Script development meeting","Assign Site team members"],"dur":10,"start":32},
  {"id":"L2 External Review checklist/test template localization","who":["External Team (Client/GC/etc.)"],"ws":"L2 Checklists","blk":["L2 Localize checklist/test templates","Assign External (Client/GC) team members"],"dur":10,"start":22},
  {"id":"L2 external template review meeting","who":["PreCx Liaisons"],"ws":"L2 Checklists","blk":["L2 External Review checklist/test template localization"],"dur":1,"start":12},
  {"id":"L2 External checklist/test template review edits","who":["PreCx Liaisons"],"ws":"L2 Checklists","blk":["L2 external template review meeting"],"dur":3,"start":11},
  {"id":"L3 Localization required?","who":["Project Initiation Meeting (PIM)"],"ws":"L3 Checklists","blk":[],"decision":true,"pim":true},
  {"id":"L3 Localize checklist/test templates","who":["PreCx","Site team"],"ws":"L3 Checklists","blk":["L3 Localization required?","Script development meeting","Assign Site team members"],"dur":10,"start":34},
  {"id":"L3 External Review checklist/test template localization","who":["External Team (Client/GC/etc.)"],"ws":"L3 Checklists","blk":["L3 Localize checklist/test templates","Assign External (Client/GC) team members"],"dur":10,"start":24},
  {"id":"L3 external template review meeting","who":["PreCx Liaisons"],"ws":"L3 Checklists","blk":["L3 External Review checklist/test template localization"],"dur":1,"start":14},
  {"id":"L3 External checklist/test template review edits","who":["PreCx Liaisons"],"ws":"L3 Checklists","blk":["L3 external template review meeting"],"dur":3,"start":13},
  {"id":"L4 Localization required?","who":["Project Initiation Meeting (PIM)"],"ws":"L4 Checklists","blk":[],"decision":true,"pim":true},
  {"id":"L4 Localize checklist/test templates","who":["PreCx","Site team"],"ws":"L4 Checklists","blk":["L4 Localization required?","Script development meeting","Assign Site team members"],"dur":10,"start":34},
  {"id":"L4 External Review checklist/test template localization","who":["External Team (Client/GC/etc.)"],"ws":"L4 Checklists","blk":["L4 Localize checklist/test templates","Assign External (Client/GC) team members"],"dur":10,"start":24},
  {"id":"L4 external template review meeting","who":["PreCx Liaisons"],"ws":"L4 Checklists","blk":["L4 External Review checklist/test template localization"],"dur":1,"start":14},
  {"id":"L4 External checklist/test template review edits","who":["PreCx Liaisons"],"ws":"L4 Checklists","blk":["L4 external template review meeting"],"dur":3,"start":13},
  {"id":"Who are the initial site team members?","who":["Project Initiation Meeting (PIM)"],"ws":"Site Team Google Chat","blk":[],"decision":true,"pim":true},
  {"id":"Build out site team google chat/ add initial members","who":["PreCx"],"ws":"Site Team Google Chat","blk":["Who are the initial site team members?","Assign PreCx team members"],"dur":1,"start":50},
  {"id":"Add team full team members to Google site chat","who":["Site team","PreCx Liaisons"],"ws":"Site Team Google Chat","blk":["Build out site team google chat/ add initial members","Initial PreCx ArcSite training","Assign Site team members","Assign PreCx Liaisons team members"],"dur":1,"start":1},
  {"id":"When will personnel be fully on site?","who":["Project Initiation Meeting (PIM)"],"ws":"Site Mobilization","blk":[],"decision":true,"pim":true,"anchor":true},
  {"id":"When is the QCx Site Kickoff?","who":["PreCx","PreCx Liaisons"],"ws":"Site Mobilization","blk":[],"decision":true,"pim":true},
  {"id":"PreCx/ArcTech Lead site visit","who":["PreCx","ArcTech Lead"],"ws":"Site Mobilization","blk":["Initial PreCx ArcSite training","Assign ArcTech Lead team members"],"dur":2,"start":2},
  {"id":"Does safety gear need to be ordered?","who":["Project Initiation Meeting (PIM)"],"ws":"Safety & Equipment","blk":[],"decision":true,"pim":true},
  {"id":"Does other equipment need to be bought / delivered to site?","who":["Project Initiation Meeting (PIM)"],"ws":"Safety & Equipment","blk":[],"decision":true,"pim":true},
  {"id":"Order safety gear","who":["PreCx","PreCx Liaisons"],"ws":"Safety & Equipment","blk":["Does safety gear need to be ordered?","Assign PreCx team members","Assign PreCx Liaisons team members","Initial PreCx ArcSite training"],"cond":{"Does safety gear need to be ordered?":"only if safety gear needs to be ordered"},"dur":5,"start":5},
  {"id":"Buy and deliver site equipment","who":["PreCx","PreCx Liaisons"],"ws":"Safety & Equipment","blk":["Does other equipment need to be bought / delivered to site?","Assign PreCx team members","Assign PreCx Liaisons team members","Initial PreCx ArcSite training"],"cond":{"Does other equipment need to be bought / delivered to site?":"only if other equipment needs to be bought or delivered"},"dur":5,"start":5},
  {"id":"Discuss space logistics with client","who":["PreCx"],"ws":"Site Office","blk":["Assign PreCx team members"],"dur":1,"start":7},
  {"id":"Determine additional supplies for the site office","who":["PreCx"],"ws":"Site Office","blk":["Discuss space logistics with client"],"dur":1,"start":6},
  {"id":"Deliver additional supplies to the site office","who":["PreCx","PreCx Liaisons"],"ws":"Site Office","blk":["Determine additional supplies for the site office","Assign PreCx Liaisons team members","Initial PreCx ArcSite training"],"dur":5,"start":5},
  {"id":"Tamper Seals Required?","who":["Project Initiation Meeting (PIM)"],"ws":"Tamper Seals","blk":[],"decision":true,"pim":true},
  {"id":"Tamper Seal SOP Development","who":["PreCx"],"ws":"Tamper Seals","blk":["Tamper Seals Required?","Assign PreCx team members"],"dur":5,"start":25},
  {"id":"Tamper Seal SOP Internal Review","who":["Site team"],"ws":"Tamper Seals","blk":["Tamper Seal SOP Development","Initial PreCx ArcSite training","Assign Site team members"],"dur":3,"start":20},
  {"id":"Tamper Seal SOP Internal Corrections","who":["PreCx"],"ws":"Tamper Seals","blk":["Tamper Seal SOP Internal Review"],"dur":2,"start":17},
  {"id":"Tamper Seal SOP External Review","who":["External Team (Client/GC/etc.)"],"ws":"Tamper Seals","blk":["Tamper Seal SOP Internal Corrections","Assign External (Client/GC) team members"],"dur":10,"start":15},
  {"id":"Tamper Seal SOP external review meeting","who":["PreCx Liaisons"],"ws":"Tamper Seals","blk":["Tamper Seal SOP External Review","Assign PreCx Liaisons team members"],"dur":1,"start":5},
  {"id":"Tamper Seal SOP External Corrections","who":["PreCx"],"ws":"Tamper Seals","blk":["Tamper Seal SOP external review meeting"],"dur":3,"start":4},
  {"id":"Tamper Seal SOP Publish","who":["Site team"],"ws":"Tamper Seals","blk":["Tamper Seal SOP External Corrections"],"dur":1,"start":1},
  {"id":"Order tamper seal magnet stickers","who":["PreCx Liaisons"],"ws":"Tamper Seals","blk":["LaunchPad setup","Tamper Seals Required?","Initial PreCx ArcSite training","Assign PreCx Liaisons team members"],"dur":5,"start":5},
  {"id":"LaunchPad app to be used?","who":["Project Initiation Meeting (PIM)"],"ws":"LaunchPad","blk":[],"decision":true,"pim":true},
  {"id":"LP Schedule","who":["Project Initiation Meeting (PIM)"],"ws":"LaunchPad","blk":["LaunchPad app to be used?"],"pim":true},
  {"id":"LP Equipment Status Tracker","who":["Project Initiation Meeting (PIM)"],"ws":"LaunchPad","blk":["LaunchPad app to be used?"],"pim":true},
  {"id":"LP Bridge (Pull planning/milestone)","who":["Project Initiation Meeting (PIM)"],"ws":"LaunchPad","blk":["LaunchPad app to be used?"],"pim":true},
  {"id":"LP Tamper Seal Log","who":["Project Initiation Meeting (PIM)"],"ws":"LaunchPad","blk":["LaunchPad app to be used?","Tamper Seals Required?"],"pim":true},
  {"id":"LP Dashboard","who":["Project Initiation Meeting (PIM)"],"ws":"LaunchPad","blk":["LaunchPad app to be used?"],"pim":true},
  {"id":"LP Power Flow","who":["Project Initiation Meeting (PIM)"],"ws":"LaunchPad","blk":["LaunchPad app to be used?"],"pim":true},
  {"id":"LaunchPad API Sheet development","who":["PreCx"],"ws":"LaunchPad","blk":["LP Schedule","LP Equipment Status Tracker","LP Bridge (Pull planning/milestone)","LP Tamper Seal Log","LP Dashboard","LP Power Flow","Get API key (or equivalent) from client"],"cond":{"Get API key (or equivalent) from client":"only if we don’t host the Cx software"},"dur":2,"start":30},
  {"id":"LaunchPad setup","who":["PreCx"],"ws":"LaunchPad","blk":["LaunchPad API Sheet development"],"dur":5,"start":23},
  {"id":"Client LaunchPad meeting","who":["PreCx"],"ws":"LaunchPad","blk":["LaunchPad setup"],"dur":1,"start":18},
  {"id":"ArcTech LaunchPad training","who":["PreCx"],"ws":"LaunchPad","blk":["Client LaunchPad meeting"],"dur":1,"start":2},
  {"id":"Site LaunchPad training","who":["ArcTech Champion(s)","PreCx Liaisons"],"ws":"LaunchPad","blk":["ArcTech LaunchPad training","Assign ArcTech Champions","Assign PreCx Liaisons team members"],"dur":1,"start":1},
  {"id":"Receive baseline schedule","who":["PreCx","External Team (Client/GC/etc.)"],"ws":"LaunchPad","blk":["LP Bridge (Pull planning/milestone)","Initial PreCx ArcSite training","Assign External (Client/GC) team members"],"dur":1,"start":18},
  {"id":"Convert schedule/milestones to LP Bridge template","who":["PreCx","ArcTech Champion(s)"],"ws":"LaunchPad","blk":["Receive baseline schedule","Assign ArcTech Champions"],"dur":5,"start":14},
  {"id":"External LaunchPad Bridge review","who":["PreCx Liaisons"],"ws":"LaunchPad","blk":["Convert schedule/milestones to LP Bridge template","Assign PreCx Liaisons team members"],"dur":5,"start":9},
  {"id":"LaunchPad Bridge external review meeting","who":["PreCx Liaisons"],"ws":"LaunchPad","blk":["External LaunchPad Bridge review"],"dur":1,"start":4},
  {"id":"Bridge external review edits","who":["ArcTech Champion(s)"],"ws":"LaunchPad","blk":["LaunchPad Bridge external review meeting"],"dur":2,"start":3},
  {"id":"Enter Bridge upload into the LaunchPad Bridge","who":["ArcTech Champion(s)"],"ws":"LaunchPad","blk":["Bridge external review edits","LaunchPad setup"],"dur":1,"start":1},
  {"id":"Submittal Review Scope?","who":["Project Initiation Meeting (PIM)"],"ws":"Submittal Review","blk":[],"decision":true,"pim":true},
  {"id":"Submittal Reviewer GEM","who":["PreCx"],"ws":"Submittal Review","blk":["Submittal Review Scope?","Assign PreCx team members"],"dur":3,"start":6},
  {"id":"ArcSite Submittal Review","who":["PreCx"],"ws":"Submittal Review","blk":["Submittal Review Scope?","Assign PreCx team members"],"dur":3,"start":15},
  {"id":"Share Submittal Reviewer GEM with ArcTech Champions","who":["PreCx"],"ws":"Submittal Review","blk":["Submittal Reviewer GEM","Assign ArcTech Champions"],"dur":1,"start":3},
  {"id":"Share Submittal Reviewer GEM with site teams","who":["ArcTech Champion(s)"],"ws":"Submittal Review","blk":["Share Submittal Reviewer GEM with ArcTech Champions"],"dur":1,"start":2},
  {"id":"Asset Attribute Collection?","who":["Project Initiation Meeting (PIM)"],"ws":"Asset Attributes","blk":[],"decision":true,"pim":true},
  {"id":"Asset Attribute Collection Gemini","who":["ArcTech Lead"],"ws":"Asset Attributes","blk":["Asset Attribute Collection?","Initial PreCx ArcSite training","Assign ArcTech Lead team members"],"dur":3,"start":6},
  {"id":"ArcSite Attribute Collector OCR","who":["PreCx"],"ws":"Asset Attributes","blk":["Asset Attribute Collection?","Assign PreCx team members"],"dur":3,"start":15},
  {"id":"Share Asset Attribute Collection Gemini with ArcTech Champions","who":["PreCx"],"ws":"Asset Attributes","blk":["Asset Attribute Collection Gemini","Assign ArcTech Champions"],"dur":1,"start":3},
  {"id":"Share Asset Attribute Collection Gemini with site teams","who":["ArcTech Champion(s)"],"ws":"Asset Attributes","blk":["Share Asset Attribute Collection Gemini with ArcTech Champions"],"dur":1,"start":2},
  {"id":"BlueBeam Site Session Built","who":["PreCx"],"ws":"BlueBeam / Gemini","blk":["Assign PreCx team members"],"dur":1,"start":49},
  {"id":"BlueBeam Site Drawings Uploaded","who":["PreCx","Site team"],"ws":"BlueBeam / Gemini","blk":["BlueBeam Site Session Built","Initial PreCx ArcSite training","Assign Site team members"],"dur":1,"start":48},
  {"id":"BlueBeam Site Specs Uploaded","who":["PreCx","Site team"],"ws":"BlueBeam / Gemini","blk":["BlueBeam Site Session Built","Initial PreCx ArcSite training","Assign Site team members"],"dur":1,"start":47},
  {"id":"Invite initial members to BlueBeam Session","who":["PreCx Liaisons"],"ws":"BlueBeam / Gemini","blk":["BlueBeam Site Session Built","Who are the initial site team members?","Initial PreCx ArcSite training","Assign PreCx Liaisons team members"],"dur":1,"start":2},
  {"id":"Gemini LM Drawings","who":["ArcTech Lead"],"ws":"BlueBeam / Gemini","blk":["BlueBeam Site Drawings Uploaded","Assign ArcTech Lead team members"],"dur":1,"start":41},
  {"id":"Share Gemini LM Drawings with initial site team","who":["PreCx"],"ws":"BlueBeam / Gemini","blk":["Gemini LM Drawings","Who are the initial site team members?"],"dur":1,"start":40},
  {"id":"Share Gemini LM Drawings with site teams","who":["ArcTech Champion(s)"],"ws":"BlueBeam / Gemini","blk":["Share Gemini LM Drawings with initial site team","Assign ArcTech Champions"],"dur":1,"start":2},
  {"id":"Gemini LM Specs","who":["ArcTech Lead"],"ws":"BlueBeam / Gemini","blk":["BlueBeam Site Specs Uploaded","Assign ArcTech Lead team members"],"dur":1,"start":41},
  {"id":"Share Gemini LM Specs with initial site team","who":["PreCx"],"ws":"BlueBeam / Gemini","blk":["Gemini LM Specs","Who are the initial site team members?"],"dur":1,"start":40},
  {"id":"Share Gemini LM Specs with site teams","who":["ArcTech Champion(s)"],"ws":"BlueBeam / Gemini","blk":["Share Gemini LM Specs with initial site team","Assign ArcTech Champions"],"dur":1,"start":2},
  {"id":"CxAlloy project creation","who":["PreCx"],"ws":"CxSoftware","blk":["Hosting Cx Software?","Assign PreCx team members"],"dur":2,"start":50,"crit":true},
  {"id":"Invite initial users to CxAlloy project","who":["PreCx"],"ws":"CxSoftware","blk":["CxAlloy project creation","Who are the initial site team members?"],"dur":1,"start":1},
  {"id":"Get API key (or equivalent) from client","who":["ArcTech Lead"],"ws":"CxSoftware","blk":["Hosting Cx Software?","Initial PreCx ArcSite training","Assign ArcTech Lead team members"],"cond":{"Hosting Cx Software?":"only if Hosting Cx Software? is no"},"dur":1,"start":45},
  {"id":"Develop Cx Plan?","who":["Project Initiation Meeting (PIM)"],"ws":"Cx Plan","blk":[],"decision":true,"pim":true,"crit":true},
  {"id":"Develop Cx Plan","who":["PreCx"],"ws":"Cx Plan","blk":["Develop Cx Plan?","Assign PreCx team members"],"cond":{"Develop Cx Plan?":"only if Develop Cx Plan? is yes"},"dur":10,"start":50,"crit":true},
  {"id":"Cx Plan Review","who":["PreCx Lead"],"ws":"Cx Plan","blk":["Develop Cx Plan"],"dur":5,"start":40,"crit":true},
  {"id":"Cx Plan Revision","who":["PreCx"],"ws":"Cx Plan","blk":["Cx Plan Review"],"dur":3,"start":35,"crit":true},
  {"id":"Client specific requirements? (not already covered)","who":["Project Initiation Meeting (PIM)"],"ws":"Client Requirements","blk":[],"decision":true,"pim":true},
  {"id":"Set up activities for client-specific requirements","who":["Project Initiation Meeting (PIM)"],"ws":"Client Requirements","blk":["Client specific requirements? (not already covered)"],"cond":{"Client specific requirements? (not already covered)":"only if the client has requirements not already covered"},"pim":true},
  {"id":"Client requirement: Joint pack photos?","who":["Project Initiation Meeting (PIM)"],"ws":"Client Requirements","blk":["Client specific requirements? (not already covered)"],"cond":{"Client specific requirements? (not already covered)":"only if the client has requirements not already covered"},"decision":true,"pim":true,"clientOpt":true},
  {"id":"Client requirement: NETA client review?","who":["Project Initiation Meeting (PIM)"],"ws":"Client Requirements","blk":["Client specific requirements? (not already covered)"],"cond":{"Client specific requirements? (not already covered)":"only if the client has requirements not already covered"},"decision":true,"pim":true,"clientOpt":true},
  {"id":"Set up joint pack photos in ArcSite","who":["PreCx"],"ws":"Client Requirements","blk":["Client requirement: Joint pack photos?","Assign PreCx team members"],"cond":{"Client requirement: Joint pack photos?":"only if Client requirement: Joint pack photos is selected"},"dur":2,"start":2},
  {"id":"Set up procedure for NETA client review","who":["Site team","External Team (Client/GC/etc.)","PreCx"],"ws":"Client Requirements","blk":["Client requirement: NETA client review?","Assign PreCx team members","Assign Site team members","Assign External (Client/GC) team members","Initial PreCx ArcSite training"],"cond":{"Client requirement: NETA client review?":"only if Client requirement: NETA client review is selected"},"dur":3,"start":8},
  {"id":"Build out drive and connections for NETA requirements","who":["PreCx"],"ws":"Client Requirements","blk":["Set up procedure for NETA client review"],"dur":2,"start":5},
  {"id":"Build out ArcSite with NETA client specifics","who":["PreCx"],"ws":"Client Requirements","blk":["Build out drive and connections for NETA requirements"],"dur":3,"start":3},
  {"id":"Client requirement: Right the First Time metric?","who":["Project Initiation Meeting (PIM)"],"ws":"Client Requirements","blk":["Client specific requirements? (not already covered)"],"cond":{"Client specific requirements? (not already covered)":"only if the client has requirements not already covered"},"decision":true,"pim":true,"clientOpt":true},
  {"id":"Gather Right the First Time sheet","who":["PreCx"],"ws":"Client Requirements","blk":["Client requirement: Right the First Time metric?","Assign PreCx team members"],"cond":{"Client requirement: Right the First Time metric?":"only if Client requirement: Right the First Time metric is selected"},"dur":1,"start":5},
  {"id":"Fill out Right the First Time sheet with the proper assets","who":["PreCx"],"ws":"Client Requirements","blk":["Gather Right the First Time sheet","External Asset List Corrections","Asset List Review"],"cond":{"External Asset List Corrections":"if the asset list is built","Asset List Review":"if the asset list is provided"},"dur":2,"start":4},
  {"id":"Program Right the First Time into ArcSite","who":["PreCx"],"ws":"Client Requirements","blk":["Fill out Right the First Time sheet with the proper assets"],"dur":2,"start":2},
  {"id":"Checklist Instance Creation Scope?","who":["Project Initiation Meeting (PIM)"],"ws":"Checklist Instances","blk":[],"decision":true,"pim":true},
  {"id":"Gather matrix for checklist/test instance creation","who":["PreCx"],"ws":"Checklist Instances","blk":["Checklist Instance Creation Scope?","Assign PreCx team members"],"dur":3,"start":26},
  {"id":"Upload requirements to project drive (General Requirements)","who":["PreCx"],"ws":"Checklist Instances","blk":["Gather matrix for checklist/test instance creation"],"dur":1,"start":23},
  {"id":"Build Site Specific Requirement Matrix","who":["PreCx"],"ws":"Checklist Instances","blk":["Upload requirements to project drive (General Requirements)","External Asset List Corrections","Asset List Review"],"cond":{"External Asset List Corrections":"if the asset list is built","Asset List Review":"if the asset list is provided"},"dur":3,"start":22},
  {"id":"CHK/TST Instance Creation i2","who":["PreCx","PreCx Liaisons"],"ws":"i2 Checklists","blk":["CxAlloy project creation","i2 External checklist/test template review edits","Build Site Specific Requirement Matrix"],"cond":{"i2 External checklist/test template review edits":"only if i2 localization is required","CxAlloy project creation":"only if we host the Cx software"},"dur":3,"start":19},
  {"id":"CHK/TST Instance Creation i3","who":["PreCx","PreCx Liaisons"],"ws":"i3 Checklists","blk":["CxAlloy project creation","i3 External checklist/test template review edits","Build Site Specific Requirement Matrix"],"cond":{"i3 External checklist/test template review edits":"only if i3 localization is required","CxAlloy project creation":"only if we host the Cx software"},"dur":3,"start":19},
  {"id":"CHK/TST Instance Creation L2","who":["PreCx","PreCx Liaisons"],"ws":"L2 Checklists","blk":["CxAlloy project creation","L2 External checklist/test template review edits","Build Site Specific Requirement Matrix"],"cond":{"L2 External checklist/test template review edits":"only if L2 localization is required","CxAlloy project creation":"only if we host the Cx software"},"dur":5,"start":10},
  {"id":"CHK/TST Instance Creation L3","who":["PreCx","PreCx Liaisons"],"ws":"L3 Checklists","blk":["CxAlloy project creation","L3 External checklist/test template review edits","Build Site Specific Requirement Matrix"],"cond":{"L3 External checklist/test template review edits":"only if L3 localization is required","CxAlloy project creation":"only if we host the Cx software"},"dur":5,"start":10},
  {"id":"CHK/TST Instance Creation L4","who":["PreCx","PreCx Liaisons"],"ws":"L4 Checklists","blk":["CxAlloy project creation","L4 External checklist/test template review edits","Build Site Specific Requirement Matrix"],"cond":{"L4 External checklist/test template review edits":"only if L4 localization is required","CxAlloy project creation":"only if we host the Cx software"},"dur":5,"start":10},
  {"id":"L5 Localization required?","who":["Project Initiation Meeting (PIM)"],"ws":"L5 Checklists","blk":[],"decision":true,"pim":true},
  {"id":"L5 Localize checklist/test templates","who":["PreCx","Site team"],"ws":"L5 Checklists","blk":["L5 Localization required?","Script development meeting","Assign Site team members"],"dur":10,"start":29},
  {"id":"L5 External Review checklist/test template localization","who":["External Team (Client/GC/etc.)"],"ws":"L5 Checklists","blk":["L5 Localize checklist/test templates","Assign External (Client/GC) team members"],"dur":10,"start":19},
  {"id":"L5 external template review meeting","who":["PreCx Liaisons"],"ws":"L5 Checklists","blk":["L5 External Review checklist/test template localization"],"dur":1,"start":9},
  {"id":"L5 External checklist/test template review edits","who":["PreCx Liaisons"],"ws":"L5 Checklists","blk":["L5 external template review meeting"],"dur":3,"start":8},
  {"id":"CHK/TST Instance Creation L5","who":["PreCx","PreCx Liaisons"],"ws":"L5 Checklists","blk":["CxAlloy project creation","L5 External checklist/test template review edits","Build Site Specific Requirement Matrix"],"cond":{"L5 External checklist/test template review edits":"only if L5 localization is required","CxAlloy project creation":"only if we host the Cx software"},"dur":5,"start":5},
  {"id":"Make Internal Asset List Corrections","who":["PreCx","PreCx Liaisons"],"ws":"Asset List","blk":["Internal Asset List Review","Assign PreCx Liaisons team members"],"dur":3,"start":39},
  {"id":"External Asset List Review","who":["External Team (Client/GC/etc.)"],"ws":"Asset List","blk":["Make Internal Asset List Corrections","Assign External (Client/GC) team members"],"dur":10,"start":36},
  {"id":"External Asset List Review meeting","who":["PreCx Liaisons"],"ws":"Asset List","blk":["External Asset List Review"],"dur":1,"start":26},
  {"id":"External Asset List Corrections","who":["PreCx","PreCx Liaisons"],"ws":"Asset List","blk":["External Asset List Review meeting"],"dur":3,"start":25},
  {"id":"Develop ArcSite","who":["PreCx"],"ws":"ArcSite","blk":["ArcSite Submittal Review","ArcSite Attribute Collector OCR"],"cond":{"ArcSite Submittal Review":"only if that ArcSite module is in scope","ArcSite Attribute Collector OCR":"only if that ArcSite module is in scope"},"dur":10,"start":12},
  {"id":"Invite initial users to ArcSite","who":["PreCx"],"ws":"ArcSite","blk":["Develop ArcSite","Who are the initial site team members?"],"dur":1,"start":1},
  {"id":"Initial PreCx ArcSite training","who":["PreCx"],"ws":"ArcSite","blk":["Assign PreCx team members"],"dur":1,"start":50},
  {"id":"Set up NETA team in ArcSite","who":["ArcTech Champion(s)"],"ws":"ArcSite","blk":["Develop ArcSite","Assign ArcTech Champions","Who are the initial site team members?","Initial PreCx ArcSite training","Build out ArcSite with NETA client specifics"],"cond":{"Build out ArcSite with NETA client specifics":"only if the NETA client review requirement is selected"},"post":true,"dur":1,"start":0},
  {"id":"Set up Checklist team in ArcSite","who":["ArcTech Champion(s)"],"ws":"ArcSite","blk":["Develop ArcSite","Assign ArcTech Champions","Who are the initial site team members?","Initial PreCx ArcSite training"],"post":true,"dur":1,"start":0},
  {"id":"Set up Issues team in ArcSite","who":["ArcTech Champion(s)"],"ws":"ArcSite","blk":["Develop ArcSite","Assign ArcTech Champions","Who are the initial site team members?","Initial PreCx ArcSite training"],"post":true,"dur":1,"start":0},
  {"id":"Set up Chain of Custody team in ArcSite","who":["ArcTech Champion(s)"],"ws":"ArcSite","blk":["Develop ArcSite","Assign ArcTech Champions","Who are the initial site team members?","Initial PreCx ArcSite training"],"post":true,"dur":1,"start":0},
  {"id":"ArcSite training for ArcTech Champions","who":["PreCx"],"ws":"ArcSite","blk":["Develop ArcSite","Initial PreCx ArcSite training","Assign ArcTech Champions"],"dur":1,"start":2},
  {"id":"ArcSite training for all CriticalArc personnel","who":["ArcTech Champion(s)"],"ws":"ArcSite","blk":["ArcSite training for ArcTech Champions","Share Submittal Reviewer GEM with site teams","Share Asset Attribute Collection Gemini with site teams","Share Gemini LM Drawings with site teams","Share Gemini LM Specs with site teams"],"dur":1,"start":1},
  {"id":"Assign ArcTech Champions","who":["ArcTech Lead"],"ws":"ArcTech Champions","blk":["Initial PreCx ArcSite training","Assign ArcTech Lead team members"],"dur":2,"start":16},
]

// ---------------------------------------------------------------------------------------------
// The model: everything the screens (and the Edge Function) derive from the stored state
// ---------------------------------------------------------------------------------------------

export type StatusCls = 'na' | 'done' | 'wait' | 'doing' | 'ready'
export type Owner = { l: string; c: string }
export type Audience = { kind: 'external' | 'team' | 'everyone' | 'group'; to: Member[]; cc: Member[] }
export type AutoInfo = {
  svc: Service
  cls: string
  what: string
  trigger: string
  /** Running it finishes the task. */
  complete: boolean
  /** Who it goes to, for display. */
  to: string
  audience: Audience
  off: boolean
  ran: AutoRun | null
}

const uniqBy = <T,>(list: T[], key: (x: T) => string): T[] => {
  const seen = new Set<string>()
  return list.filter((x) => {
    const k = key(x)
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export const fmtDay = (d: Date | null): string => (d ? d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '')
export const fmtStamp = (iso: string): string => new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
export const plural = (n: number, word: string): string => n + ' ' + word + (n === 1 ? '' : 's')

/** "Name <email>", a bare email, or a plain name (looked up among the named team members). */
export function parsePersonLine(line: string, known: Member[]): Member {
  const t = line.trim()
  const m = t.match(/^(.*?)\s*<\s*([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)\s*>$/)
  if (m) return { name: m[1] || m[2], email: m[2] }
  if (EMAIL_RE.test(t)) {
    const k = known.find((p) => (p.email || '').toLowerCase() === t.toLowerCase())
    return k || { name: t, email: t }
  }
  const k = known.find((p) => p.name.toLowerCase() === t.toLowerCase())
  return k || { name: t }
}

export function buildModel(s: PreArcState, todayIn?: Date) {
  const byId: Record<string, Item> = {}
  CATALOG.forEach((d) => { byId[d.id] = d })
  const kids: Record<string, string[]> = {}
  const addKid = (b: string, id: string) => { (kids[b] = kids[b] || []).push(id) }
  CATALOG.forEach((d) => d.blk.forEach((b) => addKid(b, d.id)))
  const ans = s.ans
  const reqs = s.reqs
  const stat = (id: string): TaskStatus | null => s.tasks[id]?.status ?? null

  // ---- people ----
  const ppl = (w: string): Member[] => s.members[w] || []
  /** People who can take tasks (contact-only groups never do). */
  const pplT = (w: string): Member[] => (CONTACT_ONLY.indexOf(w) >= 0 ? [] : ppl(w))
  const names = (list: Member[]) => list.map((m) => m.name)
  const allMembers: Member[] = uniqBy(
    ([] as Member[]).concat(...Object.keys(s.members).filter((k) => CONTACT_ONLY.indexOf(k) < 0).map((k) => s.members[k] || [])),
    (m) => m.name,
  ).sort((a, b) => a.name.localeCompare(b.name))
  const allPeople = names(allMembers)
  const memberByName = (n: string): Member | undefined => allMembers.find((m) => m.name === n)
  const assignee = (d: Item): string | null => {
    const a = s.tasks[d.id]?.assignee
    return a && d.who.some((w) => names(pplT(w)).indexOf(a) >= 0) ? a : null
  }
  const owners = (d: Item): Owner[] => {
    const a = assignee(d)
    if (a) {
      const w = d.who.find((x) => names(pplT(x)).indexOf(a) >= 0) as string
      return [{ l: a + ' · ' + whoLabel(w), c: whoColor(w) }]
    }
    return d.who.map((w) => ({ l: pplT(w).length ? names(pplT(w)).join(', ') + ' · ' + whoLabel(w) : whoLabel(w), c: whoColor(w) }))
  }
  /** Everyone a task belongs to: its assignee if one is set, else every named person in its groups. */
  const peopleFor = (d: Item): Member[] => {
    const a = assignee(d)
    if (a) return [memberByName(a) || { name: a }]
    return uniqBy(([] as Member[]).concat(...d.who.map(pplT)), (m) => m.name)
  }
  const assignedTo = (d: Item, name: string): boolean => peopleFor(d).some((m) => m.name === name)

  // ---- generated tasks (added first so needed()/status() see them) ----
  const hideGen = new Set<string>()
  const gearTasks: Item[] = []
  GEAR.forEach((c) => {
    const G = byId[c.gen]
    const list = s.gear[c.key] || []
    if (!G || !list.length) return
    hideGen.add(c.gen)
    list.forEach((it) => {
      const id = c.verb + ' ' + it + (c.suffix || '')
      if (byId[id]) return
      const t: Item = { id, who: G.who.slice(), ws: G.ws, blk: G.blk.slice(), cond: G.cond, dur: G.dur, start: G.start, gear: c.key }
      byId[id] = t
      t.blk.forEach((b) => addKid(b, id))
      gearTasks.push(t)
    })
  })
  const decisions = CATALOG.filter((d) => d.decision && !TEXTQ[d.id] && !d.clientOpt)
  const clientOptItems = CATALOG.filter((d) => d.clientOpt)
  const lpMods = CATALOG.filter((d) => d.pim && !d.decision && d.blk.indexOf(LP_Q) >= 0)
  const tasks = CATALOG.filter((d) => !d.pim)
  const fuStart = Math.max(...tasks.filter((d) => !d.post).map((d) => d.start ?? 0))
  const followTasks: Item[] = decisions
    .concat(clientOptItems)
    .filter((d) => s.asked[d.id] && (ans[d.id] === 'later' || ans[d.id] === 'yes' || ans[d.id] === 'no'))
    .map((d) => {
      const t: Item = { id: 'Ask later: ' + d.id, who: ['PreCx Lead'], ws: 'PIM follow-ups', blk: [], dur: 2, start: fuStart, follow: d.id }
      byId[t.id] = t
      return t
    })
  const reqTasks: Item[] = uniqBy(reqs, (r) => r).map((r) => ({ id: 'Client requirement: ' + r, who: ['PreCx'], ws: 'Client Requirements', blk: ['Set up activities for client-specific requirements'], dur: 1, start: 1, req: true }))
  reqTasks.forEach((t) => {
    if (byId[t.id]) return
    byId[t.id] = t
    addKid(t.blk[0], t.id)
  })
  const allTasks = followTasks.concat(tasks.filter((d) => !hideGen.has(d.id)), reqTasks, gearTasks)

  // ---- which tasks the PIM answers keep ----
  const memo: Record<string, boolean> = {}
  const needed = (id: string): boolean => {
    if (id in memo) return memo[id]
    memo[id] = true
    const d = byId[id]
    if (!d) return false
    let ok = true
    if (!d.decision) {
      d.blk.forEach((b) => {
        const B = byId[b]
        if (!B || !B.decision) return
        const a = B.clientOpt ? (ans[CLIENT_Q] === 'yes' && ans[b] === 'yes' ? 'yes' : 'no') : ans[b]
        const c = (d.cond || {})[b] || ''
        const wantsNo = /is no|don’t host|don't host/.test(c)
        if (a === 'no' && !wantsNo) ok = false
        if (a === 'yes' && wantsNo) ok = false
      })
      if (ok && d.pim && ans[id] === 'no') ok = false
      if (ok) {
        const plain = d.blk.filter((b) => byId[b] && !byId[b].decision && !(d.cond || {})[b])
        const pimP = plain.filter((b) => byId[b].pim)
        const actP = plain.filter((b) => !byId[b].pim)
        if (actP.some((b) => !needed(b))) ok = false
        if (ok && pimP.length && pimP.every((b) => !needed(b))) ok = false
      }
    }
    memo[id] = ok
    return ok
  }
  const pimSatisfied = (d: Item): boolean => {
    const g = ASSIGN_PIM[d.id]
    if (g) return g === EXT || ppl(g).length > 0
    const tq = TEXTQ[d.id]
    if (tq) return !!(s[tq] || '').trim()
    if (d.decision) return ans[d.id] === 'yes' || ans[d.id] === 'no'
    if (d.id === 'Set up activities for client-specific requirements') return reqs.length > 0
    return ans[d.id] !== 'no'
  }
  const isDoneDep = (b: string) => (byId[b].pim ? pimSatisfied(byId[b]) : stat(b) === 'done')
  const waitingOn = (d: Item): string[] => d.blk.filter((b) => byId[b] && needed(b) && !isDoneDep(b))
  const status = (id: string): [StatusCls, string] => {
    const d = byId[id]
    if (!d) return ['na', 'Not needed']
    if (d.follow) {
      const a = ans[d.follow]
      if (a === 'yes' || a === 'no') return ['done', 'Answered: ' + (a === 'yes' ? 'Yes' : 'No')]
      return stat(id) === 'doing' ? ['doing', 'In progress'] : ['ready', 'Ready']
    }
    if (!needed(id)) return ['na', 'Not needed']
    if (d.pim) return pimSatisfied(d) ? ['done', 'Answered at PIM'] : ['wait', 'Open at PIM']
    const st = stat(id)
    if (st === 'done') return ['done', 'Done']
    if (st === 'doing') return ['doing', 'In progress']
    const w = waitingOn(d)
    return w.length ? ['wait', 'Waiting on ' + w.length] : ['ready', 'Ready']
  }
  const tasksFor = (id: string): number => {
    const out = new Set<string>()
    const walk = (x: string) => (kids[x] || []).forEach((k) => { if (!out.has(k)) { out.add(k); walk(k) } })
    walk(id)
    return Array.from(out).filter((k) => !byId[k].pim).length
  }

  // ---- checklist progress ----
  const roleKeys = Object.keys(WHO).filter((w) => w !== PIM && CATALOG.some((d) => !d.pim && d.who.indexOf(w) >= 0 && needed(d.id)))
  const chkItems = decisions.concat(Object.keys(TEXTQ).map((k) => byId[k]).filter(Boolean))
  const reqRoles = roleKeys.filter((w) => OPTIONAL_GROUPS.indexOf(w) < 0)
  const answered = chkItems.filter((d) => pimSatisfied(d) || (d.decision && ans[d.id] === 'later')).length + reqRoles.filter((w) => ppl(w).length).length
  const chkTotal = chkItems.length + reqRoles.length

  // ---- working-day dates back from SR-0 ----
  const base = s.sr0 && /^\d{4}-\d{2}-\d{2}$/.test(s.sr0) ? new Date(s.sr0 + 'T12:00:00') : null
  const shift = (n: number): Date | null => {
    if (!base) return null
    const d = new Date(base)
    let k = Math.abs(n)
    const dir = n > 0 ? -1 : 1
    while (k > 0) {
      d.setDate(d.getDate() + dir)
      const w = d.getDay()
      if (w !== 0 && w !== 6) k--
    }
    return d
  }
  const wk = (n: number) => Math.ceil(n / 5)
  const dow = (n: number) => 5 - ((n - 1) % 5)
  const startOf = (d: Item) => d.start ?? 0
  const durOf = (d: Item) => d.dur ?? 0
  const srLbl = (d: Item) => (d.post ? 'SR+' + Math.floor(-startOf(d) / 5) + ' D' + ((-startOf(d)) % 5 + 1) : 'SR-' + wk(startOf(d)) + ' D' + dow(startOf(d)))
  const durLbl = (d: Item) => plural(durOf(d), 'working day')
  const when = (d: Item): string => {
    if (d.pim) return 'At the PIM'
    const date = base ? fmtDay(shift(startOf(d))) : ''
    return srLbl(d) + ' · ' + durLbl(d) + (date ? ' · starts ' + date : '')
  }
  const lastDay = (d: Item) => (d.post ? -((-startOf(d)) + durOf(d) - 1) : startOf(d) - durOf(d) + 1)
  const dueKey = (d: Item) => -lastDay(d)
  const dueLbl = (d: Item) => {
    const n = lastDay(d)
    const sr = n > 0 ? 'SR-' + wk(n) + ' D' + dow(n) : 'SR+' + Math.floor(-n / 5) + ' D' + ((-n) % 5 + 1)
    return 'Due ' + (base ? fmtDay(shift(n)) + ' · ' : '') + sr
  }
  const dueDate = (d: Item) => (base ? shift(lastDay(d)) : null)
  const startDate = (d: Item) => (base ? shift(startOf(d)) : null)
  const today = todayIn ? new Date(todayIn) : new Date()
  today.setHours(0, 0, 0, 0)
  const isLate = (d: Item) => { const dd = dueDate(d); return !!dd && status(d.id)[0] !== 'done' && dd < today }

  // ---- proof of completion ----
  const defaultProof = (d: Item) => !d.pim && !d.follow && BUILD_RE.test(d.id)
  const needsProof = (d: Item): boolean => {
    if (d.pim) return false
    const r = s.tasks[d.id]?.proofRequired
    return r === null || r === undefined ? defaultProof(d) : !!r
  }
  const proofKind = (d: Item): ProofKind => s.tasks[d.id]?.proofType || (PROOF_SPEC[d.id] ? 'code' : 'text')
  const codeSpec = (d: Item): CodeSpec => {
    const lbl = (s.tasks[d.id]?.proofLabel || '').trim()
    const sp = PROOF_SPEC[d.id]
    if (sp && (!lbl || lbl === sp.label)) return sp
    const L = lbl || 'Reference code'
    return { label: L, ph: 'Enter the ' + L, re: /^\s*(\S.*?)\s*$/, err: 'Enter the ' + L + '.', fmt: (m) => m[1] }
  }
  const proofsOf = (id: string) => s.proofs[id] || []
  const hasProof = (id: string) => proofsOf(id).length > 0
  const notesOf = (id: string) => s.notes[id] || []

  // ---- Google Workspace automations ----
  const teamLines = s.team.split('\n').map((x) => x.trim()).filter(Boolean)
  const teamMembers = (): Member[] => teamLines.map((l) => parsePersonLine(l, allMembers))
  const bbCode = (): string => {
    const withCode = proofsOf('BlueBeam Site Session Built').filter((x) => x.code)
    return withCode.length ? withCode[withCode.length - 1].code : ''
  }
  const lastRun = (id: string): AutoRun | null => {
    const r = s.runs.filter((x) => x.taskId === id && (x.outcome === 'sent' || x.outcome === 'manual'))
    return r.length ? r.reduce((a, b) => (a.at > b.at ? a : b)) : null
  }
  const autoOf = (d: Item | undefined | null): AutoInfo | null => {
    if (!d || d.pim) return null
    const r = AUTO_RULES.find((x) => x[0].test(d.id))
    if (!r) return null
    const people = uniqBy(([] as Member[]).concat(...d.who.map(pplT)), (m) => m.name)
    const external = (r[1] === 'Gmail' && /External/.test(d.id)) || (r[1] === 'Calendar' && /external|Client/i.test(d.id))
    let audience: Audience
    let to: string
    if (external) {
      const ext = ppl(EXT)
      audience = { kind: 'external', to: ext, cc: people }
      to = (ext.length ? names(ext).join(', ') : 'Client/GC contacts (add their emails on the PIM checklist)') + (people.length ? '; cc ' + names(people).join(', ') : '')
    } else if (/^Build out site team google chat|^Invite initial/i.test(d.id)) {
      audience = { kind: 'team', to: teamMembers(), cc: [] }
      to = teamLines.join(', ') || 'The initial site team from the PIM'
    } else if (/^Add team full team/i.test(d.id)) {
      audience = { kind: 'everyone', to: allMembers, cc: [] }
      to = allPeople.join(', ') || 'Everyone named on the PIM checklist'
    } else {
      audience = { kind: 'group', to: people, cc: [] }
      to = names(people).join(', ') || d.who.map(whoLabel).join(' + ')
    }
    const when0 = base && !d.post ? ' · ' + fmtDay(shift(startOf(d))) : ''
    const code = bbCode()
    const what = /BlueBeam Session/i.test(d.id) && code ? r[2].replace('Session ID', 'Session ID ' + code) : r[2]
    return { svc: r[1], cls: SVC_CLS[r[1]], what, trigger: r[3] + when0, complete: r[4], to, audience, off: !!s.tasks[d.id]?.autoOff, ran: lastRun(d.id) }
  }
  const canRunAuto = (d: Item): boolean => {
    const a = autoOf(d)
    if (!a || a.off || !needed(d.id)) return false
    const sc = status(d.id)[0]
    return sc !== 'wait' && sc !== 'na'
  }
  const autoReady = (d: Item): boolean => {
    const a = autoOf(d)
    if (!a || a.off || !needed(d.id)) return false
    const sc = status(d.id)[0]
    return (sc === 'ready' || sc === 'doing') && !a.ran
  }

  // ---- totals ----
  const neededTasks = allTasks.filter((d) => needed(d.id))
  const doneN = neededTasks.filter((d) => stat(d.id) === 'done').length
  const needN = neededTasks.length
  const pimBy = Math.max(...tasks.filter((d) => !d.post && needed(d.id)).map(startOf).concat([1]))
  const maxW = wk(Math.max(...tasks.filter((d) => !d.post).map(startOf)))
  const allWeeks: string[] = []
  for (let w = maxW; w >= 1; w--) allWeeks.push('w' + w)
  if (tasks.some((d) => d.post)) allWeeks.push('p0')
  const colKey = (d: Item) => (d.post ? 'p' + Math.floor(-startOf(d) / 5) : 'w' + wk(startOf(d)))
  const weekRange = (k: string): { label: string; sub: string } => {
    const w = +k.slice(1)
    if (k[0] === 'p') return { label: 'SR+' + w, sub: 'After personnel are on site' }
    return { label: 'SR-' + w, sub: base ? fmtDay(shift(w * 5)) + ' – ' + fmtDay(shift(w * 5 - 4)) : w === 1 ? 'Week before SR-0' : w + ' weeks before SR-0' }
  }

  return {
    state: s, byId, kids, today, base,
    ppl, pplT, allMembers, allPeople, assignee, owners, peopleFor, assignedTo,
    decisions, clientOptItems, lpMods, tasks, allTasks, neededTasks, followTasks, reqTasks, gearTasks,
    needed, pimSatisfied, status, waitingOn, tasksFor, stat,
    roleKeys, reqRoles, chkItems, answered, chkTotal, chkDone: answered === chkTotal,
    shift, wk, dow, srLbl, durLbl, when, lastDay, dueKey, dueLbl, dueDate, startDate, isLate, startOf, durOf,
    defaultProof, needsProof, proofKind, codeSpec, proofsOf, hasProof, notesOf,
    teamLines, teamMembers, autoOf, canRunAuto, autoReady,
    doneN, needN, pimBy, allWeeks, colKey, weekRange,
  }
}

export type Model = ReturnType<typeof buildModel>

// ---------------------------------------------------------------------------------------------
// Database rows → state (supabase/prearc.sql)
// ---------------------------------------------------------------------------------------------

export type StateRow = { state_key: string; value: unknown }
export type TaskRow = { task_id: string; status: string | null; assignee: string | null; auto_off: boolean | null; proof_required: boolean | null; proof_type: string | null; proof_label: string | null }
export type EntryRow = { id: string; task_id: string; kind: string; body: string; link: string; code: string; author: string; created_at: string }
export type RunRow = { id: string; task_id: string | null; rule: string; service: string; outcome: string; summary: string; recipients: string; detail: string; run_by: string | null; created_at: string }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x.trim()) : [])
const memberList = (v: unknown): Member[] =>
  Array.isArray(v)
    ? v
        .map((x) => {
          if (typeof x === 'string') return { name: x }
          if (x && typeof x === 'object' && typeof (x as Member).name === 'string') {
            const m = x as Member
            return m.email ? { name: m.name, email: m.email } : { name: m.name }
          }
          return null
        })
        .filter((x): x is Member => !!x && !!x.name.trim())
    : []

export function rowsToState(stateRows: StateRow[], taskRows: TaskRow[], entryRows: EntryRow[], runRows: RunRow[]): PreArcState {
  const s = emptyState()
  stateRows.forEach(({ state_key: k, value: v }) => {
    if (k.startsWith('answer:')) {
      const id = k.slice(7)
      const o = (v && typeof v === 'object' ? v : {}) as { answer?: unknown; asked?: unknown }
      if (o.answer === 'yes' || o.answer === 'no' || o.answer === 'later') s.ans[id] = o.answer
      if (o.asked === true) s.asked[id] = true
    } else if (k === 'sr0' || k === 'kick' || k === 'team') s[k] = str(v)
    else if (k === 'reqs') s.reqs = strList(v)
    else if (k.startsWith('members:')) s.members[k.slice(8)] = memberList(v)
    else if (k.startsWith('gear:')) s.gear[k.slice(5)] = strList(v)
    else if (k.startsWith('std:')) {
      if (v && typeof v === 'object' && (v as { off?: unknown }).off === true) s.stdOff[k.slice(4)] = true
    } else if (k === 'config:driveFolder') s.config.driveFolder = str(v)
    else if (k === 'config:rtftTemplate') s.config.rtftTemplate = str(v)
  })
  taskRows.forEach((r) => {
    const t: TaskSettings = {}
    if (r.status === 'doing' || r.status === 'done') t.status = r.status
    if (r.assignee) t.assignee = r.assignee
    if (r.auto_off) t.autoOff = true
    if (r.proof_required !== null && r.proof_required !== undefined) t.proofRequired = r.proof_required
    if (r.proof_type === 'text' || r.proof_type === 'link' || r.proof_type === 'code' || r.proof_type === 'auto') t.proofType = r.proof_type
    if (r.proof_label) t.proofLabel = r.proof_label
    s.tasks[r.task_id] = t
  })
  entryRows.forEach((r) => {
    const e: Entry = { id: r.id, taskId: r.task_id, kind: r.kind === 'proof' ? 'proof' : 'note', text: r.body ?? '', link: r.link ?? '', code: r.code ?? '', by: r.author ?? '', at: r.created_at }
    const map = e.kind === 'proof' ? s.proofs : s.notes
    ;(map[e.taskId] = map[e.taskId] || []).push(e)
  })
  s.runs = runRows
    .map((r) => ({
      id: r.id,
      taskId: r.task_id,
      rule: r.rule,
      service: r.service,
      outcome: (['sent', 'manual', 'failed', 'skipped'].indexOf(r.outcome) >= 0 ? r.outcome : 'failed') as AutoRun['outcome'],
      summary: r.summary ?? '',
      recipients: r.recipients ?? '',
      detail: r.detail ?? '',
      runBy: r.run_by ?? '',
      at: r.created_at,
    }))
    .sort((a, b) => a.at.localeCompare(b.at))
  return s
}

