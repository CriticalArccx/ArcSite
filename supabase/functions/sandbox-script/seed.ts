// Sample data for the SANDBOX project (ARC-777), written by sandbox-script's `reset` action.
// Dates are relative to the `today` the caller sends (their local date), so the schedule always
// has work on it right after a reset. Keys starting with "__" aren't tables: they're the fake
// Apps Script data kept in arcapp_sandbox_store (checklists, issues, attributes, joint packs, NETA).

export type Row = Record<string, unknown>

const P = 'SANDBOX'
let OWNER = ''
let OWNER_NAME = ''
let BASE = new Date()

function iso(offsetDays = 0): string {
  const d = new Date(BASE)
  d.setUTCDate(d.getUTCDate() + offsetDays)
  return d.toISOString().slice(0, 10)
}
function stamp(offsetDays = 0, hour = 9): string {
  const d = new Date(BASE)
  d.setUTCDate(d.getUTCDate() + offsetDays)
  d.setUTCHours(hour + 8, 0, 0, 0) // ~Pacific working hours
  return d.toISOString()
}
function uuid(): string {
  return crypto.randomUUID()
}

/** A labelled grey tile, standing in for a Drive photo. */
export function placeholderPhoto(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#d6d3cb"/><text x="200" y="150" font-family="Arial" font-size="22" text-anchor="middle" fill="#4e4c46">${label}</text><text x="200" y="182" font-family="Arial" font-size="14" text-anchor="middle" fill="#6a675f">sandbox sample photo</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const ASSETS: Array<{ asset: string; place: string; type: string; zone: string; area: string }> = [
  { asset: 'ATS-1A', place: 'Electrical Room 1', type: 'ATS', zone: 'ZONE 1', area: 'EY01' },
  { asset: 'ATS-1B', place: 'Electrical Room 1', type: 'ATS', zone: 'ZONE 1', area: 'EY01' },
  { asset: 'SWGR-1', place: 'Electrical Room 1', type: 'Switchgear', zone: 'ZONE 1', area: 'EY01' },
  { asset: 'UPS-2A', place: 'Electrical Room 2', type: 'UPS', zone: 'ZONE 2', area: 'EY02' },
  { asset: 'UPS-2B', place: 'Electrical Room 2', type: 'UPS', zone: 'ZONE 2', area: 'EY02' },
  { asset: 'GEN-1', place: 'Generator Yard', type: 'Generator', zone: 'ZONE 3', area: 'GY01' },
  { asset: 'PDU-3A', place: 'Data Hall 1', type: 'PDU', zone: 'ZONE 2', area: 'DH01' },
  { asset: 'PDU-3B', place: 'Data Hall 1', type: 'PDU', zone: 'ZONE 2', area: 'DH01' },
  { asset: 'AHU-1', place: 'Mechanical Room', type: 'AHU', zone: 'ZONE 3', area: 'MR01' },
  { asset: 'CRAH-4', place: 'Data Hall 1', type: 'CRAH', zone: 'ZONE 2', area: 'DH01' },
]
const ACTIVITIES = ['L2 Installation Verification', 'L3 Functional Test', 'L4 Integrated Systems Test', 'Tamper Seal Inspection', 'Joint Pack Torque Check', 'RTFT Inspection']
const RESULTS = ['Pass', 'Fail', 'Rescheduled', 'In Progress', 'Incomplete']
const TRADES = ['Acme Electric', 'Summit Mechanical', 'Northline Controls']
const PEOPLE = [
  { name: 'Jordan Reyes', company: 'CriticalArc', email: 'jordan.reyes@example.com' },
  { name: 'Sam Patel', company: 'CriticalArc', email: 'sam.patel@example.com' },
  { name: 'Alex Kim', company: 'Acme Electric', email: 'alex.kim@example.com' },
  { name: 'Morgan Lee', company: 'Summit Mechanical', email: 'morgan.lee@example.com' },
]
const CX = 'https://demo.cxalloy.com/project/70'

