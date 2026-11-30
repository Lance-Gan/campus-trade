import { useLayoutEffect, useRef, useState } from 'react'
import { useTradeCommand } from './trade-domain'
import { rememberBrowsePosition } from './navigation'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api, dateTime, explain, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { Icon, SignInLink, Status } from './ui'
import { OpsControls } from './OpsControls'
import { OpsReport } from './OpsReport'
import type { OpsAudit, OpsGrant, OpsQueue, OpsWork } from './operations-wire.generated'
import './OperationsCenter.css'

const path='/ops/center/'
const queueCaps=['listing-review','trade-dispute','trust-case','trust-appeal']
const controlCaps=['notice-manage','taxonomy-manage','account-contain']
const tabs={queue:'Work queue',activity:'Activity',audit:'Audit history',controls:'Content and access'}
type Tab=keyof typeof tabs

export function OperationsCenter() {
  const session=useSession()
  const viewer=session.data?.viewer
  const identity=accessKey(viewer)
  const [params,setParams]=useSearchParams()
  const scopes=useQuery({queryKey:['ops-scopes',identity],queryFn:({signal})=>api<OpsGrant[]>(path+'scopes',{signal}),enabled:!!viewer?.staff,gcTime:0,refetchInterval:3000})
  const choices=scopes.isSuccess?scopes.data:[]
  const scope=params.get('scope')??(choices.find(g=>g.scope==='public')??choices[0])?.scope
  const selected=choices.filter(g=>g.scope===scope)
  const caps=selected.map(g=>g.capability)
  const allowed=(Object.keys(tabs) as Tab[]).filter(tab=>tab==='queue'?caps.some(c=>queueCaps.includes(c)):tab==='activity'?caps.includes('operations-metrics'):
    tab==='audit'?caps.includes('operations-audit'):caps.some(c=>controlCaps.includes(c)))
  const tab=(params.get('tab')??allowed[0]) as Tab
  function choose(values:Record<string,string>,replace=false) {
    const next=replace?new URLSearchParams():new URLSearchParams(params)
    for(const [key,value] of Object.entries(values)) if(value) next.set(key,value); else next.delete(key)
    setParams(next)
  }
  if(!viewer?.staff) return <section className="empty-panel narrow"><h1>Operations Centre</h1><p>This workspace requires a staff grant.</p>{!viewer&&<SignInLink destination="/operations"/>}</section>
  return <div className="operations"><header className="ops-header"><div><div className="ops-heading-icon"><Icon name="items" /></div><h1>Operations Centre</h1></div>
    {choices.length>0&&<label>Workspace scope<select value={scope??''} onChange={e=>choose({scope:e.target.value},true)}>
      {!selected.length&&<option value={scope}>Unavailable scope</option>}
      {choices.filter((g,i)=>choices.findIndex(x=>x.scope===g.scope)===i).map(g=><option value={g.scope} key={g.scope}>{g.label}</option>)}</select></label>}</header>
    {scopes.isPending&&<Status>Checking staff grants</Status>}
    {scopes.isError&&<div className="empty-panel"><Status tone="danger">Operations access is unavailable.</Status><button className="button" onClick={()=>void scopes.refetch()}>Check access again</button></div>}
    {scopes.isSuccess&&!selected.length&&<Status tone="warning">This scope is unavailable. Choose an authorised workspace above.</Status>}
    {scope&&selected.length>0&&<div className="ops-grid"><aside className="ops-rail"><nav aria-label="Operations workspace">
      {allowed.map(item=><button key={item} aria-current={tab===item?'page':undefined} onClick={()=>choose({scope,tab:item},true)}>{tabs[item]}</button>)}</nav>
      {caps.includes('membership-review')&&<Link to="/review/memberships">Membership reviews</Link>}
      {caps.includes('trade-dispute')&&<Link to="/review/trade-cases">Trade cases</Link>}
      {(caps.includes('trust-case')||caps.includes('trust-appeal'))&&<Link to="/review/trust-cases">Trust cases</Link>}
      {selected[0].demo&&<p className="ops-realm">Synthetic workspace</p>}</aside>
      <div className="ops-content" key={identity+scope+tab}>
        {!allowed.includes(tab)&&<Status>This view is unavailable for your current grants.</Status>}
        {allowed.includes(tab)&&tab==='queue'&&<WorkQueue {...{scope,identity,params,choose}}/>}
        {allowed.includes(tab)&&tab==='activity'&&<OpsReport scope={scope} identity={identity} canExport={caps.includes('operations-export')} csrf={session.data!.csrfToken}/>}
        {allowed.includes(tab)&&tab==='audit'&&<AuditHistory scope={scope} identity={identity} page={pageNumber(params.get('page'))} go={page=>choose({page:String(page)})}/>}
        {allowed.includes(tab)&&tab==='controls'&&<OpsControls scope={scope==='public'?'public':'campus'} communityId={scope==='public'?null:scope}/>}
      </div></div>}
  </div>
}
function pageNumber(value:string|null) { const n=Number(value); return Number.isInteger(n)&&n>=0&&n<=100000?n:0 }

