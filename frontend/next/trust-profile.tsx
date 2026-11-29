import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { api, dateTime, explain, useSession } from './api'
import { accessKey, titleCase } from './catalogue'
import { PageIntro, SignInLink, Status } from './ui'
import { TrustOwnCases } from './TrustCasework'
import './trust-profile.css'

import type { TrustRole as Role, TrustSummary as Summary, HistoryPage } from './reputation-wire.generated'
import type { PublicVerifiedReview as Feedback } from './casework-wire.generated'
const labels:Record<string,string>={ FULFILLMENT:'Following through', AS_DESCRIBED:'Item as described', MEETUP:'Meetup reliability' }
const evidenceLabel=(key:string) => key==='MORE_HISTORY' ? 'More history' : key==='LIMITED' ? 'Limited evidence' : 'Not enough trading history'
const percent=(n:number) => Math.round(n*100)+'%'
function shortDate(day:string) { return new Intl.DateTimeFormat('en-AU',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z')) }

export function TrustProfile({id, identity, initialRole}:{id:string;identity:string;initialRole:Role}) {
  const [role,setRole]=useState<Role>(initialRole)
  const key=['trust-profile',identity,id,role]
  const summary=useQuery({queryKey:[...key,'summary'],queryFn:({signal})=>api<Summary>('/members/'+id+'/trust?role='+role,{signal}),refetchInterval:5000,gcTime:0})
  const reviews=useQuery({queryKey:[...key,'reviews'],queryFn:({signal})=>api<Feedback[]>('/members/'+id+'/trust/reviews?role='+role,{signal}),refetchInterval:5000,gcTime:0})
  const data=summary.isSuccess?summary.data:null
  return <section className="trust-profile" aria-label="Trading reputation">
    <header className="trust-heading"><h2>Trading reputation</h2>
      <div className="trust-switch" aria-label="Trading role">{(['SELLER','BUYER'] as const).map(side=><button key={side}
        aria-pressed={side===role} onClick={()=>setRole(side)}>As a {side.toLowerCase()}</button>)}</div>
    </header>
    {summary.isPending && <Status>Loading trading evidence</Status>}
    {summary.isError && <><Status tone="danger">{explain(summary.error)}</Status><button className="button" onClick={()=>void summary.refetch()}>Retry evidence</button></>}
    {data && <>
      <div className="trust-overview">
        <div className="trust-score">
          <span>{data.score==null?'Trading history':titleCase(data.role)+' score'}</span>
          <strong>{data.score==null?'New member':<>{data.score}<small> / 100</small></>}</strong>
          <p>{evidenceLabel(data.strength)}</p>
        </div>
        <dl className="trust-counts">{([['Verified trades',data.verifiedTrades],['Eligible trades',data.eligibleTrades],
          ['Distinct trading partners',data.counterparties],['Released verified reviews',data.verifiedReviews]] as const).map(([key,value])=><div key={key}><dd>{value}</dd><dt>{key}</dt></div>)}</dl>
      </div>
      <div className="trust-evidence"><h3>What contributed</h3>
        {data.dimensions.length===0 ? <p>No eligible observations in this period.</p> : <ul>{data.dimensions.map(dim=><li key={dim.dimension}>
          <div><strong>{labels[dim.dimension]}</strong><span>{dim.positives} of {dim.observations} favourable</span></div>
          <div className="trust-track" aria-hidden="true"><span style={{width:percent(dim.estimate)}} /></div>
          <small>Adjusted estimate {percent(dim.estimate)} · observed {percent(dim.raw)}</small>
        </li>)}</ul>}
        <details><summary>How this score works</summary><p>At least five eligible trades with three different partners are needed to show a score. Each partner contributes up to two trades over the last 365 full UTC days. Missing observations carry no weight.</p>
          <p>Rule {data.ruleVersion} adds {data.prior.positive} favourable and {data.prior.negative} unfavourable observations to each measured dimension before combining the role weights. Evidence strength describes the sample. It cannot guarantee a safe trade.</p></details>
        <small>Evidence window {shortDate(data.windowStart)} to {shortDate(data.asOf)} (exclusive, UTC). Counts are as of {shortDate(data.asOf)}.</small>
      </div>
    </>}
    <div className="trust-evidence"><h3>Verified reviews</h3>
      {reviews.isPending && <Status>Loading reviews</Status>}
      {reviews.isError && <><Status tone="danger">{explain(reviews.error)}</Status><button className="button" onClick={()=>void reviews.refetch()}>Retry reviews</button></>}
      {reviews.isSuccess && (reviews.data.length ? <ul>{reviews.data.map((r,index)=><li key={r.month+'-'+index}>
        <strong>{titleCase(r.experience)}</strong>{r.description && <span> · {titleCase(r.description)}</span>}
        {r.note && <p>{r.note}</p>}<small>{r.month} · Verified exchange</small></li>)}</ul> : <p>No released reviews in this role.</p>)}
    </div>
  </section>
}

export function TrustHistory() {
  const session=useSession()
  const viewer=session.data?.viewer
  const [pages,setPages]=useState<string[]>([])
  const cursor=pages.at(-1)
  const feed=useQuery({queryKey:['trust-history',accessKey(viewer),cursor],enabled:!!viewer,refetchInterval:5000,gcTime:0,
    queryFn:({signal})=>api<HistoryPage>('/me/trust/history'+(cursor?'?before='+cursor:''),{signal})})
  if(!viewer) return <section className="narrow"><PageIntro title="Your Trust History"/><SignInLink destination="/account/trust"/></section>
  return <section className="narrow workspace-page"><PageIntro title="Your Trust History" description="Private evidence and decisions about your trading record."/>
    <Link className="button" to={'/profiles/'+viewer.id}>View public profile</Link>
    <TrustOwnCases/>
    <section className="panel trust-evidence"><h2>Evidence timeline</h2>
    {feed.isPending && <Status>Loading evidence history</Status>}
    {feed.isError && <><Status tone="danger">{explain(feed.error)}</Status><button className="button" onClick={()=>void feed.refetch()}>Retry history</button></>}
    {feed.isSuccess && (!feed.data.items.length ? <p>No trading evidence has been recorded.</p> : <ul>{feed.data.items.map(e=><li key={e.eventId}>
      <strong>{e.operation==='CASE_REVERSED'?'Ruling overturned':titleCase(e.reason.replace(/\.v\d+$/,'').replace(/([a-z])([A-Z])/g,'$1 $2'))}</strong>
      <p>{titleCase(e.role)} · {labels[e.dimension]||'Verified review'} · {dateTime(e.effectiveAt)}</p>
      <small>Rule {e.ruleVersion}</small>{e.caseId && <Link to={'/trust/cases/'+e.caseId}>View decision and appeal options</Link>}</li>)}</ul>)}
    <div className="button-row">{pages.length>0 && <button className="button" onClick={()=>setPages(pages.slice(0,-1))}>Newer evidence</button>}
    {feed.data?.next && <button className="button" onClick={()=>setPages([...pages,feed.data!.next!])}>Older evidence</button>}</div>
    </section></section>
}
