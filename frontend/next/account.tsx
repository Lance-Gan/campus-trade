import { TrustProfile } from './trust-profile'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, confirmAuthentication, currentSessionGeneration, dateTime, explain, invalidateViewer, queryClient, replaceSession, safeReturn, useSession } from './api'
import type { Community, Membership, Session, Viewer } from './api'
import { accessKey, titleCase } from './catalogue'
import { Icon, Modal, PageIntro, SignInLink, Status } from './ui'
import './account.css'

export function SignIn() {
  const session = useSession()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const mode = params.get('mode')
  const register = mode === 'register'
  const recover = mode === 'recover'
  const destination = safeReturn(params.get('returnTo'))
  const [working, setWorking] = useState('')
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')

  async function changeSession(path: string, body: unknown, reason: string) {
    if (working) return
    setWorking(reason)
    setError('')
    setFeedback('')
    try {
      const epoch = currentSessionGeneration()
      const next = await api<Session>('/session/' + path, { method: 'POST', csrf: session.data?.csrfToken, body })
      if (!await confirmAuthentication(next, epoch)) return
      if (path === 'recover') {
        setFeedback('Password changed. All previous sessions were signed out.')
        navigate('/sign-in?returnTo=' + encodeURIComponent(destination), { replace: true })
      } else navigate(destination, { replace: true })
    } catch (failure) { setError(explain(failure)) }
    finally { setWorking('') }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password'))
    if (recover) void changeSession('recover', { code: String(form.get('code')).trim(), password }, 'form')
    else {
      const email = String(form.get('email')).trim()
      const displayName = String(form.get('displayName') ?? '').trim()
      void changeSession(register ? 'register' : 'login', register ? { email, password, displayName } : { email, password }, 'form')
    }
  }

  const returnQuery = 'returnTo=' + encodeURIComponent(destination)
  return <section className="auth-layout">
    <div className="auth-aside">
      <h1>{recover ? 'Recover your account' : register ? 'Create an account' : 'Sign in to CampusTrade'}</h1>
      <p>{recover ? 'Use a saved recovery code to reset your password.' : 'Find second-hand items, make an offer and arrange a local pickup.'}</p>
      <Link className="auth-browse" to="/"><Icon name="back" />Keep browsing</Link>
    </div>
    <div className="panel auth-panel">
      {session.isError && <><Status tone="danger">{explain(session.error)}</Status><button className="button" onClick={() => void session.refetch()}>Retry connection</button></>}
      <form className="form-stack" onSubmit={submit} key={mode || 'login'}>
        {register && <label>Display name<input name="displayName" autoComplete="nickname" maxLength={60} required /></label>}
        {recover ? <label>Saved recovery code<input name="code" autoComplete="off" spellCheck={false} required /></label> : <label>Email<input type="email" name="email" autoComplete="username" required placeholder={register && session.data?.demoEnabled ? 'member@demo.invalid' : undefined} /></label>}
        {register && session.data?.demoEnabled && <p className="subtle">This synthetic instance accepts only addresses ending in .invalid.</p>}
        <label>{recover ? 'New password' : 'Password'}<input type="password" name="password" autoComplete={register || recover ? 'new-password' : 'current-password'} minLength={register || recover ? 12 : undefined} required /></label>
        {recover && <p className="subtle">Use a code you saved from your account. This local instance does not send recovery emails.</p>}
        {error && <Status tone="danger">{error}</Status>}
        {feedback && <Status tone="success">{feedback}</Status>}
        <button className="button primary" disabled={!session.data?.csrfToken || !!working}>{working === 'form' ? 'Working…' : recover ? 'Change password' : register ? 'Create account' : 'Sign in'}</button>
      </form>
      <nav className="auth-links" aria-label="Account access options">
        {mode ? <Link to={'/sign-in?' + returnQuery}>Back to sign in</Link> : <><Link to={'/sign-in?mode=register&' + returnQuery}>Create an account</Link><Link to={'/sign-in?mode=recover&' + returnQuery}>Recover account</Link></>}
      </nav>
      {!mode && session.data?.demoEnabled && <section className="demo-signin" aria-labelledby="demo-account-title">
        <h2 id="demo-account-title">Try a demo account</h2>
        <p>Synthetic accounts are for this demo instance. Membership here is not proof of enrolment.</p>
        <div className="button-row">{(['buyer', 'seller', 'moderator'] as const).map((role) => <button type="button" className="button" key={role} disabled={!!working} onClick={() => void changeSession('demo', { role }, role)}>{working === role ? 'Signing in…' : 'Sign in as demo ' + role}</button>)}</div>
      </section>}
    </div>
  </section>
}

