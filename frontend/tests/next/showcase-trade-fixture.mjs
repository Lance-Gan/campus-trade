import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

export const origin = 'http://127.0.0.1:25173'
export const desktop = { width: 1440, height: 900 }
export const mobile = { width: 390, height: 844 }

const root = new URL('../../../', import.meta.url)
const proofControl = fileURLToPath(new URL('./run-proof-control.py', import.meta.url))
const scriptDirectory = fileURLToPath(new URL('scripts/next/', root))
const http = { maxRedirects: 0, timeout: 12_000 }

export const exchangeItem = {
  asset: 'lamp', title: 'Amber mushroom desk lamp', categoryId: 'home', priceMinor: 4800,
  description: 'An amber reading lamp with a broad shade and a warm glow. Compact enough for a study desk.',
  defects: 'Light rub marks on the underside of the base.',
}
export const matchItem = {
  asset: 'backpack', title: 'Forest green library daypack', categoryId: 'clothing', priceMinor: 3200,
  description: 'A forest green canvas daypack with padded straps and room for a laptop and a notebook.',
  defects: 'Light fading on the shoulder straps.',
}
export const caseItem = {
  asset: 'chair', title: 'Bentwood study chair', categoryId: 'furniture', priceMinor: 4200,
  description: 'A timber chair for a small study desk, with a curved back and a solid seat.',
  defects: 'Light scuffing to the front legs.',
}

export function runProof(operation, id) {
  const result = execFileSync('python3', ['-B', proofControl, operation, id], {
    encoding: 'utf8', timeout: 30_000,
  })
  const proof = JSON.parse(result)
  assert(proof.id === id && proof.demo === true && proof.kind === 'local_association' && proof.name.endsWith(id),
    'The test database did not confirm the exact browser challenge')
  return proof
}

export async function read(request, path) {
  const response = await request.get('/api/v2' + path, http)
  assert(response.ok(), 'GET ' + path + ' returned HTTP ' + response.status())
  return response.json()
}

export async function write(request, path, data, { revision, multipart, key = randomUUID() } = {}) {
  const { csrfToken, demoEnabled } = await read(request, '/session')
  assert.equal(demoEnabled, true, 'Showcase commands require the synthetic realm')
  const response = await request.post('/api/v2' + path, {
    ...http,
    headers: {
      Origin: origin, 'X-CSRF-Token': csrfToken, 'Idempotency-Key': key,
      ...(revision === undefined ? {} : { 'If-Match': '"' + revision + '"' }),
    },
    ...(multipart ? { multipart } : { data }),
  })
  assert(response.ok(), 'POST ' + path + ' returned HTTP ' + response.status())
  return response.json()
}

export async function browserContext(browser, proof, viewport = desktop, actor) {
  const touch = viewport === mobile
  const context = await browser.newContext({
    baseURL: origin, viewport, deviceScaleFactor: 1, locale: 'en-AU', timezoneId: 'Australia/Melbourne',
    isMobile: touch, hasTouch: touch, storageState: actor?.storageState,
  })
  context.setDefaultTimeout(12_000)
  try {
    const [health, session, communities] = await Promise.all([
      read(context.request, '/health'), read(context.request, '/session'), read(context.request, '/communities'),
    ])
    assert(health.service === 'campustrade-next' && health.status === 'ready', 'Expected the compiled CampusTrade Next edge')
    assert(communities.some(({ id, name, kind, demo }) =>
      id === proof.id && name === proof.name && kind === proof.kind && demo === true),
    'The browser edge did not return the independent database challenge')
    assert.equal(session.demoEnabled, true)
    if (actor) assert(session.viewer?.id === actor.id && session.viewer.demo === true)
    else assert.equal(session.viewer, null)
    return context
  } catch (error) {
    await context.close()
    throw error
  }
}

