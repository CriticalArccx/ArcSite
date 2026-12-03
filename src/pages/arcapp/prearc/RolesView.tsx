import { CATALOG, CONTACT_ONLY, PIM, ROLE_DESC, WHO, plural } from './core'
import { St } from './shared'
import type { PreArcProps } from './shared'

/** "Roles" tab: one card per group with its description, people and the tasks it owns. */
export default function RolesView({ m, ui }: PreArcProps) {
  return (
    <div className="pa-roles">
      {Object.keys(WHO).map((w) => {
        const list = m.allTasks.filter((d) => d.who.indexOf(w) >= 0 && m.needed(d.id)).sort((a, b) => m.dueKey(a) - m.dueKey(b))
        const isPim = w === PIM
        const pimN = CATALOG.filter((d) => d.pim && d.who.indexOf(w) >= 0).length
        const names = m.ppl(w).map((p) => (CONTACT_ONLY.indexOf(w) >= 0 ? p.email || p.name : p.name))
        const contact = CONTACT_ONLY.indexOf(w) >= 0
        return (
          <section key={w} className="surface stack pa-role" style={{ borderTop: '4px solid ' + WHO[w][1] }} aria-label={WHO[w][0]}>
            <div className="between">
              <h2 className="h2">{WHO[w][0] + (contact ? ' (contacts)' : '')}</h2>
              <span className="cnt-chip">{isPim ? pimN + ' PIM items' : plural(list.length, 'task')}</span>
            </div>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.55 }}>{ROLE_DESC[w] || ''}</p>
            <div className="stack-s">
              <span className="flabel">People</span>
              <span className="muted">
                {isPim
                  ? 'Everyone at the Project Initiation Meeting'
                  : names.length
                    ? names.join(', ') + (contact ? ' (contacts only)' : '')
                    : contact
                      ? 'Optional. No one needs to be named.'
                      : 'No one named yet. Add people on the PIM checklist.'}
              </span>
            </div>
            {!isPim && list.length > 0 && (
              <div className="stack-s">
                <span className="flabel">Owns, earliest first</span>
                {list.slice(0, 6).map((d) => {
                  const [sc, sl] = m.status(d.id)
                  return (
                    <button key={d.id} type="button" className="pa-dep" onClick={() => ui.openTask(d.id)}>
                      <St cls={sc}>{sl}</St>
                      <span style={{ flex: '1 1 auto' }}>{d.id}</span>
                    </button>
                  )
                })}
                {list.length > 6 && <span className="muted">{'+ ' + (list.length - 6) + ' more on the work board'}</span>}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
