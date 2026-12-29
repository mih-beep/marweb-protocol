/**
 * Deterministic CBOR (RFC 8949, section 4.2.1), limited to what MARWEB needs:
 * integers, text strings, arrays, maps with text keys, booleans and null.
 *
 * The decoder is strict: it rejects anything that is not the canonical encoding,
 * so a value has exactly one accepted byte representation.
 */
export type CborValue = null | boolean | number | string | CborValue[] | { [key: string]: CborValue };

export class CborError extends Error {
  constructor(message: string) {
    super(`CBOR: ${message}`);
    this.name = 'CborError';
  }
}

const MAX_DEPTH = 16;
const LONE_SURROGATE = /\p{Surrogate}/u;

function head(major: number, n: number): Buffer {
  const type = major << 5;
  if (n < 24) return Buffer.from([type | n]);
  if (n <= 0xff) return Buffer.from([type | 24, n]);
  if (n <= 0xffff) {
    const out = Buffer.alloc(3);
    out[0] = type | 25;
    out.writeUInt16BE(n, 1);
    return out;
  }
  if (n <= 0xffffffff) {
    const out = Buffer.alloc(5);
    out[0] = type | 26;
    out.writeUInt32BE(n, 1);
    return out;
  }
  const out = Buffer.alloc(9);
  out[0] = type | 27;
  out.writeBigUInt64BE(BigInt(n), 1);
  return out;
}

function encodeText(text: string): Buffer[] {
  if (LONE_SURROGATE.test(text)) throw new CborError('string contains a lone surrogate');
  const bytes = Buffer.from(text, 'utf8');
  return [head(3, bytes.length), bytes];
}

function write(value: CborValue, out: Buffer[], depth: number): void {
  if (depth > MAX_DEPTH) throw new CborError('nesting too deep');
  if (value === null) out.push(Buffer.from([0xf6]));
  else if (value === false) out.push(Buffer.from([0xf4]));
  else if (value === true) out.push(Buffer.from([0xf5]));
  else if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new CborError('only safe integers are supported');
    out.push(value < 0 ? head(1, -1 - value) : head(0, value));
  } else if (typeof value === 'string') out.push(...encodeText(value));
  else if (Array.isArray(value)) {
    out.push(head(4, value.length));
    for (const item of value) write(item, out, depth + 1);
  } else if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) throw new CborError('only plain objects are supported');
    const entries = Object.entries(value)
      .map(([key, item]) => ({ key: Buffer.concat(encodeText(key)), item }))
      .sort((a, b) => Buffer.compare(a.key, b.key));
    out.push(head(5, entries.length));
    for (const { key, item } of entries) {
      out.push(key);
      write(item, out, depth + 1);
    }
  } else throw new CborError(`unsupported type: ${typeof value}`);
}

export function encode(value: CborValue): Buffer {
  const out: Buffer[] = [];
  write(value, out, 0);
  return Buffer.concat(out);
}

export function decode(data: Uint8Array): CborValue {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let pos = 0;

  const need = (n: number): void => {
    if (n > buf.length - pos) throw new CborError('truncated input');
  };

  const argument = (info: number): number => {
    if (info < 24) return info;
    let n: number;
    let min: number;
    if (info === 24) {
      need(1);
      n = buf.readUInt8(pos);
      pos += 1;
      min = 24;
    } else if (info === 25) {
      need(2);
      n = buf.readUInt16BE(pos);
      pos += 2;
      min = 0x100;
    } else if (info === 26) {
      need(4);
      n = buf.readUInt32BE(pos);
      pos += 4;
      min = 0x10000;
    } else if (info === 27) {
      need(8);
      const big = buf.readBigUInt64BE(pos);
      pos += 8;
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) throw new CborError('integer too large');
      n = Number(big);
      min = 0x100000000;
    } else throw new CborError('indefinite length or reserved value');
    if (n < min) throw new CborError('integer is not in its shortest form');
    return n;
  };

  const item = (depth: number): CborValue => {
    if (depth > MAX_DEPTH) throw new CborError('nesting too deep');
    need(1);
    const initial = buf.readUInt8(pos++);
    const major = initial >> 5;
    const info = initial & 31;
    if (major === 7) {
      if (info === 20) return false;
      if (info === 21) return true;
      if (info === 22) return null;
      throw new CborError('unsupported simple value or float');
    }
    const n = argument(info);
    if (major === 0) return n;
    if (major === 1) {
      if (!Number.isSafeInteger(-1 - n)) throw new CborError('integer too large');
      return -1 - n;
    }
    if (major === 3) {
      need(n);
      let text: string;
      try {
        text = utf8.decode(buf.subarray(pos, pos + n));
      } catch {
        throw new CborError('invalid UTF-8');
      }
      pos += n;
      return text;
    }
    if (major === 4) {
      need(n); // each item takes at least one byte
      const list: CborValue[] = [];
      for (let i = 0; i < n; i++) list.push(item(depth + 1));
      return list;
    }
    if (major === 5) {
      need(n * 2);
      const map: { [key: string]: CborValue } = {};
      let previous: Buffer | null = null;
      for (let i = 0; i < n; i++) {
        const start = pos;
        const key = item(depth + 1);
        if (typeof key !== 'string') throw new CborError('map keys must be text');
        const encoded = buf.subarray(start, pos);
        if (previous && Buffer.compare(previous, encoded) >= 0) {
          throw new CborError('map keys are duplicated or out of canonical order');
        }
        previous = encoded;
        if (key === '__proto__') throw new CborError('forbidden map key');
        map[key] = item(depth + 1);
      }
      return map;
    }
    throw new CborError('unsupported major type');
  };

  const value = item(0);
  if (pos !== buf.length) throw new CborError('trailing bytes');
  return value;
}
