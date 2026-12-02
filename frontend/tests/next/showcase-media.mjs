// Compose the portfolio edit from genuine browser recordings. No network calls or application credentials.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright'
import { features, gallery, scenes, tour } from './showcase-cuts.mjs'

const { values } = parseArgs({ options: {
  market: { type:'string' }, trade: { type:'string' }, out: { type:'string' },
  only: { type:'string' }, help: { type:'boolean' },
} })
const choices = ['tour','preview','screenshots',...Object.keys(features)]
if (values.help) {
  console.log(`node frontend/tests/next/showcase-media.mjs --market DIR --trade DIR [--out DIR] [--only ${choices.join(',')}]`)
  process.exit(0)
}
const selected = new Set(values.only ? values.only.split(',') : choices)
for (const item of selected) assert(choices.includes(item), `Unknown output: ${item}`)
const root = fileURLToPath(new URL('../../../', import.meta.url))
const output = resolve(values.out ?? join(root, 'docs/showcase/media'))
const work = await mkdtemp(join(tmpdir(), 'campustrade-portfolio-edit-'))
const staging = join(work, 'export')
await mkdir(staging)
const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor:1 })
const fonts = await Promise.all(['dm-sans-latin-v17','dm-serif-text-latin-v13'].map(async file => {
  const bytes = await readFile(join(root,'frontend/next/assets',file+'.woff2'))
  return `url(data:font/woff2;base64,${bytes.toString('base64')}) format('woff2')`
}))
const type = `@font-face{font-family:DM;src:${fonts[0]};font-weight:100 1000}@font-face{font-family:Serif;src:${fonts[1]}}*{box-sizing:border-box}body{margin:0;color:#162820;font-family:DM,Arial,sans-serif}h1,p{margin:0}`
const published = []
const cache = new Map()
let serial = 0
const scratch = ext => join(work, `${++serial}.${ext}`)
const html = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const seconds = frames => frames / 24
const frames = time => Math.round(time * 24)
function ff(...args) { execFileSync('ffmpeg',['-nostdin','-loglevel','error','-y','-filter_complex_threads','2',...args.map(String)],{stdio:['ignore','ignore','inherit']}) }
function probe(file) {
  const result = JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_type,codec_name,width,height,nb_frames:format=duration','-of','json',file]))
  return { ...result.streams.find(s => s.codec_type === 'video'), duration: Number(result.format.duration) }
}
function inside(dir, name) {
  assert(name && basename(name) === name, `Expected a capture filename, got ${name}`)
  return join(dir,name)
}
async function readScene(key) {
  if (cache.has(key)) return cache.get(key)
  const [group,slug,title,narration] = scenes[key]
  assert(values[group], `Provide --${group} for ${key}`)
  const dir = resolve(values[group])
  const data = group === 'market' ? JSON.parse(await readFile(join(dir,slug+'.json'),'utf8')) :
    JSON.parse(await readFile(join(dir,'timings.json'),'utf8')).find(clip => basename(clip.file,'.webm') === slug)
  assert(data, `Missing timing receipt for ${key}`)
  const source = inside(dir, data.file)
  const metadata = probe(source)
  assert(metadata.duration > 1 && metadata.width && metadata.height, `Incomplete ${key} recording`)
  const events = (data.events ?? data.highlights ?? []).map(e => ({ at:Number(e.at ?? e.atSeconds), label:e.label }))
  const start = Math.max(0, Number(data.usable?.start ?? 0.7))
  const end = Math.min(metadata.duration - 0.05, Number(data.usable?.end ?? metadata.duration - 0.05))
  assert(end > start && events.every(e => Number.isFinite(e.at) && typeof e.label === 'string'), `Invalid ${key} timing receipt`)
  const alternateStill = { receipt:'trade-completed.png', confirm:'trade-pickup-confirmed.png', trust:'trust-reputation-adjusted.png', casework:'trust-safety-evidence.png' }
  const still = inside(dir, data.still ?? alternateStill[key] ?? slug+'.png')
  const result = {source,still,start,end,events,title,narration,...metadata}
  cache.set(key,result)
  return result
}
async function png(width,height,css,markup) {
  await page.setViewportSize({width,height})
  await page.setContent(`<html lang="en"><meta charset="utf-8"><style>${type}${css}</style><body>${markup}</body></html>`)
  await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map(im => im.decode())) })
  const path = scratch('png'); await page.screenshot({path}); return path
}
async function imageData(path) { return 'data:image/png;base64,' + (await readFile(path)).toString('base64') }
async function webp(path, name, maxWidth = 1440) {
  const src = await imageData(path)
  const converted = await page.evaluate(async ({ src, maxWidth }) => {
    const bitmap = new Image(); bitmap.src = src; await bitmap.decode()
    const scale = Math.min(1, maxWidth / bitmap.naturalWidth)
    const c = document.createElement('canvas'); c.width = Math.round(bitmap.naturalWidth * scale); c.height = Math.round(bitmap.naturalHeight * scale)
    c.getContext('2d').drawImage(bitmap,0,0,c.width,c.height)
    return c.toDataURL('image/webp',0.88).split(',')[1]
  },{src,maxWidth})
  await writeFile(join(staging,name), Buffer.from(converted,'base64')); published.push(name)
}
const encoder = ['-c:v','libx264','-preset','medium','-crf','21','-pix_fmt','yuv420p','-color_range','tv','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-r','24','-threads','4','-an','-movflags','+faststart']
const mark = '<span class="mark" aria-hidden="true">⇄</span> CampusTrade'
const markCss = '.mark{display:inline-block;color:#172c22;background:#d8eda0;border-radius:5px;transform:skew(-9deg);padding:0 7px;line-height:1.05;margin-right:4px}.brand{font-weight:750;letter-spacing:-.045em}'
async function card(kind, still, end = false) {
  const preview = kind === 'preview'
  const [w,h] = preview ? [960,464] : [1440,900]
  const src = await imageData(still)
  const css = `${markCss}body{width:100vw;height:100vh;display:flex;background:#15392f;color:#faf8ec}.copy{width:38%;flex:none;display:flex;flex-direction:column;padding:4.2vw 3.5vw;justify-content:space-between}.brand{font-size:2.0vw}.copy h1{font:normal 5.8vw/.96 Serif,Georgia,serif;letter-spacing:-.045em}.copy p{font-size:1.67vw;line-height:1.4;margin-top:1.8vw;max-width:28vw;color:#e7ebd9}.foot{font-size:1.45vw;letter-spacing:.03em;color:#d8eda0}.photo{flex:1;overflow:hidden;display:flex;align-items:center;background:#e6eace;padding:3.8vw 0 3.8vw 2.6vw}.photo img{width:100%;height:100%;object-fit:cover;object-position:${end ? 'right' : 'left'} top;border-radius:5px 0 0 5px;box-shadow:0 .5vw 1.5vw #203b241f}`
  const title = end ? 'Pickup,<br>confirmed.' : 'Secondhand<br>on campus.'
  const copy = end ? 'From the agreed price to the buyer’s receipt, the exchange has a record.' : 'Find an item, agree a price and meet for pickup.'
  return png(w,h,css,`<section class="copy"><div class="brand">${mark}</div><div><h1>${title}</h1><p>${copy}</p></div><span class="foot">${preview ? '▶ &nbsp; Play the product tour' : 'Recorded in a synthetic marketplace'}</span></section><div class="photo"><img src="${src}" alt=""></div>`)
}
async function stillSegment(still, duration) {
  const file = scratch('mp4')
  ff('-loop','1','-framerate','24','-i',still,'-vf','scale=out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p','-frames:v',frames(duration),...encoder,file)
  return { file, duration:seconds(frames(duration)) }
}
async function segment(cut, layout = 'film') {
  const [key,target,pattern,lead = 0] = cut
  const s = await readScene(key)
  const usable = s.end - s.start
  const count = Math.min(Math.floor(usable * 24),frames(target ?? Math.min(usable,26)))
  assert(count >= 24, `Less than one usable second in ${key}`)
  const duration = seconds(count)
  const event = pattern ? s.events.find(e => new RegExp(pattern,'i').test(e.label)) : null
  if (pattern) assert(event, `Capture has no marker matching ${pattern} for ${key}`)
  const desired = event ? event.at - lead : s.start
  const start = Math.max(s.start,Math.min(s.end-duration,desired))
  const small = layout === 'phone', preview = layout === 'preview'
  const [W,H] = small ? [540,1080] : preview ? [960,464] : [1440,900]
  const narrow = s.width / s.height < 0.8
  const side = preview || (narrow && !small)
  const footer = small ? 130 : 96
  const rail = preview ? 312 : 595
  const imageBox = side ? {x:rail,y:0,w:W-rail,h:H} : {x:0,y:0,w:W,h:H-footer}
  const css = `${markCss}body{width:100vw;height:100vh;background:#e9eade}.copy{background:#15392f;color:#fcf8ec;position:absolute;display:flex}.section{color:#dcf0ab;font-weight:650}.desc{line-height:1.17}.side{inset:0 auto 0 0;width:${rail}px;padding:4.2vw 3.2vw;flex-direction:column;justify-content:space-between}.side .brand{font-size:2.15vw}.side .section{font:normal ${preview ? 4.5 : 4.2}vw/1.02 Serif,Georgia,serif;color:#fbf7e9;letter-spacing:-.038em}.side .desc{font-size:1.85vw;margin-top:1.5vw}.side small{color:#d8eda0;font-size:1.45vw}.foot{inset:auto 0 0 0;height:${footer}px;align-items:center;padding:0 ${small ? 24 : 42}px;gap:2vw}.foot .section{font-size:${small ? 16 : 19}px;letter-spacing:.035em}.foot .desc{font-size:${small ? 23 : 27}px}.foot.mobile{align-items:flex-start;flex-direction:column;justify-content:center;gap:5px}`
  const plate = side ? `<div class="copy side"><div class="brand">${mark}</div><div><div class="section">${html(s.title)}</div><p class="desc">${html(s.narration)}</p></div><small>${preview ? '▶ &nbsp; Play the product tour' : 'Synthetic campus marketplace'}</small></div>` : `<div class="copy foot ${small?'mobile':''}"><span class="section">${html(s.title)}</span><p class="desc">${html(s.narration)}</p></div>`
  const background = await png(W,H,css,plate)
  const box = imageBox
  const filter = `[1:v]setpts=PTS-STARTPTS,fps=24,scale=${box.w}:${box.h}:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1[shot];[0:v][shot]overlay=x=${box.x}+(${box.w}-w)/2:y=${box.y}+(${box.h}-h)/2:shortest=1,scale=out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p`
  const file = scratch('mp4')
  ff('-loop','1','-framerate','24','-i',background,'-ss',start.toFixed(3),'-i',s.source,'-filter_complex',filter,'-frames:v',count,...encoder,file)
  assert.equal(Number(probe(file).nb_frames),count,`Capture ended before edit in ${key}`)
  return {file,duration,title:s.title,text:s.narration}
}
function stamp(time) { return new Date(Math.round(time*1000)).toISOString().slice(11,23) }
async function concat(parts, dest, subtitles) {
  const listing = scratch('txt'); await writeFile(listing,parts.map(p => `file '${basename(p.file)}'\n`).join(''))
  const args = ['-f','concat','-safe','1','-i',listing]
  if (subtitles) args.push('-i',subtitles,'-map','0:v','-map','1:0','-c:s','mov_text','-metadata:s:s:0','language=eng','-disposition:s:0','0')
  ff(...args,'-c:v','copy','-an','-movflags','+faststart',dest)
  const total = parts.reduce((sum,p) => sum+p.duration,0)
  const p = probe(dest)
  assert(p.codec_name === 'h264' && Math.abs(p.duration-total)<0.15,'Encoded duration disagrees with edit')
  return total
}
async function makeTour() {
  const hero = await readScene('hero'), completed = await readScene('receipt')
  const intro = await stillSegment(await card('tour',hero.still),3.0)
  const parts = [{...intro,title:'CampusTrade',text:'Find an item, agree a price and meet for pickup.'}]
  for (const cut of tour) parts.push(await segment(cut))
  parts.push({...await stillSegment(await card('tour',completed.still,true),3.0), title:'Pickup, confirmed',text:'The recorded workflow uses synthetic accounts, listings and transactions.'})
  let clock = 0, vtt = 'WEBVTT\n\n'
  for (const p of parts) { vtt += `${stamp(clock)} --> ${stamp(clock+p.duration)}\n${p.title}. ${p.text}\n\n`; clock += p.duration }
  assert(clock>=60 && clock<=90,'Tour must be 60–90 seconds')
  const sub = join(staging,'campustrade.vtt'), dest = join(staging,'campustrade.mp4')
  await writeFile(sub,`${vtt.trimEnd()}\n`); await concat(parts,dest,sub); published.push(basename(dest),basename(sub))
  const frame = scratch('png'); ff('-ss','1.0','-i',dest,'-frames:v','1',frame); await webp(frame,'cover.webp',1120)
}
async function makePreview() {
  const hero = await readScene('hero')
  const parts=[await stillSegment(await card('preview',hero.still),2.5)]
  for (const cut of [['radar',4,'Search applied',1.8],['counter',4,'current offer becomes',2],['receipt',3.5,'room moves to Completed',1.8]]) parts.push(await segment(cut,'preview'))
  const reel = scratch('mp4'); const duration = await concat(parts,reel); assert(duration>=10 && duration<=20)
  const dest = join(staging,'preview.gif')
  const palette = scratch('png')
  const scale = 'fps=8,scale=880:-2:flags=lanczos'
  ff('-i',reel,'-vf',scale+',palettegen=max_colors=192:stats_mode=diff','-frames:v','1',palette)
  ff('-i',reel,'-loop','1','-framerate','8','-i',palette,'-filter_complex',`[0:v]${scale}[cut];[cut][1:v]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle`,'-t',duration,'-loop','0',dest)
  assert(Math.abs(probe(dest).duration - duration) < 0.3,'GIF misses part of the preview timeline')
  published.push(basename(dest))
}
try {
  if (selected.has('screenshots')) {
    for (const [name, subject] of Object.entries(gallery)) {
      const [key, alternate] = Array.isArray(subject) ? subject : [subject]
      const scene = await readScene(key)
      const still = alternate ? inside(dirname(scene.source),alternate) : scene.still
      await webp(still,name+'.webp')
    }
  }
  if (selected.has('tour')) await makeTour()
  if (selected.has('preview')) await makePreview()
  for (const [name, cuts] of Object.entries(features)) {
    if (!selected.has(name)) continue
    const first = await readScene(cuts[0][0]); const layout = cuts.length===1 && first.width<first.height ? 'phone' : 'film'
    const parts = []; for (const cut of cuts) parts.push(await segment(cut,layout))
    const dest = join(staging,name+'.mp4'); await concat(parts,dest); published.push(basename(dest))
  }
  await mkdir(output,{recursive:true})
  for (const name of published) {
    const src = join(staging,name), dest = join(output,name), temp = join(dirname(dest),'.'+name+'.'+randomUUID())
    const bytes = (await stat(src)).size
    const info = /\.(mp4|gif)$/.test(name) ? probe(src) : null
    await copyFile(src,temp); await rename(temp,dest)
    console.log([name,bytes,info?.duration??'',info ? `${info.width}x${info.height}` : ''].join('\t'))
  }
} finally { await browser.close(); await rm(work,{recursive:true,force:true}) }