interface Block {
  accountId: string
  displayName: string
}

export function Account() {
  const session = useSession()
  const viewer = session.data?.viewer
  if (session.isPending || session.data?.revalidating) return <Status>Loading account</Status>
  if (!viewer || !session.data) return <section className="narrow empty-panel"><h1>Your account</h1><p>Sign in to manage your profile and memberships.</p><SignInLink destination="/account" /></section>
  const identity = accessKey(viewer)
  return <AccountSettings key={identity} viewer={viewer} identity={identity} csrf={session.data.csrfToken} />
}

function AccountSettings({ viewer, identity, csrf }: { viewer: Viewer; identity: string; csrf: string }) {
  const navigate = useNavigate()
  const memberships = useQuery({ queryKey: ['memberships', identity], queryFn: ({ signal }) => api<Membership[]>('/memberships', { signal }), enabled: !!viewer })
  const communities = useQuery({ queryKey: ['communities', identity], queryFn: ({ signal }) => api<Community[]>('/communities', { signal }), enabled: !!viewer })
  const blocks = useQuery({ queryKey: ['blocks', identity], queryFn: ({ signal }) => api<Block[]>('/blocks', { signal }), enabled: !!viewer })
  const [section, setSection] = useState<'disable' | 'logout-all' | null>(null)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState('')
  const [recovery, setRecovery] = useState<{ code: string; expiresAt: string } | null>(null)

  async function action(name: string, run: () => Promise<void>) {
    if (pending) return
    setError('')
    setFeedback('')
    setPending(name)
    try { await run() } catch (failure) { setError(explain(failure)) }
    finally { setPending('') }
  }

  return <section className="account-settings">
    <PageIntro title="Your account" description="Profile, campus access and account security.">
      {viewer.demo && <span className="demo-tag">Demo account</span>}
    </PageIntro>
    {!viewer.staff && <nav className="account-shortcuts" aria-label="Profile and reputation">
      <Link to={'/profiles/' + viewer.id}>View public profile <Icon name="forward" /></Link>
      <Link to="/account/trust">Your Trust History <Icon name="forward" /></Link>
    </nav>}
    {viewer.staff && <Link className="back-link" to="/account/trust">Your Trust History</Link>}
    {feedback && <Status tone="success">{feedback}</Status>}
    {!section && error && <Status tone="danger">{error}</Status>}
    <div className="account-settings-grid">
      <div className="account-settings-group">
        <section className="account-setting">
          <h2>Public profile</h2>
          <form className="form-stack" key={viewer.displayName} onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            void action('profile', async () => {
              const epoch = currentSessionGeneration()
              const next = await api<Session>('/profile', { method: 'PATCH', csrf, body: { displayName: String(form.get('displayName')).trim() } })
              if (!await replaceSession(next, epoch)) return
              setFeedback('Display name updated.')
            })
          }}>
            <label>Display name<input name="displayName" defaultValue={viewer.displayName} required maxLength={60} /></label>
            <p className="subtle">Other members see your display name and eligible trade history. Your email and private pickup details stay private.</p>
            <button className="button primary" disabled={!!pending}>{pending === 'profile' ? 'Saving profile…' : 'Save profile'}</button>
          </form>
        </section>
        <section className="account-setting">
          <h2>Campus memberships</h2>
          <p className="subtle">An active institutional affiliation unlocks private campus listings. Sign in again after approval to activate your access.</p>
          {memberships.isError && <><Status tone="danger">{explain(memberships.error)}</Status>
            <button type="button" className="button" onClick={() => void memberships.refetch()}>Retry memberships</button></>}
          {memberships.isPending && <Status>Loading memberships</Status>}
          {memberships.data?.length ? <ul className="record-list">{memberships.data.map((member) => <li key={member.communityId}><div><strong>{member.name}</strong><span className="record-meta">{titleCase(member.status)}{member.evidenceClass ? ' · ' + titleCase(member.evidenceClass) : ''}{member.expiresAt ? ' · Expires ' + dateTime(member.expiresAt) : ''}</span></div></li>)}</ul> : memberships.isSuccess && <p>No campus membership yet.</p>}
          {communities.isError && <><Status tone="danger">{explain(communities.error)}</Status>
            <button type="button" className="button" onClick={() => void communities.refetch()}>Retry communities</button></>}
          {communities.data?.some((entry) => !entry.demo || viewer.demo) && <form className="form-stack" onSubmit={(event) => {
            event.preventDefault()
            const form = new FormData(event.currentTarget)
            const community = String(form.get('community'))
            if (community) void action('membership', async () => {
              const list = await api<Membership[]>('/memberships/' + community, { method: 'POST', csrf })
              queryClient.setQueryData(['memberships', identity], list)
              await queryClient.invalidateQueries({ queryKey: ['session'] })
              setFeedback('Membership request submitted for review.')
            })
          }}>
            <label>Choose a community<select name="community" required defaultValue=""><option value="" disabled>Select a community</option>{communities.data.filter((entry) => !entry.demo || viewer.demo).map((entry) => <option key={entry.id} value={entry.id}>{entry.name}{entry.demo ? ' (demo)' : ''}</option>)}</select></label>
            <button className="button" disabled={!!pending}>{pending === 'membership' ? 'Requesting…' : 'Request membership'}</button>
          </form>}
        </section>
      </div>
      <div className="account-settings-group">
        <section className="account-setting">
          <h2>Blocked members</h2>
          <p className="subtle">Block a member from their public profile. Blocking limits new interactions in both directions.</p>
          {blocks.isError && <><Status tone="danger">{explain(blocks.error)}</Status>
            <button type="button" className="button" onClick={() => void blocks.refetch()}>Retry blocked members</button></>}
          {blocks.isPending && <Status>Loading blocked members</Status>}
          {blocks.isSuccess && !blocks.data.length && <p>No blocked members.</p>}
          <ul className="record-list">{blocks.data?.map((member) => <li key={member.accountId}><strong>{member.displayName}</strong><button className="button" type="button" disabled={!!pending} onClick={() => void action('unblock', async () => {
            await api('/blocks/' + member.accountId, { method: 'DELETE', csrf })
            await invalidateViewer()
            await blocks.refetch()
            setFeedback('Member unblocked.')
          })}>Unblock {member.displayName}</button></li>)}</ul>
        </section>
        <section className="account-setting">
          <h2>Recovery and sessions</h2>
          <p className="subtle">Save a one-time recovery code somewhere private. This local service does not send email.</p>
          <div className="account-security-actions">
            <button className="button" type="button" disabled={!!pending} onClick={() => void action('recovery', async () => {
              setRecovery(await api('/session/recovery-code', { method: 'POST', csrf, body: {} }))
            })}>Generate recovery code</button>
            <button className="button" type="button" onClick={() => setSection('logout-all')}>Sign out everywhere</button>
            <button className="button danger-button" type="button" onClick={() => setSection('disable')}>Disable account</button>
          </div>
          {recovery && <div className="recovery-code"><p>Save this one-time code before leaving this page.</p><code>{recovery.code}</code><p>Expires {dateTime(recovery.expiresAt)}</p><button className="button" onClick={() => setRecovery(null)}>Hide recovery code</button></div>}
        </section>
      </div>
    </div>
    {section && <Modal title={section === 'disable' ? 'Disable account' : 'Sign out everywhere'} onClose={() => { setSection(null); setError('') }}>
      <div className="form-stack"><p>{section === 'disable' ? 'This disables your account and immediately signs out all sessions. You will lose access to member actions.' : 'This ends your sessions on this browser and all other devices.'}</p>
        {error && <Status tone="danger">{error}</Status>}
        <div className="button-row"><button className="button" type="button" onClick={() => setSection(null)}>Cancel</button><button type="button" className="button danger-button" disabled={!!pending} onClick={() => void action(section, async () => {
          const epoch = currentSessionGeneration()
          const next = await api<Session>('/session/' + section, { method: 'POST', csrf, body: {} })
          if (!await replaceSession(next, epoch)) return
          navigate('/', { replace: true })
        })}>Confirm {section === 'disable' ? 'disable' : 'sign out'}</button></div>
      </div>
    </Modal>}
  </section>
}

