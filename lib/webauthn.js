'use strict';
// Minimale WebAuthn/Passkey-Verifikation ohne Abhängigkeiten (ES256 und RS256, Attestation "none")
const crypto = require('node:crypto');

const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const b64u = (b) => Buffer.from(b).toString('base64url');

function cborDecode(buf) {
  let o = 0;
  function rd() {
    const ib = buf[o++];
    const mt = ib >> 5, ai = ib & 31;
    let val;
    if (ai < 24) val = ai;
    else if (ai === 24) { val = buf[o]; o += 1; }
    else if (ai === 25) { val = buf.readUInt16BE(o); o += 2; }
    else if (ai === 26) { val = buf.readUInt32BE(o); o += 4; }
    else if (ai === 27) { val = Number(buf.readBigUInt64BE(o)); o += 8; }
    else throw new Error('CBOR nicht unterstützt');
    switch (mt) {
      case 0: return val;
      case 1: return -1 - val;
      case 2: { const b = buf.subarray(o, o + val); o += val; return b; }
      case 3: { const s = buf.toString('utf8', o, o + val); o += val; return s; }
      case 4: { const a = []; for (let i = 0; i < val; i++) a.push(rd()); return a; }
      case 5: { const m = new Map(); for (let i = 0; i < val; i++) { const k = rd(); m.set(k, rd()); } return m; }
      case 6: return rd();
      case 7: if (val === 20) return false; if (val === 21) return true; if (val === 22) return null; throw new Error('CBOR nicht unterstützt');
    }
    throw new Error('CBOR ungültig');
  }
  const value = rd();
  return { value, length: o };
}

function checkClientData(clientDataJSON, type, challenge, origin) {
  const raw = Buffer.from(clientDataJSON, 'base64url');
  let cd;
  try { cd = JSON.parse(raw.toString('utf8')); } catch { throw new Error('clientData ungültig'); }
  if (cd.type !== type) throw new Error('Falscher Typ');
  if (cd.challenge !== b64u(challenge)) throw new Error('Challenge stimmt nicht');
  if (cd.origin !== origin) throw new Error(`Origin stimmt nicht (${cd.origin}) – ggf. ORIGIN setzen`);
  return sha256(raw);
}

function coseToKey(m) {
  const kty = m.get(1);
  const alg = m.get(3);
  let jwk, a;
  if (kty === 2 && (alg === -7 || alg === undefined) && m.get(-1) === 1) {
    jwk = { kty: 'EC', crv: 'P-256', x: b64u(m.get(-2)), y: b64u(m.get(-3)) }; a = -7;
  } else if (kty === 3 && (alg === -257 || alg === undefined)) {
    jwk = { kty: 'RSA', n: b64u(m.get(-1)), e: b64u(m.get(-2)) }; a = -257;
  } else throw new Error('Nicht unterstützter Schlüsseltyp');
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  return { alg: a, publicKey: key.export({ type: 'spki', format: 'der' }).toString('base64') };
}

function verifyRegistration(resp, { challenge, origin, rpId }) {
  checkClientData(resp.clientDataJSON, 'webauthn.create', challenge, origin);
  const att = cborDecode(Buffer.from(resp.attestationObject, 'base64url')).value;
  const ad = att.get('authData');
  if (!ad || ad.length < 55) throw new Error('authData ungültig');
  if (!ad.subarray(0, 32).equals(sha256(rpId))) throw new Error('rpId stimmt nicht');
  const flags = ad[32];
  if (!(flags & 0x01)) throw new Error('Nutzerpräsenz fehlt');
  if (!(flags & 0x40)) throw new Error('Keine Credential-Daten');
  const idLen = ad.readUInt16BE(53);
  const credId = ad.subarray(55, 55 + idLen);
  const cose = cborDecode(ad.subarray(55 + idLen)).value;
  return { id: b64u(credId), signCount: ad.readUInt32BE(33), ...coseToKey(cose) };
}

function verifyAssertion(resp, { challenge, origin, rpId, publicKey }) {
  const cdHash = checkClientData(resp.clientDataJSON, 'webauthn.get', challenge, origin);
  const ad = Buffer.from(resp.authenticatorData, 'base64url');
  if (ad.length < 37) throw new Error('authData ungültig');
  if (!ad.subarray(0, 32).equals(sha256(rpId))) throw new Error('rpId stimmt nicht');
  if (!(ad[32] & 0x01)) throw new Error('Nutzerpräsenz fehlt');
  const key = crypto.createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
  const ok = crypto.verify('sha256', Buffer.concat([ad, cdHash]), key, Buffer.from(resp.signature, 'base64url'));
  if (!ok) throw new Error('Signatur ungültig');
  return { signCount: ad.readUInt32BE(33) };
}

module.exports = { verifyRegistration, verifyAssertion, b64u };