export function buildSeed(opts: { today: string; owner: string; ownerName: string; scriptUrl: string }): Record<string, Row[]> {
  BASE = /^\d{4}-\d{2}-\d{2}$/.test(opts.today) ? new Date(`${opts.today}T00:00:00Z`) : new Date()
  OWNER = opts.owner
  OWNER_NAME = opts.ownerName || opts.owner
  const SANDBOX_SCRIPT_BASE = opts.scriptUrl

  // ---- Launchpad project + settings ----
  const settings: Record<string, string> = {
    joint_pack_enabled: 'true',
    joint_pack_script_url: `${SANDBOX_SCRIPT_BASE}?script=jointpack`,
    joint_pack_photos_folder: 'sandbox-folder',
    neta_tracker_enabled: 'true',
    neta_tracker_script_url: `${SANDBOX_SCRIPT_BASE}?script=neta`,
    neta_tracker_sheet_url: '',
    asset_attributes_enabled: 'true',
    checklist_ready_statuses: 'Finished',
    issue_review_statuses: 'Pending Verification',
    issue_creator_company_filter: '',
    submittal_exempt_assets: '',
    checklist_todo_enabled: 'true',
    issue_todo_enabled: 'true',
    neta_submissions_todo_enabled: 'true',
    neta_returned_todo_enabled: 'true',
    cxalloy_link_base_override: 'demo.cxalloy.com/70',
    milestone_complete_threshold: '100',
    milestone_go_threshold: '70',
    milestone_caution_threshold: '40',
    equipment_tracker_script_url: `${SANDBOX_SCRIPT_BASE}?script=eqtracker`,
    google_chat_webhook_url: '',
  }
  const arcapp_settings: Row[] = Object.entries(settings).map(([setting_key, setting_value]) => ({ project_key: P, setting_key, setting_value, updated_by: OWNER, updated_at: stamp(-3) }))

  // ---- Dropdown options + schedule ----
  const dropdown: Row[] = []
  ASSETS.forEach((a, i) => dropdown.push({ Places: a.place, Assets: a.asset, Activities: ACTIVITIES[i] ?? null, Results: RESULTS[i] ?? null, Trade_Partners: TRADES[i] ?? null, Times: null, Zone: a.zone }))

  const schedule: Row[] = []
  const plan: Array<[number, string, number, number, string, string]> = [
    // [day offset, time, asset index, activity index, status, result]
    [-1, '07:00', 0, 1, 'Complete', 'Pass'],
    [-1, '09:30', 3, 0, 'Complete', 'Pass'],
    [-1, '13:00', 5, 1, 'Hold - issue found', 'Fail'],
    [0, '07:00', 0, 3, 'Scheduled', ''],
    [0, '07:30', 1, 1, 'Scheduled', ''],
    [0, '08:00', 2, 4, 'In progress', ''],
    [0, '09:00', 3, 1, 'Scheduled', ''],
    [0, '10:30', 4, 5, 'Caution - access delay', ''],
    [0, '13:00', 6, 0, 'Scheduled', ''],
    [0, '14:00', 8, 2, 'Scheduled', ''],
    [0, '15:30', 9, 1, 'Scheduled', ''],
    [1, '07:00', 5, 2, 'Scheduled', ''],
    [1, '09:00', 7, 0, 'Scheduled', ''],
    [1, '11:00', 1, 3, 'Scheduled', ''],
    [2, '08:00', 4, 1, 'Scheduled', ''],
  ]
  for (const [day, time, ai, act, status, result] of plan) {
    const a = ASSETS[ai]
    schedule.push({ day_label: iso(day), time, place: a.place, activity: ACTIVITIES[act], asset: a.asset, status, trade_partners: TRADES[ai % TRADES.length], result, loto: act === 1 || act === 2 ? 'Yes' : 'No' })
  }

  // ---- Tamper seals, break requests, RTFT ----
  const seals: Row[] = []
  ASSETS.slice(0, 6).forEach((a, i) => {
    for (let s = 0; s < 2; s++) {
      seals.push({
          asset_name: a.asset,
        location: a.place,
        sub_area: s === 0 ? 'Front panel' : 'Rear panel',
        seal_number: String(1200 + i * 2 + s).padStart(7, '0'),
        inspection_date: iso(-2),
        inspection_notes: '',
        signoff: OWNER,
        status: i === 2 ? 'Break Requested (Pending Approval)' : 'Intact',
        responsible_party: TRADES[i % TRADES.length],
        break_date: '',
        break_reason: '',
        created_at: stamp(-2, 10 + i),
      })
    }
  })
  const breakRequests: Row[] = [
    {
      asset_name: 'SWGR-1',
      location: 'Electrical Room 1',
      requested_seal_numbers: '0001204, 0001205',
      reason: 'Need to open both panels to re-torque bus connections found during L3.',
      requestor_name: 'Alex Kim',
      requestor_company: 'Acme Electric',
      requestor_email: OWNER,
      created_at: stamp(-1, 15),
      ccm_decision: 'Pending',
      decided_by: null,
      decided_at: null,
      decision_notes: '',
    },
  ]
  const rtft: Row[] = [
    { created_at: stamp(-3, 11), inspection_date: iso(-3), equipment: 'AHU-1', equipment_type: 'AHU', ofe: false, inspector: 'Jordan Reyes', ops_team_present: 'Yes', cxa_present: 'Yes', gc_present: 'No', issues_found: 'No', corrected_immediately: '', issue_description: '', entered_bim: '', bim_issue_number: '', l2_pass: 'Yes', signoff: OWNER },
    { created_at: stamp(-2, 14), inspection_date: iso(-2), equipment: 'CRAH-4', equipment_type: 'CRAH', ofe: true, inspector: 'Sam Patel', ops_team_present: 'Yes', cxa_present: 'Yes', gc_present: 'Yes', issues_found: 'Yes', corrected_immediately: 'No', issue_description: 'Filter rack missing two filters.', entered_bim: 'Yes', bim_issue_number: 'BIM-311', l2_pass: 'No', signoff: OWNER },
    { created_at: stamp(-1, 9), inspection_date: iso(-1), equipment: 'UPS-2A', equipment_type: 'UPS', ofe: false, inspector: 'Jordan Reyes', ops_team_present: 'No', cxa_present: 'Yes', gc_present: 'Yes', issues_found: 'No', corrected_immediately: '', issue_description: '', entered_bim: '', bim_issue_number: '', l2_pass: 'Yes', signoff: OWNER },
  ]

  // ---- Equipment tracker ----
  const statusSets: Array<[string, string, string]> = [
    ['Complete', 'Complete', 'In Progress'],
    ['Complete', 'In Progress', 'N/A'],
    ['Complete', 'Not Started', 'N/A'],
    ['Complete', 'Complete', 'Complete'],
    ['In Progress', 'Not Started', 'N/A'],
    ['Complete', 'In Progress', 'Not Started'],
    ['Not Started', 'Not Started', 'N/A'],
    ['Complete', 'Complete', 'N/A'],
    ['In Progress', 'Not Started', 'N/A'],
    ['Complete', 'In Progress', 'N/A'],
  ]
  let cl = 100
  let iss = 1
  const trackerRows = ASSETS.map((a, i) => {
    const [l2, l3, l4] = statusSets[i]
    const row: Record<string, string> = { Asset: a.asset, Area: a.area, Asset_Link: `${CX}/equipment/${i + 1}` }
    const levels: Array<[string, string]> = [['L2', l2], ['L3', l3], ['L4', l4]]
    for (const [lvl, st] of levels) {
      row[`${lvl} Overall Status`] = st
      if (st === 'N/A') continue
      const done = st === 'Complete'
      row[`${lvl} Gate CL 1`] = `CL-${cl} (${done ? 'Finished' : st === 'In Progress' ? 'In Progress' : 'Not Started'})`
      row[`${lvl} Gate CL 1_Link`] = `${CX}/checklists/${cl++}`
      row[`${lvl} Support CL 1`] = `CL-${cl} (${done || st === 'In Progress' ? 'Finished' : 'Not Started'})`
      row[`${lvl} Support CL 1_Link`] = `${CX}/checklists/${cl++}`
    }
    if (i % 3 === 0) {
      row['Issue 1'] = `ISS-${iss} (${i === 0 ? 'Open - Gating' : 'Open'})`
      row['Issue 1_Link'] = `${CX}/constructionissue/${iss++}`
    }
    return row
  })
  const launchpad_equipment_tracker_data: Row[] = [
    {
      project_key: P,
      data: trackerRows,
      phase_rules: [{ active: 'TRUE', phase: 'L3', prevStatus: 'Complete', maxGate: '0', maxSupport: '0', maxGatingIssues: '0', resultingStatus: 'Ready for L3', color: '#4ebd4f' }],
      synced_at: stamp(0, 6),
    },
  ]
  const launchpad_equipment_tracker_config: Row[] = [
    {
      project_key: P,
      config: {
        openStatuses: [{ name: 'Not Started', color: '#ffcdd2' }, { name: 'In Progress', color: '#fff3c4' }],
        closedStatuses: [{ name: 'Finished', color: '#c8e6c9' }],
        cxCompleteStatuses: [{ name: 'Complete', color: '#4ebd4f' }],
        testOpenStatuses: [{ name: 'Not Started', color: '#ffcdd2' }],
        testClosedStatuses: [{ name: 'Finished', color: '#c8e6c9' }],
        issueOpenStatuses: [{ name: 'Open', color: '#ffcdd2' }],
        issueClosedStatuses: [{ name: 'Closed', color: '#c8e6c9' }],
        gatingIssues: [{ name: 'Gating', color: '#e53935' }],
        nonGatingIssues: [{ name: 'Open', color: '#fbc02d' }],
      },
      updated_by: OWNER,
    },
  ]

  // ---- Teams, tasks, workflows ----
  const teamElec = uuid()
  const teamMech = uuid()
  const arcapp_teams: Row[] = [
    { id: teamElec, project_key: P, name: 'Electrical Cx', members: [{ name: 'Jordan Reyes', email: 'jordan.reyes@example.com' }, { name: OWNER_NAME, email: OWNER }], updated_at: stamp(-10), updated_by: OWNER },
    { id: teamMech, project_key: P, name: 'Mechanical Cx', members: [{ name: 'Sam Patel', email: 'sam.patel@example.com' }], updated_at: stamp(-10), updated_by: OWNER },
  ]
  const task = (text: string, tag: string, due: number | null, status: string, extra: Row = {}): Row => ({
    id: uuid(),
    project_key: P,
    text,
    tag,
    sys: '',
    due_date: due === null ? null : iso(due),
    status,
    done: status === 'done',
    completed_at: status === 'done' ? stamp(-1) : null,
    assigned_team_id: null,
    assigned_email: null,
    assigned_name: null,
    created_by: OWNER,
    updated_by: OWNER,
    updated_at: stamp(-2),
    ...extra,
  })
  const arcapp_tasks: Row[] = [
    task('Confirm LOTO plan for ATS-1B L3', 'crit', 0, 'todo', { assigned_email: OWNER, assigned_name: OWNER_NAME }),
    task('Chase Acme for SWGR-1 torque records', 'high', 1, 'in_progress', { assigned_team_id: teamElec }),
    task('Upload GEN-1 load bank report', 'norm', 3, 'todo', { assigned_team_id: teamMech }),
    task('Review CRAH-4 filter issue fix', 'high', -1, 'todo', { assigned_email: 'sam.patel@example.com', assigned_name: 'Sam Patel' }),
    task('Walk Data Hall 1 with the owner', 'norm', null, 'done'),
  ]
  const arcapp_workflows: Row[] = [
    { id: uuid(), project_key: P, name: 'Functional testing', activities: ['L3 Functional Test', 'L4 Integrated Systems Test'], items: ['late_time_personnel', 'tamper_seal', 'joint_pack_photos'], created_at: stamp(-20), updated_at: stamp(-20), updated_by: OWNER },
    { id: uuid(), project_key: P, name: 'Inspections', activities: ['Tamper Seal Inspection', 'RTFT Inspection'], items: ['tamper_seal', 'rtft'], created_at: stamp(-19), updated_at: stamp(-19), updated_by: OWNER },
  ]

  // ---- Submittals, lessons, milestones ----
  const sampleDoc = `data:text/plain;charset=utf-8,${encodeURIComponent('Sandbox sample submittal. Replace with a real file in a real project.')}`
  const arcapp_submittals: Row[] = [
    { id: uuid(), project_key: P, title: 'ATS-1A/1B product data', file_url: sampleDoc, file_name: 'ATS product data.txt', assets: ['ATS-1A', 'ATS-1B'], review_status: 'Approved', notes_log: [{ text: 'Approved as submitted.', author: OWNER_NAME, at: stamp(-6) }], updated_by: OWNER, updated_at: stamp(-6), created_at: stamp(-9) },
    { id: uuid(), project_key: P, title: 'UPS battery runtime calcs', file_url: sampleDoc, file_name: 'UPS runtime.txt', assets: ['UPS-2A', 'UPS-2B'], review_status: 'In Review', notes_log: [], updated_by: OWNER, updated_at: stamp(-2), created_at: stamp(-3) },
    { id: uuid(), project_key: P, title: 'GEN-1 load bank procedure', file_url: sampleDoc, file_name: 'Load bank procedure.txt', assets: ['GEN-1'], review_status: 'Not Started', notes_log: [], updated_by: OWNER, updated_at: stamp(-1), created_at: stamp(-1) },
  ]
  const arcapp_lessons_learned: Row[] = [
    { id: uuid(), project_key: P, title: 'Book generator fuel deliveries before load bank day', description: 'Load bank slipped a day waiting on fuel.', category: 'Process', logged_by: OWNER, logged_at: iso(-12), updated_by: OWNER, updated_at: stamp(-12), created_at: stamp(-12) },
    { id: uuid(), project_key: P, title: 'Label ATS control wiring before L3', description: 'Saved an hour tracing circuits during the functional test.', category: 'Electrical', logged_by: OWNER, logged_at: iso(-5), updated_by: OWNER, updated_at: stamp(-5), created_at: stamp(-5) },
  ]
  const arcapp_milestones: Row[] = [
    {
      id: uuid(),
      project_key: P,
      name: 'Electrical rooms ready for L4',
      due_date: iso(14),
      criteria: [
        { module: 'checklists', scope: { by: 'areas', areas: ['Electrical Room 1', 'Electrical Room 2'] }, targetStatuses: ['Finished'] },
        { module: 'issues', scope: { by: 'areas', areas: ['Electrical Room 1', 'Electrical Room 2'] }, targetStatuses: ['Closed'], priorities: [] },
      ],
      updated_by: OWNER,
      updated_at: stamp(-4),
      created_at: stamp(-8),
    },
    {
      id: uuid(),
      project_key: P,
      name: 'Submittals approved',
      due_date: iso(7),
      criteria: [{ module: 'submittals', scope: { by: 'assets', assets: ASSETS.map((a) => a.asset) }, targetStatuses: ['Approved'] }],
      updated_by: OWNER,
      updated_at: stamp(-4),
      created_at: stamp(-8),
    },
  ]

  // ---- Fake Apps Script data (handlers.ts) ----
  const checklistStatuses = ['Finished', 'In Progress', 'Not Started', 'Finished', 'Finished']
  const __cx_checklists: Row[] = []
  ASSETS.forEach((a, i) => {
    for (const [k, type] of (['L2', 'L3'] as const).entries()) {
      const num = 500 + i * 2 + k
      __cx_checklists.push({ checklist_id: String(num), number: `CL-${num}`, name: `${a.asset} ${type} ${type === 'L2' ? 'Installation' : 'Functional'}`, asset_name: a.asset, type_name: type, status: checklistStatuses[(i + k) % checklistStatuses.length], discipline: a.type === 'AHU' || a.type === 'CRAH' ? 'Mechanical' : 'Electrical', assigned_name: TRADES[i % TRADES.length], date_created: iso(-30 + i) })
    }
  })
  const __cx_issues: Row[] = [
    { issue_id: '1', name: 'ATS-1A transfer time over spec', description: 'Measured 12 cycles; spec is 10.', asset_name: 'ATS-1A', priority: 'High', status: 'Open', created_by: 'Jordan Reyes', assigned_name: 'Acme Electric', source_type: 'Checklist', due_date: iso(3), date_created: iso(-4) },
    { issue_id: '2', name: 'UPS-2A missing nameplate', description: 'Nameplate not installed.', asset_name: 'UPS-2A', priority: 'Low', status: 'Pending Verification', created_by: 'Sam Patel', assigned_name: 'Acme Electric', source_type: 'Field', due_date: iso(5), date_created: iso(-6) },
    { issue_id: '3', name: 'GEN-1 coolant leak at hose clamp', description: 'Drip under radiator after 2 hrs.', asset_name: 'GEN-1', priority: 'High', status: 'Open', created_by: 'Jordan Reyes', assigned_name: 'Summit Mechanical', source_type: 'Checklist', due_date: iso(1), date_created: iso(-2) },
    { issue_id: '4', name: 'CRAH-4 filter rack incomplete', description: 'Two filters missing.', asset_name: 'CRAH-4', priority: 'Medium', status: 'Pending Verification', created_by: 'Sam Patel', assigned_name: 'Summit Mechanical', source_type: 'RTFT', due_date: iso(2), date_created: iso(-2) },
    { issue_id: '5', name: 'PDU-3A breaker labels wrong', description: 'Panel schedule does not match.', asset_name: 'PDU-3A', priority: 'Medium', status: 'Closed', created_by: 'Jordan Reyes', assigned_name: 'Acme Electric', source_type: 'Field', due_date: iso(-1), date_created: iso(-10) },
  ]
  const __cx_settings: Row[] = [
    { 'Checklist Status Name': 'Not Started', 'Checklist Type Name': 'L2', 'Issue Status Name': 'Open', 'Issue Priority Name': 'High' },
    { 'Checklist Status Name': 'In Progress', 'Checklist Type Name': 'L3', 'Issue Status Name': 'Pending Verification', 'Issue Priority Name': 'Medium' },
    { 'Checklist Status Name': 'Finished', 'Checklist Type Name': 'L4', 'Issue Status Name': 'Closed', 'Issue Priority Name': 'Low' },
  ]
  const __cx_people: Row[] = PEOPLE.map((p) => ({ Name: p.name, Company: p.company }))

  const makers: Record<string, [string, string]> = { ATS: ['ASCO', '7000 Series'], Switchgear: ['Eaton', 'Magnum DS'], UPS: ['Vertiv', 'Liebert EXL S1'], Generator: ['Caterpillar', 'C175-16'], PDU: ['Schneider', 'PDPM150'], AHU: ['Trane', 'Performance Climate Changer'], CRAH: ['Stulz', 'CyberAir 3PRO'] }
  const __attributes: Row[] = ASSETS.map((a, i) => {
    const [mfr, model] = makers[a.type] ?? ['TBD', 'TBD']
    const known = i % 3 !== 2
    return {
      'Asset Name': a.asset,
      Manufacturer: mfr,
      Model: known ? model : 'TBD',
      'Serial Number': known ? `SN${(48213 + i * 97).toString()}` : '',
      'Nameplate: Voltage': a.type === 'AHU' || a.type === 'CRAH' ? '480V' : known ? '480V' : 'TBD',
      'Nameplate: Amperage': known ? `${400 + i * 100}A` : '',
      'Nameplate: Phase': '3',
      'Nameplate: Frequency': '60 Hz',
      'Delivery: Ship Date': iso(-60 + i),
      'Delivery: Received Date': i < 7 ? iso(-50 + i) : 'TBD',
      'Delivery: Storage Location': a.place,
    }
  })

  const __jp_rows: Row[] = [
    { row: 2, building: P, asset: 'SWGR-1', jointPackNumber: 'JP-01', topUrl: placeholderPhoto('SWGR-1 JP-01 Top'), sideUrl: placeholderPhoto('SWGR-1 JP-01 Side'), bottomUrl: placeholderPhoto('SWGR-1 JP-01 Bottom') },
    { row: 3, building: P, asset: 'SWGR-1', jointPackNumber: 'JP-02', topUrl: placeholderPhoto('SWGR-1 JP-02 Top'), sideUrl: '', bottomUrl: '' },
    { row: 4, building: P, asset: 'ATS-1A', jointPackNumber: 'JP-01', topUrl: '', sideUrl: '', bottomUrl: '' },
  ]

  const neta = ASSETS.slice(0, 6).map((a, i) => ({ a, i }))
  const __neta_submissions: Row[] = neta.map(({ a, i }) => ({
    row: i + 2,
    zone: a.zone,
    area: a.area,
    category: a.type,
    documentName: `${a.asset} NETA Report.pdf`,
    submittedDate: iso(-14 + i),
    folderLocation: i % 2 ? 'READY TO UPLOAD' : 'SUBMITTED',
    folderLocationUrl: '',
    documentLink: `${a.asset} NETA Report.pdf`,
    documentLinkUrl: '',
    clericalReview: i !== 4,
    submittedToGoogle: i < 3,
    issuesFound: i === 1,
    comments: i === 1 ? 'Missing torque values on page 3.' : '',
  }))
  const __neta_returned: Row[] = neta.slice(0, 3).map(({ a, i }) => ({
    row: i + 2,
    zone: a.zone,
    area: a.area,
    category: a.type,
    documentName: `${a.asset} NETA Report.pdf`,
    submittedDate: iso(-10 + i),
    folderLocation: '',
    folderLocationUrl: '',
    documentLink: '',
    documentLinkUrl: '',
    issues: i === 1 ? 'Torque values missing' : 'None',
    technicalReview: true,
    stampPresent: i === 1 ? 'N/A' : true,
    netaCompleted: i !== 1,
    uploadedToAcc: i === 0 ? true : i === 1 ? 'N/A' : false,
    comments: '',
  }))

  return {
    arcapp_settings,
    [`${P}dropdownoptions`]: dropdown,
    [`${P}BackEndData`]: schedule,
    [`${P}Assets`]: seals,
    [`${P}BreakRequests`]: breakRequests,
    [`${P}RTFT`]: rtft,
    launchpad_equipment_tracker_data,
    launchpad_equipment_tracker_config,
    arcapp_teams,
    arcapp_tasks,
    arcapp_workflows,
    arcapp_submittals,
    arcapp_lessons_learned,
    arcapp_milestones,
    arcapp_item_assignments: [],
    arcapp_equipment_phase_events: [],
    __cx_checklists,
    __cx_issues,
    __cx_settings,
    __cx_people,
    __attributes,
    __jp_rows,
    __neta_submissions,
    __neta_returned,
  }
}
