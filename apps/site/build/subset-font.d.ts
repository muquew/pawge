declare module 'subset-font' {
  /** harfbuzz-based font subsetter (https://github.com/papandreou/subset-font) */
  export default function subsetFont(
    font: Buffer,
    text: string,
    options?: { readonly targetFormat?: 'sfnt' | 'woff' | 'woff2' | 'truetype'; readonly preserveNameIds?: ReadonlyArray<number>; readonly variationAxes?: Readonly<Record<string, number | { min: number; max: number; default?: number }>> },
  ): Promise<Buffer>;
}