export function PublicProfile() {
  const { id = '' } = useParams()
  const session = useSession()
  const location = useLocation()
  const viewer = session.data?.viewer
  const key = accessKey(viewer)
  const profile = useQuery({ queryKey: ['profile', key, id], queryFn: ({ signal }) => api<{ id: string; displayName: string; demo: boolean }>('/profiles/' + encodeURIComponent(id), { signal }) })
  const blocks = useQuery({ queryKey: ['blocks', key], queryFn: ({ signal }) => api<Block[]>('/blocks', { signal }), enabled: !!viewer && viewer.id !== id })
  const blocked = !!blocks.data?.some((entry) => entry.accountId === id)
  const [confirm, setConfirm] = useState(false)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  if (profile.isPending) return <Status>Loading public profile</Status>
  if (!profile.data || profile.isError) return <section className="narrow empty-panel"><h1>Profile unavailable</h1><Link className="button" to="/">Browse Explore</Link></section>
  return <section className="public-member-profile">
    <PageIntro title={profile.data.displayName} description="Public profile">
      <div className="public-profile-actions">
        {profile.data.demo && <span className="demo-tag">Demo member</span>}
        {viewer && viewer.id !== id && blocks.isSuccess && <button className="button" type="button" onClick={() => { setConfirm(true); setError('') }}>{blocked ? 'Unblock member' : 'Block member'}</button>}
        {viewer?.id === id && <Link className="button" to="/account">Edit profile</Link>}
        {!viewer && <Link className="button" to={'/sign-in?returnTo=' + encodeURIComponent(location.pathname + location.search)}>Sign in</Link>}
      </div>
    </PageIntro>
    {feedback && <Status tone="success">{feedback}</Status>}
    <TrustProfile key={key + id + location.search} id={id} identity={key} initialRole={new URLSearchParams(location.search).get('role') === 'BUYER' ? 'BUYER' : 'SELLER'} />
    {confirm && <Modal title={blocked ? 'Unblock member' : 'Block member'} onClose={() => setConfirm(false)}><div className="form-stack">
      <p>{blocked ? 'This may make eligible listings and future interactions visible again.' : 'New messages, offers and discovery interactions between you will be limited. Existing trade obligations remain available when permitted.'}</p>
      {error && <Status tone="danger">{error}</Status>}
      <div className="button-row"><button className="button" type="button" onClick={() => setConfirm(false)}>Cancel</button><button className="button primary" disabled={working} onClick={async () => {
        setWorking(true)
        try {
          await api('/blocks/' + id, { method: blocked ? 'DELETE' : 'PUT', csrf: session.data?.csrfToken })
          await invalidateViewer()
          setFeedback(blocked ? 'Member unblocked.' : 'Member blocked.')
          setConfirm(false)
          await blocks.refetch()
        } catch (failure) { setError(explain(failure)) }
        finally { setWorking(false) }
      }}>{blocked ? 'Confirm unblock' : 'Confirm block'}</button></div>
    </div></Modal>}
  </section>
}
