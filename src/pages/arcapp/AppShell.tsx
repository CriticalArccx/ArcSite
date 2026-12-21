import { useState, useEffect, useCallback } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useCurrentUser } from '../../lib/useCurrentUser'
import {
  useGetSchedule, useGetResultOptions, useSaveResult, useLogTamperSeals, useSubmitRtft,
  useGetSettings, useSaveSetting, useSaveDefaultAssignee, useGetWorkflows, WORKFLOWS_CHANGED_EVENT, useGetWorkflowItems, useGetCxAlloyLinkBase, parseCxAlloyLinkBase,
  useGetTasks, useSaveTask, useSetTaskDone, useSetTaskStatus, useDeleteTask, useGetTeams, useSaveTeam, useDeleteTeam,
  queueGoogleTasksPush, startJointPackSync,
} from '../../lib/api'
import type { TaskInput, DefaultAssignee, MilestoneStatusStyles } from '../../lib/api'
import { DEFAULT_MILESTONE_STATUS_STYLES } from '../../lib/api'
import type { WorkflowItem } from './workflowItems'
import type { ShellContext } from './ShellContext'
import type { ScheduleRow, ScheduleState, ActivityAnswer, Todo, Team, TeamMember, TaskStatus } from './types'
import { localIsoDate, addDaysIso } from './utils'
import Topbar from './components/Topbar'
import Sidebar from './components/Sidebar'
import HelpWidget from '../../arclab/HelpWidget'
import OfflineStatus from './components/OfflineStatus'
import { moduleForPath } from '../../arclab/modules'
import { useTheme, themeClass } from '../../arclab/theme'
import ActivityDrawer from './components/ActivityDrawer'
import SignInPage from './components/SignInPage'
import ProjectPickerPage from './components/ProjectPickerPage'
import RequestAccessPage from './components/RequestAccess'
import { useOpenItemsData } from './components/OpenItemsTodoPanel'
import type { SealPayloadRow } from './components/TamperSealSection'
import type { RtftPayload } from './components/RtftSection'

/**
 * The persistent app shell (ArcLab redesign: header, nav rail, Help & Training button) plus
 * everything every routed page might need,
 * fetched/held once here and handed down via <Outlet context>. Replaces the old single-page
 * Dashboard — each nav item that used to scroll to a section on one long page now routes to its
 * own page (see App.tsx), with this shell providing the surrounding chrome (topbar, sidebar,
 * footer) and the Activity Drawer, which can be opened from more than one page.
 */