function WorkQueue({scope,identity,params,choose}:{scope:string;identity:string;params:URLSearchParams;choose:(values:Record<string,string>)=>void}) {
  const kind=params.get('kind')||'all', filter=params.get('filter')||'all',page=pageNumber(params.get('page'))
  const search = params.get('q') || '', order = params.get('order') || 'priority'
  const q=new URLSearchParams({scope,kind,filter,page:String(page),q:search,order})
  const query=useQuery({queryKey:['ops-queue',identity,q.toString()],queryFn:({signal})=>api<OpsQueue>(path+'queue?'+q,{signal}),refetchInterval:5000,gcTime:0})
  const navigate=useNavigate()
  const currentView=useRef<symbol|null>(null)
  useLayoutEffect(()=>{
    currentView.current=Symbol()
    return ()=>{currentView.current=null}
  },[identity,scope,kind,filter,page,search,order])
  function beginClaim(row:OpsWork) {
    const initiatingView=currentView.current
    return ()=>{
      // Polls may remove this row while its receipt is in flight. A change of desk or filter cancels navigation.
      if (!initiatingView || currentView.current!==initiatingView || location.pathname!=='/operations') return
      rememberBrowsePosition(location.pathname+location.search,'ops-'+row.id,window.scrollY)
      navigate(row.href,{state:{operationsReturn:location.search,actor:identity}})
    }
  }
  const data=query.isSuccess?query.data:undefined
  return <section className="ops-panel"><header className="ops-section-head"><div><h2 id="ops-queue-heading" tabIndex={-1} data-queue-route={data?location.pathname+location.search:undefined}>Work queue</h2><p>Open assignments for your current workspace and review grants.</p></div></header>
    {data&&<div className="ops-metrics">{([{id:'all',name:'Open work',n:data.total},{id:'mine',name:'Assigned to me',n:data.mine},{id:'overdue',name:'Past review due',n:data.overdue}] as const).map(m=><button key={m.id} aria-pressed={filter===m.id} onClick={()=>choose({filter:m.id,page:''})}><span>{m.name}</span><strong>{m.n}</strong></button>)}</div>}
    <form className="ops-queue-search" onSubmit={event => { event.preventDefault(); choose({q: String(new FormData(event.currentTarget).get('q') ?? '').trim(), page: ''}) }}>
      <label htmlFor="queue-query">Find a work item</label><div><input id="queue-query" name="q" key={search} defaultValue={search} maxLength={120} placeholder="Search visible subjects" />
      <button className="button" type="submit">Search queue</button>{search && <button className="button minimal" type="button" onClick={() => choose({q:'',page:''})}>Clear search</button>}</div>
    </form>
    <div className="ops-filters"><label>Order by<select value={order} onChange={event => choose({order:event.target.value,page:''})}><option value="priority">Review deadline</option><option value="newest">Newest first</option><option value="subject">Subject A–Z</option></select></label><label>Work type<select value={kind} onChange={e=>choose({kind:e.target.value,page:''})}><option value="all">All work</option><option value="listing">Listing review</option><option value="trade">Trade disputes</option><option value="trust">Reputation cases</option></select></label>
      <label>Queue filter<select value={filter} onChange={e=>choose({filter:e.target.value,page:''})}><option value="all">All open work</option><option value="mine">Assigned to me</option><option value="unassigned">Unassigned</option><option value="overdue">Past review due</option></select></label></div>
    {query.isPending&&<Status>Loading work queue</Status>}{query.isError&&<><Status tone="danger">{explain(query.error)}</Status><button className="button" onClick={()=>void query.refetch()}>Retry queue</button></>}
    {data&&<><p className="ops-count" role="status">{data.matching} matching {data.matching===1?'record':'records'}</p>
      {!data.items.length&&<div className="empty-panel"><h3>No open work in this view</h3><p>{search ? "Try another visible subject or clear your search." : "New eligible assignments will appear here."}</p></div>}
      <ul className="ops-work">{data.items.map(w=><li key={w.id} id={'card-ops-'+w.id}><div className={'ops-marker '+w.kind}><Icon name={w.kind==='listing'?'items':w.kind==='trust'?'lock':'trade'}/></div>
        <div><span className="ops-kind">{titleCase(w.kind)} · {titleCase(w.status.toLowerCase())}</span><h3>{w.subject}</h3><small>Opened {dateTime(w.openedAt)}</small></div>
        <div className="ops-due"><span>{w.assignment==='mine'?'Assigned to you':titleCase(w.assignment)}</span>{w.dueAt&&<small className={w.overdue?'past-due':''}>{w.overdue?'Overdue':'Due'} · {dateTime(w.dueAt)}</small>}</div>
        {w.assignment==='mine' && <Link className="ops-open" data-work={w.id} to={w.href} state={{operationsReturn:location.search,actor:identity}}
          aria-label={'Open '+w.subject} onClick={event=>{
            if (event.button===0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
              rememberBrowsePosition(location.pathname+location.search,'ops-'+w.id,window.scrollY)
          }}>Open record <Icon name="next"/></Link>}
        {w.assignment==='unassigned' && <QueueAssignment key={w.id+w.version} row={w} beginClaim={()=>beginClaim(w)} refresh={()=>query.refetch()}/>}</li>)}</ul>
      <Pager page={page} more={(page+1)*25<data.matching} go={n=>choose({page:String(n)})}/></>}
  </section>
}

const assignmentPaths = {listing:'/review/listings/', trade:'/ops/trade-disputes/', trust:'/ops/trust-cases/'}

function QueueAssignment({row,beginClaim,refresh}: {row:OpsWork;beginClaim:()=>()=>void;refresh:()=>Promise<unknown>}) {
  const [attempt,setAttempt]=useState(0)
  return <AssignmentButton key={attempt} row={row} beginClaim={beginClaim}
    reload={async()=>{await refresh(); setAttempt(n=>n+1)}}/>
}

function AssignmentButton({row,beginClaim,reload}: {row:OpsWork;beginClaim:()=>()=>void;reload:()=>Promise<void>}) {
  const command=useTradeCommand()
  async function take() {
    const openClaim=beginClaim()
    const result=await command.run(assignmentPaths[row.kind]+row.id+'/assign',row.version,{})
    if (result) openClaim()
  }
  return <div className="ops-claim">
    {!command.conflict && <button className="button" type="button" disabled={command.pending} onClick={()=>void take()}>
      {command.pending?'Assigning…':command.uncertain?'Retry assignment':'Take assignment'}</button>}
    {command.error && <><Status tone="danger">{command.error}</Status>
      <button className="button" onClick={()=>void reload()}>Check current assignment</button></>}
  </div>
}

function Pager({page,more,go}:{page:number;more:boolean;go:(n:number)=>void}) {
  return page>0||more?<nav className="ops-pager" aria-label="Result pages"><button className="button" disabled={!page} onClick={()=>go(page-1)}>Previous</button><span>Page {page+1}</span><button className="button" disabled={!more} onClick={()=>go(page+1)}>Next</button></nav>:null
}

function AuditHistory({scope,identity,page,go}:{scope:string;identity:string;page:number;go:(page:number)=>void}) {
  const query=useQuery({queryKey:['ops-audit',identity,scope,page],queryFn:({signal})=>api<OpsAudit[]>(path+'audit?'+new URLSearchParams({scope,page:String(page)}),{signal}),refetchInterval:5000,gcTime:0})
  return <section className="ops-panel"><header className="ops-section-head"><div><h2>Audit history</h2><p>Staff actions in this scope, newest first.</p></div></header>
    {query.isError&&<><Status tone="danger">{explain(query.error)}</Status><button className="button" onClick={()=>void query.refetch()}>Retry audit history</button></>}
    {query.isPending&&<Status>Loading audit history</Status>}{query.isSuccess&&<>
      {!query.data.length&&<Status>No audit receipts in this view.</Status>}
      <ol className="ops-audit">{query.data.slice(0,25).map(a=><li key={a.receipt}><time>{dateTime(a.at)}</time><div><h3>{titleCase(a.action.replaceAll('-',' '))}</h3>
        <p>{a.actor} · {a.capability}</p>{a.reason&&<p>{titleCase(a.reason.toLowerCase().replaceAll('_',' '))}</p>}
        {a.exportedRows!=null&&<details><summary>{a.exportedRows} daily rows · receipt</summary><p>Receipt {a.receipt}</p><code>SHA-256 {a.sha256}</code></details>}</div></li>)}</ol>
      <Pager page={page} more={query.data.length>25} go={go}/></>}
  </section>
}
