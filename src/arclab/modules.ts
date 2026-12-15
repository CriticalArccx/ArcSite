/**
 * Every ArcSite module in the ArcLab redesign: route, nav label, icon, page-band text and the
 * "Help & Training" overview. The nav rail, page bands and help panel all read from here, so a
 * module's name and description only live in one place.
 */
export type ModuleId =
  | 'dashboard'
  | 'prearc'
  | 'todo'
  | 'deliverables'
  | 'activities'
  | 'checklists'
  | 'issues'
  | 'submittals'
  | 'lessons'
  | 'jointpacks'
  | 'tamperseals'
  | 'rtft'
  | 'attributes'
  | 'neta'
  | 'equipment'
  | 'settings'

export type ModuleDef = {
  id: ModuleId
  /** Route path, as used by react-router (no leading slash for children of "/"). */
  path: string
  label: string
  icon: string
  /** Overline in the page band, after the project key. */
  over: string
  title: string
  desc: string
  help: { name: string; desc: string; chips: string[]; per: string; perChips: string[] }
}

export const MODULES: ModuleDef[] = [
  {
    id: 'dashboard',
    path: '/',
    label: 'Dashboard',
    icon: 'dashboard',
    over: 'Project delivery',
    title: 'Dashboard',
    desc: 'Your open work, deliverable progress and today’s activities for this project.',
    help: {
      name: 'Dashboard',
      desc: "Your landing page: a summary row, your open work, deliverable progress and the day's activities, all from live data.",
      chips: ['Summary tiles', 'Your To-Dos', 'Deliverables', 'Activities'],
      per: 'Project',
      perChips: ['Day', 'Person'],
    },
  },
  {
    id: 'prearc',
    path: '/prearc',
    label: 'Pre-Arc',
    icon: 'prearc',
    over: 'Pre-arc setup',
    title: 'Pre-Arc',
    desc: 'Answer the PIM checklist, then work the tasks it opens up, counting back to SR-0, the day personnel are fully on site.',
    help: {
      name: 'Pre-Arc',
      desc: 'The PIM checklist for this project and the pre-arc tasks it opens up, scheduled back from SR-0 in working days.',
      chips: ['PIM checklist', 'Scope decisions', 'SR-0 date'],
      per: 'Task',
      perChips: ['Owner', 'Start week', 'Working days', 'Status'],
    },
  },
  {
    id: 'todo',
    path: '/todo',
    label: 'To-Do',
    icon: 'todo',
    over: 'Project delivery',
    title: 'To-Do',
    desc: 'The project’s shared task list. Assign to a team or a person and move work across the board.',
    help: {
      name: 'To-Do',
      desc: 'The project\'s shared task list. Assign each task to a team or a person, move it across the board, and sync it to Google Tasks.',
      chips: ['Board and list', 'Teams', 'Review prompts', 'Google Tasks sync'],
      per: 'Task',
      perChips: ['Priority', 'System tag', 'Due date', 'Assignee'],
    },
  },
  {
    id: 'deliverables',
    path: '/milestones',
    label: 'Deliverables',
    icon: 'deliverables',
    over: 'Project delivery',
    title: 'Deliverables',
    desc: 'Progress is worked out live from each deliverable’s criteria. Status follows the percentage.',
    help: {
      name: 'Deliverables',
      desc: 'Progress is worked out live from criteria you define. Status follows the percentage: Complete, Go, Caution or Hold.',
      chips: ['Criteria', 'Live progress', 'Thresholds'],
      per: 'Deliverable',
      perChips: ['Module', 'Scope', 'Counts as done'],
    },
  },
  {
    id: 'activities',
    path: '/schedule',
    label: 'Activities',
    icon: 'activities',
    over: 'Project delivery',
    title: 'Activities',
    desc: 'The day’s commissioning schedule from LaunchPad. Open an activity for its on-site workflow.',
    help: {
      name: 'Activities',
      desc: "The day's commissioning schedule from LaunchPad. Open an activity to record its result and work through its on-site workflow.",
      chips: ['Daily schedule', 'Activity result', 'Workflows'],
      per: 'Activity',
      perChips: ['Time', 'Asset', 'LOTO', 'Result'],
    },
  },
  {
    id: 'checklists',
    path: '/checklists',
    label: 'Checklists',
    icon: 'checklists',
    over: 'Project delivery',
    title: 'Checklists',
    desc: 'CxAlloy checklists waiting for your team’s review. Numbers open the checklist in CxAlloy.',
    help: {
      name: 'Checklists',
      desc: "CxAlloy checklists waiting for your team's review, with links straight to each one in CxAlloy.",
      chips: ['CxAlloy', 'Ready statuses', 'Default reviewer'],
      per: 'Checklist',
      perChips: ['Type', 'Asset', 'Status'],
    },
  },
  {
    id: 'issues',
    path: '/issues',
    label: 'Issues',
    icon: 'issues',
    over: 'Project delivery',
    title: 'Issues',
    desc: 'CxAlloy issues in the statuses chosen for review, with links straight to each issue.',
    help: {
      name: 'Issues',
      desc: 'CxAlloy issues in the statuses chosen for review, with an optional filter by the company that raised them.',
      chips: ['CxAlloy', 'Priority filter', 'Creator company'],
      per: 'Issue',
      perChips: ['Priority', 'Asset', 'Status'],
    },
  },
  {
    id: 'submittals',
    path: '/submittals',
    label: 'Submittals',
    icon: 'submittals',
    over: 'Project delivery',
    title: 'Submittals',
    desc: 'One record covers many assets, so a single review applies to every asset it lists.',
    help: {
      name: 'Submittals',
      desc: 'One submittal covers many assets, so a single review applies to every asset it lists.',
      chips: ['Status board', 'Notes log', 'Missing count', 'Export zip'],
      per: 'Submittal',
      perChips: ['File', 'Assets', 'Status', 'Notes'],
    },
  },
  {
    id: 'lessons',
    path: '/lessonslearned',
    label: 'Lessons Learned',
    icon: 'lessons',
    over: 'Project delivery',
    title: 'Lessons Learned',
    desc: 'A quick log of things worth remembering next time. New entries post to the project’s Chat space.',
    help: {
      name: 'Lessons Learned',
      desc: "A quick, per-project log of things worth remembering next time. New entries post to the project's Chat space.",
      chips: ['Categories', 'Google Chat', '/lesson command'],
      per: 'Lesson',
      perChips: ['Title', 'Category', 'Date'],
    },
  },
  {
    id: 'jointpacks',
    path: '/jointpacks',
    label: 'Joint Packs',
    icon: 'jointpacks',
    over: 'Project delivery',
    title: 'Joint Packs',
    desc: 'Top, side and bottom photos for every joint pack, saved to Drive from the phone or iPad camera.',
    help: {
      name: 'Joint Packs',
      desc: 'Top, side and bottom photos for every joint pack, saved to Drive straight from the phone or iPad camera.',
      chips: ['In-page camera', 'Asset list', 'Photo gallery'],
      per: 'Joint pack',
      perChips: ['Top', 'Side', 'Bottom'],
    },
  },
  {
    id: 'tamperseals',
    path: '/tamperseals',
    label: 'Tamper Seals',
    icon: 'tamperseals',
    over: 'Project delivery',
    title: 'Tamper Seals',
    desc: 'Log seal installs and inspections, and approve or deny requests to break seals.',
    help: {
      name: 'Tamper Seals',
      desc: 'Log seal installs and inspections, and approve or deny requests to break seals.',
      chips: ['Range entry', 'Seal log', 'Break requests', 'Decision email'],
      per: 'Seal',
      perChips: ['Seal number', 'Asset', 'Sub area', 'Status'],
    },
  },
  {
    id: 'rtft',
    path: '/rtft',
    label: 'RTFT',
    icon: 'rtft',
    over: 'Project delivery',
    title: 'RTFT Tracker',
    desc: 'Ready-to-functional-test inspections per asset, and which assets still need one.',
    help: {
      name: 'RTFT',
      desc: 'Ready-to-functional-test inspections per asset, and which assets still need one.',
      chips: ['Log RTFT', 'Coverage badge', 'From an activity'],
      per: 'Inspection',
      perChips: ['Equipment', 'Type', 'Inspector', 'L2 pass'],
    },
  },
  {
    id: 'attributes',
    path: '/attributes',
    label: 'Asset Attributes',
    icon: 'attributes',
    over: 'Project delivery',
    title: 'Asset Attributes',
    desc: 'Nameplate and spec data per asset. Shares its sheet with LaunchPad, so both always match.',
    help: {
      name: 'Asset Attributes',
      desc: 'Nameplate and spec data per asset. It shares its sheet with LaunchPad, so both apps always show the same values.',
      chips: ['Grouped fields', 'Missing values', 'Photo scan', 'QR scan'],
      per: 'Asset',
      perChips: ['Nameplate', 'Delivery', 'General'],
    },
  },
  {
    id: 'neta',
    path: '/netatracker',
    label: 'NETA Tracker',
    icon: 'neta',
    over: 'Project delivery',
    title: 'NETA Tracker',
    desc: 'The project’s NETA tracker sheet, live. A box ticked here is ticked in the sheet.',
    help: {
      name: 'NETA Tracker',
      desc: "The project's NETA tracker sheet inside ArcSite. A box ticked here is ticked in the live sheet.",
      chips: ['Submissions', 'Returned files', 'Sheet write-back'],
      per: 'Document',
      perChips: ['Zone', 'Area', 'Category'],
    },
  },
  {
    id: 'equipment',
    path: '/equipmenttracker',
    label: 'Equipment Tracker',
    icon: 'equipment',
    over: 'Project delivery',
    title: 'Equipment Tracker',
    desc: 'Where every asset is in commissioning, by phase. Mirrors LaunchPad’s tracker.',
    help: {
      name: 'Equipment Tracker',
      desc: 'Where every asset is in commissioning, by phase. Mirrors LaunchPad\'s tracker.',
      chips: ['Cards', 'Checklists', 'Matrix', 'List', 'Calendar'],
      per: 'Asset',
      perChips: ['L2', 'L3', 'L4', 'Issues'],
    },
  },
  {
    id: 'settings',
    path: '/settings',
    label: 'Settings',
    icon: 'settings',
    over: 'Project delivery',
    title: 'Settings',
    desc: 'App-wide settings for this project. Everyone can view; only admins can change them.',
    help: {
      name: 'Settings',
      desc: 'App-wide settings for this project. Everyone can see them; only admins can change them.',
      chips: ['Authorized users', 'Modules', 'Workflows', 'Integrations'],
      per: 'Project',
      perChips: ['Users', 'Modules', 'Tabs'],
    },
  },
]

export function moduleById(id: ModuleId): ModuleDef {
  return MODULES.find((m) => m.id === id)!
}

/** The module a URL path belongs to (Dashboard for "/" and anything unknown). */
export function moduleForPath(pathname: string): ModuleDef {
  const hit = MODULES.filter((m) => m.path !== '/').find((m) => pathname === m.path || pathname.startsWith(m.path + '/'))
  return hit ?? MODULES[0]
}
