// libheif-js ships no types for its browser bundle; photo.ts types what it uses.
declare module "libheif-js/libheif-wasm/libheif-bundle.mjs" {
  const factory: unknown;
  export default factory;
}