export default function AppShell() {
  const { user, loading: userLoading, authError, projectChoice, needsAccess, confirmProject, signInWithGoogle, signInWithEmail, signOut, clearAuthError } = useCurrentUser()
  const location = useLocation()
  // Light or dark (matte) theme, per browser — see src/arclab/theme.ts.
  const [theme, setTheme] = useTheme()

  const scheduleFn = useGetSchedule()
  const optionsFn = useGetResultOptions()
  const saveResultFn = useSaveResult()
  const logSealsFn = useLogTamperSeals()
  const submitRtftFn = useSubmitRtft()
  const settingsFn = useGetSettings()
  const saveSettingFn = useSaveSetting()
  const saveDefaultAssigneeFn = useSaveDefaultAssignee()
  const cxAlloyLinkBaseFn = useGetCxAlloyLinkBase()
  const workflowsFn = useGetWorkflows()
  const workflowItemsFn = useGetWorkflowItems()
  const tasksFn = useGetTasks()
  const saveTaskFn = useSaveTask()
  const setTaskDoneFn = useSetTaskDone()
  const setTaskStatusFn = useSetTaskStatus()
  const deleteTaskFn = useDeleteTask()
  const teamsFn = useGetTeams()
  const saveTeamFn = useSaveTeam()
  const deleteTeamFn = useDeleteTeam()

  const [selectedDate, setSelectedDate] = useState<string>(localIsoDate())
  const [rows, setRows] = useState<ScheduleRow[]>([])
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const [todos, setTodos] = useState<Todo[]>([])
  const [teams, setTeams] = useState<Team[]>([])
  const [selectedRowId, setSelectedRowId] = useState<string | number | null>(null)
  const [answers, setAnswers] = useState<Record<string, ActivityAnswer>>({})

  // Load schedule whenever the selected day changes — gated on being signed in (see the
  // `!user` early return near the bottom of this component) so nothing fetches at all before
  // that, not just before it's shown.
  useEffect(() => {
    if (!user) return
    setSelectedRowId(null)
    void scheduleFn.trigger({ date: selectedDate })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, !!user])

  // Sync local rows from the fetched data.
  useEffect(() => {
    if (scheduleFn.data) {
      setRows(scheduleFn.data as ScheduleRow[])
      setLastSync(new Date().toLocaleTimeString())
    }
  }, [scheduleFn.data])

  // Load result options + settings once sign-in resolves (this used to fire unconditionally on
  // mount — now it waits for `user`, so a signed-out/not-yet-authorized visitor triggers zero
  // Supabase queries, not just zero visible UI).
  useEffect(() => {
    if (!user) return
    void optionsFn.trigger()
    void settingsFn.trigger()
    void cxAlloyLinkBaseFn.trigger()
    void workflowsFn.trigger()
    void workflowItemsFn.trigger()
    void tasksFn.trigger()
    void teamsFn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!user])

  // ARC-716: upload joint pack photos saved on this device while offline, now and whenever the
  // connection comes back, from whichever page is open.
  useEffect(() => {
    if (!user) return
    return startJointPackSync()
  }, [!!user])

  // Workflows used to load once at sign-in, so edits in Settings (e.g. filling in the Other
  // workflow) never reached the activity drawer until a reload (ARC-704). Refetch after any save,
  // and each time an activity is opened so other people's edits apply too. trigger() keeps the
  // current data while it reloads, so the drawer doesn't flicker.
  useEffect(() => {
    if (!user) return
    const refresh = () => {
      void workflowsFn.trigger()
      void workflowItemsFn.trigger()
    }
    window.addEventListener(WORKFLOWS_CHANGED_EVENT, refresh)
    return () => window.removeEventListener(WORKFLOWS_CHANGED_EVENT, refresh)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!user])
  useEffect(() => {
    if (!user || selectedRowId == null) return
    void workflowsFn.trigger()
    void workflowItemsFn.trigger()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRowId])

  useEffect(() => {
    if (tasksFn.data) setTodos(tasksFn.data as Todo[])
  }, [tasksFn.data])
  useEffect(() => {
    if (teamsFn.data) setTeams(teamsFn.data as Team[])
  }, [teamsFn.data])

  const scheduleState: ScheduleState = scheduleFn.error
    ? 'error'
    : scheduleFn.loading || !scheduleFn.data
      ? 'loading'
      : 'ready'

  const resultOptions = (optionsFn.data as string[] | undefined) ?? []
  // As of 2026-09-24: the whole site requires a signed-in, authorized (arcapp_authorized_users)
  // user — see the `!user` gate near the bottom of this component — so `canEdit` no longer needs
  // its own separate authorization check the way it did when the app was browsable while signed
  // out. It's just "is anyone signed in at all" now (admin or editor); `isAdmin` is the narrower
  // gate Settings actually uses: ARC-838, admin of THIS site (arcapp_project_members.role), not
  // LaunchPad's shared STY4authorized_editors — see src/lib/useCurrentUser.ts.
  const canEdit = !!user
  const isAdmin = user?.role === 'admin'
  const canManageWorkflows = canEdit

  const workflows = (workflowsFn.data as Array<{ id: string; activities: string[]; items: string[] }> | undefined) ?? []
  const workflowItems = (workflowItemsFn.data as WorkflowItem[] | undefined) ?? []

  const settingsData = settingsFn.data as
    | {
        jointPackPhotosFolder?: string
        jointPackEnabled?: boolean
        jointPackScriptUrl?: string
        netaTrackerEnabled?: boolean
        netaTrackerScriptUrl?: string
        assetAttributesEnabled?: boolean
        checklistReadyStatuses?: string[]
        issueReviewStatuses?: string[]
        issueCreatorCompanyFilter?: string
        submittalExemptAssets?: string[]
        checklistTodoEnabled?: boolean
        issueTodoEnabled?: boolean
        netaSubmissionsTodoEnabled?: boolean
        netaReturnedTodoEnabled?: boolean
        checklistDefaultAssignee?: DefaultAssignee
        issueDefaultAssignee?: DefaultAssignee
        netaSubmissionsDefaultAssignee?: DefaultAssignee
        netaReturnedDefaultAssignee?: DefaultAssignee
        cxalloyLinkBaseOverride?: string
        milestoneCompleteThreshold?: number
        milestoneGoThreshold?: number
        milestoneCautionThreshold?: number
        milestoneStatusStyles?: MilestoneStatusStyles
        equipmentTrackerScriptUrl?: string
        googleChatWebhookUrl?: string
        showTodo?: boolean
        showMilestones?: boolean
        showSchedule?: boolean
        showChecklists?: boolean
        showIssues?: boolean
        showSubmittals?: boolean
        showLessonsLearned?: boolean
        showTamperSeals?: boolean
        showRtft?: boolean
        showEquipmentTracker?: boolean
        showPreArc?: boolean
      }
    | undefined
  const jointPackFolder = settingsData?.jointPackPhotosFolder ?? ''
  const jointPackEnabled = settingsData?.jointPackEnabled ?? false
  const jointPackScriptUrl = settingsData?.jointPackScriptUrl ?? ''
  const netaTrackerEnabled = settingsData?.netaTrackerEnabled ?? false
  const netaTrackerScriptUrl = settingsData?.netaTrackerScriptUrl ?? ''
  const assetAttributesEnabled = settingsData?.assetAttributesEnabled ?? false
  const checklistReadyStatuses = settingsData?.checklistReadyStatuses ?? []
  const issueReviewStatuses = settingsData?.issueReviewStatuses ?? []
  const issueCreatorCompanyFilter = settingsData?.issueCreatorCompanyFilter ?? ''
  const submittalExemptAssets = settingsData?.submittalExemptAssets ?? []
  const checklistTodoEnabled = settingsData?.checklistTodoEnabled ?? false
  const issueTodoEnabled = settingsData?.issueTodoEnabled ?? false
  const netaSubmissionsTodoEnabled = settingsData?.netaSubmissionsTodoEnabled ?? false
  const netaReturnedTodoEnabled = settingsData?.netaReturnedTodoEnabled ?? false
  const checklistDefaultAssignee = settingsData?.checklistDefaultAssignee ?? { teamId: null, email: null, name: null }
  const issueDefaultAssignee = settingsData?.issueDefaultAssignee ?? { teamId: null, email: null, name: null }
  const netaSubmissionsDefaultAssignee = settingsData?.netaSubmissionsDefaultAssignee ?? { teamId: null, email: null, name: null }
  const netaReturnedDefaultAssignee = settingsData?.netaReturnedDefaultAssignee ?? { teamId: null, email: null, name: null }
  const cxalloyLinkBaseOverride = settingsData?.cxalloyLinkBaseOverride ?? ''
  const milestoneCompleteThreshold = settingsData?.milestoneCompleteThreshold ?? 100
  const milestoneGoThreshold = settingsData?.milestoneGoThreshold ?? 70
  const milestoneCautionThreshold = settingsData?.milestoneCautionThreshold ?? 40
  const milestoneStatusStyles = settingsData?.milestoneStatusStyles ?? DEFAULT_MILESTONE_STATUS_STYLES
  const equipmentTrackerScriptUrl = settingsData?.equipmentTrackerScriptUrl ?? ''
  const googleChatWebhookUrl = settingsData?.googleChatWebhookUrl ?? ''
  const showTodo = settingsData?.showTodo ?? true
  const showMilestones = settingsData?.showMilestones ?? true
  const showSchedule = settingsData?.showSchedule ?? true
  const showChecklists = settingsData?.showChecklists ?? true
  const showIssues = settingsData?.showIssues ?? true
  const showSubmittals = settingsData?.showSubmittals ?? true
  const showLessonsLearned = settingsData?.showLessonsLearned ?? true
  const showTamperSeals = settingsData?.showTamperSeals ?? true
  const showRtft = settingsData?.showRtft ?? true
  const showEquipmentTracker = settingsData?.showEquipmentTracker ?? true
  const showPreArc = settingsData?.showPreArc ?? true
  const cxAlloyLinkBaseDetected = (cxAlloyLinkBaseFn.data as { domain: string; projectId: string } | null | undefined) ?? null
  // A manual Settings override always wins over auto-detection — see getCxAlloyLinkBase in
  // api.ts for why auto-detection alone can come back null (no Equipment Tracker data synced yet
  // for this project) or, in principle, find the wrong thing.
  const cxAlloyLinkBase = parseCxAlloyLinkBase(cxalloyLinkBaseOverride) ?? cxAlloyLinkBaseDetected
  const currentUserEmail = user?.email ?? null

  // Fetched once here rather than lazily inside TodoPage, so Checklist/Issue/NETA To-Do markers —
  // both the "My Tasks" rows and the Settings-driven summary cards — are already loaded by the
  // time someone opens the To-Do page or Dashboard, instead of only starting once the To-Do page
  // itself mounts. `&& !!user` on each enabled flag keeps this from firing before sign-in resolves
  // (AppShell's hooks all run before the `!user` gate below, same as every other fetch here).
  const openItems = useOpenItemsData({
    checklistTodoEnabled: checklistTodoEnabled && !!user,
    issueTodoEnabled: issueTodoEnabled && !!user,
    netaTrackerEnabled,
    netaSubmissionsTodoEnabled: netaSubmissionsTodoEnabled && !!user,
    netaReturnedTodoEnabled: netaReturnedTodoEnabled && !!user,
    checklistDefaultAssignee,
    issueDefaultAssignee,
    netaSubmissionsDefaultAssignee,
    netaReturnedDefaultAssignee,
    teams,
    currentUserEmail,
    cxAlloyLinkBase,
  })

  const userName = user?.name ?? null
  const initials = user
    ? (() => {
        const parts = user.name.trim().split(/\s+/).filter(Boolean)
        const fromName = parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}` : parts[0]?.slice(0, 2) ?? ''
        return (fromName || user.email.slice(0, 2)).toUpperCase()
      })()
    : '?'

  function goToDate(iso: string) {
    setSelectedDate(iso)
  }

  // The topbar this belongs to only renders once `user` is truthy (see the `!user` gate below),
  // so this is only ever reachable as "sign out" now — there's no app behind SignInPage left to
  // click a "sign in" trigger from.
  function handleAuthClick() {
    void signOut()
  }

  function handleRefresh() {
    setRefreshing(true)
    Promise.resolve(scheduleFn.trigger({ date: selectedDate }).result)
      .catch(() => {})
      .finally(() => setTimeout(() => setRefreshing(false), 400))
  }

  async function toggleTodo(id: string) {
    const current = todos.find((t) => t.id === id)
    if (!current) return
    const done = !current.done
    await setTaskDoneFn.trigger({ id, done }).result
    queueGoogleTasksPush()
    setTodos((prev) =>
      prev.map((t) => (t.id === id ? { ...t, done, status: done ? 'done' : 'todo', completedAt: done ? new Date().toISOString() : null } : t)),
    )
  }

  async function moveTaskStatus(id: string, status: TaskStatus) {
    await setTaskStatusFn.trigger({ id, status }).result
    queueGoogleTasksPush()
    setTodos((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status, done: status === 'done', completedAt: status === 'done' ? new Date().toISOString() : null } : t)),
    )
  }

  const saveTaskRecord = useCallback(
    async (input: TaskInput) => {
      await saveTaskFn.trigger(input).result
      void tasksFn.trigger()
      queueGoogleTasksPush()
    },
    [saveTaskFn, tasksFn],
  )
  const deleteTaskRecord = useCallback(
    async (id: string) => {
      await deleteTaskFn.trigger({ id }).result
      queueGoogleTasksPush()
      setTodos((prev) => prev.filter((t) => t.id !== id))
    },
    [deleteTaskFn],
  )

  const saveTeamRecord = useCallback(
    async (input: { id?: string; name: string; members: TeamMember[] }) => {
      await saveTeamFn.trigger(input).result
      void teamsFn.trigger()
      // Team membership decides whose Google Tasks a team To-Do goes to.
      queueGoogleTasksPush()
    },
    [saveTeamFn, teamsFn],
  )
  const deleteTeamRecord = useCallback(
    async (id: string) => {
      await deleteTeamFn.trigger({ id }).result
      queueGoogleTasksPush()
      setTeams((prev) => prev.filter((t) => t.id !== id))
      // A deleted team's tasks fall back to unassigned server-side (ON DELETE SET NULL) — refetch
      // so the task list reflects that instead of still showing the removed team.
      void tasksFn.trigger()
    },
    [deleteTeamFn, tasksFn],
  )

  const selectedRow = rows.find((r) => String(r.id) === String(selectedRowId)) ?? null

  function handleAnswerChange(rowId: string | number, answer: ActivityAnswer) {
    setAnswers((prev) => ({ ...prev, [String(rowId)]: answer }))
  }

  const saveResult = useCallback(
    async (id: string | number, value: string) => {
      await saveResultFn.trigger({ id, result: value }).result
      setRows((prev) => prev.map((r) => (String(r.id) === String(id) ? { ...r, result: value || '—' } : r)))
    },
    [saveResultFn],
  )

  // Tamper seals log to STY4Assets; RTFT stores to STY4RTFT (signoff stamped server-side).
  const saveSeals = useCallback(
    async (rows: SealPayloadRow[]) => {
      await logSealsFn.trigger({ rows }).result
    },
    [logSealsFn],
  )
  const submitRTFT = useCallback(
    async (payload: RtftPayload) => {
      await submitRtftFn.trigger(payload).result
    },
    [submitRtftFn],
  )

  const openPhotos = useCallback((row: ScheduleRow) => {
    // eslint-disable-next-line no-console
    console.info('Log photos requested for', row.activity, '·', row.asset, '·', row.date)
  }, [])

  const saveSetting = useCallback(
    async (key: string, value: string) => {
      await saveSettingFn.trigger({ key, value }).result
      void settingsFn.trigger()
    },
    [saveSettingFn, settingsFn],
  )

  const saveDefaultAssignee = useCallback(
    async (prefix: string, result: DefaultAssignee) => {
      await saveDefaultAssigneeFn.trigger({ prefix, ...result }).result
      void settingsFn.trigger()
    },
    [saveDefaultAssigneeFn, settingsFn],
  )

  const answeredIds = new Set<string | number>(
    Object.keys(answers).map((k) => {
      const match = rows.find((r) => String(r.id) === k)
      return match ? match.id : k
    }),
  )

  const currentAnswer: ActivityAnswer = selectedRow
    ? answers[String(selectedRow.id)] ?? { offsetHrs: 0, caCount: 1 }
    : { offsetHrs: 0, caCount: 1 }

  const outletContext: ShellContext = {
    todos,
    onToggleTodo: toggleTodo,
    onMoveTaskStatus: moveTaskStatus,
    tasksLoading: tasksFn.loading || !tasksFn.data,
    tasksError: tasksFn.error ?? '',
    onSaveTask: saveTaskRecord,
    onDeleteTask: deleteTaskRecord,
    onReloadTasks: () => void tasksFn.trigger(),

    teams,
    teamsLoading: teamsFn.loading || !teamsFn.data,
    teamsError: teamsFn.error ?? '',
    onSaveTeam: saveTeamRecord,
    onDeleteTeam: deleteTeamRecord,

    currentUserEmail,

    scheduleState,
    rows,
    scheduleError: scheduleFn.error ?? '',
    selectedDate,
    lastSync,
    refreshing,
    selectedRowId,
    answeredIds,
    onPrevDay: () => goToDate(addDaysIso(selectedDate, -1)),
    onNextDay: () => goToDate(addDaysIso(selectedDate, 1)),
    onToday: () => goToDate(localIsoDate()),
    onPickDate: goToDate,
    onRefresh: handleRefresh,
    onRowClick: (r) => setSelectedRowId(r.id),
    onScheduleRetry: () => void scheduleFn.trigger({ date: selectedDate }),

    jointPackFolder,
    jointPackEnabled,
    jointPackScriptUrl,
    netaTrackerEnabled,
    netaTrackerScriptUrl,
    assetAttributesEnabled,

    canEdit,
    isAdmin,
    canManageWorkflows,

    checklistReadyStatuses,
    issueReviewStatuses,
    issueCreatorCompanyFilter,
    submittalExemptAssets,
    checklistTodoEnabled,
    issueTodoEnabled,
    netaSubmissionsTodoEnabled,
    netaReturnedTodoEnabled,
    checklistDefaultAssignee,
    issueDefaultAssignee,
    netaSubmissionsDefaultAssignee,
    netaReturnedDefaultAssignee,
    cxAlloyLinkBase,
    cxAlloyLinkBaseDetected,
    cxalloyLinkBaseOverride,
    milestoneCompleteThreshold,
    milestoneGoThreshold,
    milestoneCautionThreshold,
    milestoneStatusStyles,
    equipmentTrackerScriptUrl,
    googleChatWebhookUrl,
    showTodo,
    showMilestones,
    showSchedule,
    showChecklists,
    showIssues,
    showSubmittals,
    showLessonsLearned,
    showTamperSeals,
    showRtft,
    showEquipmentTracker,
    showPreArc,
    settingsLoading: settingsFn.loading,
    onSaveSetting: saveSetting,
    onSaveDefaultAssignee: saveDefaultAssignee,
    openItems,
    allowedProjects: user?.allowedProjects ?? [],
    userName: user?.name ?? '',
    userEmail: user?.email ?? '',
  }

  // Hard gate: nothing else in this component renders until there's a real, authorized session.
  // Every hook above this point still runs on every render regardless (rules-of-hooks requires
  // that) — this only decides what JSX comes out the other end, and now that the fetch effects
  // above are themselves gated on `!!user`, no data request goes out before this point either.
  if (!user) {
    const rootCls = `as-root ${themeClass(theme)}`
    if (needsAccess) {
      return (
        <div className={rootCls}>
          <RequestAccessPage email={needsAccess.email} name={needsAccess.name} onSignOut={() => void signOut()} onRecheck={() => window.location.reload()} />
        </div>
      )
    }
    if (projectChoice) {
      return (
        <div className={rootCls}>
          <ProjectPickerPage options={projectChoice.options} defaultKey={projectChoice.defaultKey} onChoose={confirmProject} onSignOut={signOut} />
        </div>
      )
    }
    return (
      <div className={rootCls}>
        <SignInPage
          loading={userLoading}
          authError={authError}
          onGoogle={signInWithGoogle}
          onEmail={signInWithEmail}
          onClearError={clearAuthError}
        />
      </div>
    )
  }


  const visibleModules = {
    prearc: showPreArc,
    todo: showTodo,
    deliverables: showMilestones,
    activities: showSchedule,
    checklists: showChecklists,
    issues: showIssues,
    submittals: showSubmittals,
    lessons: showLessonsLearned,
    jointpacks: jointPackEnabled,
    tamperseals: showTamperSeals,
    rtft: showRtft,
    attributes: assetAttributesEnabled,
    neta: netaTrackerEnabled,
    equipment: showEquipmentTracker,
  }

  return (
    <div
      className={`as-root ${themeClass(theme)}`}
      style={{ ['--lp-action' as string]: '#4ebd4f', minHeight: '100vh', background: 'var(--neutrals-lightmode-light-mode-Page)', color: 'var(--neutrals-lightmode-light-mode-Textprimary)', fontFamily: "'Roboto', sans-serif", display: 'flex', flexDirection: 'column' }}
    >
      <Topbar
        userName={userName}
        userEmail={user.email}
        userInitials={initials}
        userRole={user.role}
        allowedProjects={user.allowedProjects}
        theme={theme}
        onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
        onSignOut={handleAuthClick}
      />

      <div className="app-body" style={{ display: 'flex', flexWrap: 'nowrap', flexGrow: 1, alignItems: 'stretch' }}>
        <Sidebar visible={visibleModules} onSignOut={handleAuthClick} />

        <main className="app-main" style={{ flex: '1 1 0', minWidth: 0, padding: 24, display: 'flex', flexDirection: 'column', gap: 24 }}>
          <Outlet context={outletContext} />
        </main>
      </div>

      <HelpWidget module={moduleForPath(location.pathname)} isAdmin={isAdmin} />
      <OfflineStatus />

      {selectedRow && (
        <ActivityDrawer
          row={selectedRow}
          authUser={user?.email ?? null}
          resultOptions={resultOptions}
          selectedDate={selectedDate}
          answer={currentAnswer}
          workflows={workflows}
          workflowsReady={workflowsFn.data !== undefined}
          workflowItems={workflowItems}
          onAnswerChange={handleAnswerChange}
          onClose={() => setSelectedRowId(null)}
          onSaveResult={saveResult}
          onSaveSeals={saveSeals}
          onSubmitRTFT={submitRTFT}
          onOpenPhotos={openPhotos}
        />
      )}
    </div>
  )
}
