declare module 'gifenc' {
  type Encoder = {
    writeFrame(
      index: Uint8Array,
      width: number,
      height: number,
      options: {
        palette?: number[][]
        delay?: number
        repeat?: number
        dispose?: number
        transparent?: boolean
        transparentIndex?: number
      },
    ): void
    finish(): void
    bytes(): Uint8Array<ArrayBuffer>
  }
  // The ESM bundle defaults to a function. Native Node imports the CJS object.
  const gifenc: (() => Encoder) | { GIFEncoder: () => Encoder }
  export default gifenc
}
