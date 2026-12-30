import { strict as assert } from 'node:assert'
import test from 'node:test'
import { confirmed, layouts, release, selectImage, type Receipt, verdict } from '../src/core/firmware'

test('each supported hardware decision picks a unique, complete, pinned image', () => {
  const selected = new Set<string>()
  const digests = new Set<string>()
  for (const [board] of layouts) {
    assert.equal(selectImage(board, '', ''), undefined)
    for (const keys of ['2', '4']) {
      const split = board === 'usb-c-gen2' && keys === '2'
      if (split) assert.equal(selectImage(board, keys, ''), undefined)
      for (const wiring of split ? ['standard', 'top'] : ['']) {
        const image = selectImage(board, keys, wiring)!
        assert.equal(image.variant, board + '-' + keys + 'key' + (wiring === 'top' ? '-key2-top' : ''))
        assert.equal(image.filename, 'badgemagic-v0.2-' + image.variant + '.bin')
        assert.match(image.sha256, /^[a-f0-9]{64}$/)
        selected.add(image.variant)
        digests.add(image.sha256)
      }
    }
  }
  assert.equal(release.images.length, 7)
  assert.equal(selected.size, 7)
  assert.equal(digests.size, 7)
  for (const input of [
    ['', '2', 'top'],
    ['usb-c-gen2', '1', ''],
    ['usb-c-gen2', '2', 'auto'],
    ['usb-c-gen4', '4', ''],
  ] as const)
    assert.equal(selectImage(input[0], input[1], input[2]), undefined)
})

test('installation receipts must name the exact chip, bootloader, verified image and byte count', () => {
  for (const image of release.images) {
    const ok: Receipt = {
      chip: 'CH582',
      marker: 'unknown',
      bootloader: '02.40',
      verified: true,
      rebooted: false,
      bytes: image.bytes,
      variant: image.variant,
      version: release.version,
    }
    assert.ok(confirmed(ok, image))
    for (const override of [
      { chip: 'CH583' },
      { bootloader: '02.39' },
      { verified: false },
      { rebooted: undefined },
      { version: 'v0.1' },
      { variant: 'wrong' },
      { bytes: image.bytes - 1 },
    ])
      assert.ok(!confirmed({ ...ok, ...override } as Receipt, image))
  }
})

test('a build B marker requires a documented 44 × 11 board record', () => {
  const probe = { chip: 'CH582', bootloader: '02.40', marker: 'B' } as const
  assert.equal(verdict({ ...probe, board: 1 }).fits, 'yes')
  assert.equal(verdict(probe).fits, 'no')
  assert.equal(verdict({ ...probe, marker: 'A' }).fits, 'open')
  assert.equal(verdict({ ...probe, marker: 'unknown' }).fits, 'open')
  for (const board of [0, 2, 3, 0x10, 0x22, 0x55]) assert.equal(verdict({ ...probe, board }).fits, 'no')
  assert.equal(verdict({ ...probe, board: 1, bootloader: '02.30' }).fits, 'no')
})
