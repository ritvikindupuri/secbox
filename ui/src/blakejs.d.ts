declare module "blakejs" {
  const blakejs: {
    blake2b(input: Uint8Array, key?: Uint8Array, outlen?: number): Uint8Array;
  };
  export default blakejs;
}
