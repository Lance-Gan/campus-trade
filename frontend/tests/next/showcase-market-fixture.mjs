import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fixture } from './experience-fixture.mjs'

export const origins = { test:'http://127.0.0.1:25173', dev:'http://127.0.0.1:15173' }
export const bike = 'Forest green city bicycle'
const proofScript = fileURLToPath(new URL('./run-proof-control.py', import.meta.url))

export function proof(operation, run) {
  return JSON.parse(execFileSync('python3', ['-B', proofScript, operation, run], { encoding:'utf8', timeout:30_000 }))
}

export async function read(request, path) {
  const response = await request.get('/api/v2' + path, { maxRedirects:0, timeout:12_000 })
  assert(response.ok(), 'GET ' + path.split('?')[0] + ' returned ' + response.status())
  return response.json()
}

export async function verify(context, realm, marker) {
  const [health, session, places] = await Promise.all(['/health','/session','/communities'].map(path => read(context.request,path)))
  assert(health.service === 'campustrade-next' && health.status === 'ready')
  assert(session.demoEnabled && !session.viewer && places.length && places.every(place => place.demo === true))
  if (realm === 'test') {
    assert(marker && places.some(p => p.id === marker.id && p.kind === marker.kind && p.name === marker.name))
  } else {
    const catalog = await read(context.request,'/listings?scope=explore&limit=12')
    assert(catalog.items.length && catalog.items.every(item => item.demo && item.seller.demo && item.scope === 'public'))
    assert(catalog.items.some(item => item.title === bike), 'Seed the synthetic development catalogue')
  }
  return session
}

// Registration is on the synthetic test realm. Credentials live only in this process.
export async function signIn(context, session, role) {
  const name = { creator:'Casey Bell', customer:'Jamie Brooks' }[role]
  const response = await context.request.post('/api/v2/session/' + (name ? 'register' : 'demo'), {
    maxRedirects:0, headers:{ Origin:origins.test, 'X-CSRF-Token':session.csrfToken },
    data:name ? { displayName:name, email:'showcase-' + randomUUID() + '@demo.invalid', password:randomUUID() } : { role },
  })
  assert(response.ok(), 'Synthetic sign-in for ' + role + ' returned ' + response.status())
  const { viewer, demoEnabled } = await read(context.request,'/session')
  assert(demoEnabled && viewer && !!viewer.staff === (role === 'moderator'))
  assert(viewer.demo)
  return { state:await context.storageState(), id:viewer.id }
}

export const photoFile = name => fileURLToPath(new URL('../../../deploy/next/fixtures/' + name + '.jpg', import.meta.url))

async function command(context, path, body, revision, photo, method = 'POST', key = randomUUID()) {
  const { csrfToken, viewer, demoEnabled } = await read(context.request,'/session')
  assert(demoEnabled && viewer?.demo)
  const response = await context.request.fetch('/api/v2' + path, {
    method, maxRedirects:0, headers:{ Origin:origins.test, 'X-CSRF-Token':csrfToken, 'Idempotency-Key':key,
      ...(revision === undefined ? {} : { 'If-Match':'"' + revision + '"' }) },
    ...(photo ? { multipart:{ file:{ name:photo + '.jpg', mimeType:'image/jpeg', buffer:await readFile(photoFile(photo)) } } } : { data:body }),
  })
  if (!response.ok()) {
    const problem = await response.json().catch(() => ({}))
    throw new Error('Fixture operation ' + path + ' returned ' + response.status() + (problem.detail ? ' · ' + problem.detail : ''))
  }
  return response.json()
}

// Dedicated fresh seller and buyer. Each metric in the film has its own native publication or trade.
export async function sellerHistory(seller, buyer, moderator) {
  const { zones } = await read(seller.request,'/catalog/options')
  const zone = zones.find(place => !place.communityId && place.demo)
  const goods = [
    { title:'Design reference books', asset:'books', categoryId:'textbooks', priceMinor:3200, defects:'Pencil notes inside the first cover.' },
    { title:'Forest canvas daypack', asset:'backpack', categoryId:'clothing', priceMinor:2800, defects:'Light fading on one shoulder strap.' },
  ]
  let completed
  for (const { asset, ...fields } of goods) {
    const draft = await command(seller,'/studio/listings',{ ...fields, description:'Ready for local pickup at the library.',
      condition:'good', scope:'public', pickupPreference:'flexible', pickupZoneId:zone.id, attributes:{} })
    const owner = '/studio/listings/' + draft.id
    const pictured = await command(seller,owner + '/photos',null,draft.revision,asset)
    const submitted = await command(seller,owner + '/submit',{},pictured.revision)
    const review = '/review/listings/' + draft.id
    const assigned = await command(moderator,review + '/assign',{},submitted.revision)
    const listed = await command(moderator,review + '/approve',{ reason:'Synthetic catalogue for the product showcase.' },assigned.revision)
    if (!completed) {
      const reservation = await command(buyer,'/listings/' + draft.id + '/reserve',{},listed.revision)
      const trade = '/trades/' + reservation.id
      const handed = await command(seller,trade + '/handoff',{},reservation.version)
      await command(buyer,trade + '/complete',{},handed.version)
      completed = fields.title
    }
  }
  const report = await read(seller.request,'/me/seller/metrics?days=30')
  assert(report.publishedListings === 2 && report.acceptedReservations === 1 && report.completedTrades === 1 && report.itemsRecirculated === 1)
  return completed
}

