import { useOutletContext } from 'react-router-dom'
import type { ShellContext } from '../ShellContext'
import ModuleBand from '../../../arclab/ModuleBand'
import SettingsPanel from '../components/SettingsPanel'

export default function SettingsPage() {
  const ctx = useOutletContext<ShellContext>()
  return (
    <>
      <ModuleBand id="settings" />
      <SettingsPanel ctx={ctx} />
    </>
  )
}
