import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import type { FullConfig } from '@playwright/test'
import { nextTestOrigin, proofEnvironmentName } from './run-proof'
import type { RunProof } from './run-proof'

const controlPath = fileURLToPath(new URL('./run-proof-control.py', import.meta.url))

function control(operation: 'create' | 'delete', runId: string): RunProof {
  const output = execFileSync('python3', ['-B', controlPath, operation, runId], {
    encoding: 'utf8',
    timeout: 30_000,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const proof = JSON.parse(output) as RunProof
  if (proof.id !== runId || proof.kind !== 'local_association' || proof.demo !== true || !proof.name.endsWith(runId)) {
    throw new Error('Trusted control did not return the expected synthetic browser run proof.')
  }
  return proof
}

export default function setup(config: FullConfig) {
  if (config.projects.some((project) => project.use.baseURL !== nextTestOrigin)) {
    throw new Error('Browser acceptance requires the isolated test edge at ' + nextTestOrigin)
  }

  const runId = randomUUID()
  const proof = control('create', runId)
  process.env[proofEnvironmentName] = JSON.stringify(proof)
  console.log('Browser acceptance run ID ' + runId)
  return () => {
    delete process.env[proofEnvironmentName]
    control('delete', runId)
    console.log('Browser acceptance removed exact run proof ' + runId)
  }
}
