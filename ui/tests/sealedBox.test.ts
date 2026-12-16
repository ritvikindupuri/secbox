import test from "node:test";
import assert from "node:assert/strict";
import nacl from "tweetnacl";
import { base64ToBytes, bytesToBase64, sealNonce, sealSecretForGitHub } from "../src/lib/sealedBox.ts";

test("sealSecretForGitHub produces valid libsodium sealed-box ciphertext", () => {
  const recipient = nacl.box.keyPair();
  const pubB64 = bytesToBase64(recipient.publicKey);
  const secret = "AIzaSyDemoTestKey-12345_✓";

  const sealedB64 = sealSecretForGitHub(secret, pubB64);
  const sealedBytes = base64ToBytes(sealedB64);

  const ephemeralPk = sealedBytes.slice(0, nacl.box.publicKeyLength);
  const ciphertext = sealedBytes.slice(nacl.box.publicKeyLength);
  const nonce = sealNonce(ephemeralPk, recipient.publicKey);
  const decrypted = nacl.box.open(ciphertext, nonce, ephemeralPk, recipient.secretKey);

  assert.ok(decrypted, "Should decrypt with recipient secret key");
  assert.equal(new TextDecoder().decode(decrypted), secret);
});
