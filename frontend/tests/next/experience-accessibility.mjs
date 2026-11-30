import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture } from './experience-fixture.mjs'

// This optional check reads two files from a pinned, integrity-verified registry archive in memory.
// No npm scripts run. No package, browser extension, global tool or Skill is installed.
const version = '4.14.1'
const tarball = 'https://registry.npmjs.org/axe-core/-/axe-core-' + version + '.tgz'
const integrity = 'FHfa+lmNjQZfJz1q8wKqIDwC6DExcHt/pkjNQb09a3NPjCKg2rhu5qb2S4r76ASyFNNtuFooJpZe37OgudVGtQ=='

async function axeSource() {
  const response = await fetch(tarball, { redirect:'error', signal:AbortSignal.timeout(20_000) })
  assert(response.ok, 'The pinned axe archive must be available')
  const archive = Buffer.from(await response.arrayBuffer())
  assert.equal(createHash('sha512').update(archive).digest('base64'), integrity)
  const read = file => execFileSync('tar', ['-xzOf','-', 'package/' + file], { input:archive, encoding:'utf8', maxBuffer:3_000_000 })
  const manifest = JSON.parse(read('package.json'))
  assert(manifest.name === 'axe-core' && manifest.version === version && manifest.license === 'MPL-2.0')
  return read('axe.min.js')
}

async function nativeTree(page) {
  const cdp = await page.context().newCDPSession(page)
  try {
    await cdp.send('Accessibility.enable')
    const { nodes } = await cdp.send('Accessibility.getFullAXTree')
    const live = nodes.filter(node => !node.ignored)
    const controls = live.filter(node => ['button','link','textbox','searchbox','combobox','checkbox','radio','slider','switch','spinbutton']
      .includes(node.role?.value))
    const missing = controls.filter(node => !node.name?.value).map(node => node.role.value)
    return { exposed:live.length, controls:controls.length, unnamedControls:missing, main:live.filter(n => n.role.value === 'main').length,
      dialogs:live.filter(n => n.role.value === 'dialog').map(n => n.name?.value) }
  } finally { await cdp.detach() }
}

export async function accessibility({ browser, contextFor, open, local, evidence, onlyRadar = false }) {
  const [engine, f] = await Promise.all([axeSource(), fixture()])
  const matrix = {
    guest:[['explore','/'],['filters','/'],['radar','/?view=radar'],['listing','/listings/' + f.listing],['profile','/profiles/' + f.profile],['signin','/sign-in']],
    buyer:[['want','/want-board?request=' + f.request],['room','/rooms/' + f.room],['trade','/trades/' + f.trade],['account','/account']],
    seller:[['studio','/studio/' + f.draft],['bundle-editor','/studio/' + f.draft],['seller','/seller?view=analytics']],
    moderator:[['operations','/operations'],['ops-activity','/operations?tab=activity'],['casework','/review/trust-cases/' + f.trustCase]],
  }
  const rows = []
  for (const [role, routes] of Object.entries(matrix)) {
    if (onlyRadar && role !== 'guest') continue
    for (const size of ['desktop','mobile']) {
      const context = await contextFor(browser, role, size)
      try {
        const page = await context.newPage()
        for (const [label,path] of routes) {
          if (onlyRadar && label !== 'radar') continue
          await open(page, path)
          if (label === 'filters') await page.getByRole('button',{name:/^Filters/}).click()
          if (label === 'bundle-editor') await page.getByRole('button',{name:'Item details',exact:true}).click()
          if (label === 'radar') await page.locator('.radar-map[data-ready=true],.radar-fallback').first().waitFor()
          await page.evaluate(engine)
          const audit = await page.evaluate(async () => {
            const axe = window.axe
            const tags = ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22a','wcag22aa']
            const result = await axe.run(document, { runOnly:{ type:'tag',values:tags }, reporter:'v2' })
            return { version:axe.version, passes:result.passes.length,
              violations:result.violations.map(rule => ({ id:rule.id, impact:rule.impact, count:rule.nodes.length,
                selectors:rule.nodes.slice(0,6).map(node => node.target.join(' ')),
                check:rule.nodes[0]?.any?.[0]?.id ?? rule.nodes[0]?.all?.[0]?.id,
                visible:typeof rule.nodes[0]?.target[0] === 'string' ? document.querySelector(rule.nodes[0].target[0])?.innerText?.trim().slice(0,90) : undefined })),
              incomplete:result.incomplete.map(rule => ({ id:rule.id, count:rule.nodes.length,
                selectors:rule.nodes.slice(0,8).map(node => node.target.join(' ')) })) }
          })
          assert.equal(audit.version, version)
          const tree = await nativeTree(page)
          const row = { label,size,role,passes:audit.passes,violations:audit.violations,incomplete:audit.incomplete,tree }
          if (label === 'radar') {
            const hitArea = await page.getByRole('checkbox',{name:'Show listing volume'}).evaluate(input => {
              const bounds = input.labels?.[0]?.getBoundingClientRect()
              return bounds ? { width:Math.round(bounds.width), height:Math.round(bounds.height) } : null
            })
            row.radar = { volumeLabel:hitArea,
              mapGroups:await page.getByRole('group',{name:'Interactive map of public pickup areas',exact:true}).count(),
              navigationGroups:await page.getByRole('group',{name:'Map navigation',exact:true}).count() }
          }
          rows.push(row)
          if (row.violations.length || tree.unnamedControls.length) {
            console.log(label + '-' + size + ' ' + JSON.stringify({ violations:row.violations, unnamed:tree.unnamedControls }))
          }
        }
      } finally { await context.close() }
    }
  }
  const result = { engine:'axe-core',version,source:tarball,sha512:integrity,native:'Accessibility.getFullAXTree',rows }
  await writeFile(join(local,'axe-details.json'),JSON.stringify(result,null,2) + '\n')
  await writeFile(join(evidence,'accessibility.json'),JSON.stringify(result,null,2) + '\n')
  const violations = rows.flatMap(row => row.violations).reduce((sum,rule) => sum + rule.count,0)
  console.log('Native accessibility trees and axe scans: ' + rows.length + '. Violation nodes: ' + violations)
  assert.equal(violations, 0, 'Resolve the recorded axe violations')
  assert(rows.every(row => !row.tree.unnamedControls.length), 'Review unnamed native controls')
}