const cacheKey = createHash('sha256').update(fileURLToPath(import.meta.url)).update(process.env.CTNEXT_AUDIT_FIXTURE_RUN ?? '').digest('hex').slice(0,12)
const cache = join(tmpdir(),'ctnext-showcase-market-' + cacheKey)
const missing = error => error.code === 'ENOENT' ? null : Promise.reject(error)

// Prefer the previous audit's owned objects. A fresh DB or elapsed pickup deadline needs
// only a two-item draft or listing, never another test's trade, messages or trust cases.
export async function subjects(seller, scene, openModerator) {
  assert(scene === 'moveout' || scene === 'bundle')
  const publish = scene === 'moveout'
  const title = publish ? 'Library lamp and design books' : 'Reading corner studio set'
  const originalTitle = publish ? 'Library move-out reading set' : 'Study corner essentials'
  const receiptPath = join(cache,scene + '.json')
  await mkdir(cache,{ recursive:true,mode:0o700 })
  const raw = await readFile(receiptPath,'utf8').catch(missing)
  let receipt = raw ? JSON.parse(raw) : {}
  const previous = await fixture().catch(missing)
  const nativeId = publish ? previous?.bundle : previous?.draft
  for (const id of [receipt.id,nativeId].filter(Boolean)) {
    const path = (publish ? '/listings/' : '/studio/listings/') + id
    const response = await seller.request.get('/api/v2' + path,{maxRedirects:0})
    if ([404,410].includes(response.status())) continue
    assert(response.ok(), 'Could not revalidate the owned bundle fixture')
    const listing = await response.json()
    assert(listing.demo && listing.title === (id === nativeId ? originalTitle : title) && listing.photos.length === 2)
    if (publish) {
      const remaining = Date.parse(listing.availableUntil) - Date.now()
      if (!Number.isFinite(remaining) || remaining <= 0 || remaining > 7 * 86_400_000 || listing.reserved || listing.sold) continue
      assert(listing.kind === 'bundle' && listing.bundleItems.length === 2)
      return { moveout:listing }
    }
    if (listing.editorial !== 'draft') continue
    assert(listing.representation.kind === 'bundle' && listing.representation.items.length === 2)
    return { draft:listing }
  }
  // Journal each successful versioned command. Its key and deadline also survive interrupted captures.
  if (!receipt.run || receipt.id || publish && Date.parse(receipt.deadline) <= Date.now()) {
    receipt = { run:randomUUID(), deadline:new Date(Date.now() + 4 * 86_400_000).toISOString(), steps:{} }
  }
  const persist = async () => {
    const next = receiptPath + '.' + receipt.run + '.tmp'
    await writeFile(next,JSON.stringify(receipt),{ mode:0o600 })
    await rename(next,receiptPath)
  }
  await persist()
  async function once(label, context, ...args) {
    const step = receipt.steps[label] ??= { key:randomUUID() }
    if (step.result) return step.result
    await persist()
    const [path,body,revision,photo,method] = args
    const result = await command(context,path,body,revision,photo,method,step.key)
    step.result = { id:result.id, revision:result.revision, photos:result.photos?.map(({id}) => id) }
    await persist()
    return step.result
  }
  const { zones } = await read(seller.request,'/catalog/options')
  const created = await once('listing',seller,'/studio/listings',{ title, description:'A reading light and two design books for a new study corner.',
    priceMinor:6200, categoryId:'home', condition:'good', defects:'A small scuff near the base of the lamp.',
    scope:'public', pickupPreference:'flexible', pickupZoneId:zones.find(z => z.demo && !z.communityId).id,
    availableUntil:publish ? receipt.deadline : null, attributes:{} })
  const path = '/studio/listings/' + created.id
  const lamp = await once('lamp',seller,path + '/photos',null,created.revision,'lamp')
  const books = await once('books',seller,path + '/photos',null,lamp.revision,'books')
  const parts = []
  receipt.componentNames ??= []
  for (const [index,base] of ['Amber library lamp','Studio design handbooks'].entries()) {
    if (!receipt.componentNames[index]) {
      // Inventory creation reuses matching names. A public bundle needs its own available copies.
      let number = 1
      while (true) {
        const proposed = base + ' · Set ' + number
        const rows = await read(seller.request,'/studio/inventory?q=' + encodeURIComponent(proposed))
        if (!rows.items.some(item => item.name.toLowerCase() === proposed.toLowerCase())) {
          receipt.componentNames[index] = proposed
          await persist()
          break
        }
        number++
      }
    }
    const name = receipt.componentNames[index]
    const item = await once('inventory-' + index,seller,'/studio/inventory',{ name })
    parts.push({ itemId:item.id, photoId:books.photos[index], defects:['Scuff on the base.','Pencil notes inside.'][index] })
  }
  const current = await read(seller.request,path)
  const assembled = await once('bundle-manifest',seller,path,{representation:{kind:'bundle',items:parts}},current.revision,undefined,'PATCH')
  if (publish) {
    const staff = await openModerator()
    try {
      const submitted = await once('submit-' + assembled.revision,seller,path + '/submit',{},assembled.revision)
      const review = '/review/listings/' + created.id
      const assigned = await once('assign',staff,review + '/assign',{},submitted.revision)
      await once('approve',staff,review + '/approve',{ reason:'Reviewed synthetic move-out set.' },assigned.revision)
    } finally { await staff.close() }
  }
  receipt.id = created.id
  await persist()
  const listing = await read(seller.request,publish ? '/listings/' + created.id : path)
  return publish ? {moveout:listing} : {draft:listing}
}
