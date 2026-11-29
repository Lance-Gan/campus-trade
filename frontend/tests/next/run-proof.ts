import { expect } from '@playwright/test'
import type { APIRequestContext } from '@playwright/test'

export const nextTestOrigin = 'http://127.0.0.1:25173'
export const proofEnvironmentName = 'CTNEXT_PLAYWRIGHT_RUN_PROOF'

export interface RunProof {
  id: string
  name: string
  kind: 'local_association'
  demo: true
}

export async function verifyRunProof(request: APIRequestContext): Promise<string> {
  const encoded = process.env[proofEnvironmentName]
  if (!encoded) throw new Error('The trusted test database did not create a browser run proof.')
  const expected = JSON.parse(encoded) as RunProof
  const options = { timeout: 8000, maxRedirects: 0 }

  const [health, session, communities] = await Promise.all([
    request.get('/api/v2/health', options),
    request.get('/api/v2/session', options),
    request.get('/api/v2/communities', options),
  ])
  expect(health.ok(), 'Start the dedicated synthetic test stack before browser acceptance.').toBeTruthy()
  const status = await health.json()
  expect(status.service === 'campustrade-next' && status.status === 'ready', 'Expected the Next edge health contract.').toBeTruthy()

  expect(session.ok(), 'Expected a fresh guest session.').toBeTruthy()
  const { demoEnabled, viewer } = await session.json()
  expect(demoEnabled === true && viewer === null, 'Each browser context must start anonymously in the synthetic realm.').toBeTruthy()

  expect(communities.ok(), 'Expected the synthetic community catalogue.').toBeTruthy()
  const allowed = await communities.json() as RunProof[]
  expect(
    Array.isArray(allowed) && allowed.some((row) =>
      row.id === expected.id && row.name === expected.name && row.kind === expected.kind && row.demo === expected.demo),
    'This browser edge must serve the exact current-run fixture from the independently controlled test database.',
  ).toBeTruthy()
  return expected.id
}
