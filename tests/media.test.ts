import assert from 'node:assert/strict'
import test from 'node:test'
import gifenc from 'gifenc'
import { decompressFrames, parseGIF } from 'gifuct-js'
import { blank, HEIGHT, MASK, WIDTH } from '../src/core/matrix'
import { exportArt, openArt, parseBadgeArt } from '../src/core/media'
import { MAX_FRAMES } from '../src/core/project'

const a = blank(), b = blank()
a[0] = 1
a[43] = 1024
b[30] = MASK

test('Badge Magic export is eleven numeric rows, with bit zero on top', async () => {
  const blob = exportArt([a,b], 'json', 7)
  const grid = JSON.parse(await blob.text())
  assert.equal(blob.type, 'application/json')
  assert.equal(grid.length, HEIGHT)
  assert.ok(grid.every((row:number[]) => row.length === WIDTH))
  assert.equal(grid[0][0], 1)
  assert.equal(grid[10][43], 1)
  assert.deepEqual(parseBadgeArt(grid), a)
  const small = blank()
  small[21] = 16
  small[22] = 64
  assert.deepEqual(parseBadgeArt([[1,0],[0,0],[0,1]]), small)
})

test('grid validation rejects empty, ragged, oversized and non-binary data', () => {
  for (const bad of [null, {}, 1, [], [[]], [null], [[1],[1,0]], [[true]], [['1']], [[2]], [[-1]],
    [[0.5]], [Array(45).fill(1)], Array(12).fill([0])]) assert.throws(() => parseBadgeArt(bad))
  for (const frames of [[], [blank(43)], [blank().fill(2048)], Array(MAX_FRAMES+1).fill(a)])
    assert.throws(() => exportArt(frames, 'gif', 7))
})

test('crisp SVG includes exactly the lit squares of the first frame', async () => {
  const svg = exportArt([a,b], 'svg', 5)
  assert.equal(svg.type, 'image/svg+xml')
  assert.match(await svg.text(), /shape-rendering="crispEdges".*d="M0 0h1v1h-1zM43 10h1v1h-1z"/)
})

const gifFile = (data: BlobPart) => new File([data], 'test.gif', {type:'image/gif'})
const encoder = typeof gifenc === 'function' ? gifenc : gifenc.GIFEncoder
const palette = [[0,0,0], [255,255,255], [128,128,128], [0,0,0]]

test('animated GIF round trips at every badge speed', async () => {
  for (let speed=1; speed<=8; speed++) {
    const blob = exportArt([a,b], 'gif', speed)
    const decoded = decompressFrames(parseGIF(await blob.arrayBuffer()), true)
    assert.equal(decoded.length, 2)
    assert.equal(decoded[0].delay, Math.round(125*(9-speed)/10)*10)
    const media = await openArt(gifFile(blob))
    assert.equal(media.speed, speed)
    assert.equal(media.count, 2)
    assert.deepEqual(media.render(media.suggested), [a,b])
  }
})

test('GIF composition restores the previous screen, clears transparent frames and preserves holds', async () => {
  const gif = encoder()
  for (const [x,dispose,delay] of [[0,1,250],[1,3,500],[2,2,250],[3,1,250]]) {
    const index = new Uint8Array(WIDTH*HEIGHT)
    index[x] = 1
    gif.writeFrame(index, WIDTH, HEIGHT, {palette, transparent:true, transparentIndex:0, dispose, delay})
  }
  gif.finish()
  const source = await openArt(gifFile(gif.bytes()))
  const frames = source.render(source.suggested)
  assert.equal(source.speed, 7)
  assert.equal(source.count, 5)
  assert.deepEqual(frames.map(f => f.slice(0,4)), [[1,0,0,0],[1,1,0,0],[1,1,0,0],[1,0,1,0],[0,0,0,1]])
  assert.ok(source.render({...source.suggested, invert:true}).every(frame => frame.every(n => !n)))
  frames[1][0] = 42
  assert.equal(frames[2][0], 1)
})

test('strips auto-detect either stride and omit four gutter pixels', async () => {
  for (const stride of [44,48]) {
    const width = stride*2
    const index = new Uint8Array(width*HEIGHT)
    index[0] = index[width*10+43] = 1
    for (let y=0;y<HEIGHT;y++) index[y*width+stride+30] = 1
    if (stride === 48) index[47] = 1
    const gif = encoder()
    gif.writeFrame(index, width, HEIGHT, {palette})
    gif.finish()
    const source = await openArt(gifFile(gif.bytes()))
    assert.equal(source.suggested.layout, 'strip'+stride)
    assert.equal(source.count, 2)
    assert.deepEqual(source.render(source.suggested), [a,b])
    assert.equal(source.render({...source.suggested, layout:'single'}).length, 1)
    assert.throws(() => source.render({...source.suggested, layout:stride===44?'strip48':'strip44'}))
  }
})

test('fit, pan, zoom, inversion, threshold and ordered dithering', async () => {
  const gif = encoder()
  gif.writeFrame(new Uint8Array([0,2]), 2,1,{palette})
  gif.finish()
  const source = await openArt(gifFile(gif.bytes()))
  const settings = source.suggested
  assert.equal(source.render(settings)[0].filter(Boolean).length,11)
  assert.equal(source.render({...settings, fit:'cover'})[0].filter(Boolean).length,22)
  assert.deepEqual(source.render({...settings, fit:'stretch', zoom:2, panX:-1})[0],blank())
  assert.deepEqual(source.render({...settings, fit:'stretch', zoom:2, panX:1})[0],blank().fill(MASK))
  assert.deepEqual(source.render({...settings, threshold:129})[0],blank())
  assert.equal(source.render({...settings, invert:true})[0].filter(Boolean).length,11)
  assert.ok(source.render({...settings, dither:true})[0].some(column => column>0 && column<MASK))
})

test('invalid images and oversized GIFs fail before drawing', async () => {
  for (const invalid of ['', '<svg/>', 'GIF89a', 'GIF87aXX']) await assert.rejects(openArt(gifFile(invalid)))
  const data = new Uint8Array(await exportArt([a,b], 'gif', 5).arrayBuffer())
  data.fill(255,6,10)
  await assert.rejects(openArt(gifFile(data)), /smaller GIF/)
})
