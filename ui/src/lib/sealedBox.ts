import nacl from "tweetnacl";
import blakejs from "blakejs";

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64.replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export function sealNonce(ephemeralPk: Uint8Array, recipientPk: Uint8Array): Uint8Array {
  const combined = new Uint8Array(ephemeralPk.length + recipientPk.length);
  combined.set(ephemeralPk, 0);
  combined.set(recipientPk, ephemeralPk.length);
  return blakejs.blake2b(combined, undefined, nacl.box.nonceLength);
}

/** Libsodium crypto_box_seal compatible encryption for GitHub Actions Secrets. */
export function sealSecretForGitHub(secretPlaintext: string, publicKeyBase64: string): string {
  const recipientPk = base64ToBytes(publicKeyBase64);
  const messageBytes = new TextEncoder().encode(secretPlaintext);
  const ephemeral = nacl.box.keyPair();
  const nonce = sealNonce(ephemeral.publicKey, recipientPk);
  const boxed = nacl.box(messageBytes, nonce, recipientPk, ephemeral.secretKey);

  const sealed = new Uint8Array(ephemeral.publicKey.length + boxed.length);
  sealed.set(ephemeral.publicKey, 0);
  sealed.set(boxed, ephemeral.publicKey.length);
  return bytesToBase64(sealed);
}
