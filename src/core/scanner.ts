import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import wasm from 'zxing-wasm/reader/zxing_reader.wasm'
import { matrixImage, type Photo } from './codes'
import type { Pixels } from './matrix'

// The build uses esbuild's binary loader, never a CDN or a local server.
prepareZXingModule({ overrides: { wasmBinary: (wasm as unknown as Uint8Array<ArrayBuffer>).buffer } })

export async function scanPhoto(photo: Photo) {
  return (
    await readBarcodes(photo as ImageData, {
      formats: ['QRCode', 'MicroQRCode', 'RMQRCode', 'DataMatrix'],
      tryInvert: true,
      tryDenoise: true,
      maxNumberOfSymbols: 1,
    })
  )[0]
}
export async function scanGrid(frame: Pixels) {
  return (await scanPhoto(matrixImage(frame))) ?? (await scanPhoto(matrixImage(frame, true)))
}
