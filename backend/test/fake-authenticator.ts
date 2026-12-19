// Test-only software passkey: makes real WebAuthn registration and
// assertion responses (fmt "none", ES256) so the server verification code
// runs unchanged. Never used outside tests.
import { isoBase64URL } from "@simplewebauthn/server/helpers";

function cbor(value: unknown): Uint8Array<ArrayBuffer> {
  const out: number[] = [];
  const head = (major: number, n: number) => {
    if (n < 24) out.push((major << 5) | n);
    else if (n < 256) out.push((major << 5) | 24, n);
    else out.push((major << 5) | 25, n >> 8, n & 255);
  };
  const enc = (v: unknown): void => {
    if (typeof v === "number") {
      if (v >= 0) head(0, v);
      else head(1, -1 - v);
    } else if (typeof v === "string") {
      const b = new TextEncoder().encode(v);
      head(3, b.length);
      out.push(...b);
    } else if (v instanceof Uint8Array) {
      head(2, v.length);
      out.push(...v);
    } else if (v instanceof Map) {
      head(5, v.size);
      for (const [k, x] of v) {
        enc(k);
        enc(x);
      }
    } else throw new Error("unsupported cbor value");
  };
  enc(value);
  return new Uint8Array(out) as Uint8Array<ArrayBuffer>;
}

const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)));
  let i = 0;
  for (const p of parts) {
    out.set(p, i);
    i += p.length;
  }
  return out;
};

const sha256 = async (b: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest("SHA-256", b));

// WebCrypto signs ECDSA as raw r||s; WebAuthn wants DER.
function derSignature(raw: Uint8Array): Uint8Array<ArrayBuffer> {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    let v = b.slice(i);
    if ((v[0] ?? 0) & 0x80) v = concat(new Uint8Array([0]), v);
    return concat(new Uint8Array([0x02, v.length]), v);
  };
  const body = concat(int(raw.slice(0, 32)), int(raw.slice(32)));
  return concat(new Uint8Array([0x30, body.length]), body);
}

export class FakePasskey {
  private constructor(
    readonly id: string,
    private readonly keys: CryptoKeyPair,
    private counter: number,
  ) {}

  static async create(): Promise<FakePasskey> {
    const keys = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])) as CryptoKeyPair;
    return new FakePasskey(isoBase64URL.fromBuffer(crypto.getRandomValues(new Uint8Array(16))), keys, 0);
  }

  private clientData(type: string, challenge: string, origin: string): Uint8Array<ArrayBuffer> {
    return new TextEncoder().encode(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }

  async register(options: { challenge: string; rp: { id?: string } }, origin: string, flags = 0x45) {
    const rpId = options.rp.id ?? new URL(origin).hostname;
    const jwk = (await crypto.subtle.exportKey("jwk", this.keys.publicKey)) as JsonWebKey;
    const cose = cbor(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, isoBase64URL.toBuffer(jwk.x as string)],
        [-3, isoBase64URL.toBuffer(jwk.y as string)],
      ]),
    );
    const credId = isoBase64URL.toBuffer(this.id);
    const authData = concat(
      await sha256(new TextEncoder().encode(rpId)),
      new Uint8Array([flags, 0, 0, 0, 0]),
      new Uint8Array(16),
      new Uint8Array([credId.length >> 8, credId.length & 255]),
      credId,
      cose,
    );
    const attestationObject = cbor(
      new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", new Map()],
        ["authData", authData],
      ]),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key" as const,
      clientExtensionResults: {},
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(this.clientData("webauthn.create", options.challenge, origin)),
        attestationObject: isoBase64URL.fromBuffer(attestationObject),
        transports: ["internal"],
      },
    };
  }

  async assert(options: { challenge: string; rpId?: string }, origin: string, flags = 0x05) {
    const rpId = options.rpId ?? new URL(origin).hostname;
    this.counter += 1;
    const c = this.counter;
    const authData = concat(
      await sha256(new TextEncoder().encode(rpId)),
      new Uint8Array([flags, (c >> 24) & 255, (c >> 16) & 255, (c >> 8) & 255, c & 255]),
    );
    const clientData = this.clientData("webauthn.get", options.challenge, origin);
    const raw = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, this.keys.privateKey, concat(authData, await sha256(clientData))),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key" as const,
      clientExtensionResults: {},
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(clientData),
        authenticatorData: isoBase64URL.fromBuffer(authData),
        signature: isoBase64URL.fromBuffer(derSignature(raw)),
      },
    };
  }
}