export async function account(context, role, runId) {
  const staff = ['moderator', 'appeal-reviewer'].includes(role)
  const name = role === 'buyer' ? 'Maya L.' : 'Eli S.'
  if (staff) {
    await write(context.request, '/session/demo', { role })
  } else {
    await write(context.request, '/session/register', {
      email: 'showcase-' + role + '-' + runId + '@demo.invalid',
      password: randomUUID() + '!A7',
      displayName: name,
    })
  }
  const { viewer } = await read(context.request, '/session')
  assert(viewer?.demo && !!viewer.staff === staff, 'Expected the synthetic ' + role + ' session')
  if (!staff) assert.equal(viewer.displayName, name)
  return { id: viewer.id, name: viewer.displayName, storageState: await context.storageState() }
}

export async function publicPickup(request) {
  const { zones } = await read(request, '/catalog/options')
  const zone = zones.find(z => z.name === 'Carlton Library' && !z.communityId)
  assert(zone, 'The public Carlton Library pickup area is required')
  return zone
}

export async function publish(seller, staff, item, zone, matchKey) {
  const { asset, ...fields } = item
  const draft = await write(seller, '/studio/listings', {
    ...fields, condition: 'good', scope: 'public', pickupZoneId: zone.id, pickupPreference: 'flexible',
    description: fields.description + (matchKey ? ' Showcase fixture reference ' + matchKey + '.' : ''),
  })
  const owner = '/studio/listings/' + draft.id
  const file = await readFile(new URL('deploy/next/fixtures/' + asset + '.jpg', root))
  const withPhoto = await write(seller, owner + '/photos', undefined, {
    revision: draft.revision, multipart: { file: { name: asset + '.jpg', mimeType: 'image/jpeg', buffer: file } },
  })
  const queued = await write(seller, owner + '/submit', {}, { revision: withPhoto.revision })
  const review = '/review/listings/' + draft.id
  const assigned = await write(staff, review + '/assign', {}, { revision: queued.revision })
  const approved = await write(staff, review + '/approve', { reason: 'Reviewed synthetic showcase listing.' },
    { revision: assigned.revision })
  assert.equal(approved.editorial, 'approved')
  return approved
}

export async function message(request, room, text) {
  const key = randomUUID()
  return write(request, '/rooms/' + room + '/messages', { text, clientMessageId: key }, { key })
}

// A current exchange cannot enter the 365-full-UTC-day window on capture day.
// Reuse the ledger test's dated synthetic envelopes for the newly registered seller.
// The live exchange and its review submissions are verified separately via HTTP.
export function seedReputation(subject) {
  const fixture = `
from datetime import datetime, timedelta, timezone
from pathlib import Path
from runpy import run_path
import sys
from uuid import UUID, uuid4

sys.path.insert(0, sys.argv[1])
suite = run_path(str(Path(sys.argv[1]) / 'trust-ledger-smoke.py'))
subject = str(UUID(sys.argv[2]))
config = suite['settings']('test', True)
cutoff = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
partners = [str(uuid4()) for _ in range(5)]
history = suite['history_fixture'](config, subject, 5, partners, cutoff - timedelta(days=2))
for row in history[:4]:
    evidence = suite['fact'](subject, row['facts'][0]['partner'], dimension='AS_DESCRIBED', operation='REVIEW_RELEASED')
    envelope = suite['envelope'](row['trade'], [evidence], cutoff - timedelta(days=1), source='casework', stream=str(uuid4()))
    assert suite['db'](config, 'SELECT to_json(' + suite['deliver'](envelope) + ')') == 'APPLIED'
`
  execFileSync('python3', ['-B', '-c', fixture, scriptDirectory, subject], { timeout: 45_000 })
}

export function melbourneTime(instant) {
  const fields = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Melbourne', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant)
  const time = Object.fromEntries(fields.map(({ type, value }) => [type, value]))
  return time.year + '-' + time.month + '-' + time.day + 'T' + time.hour + ':' + time.minute
}
