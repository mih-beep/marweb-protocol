/**
 * The ZIP subset used by .marweb files: stored or deflated entries sorted by
 * name, fixed timestamp, no extra fields, no ZIP64. The archive comment holds a
 * SHA-256 of every byte before the end record.
 *
 * The reader accepts exactly this layout and nothing else, because the bytes
 * come from strangers.
 */
import { createHash } from 'node:crypto';
import { crc32, deflateRawSync, inflateRawSync, type ZlibOptions } from 'node:zlib';

export class ZipError extends Error {
  constructor(message: string) {
    super(`ZIP: ${message}`);
    this.name = 'ZipError';
  }
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

export interface ZipLimits {
  maxEntries: number;
  maxTotalBytes: number;
  maxEntryBytes: (name: string) => number;
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const VERSION = 20;
const UTF8_NAMES = 0x0800;
const DOS_DATE = 0x0021; // 1980-01-01
const STORED = 0;
const DEFLATED = 8;
const SEAL_LENGTH = 64;
const NAME = /^[a-z0-9][a-z0-9.-]{0,254}(\/[a-z0-9][a-z0-9.-]{0,254})?$/;

const seal = (prefix: Uint8Array, body: Uint8Array): string =>
  createHash('sha256').update(prefix).update(body).digest('hex');

/** `prefix` is written by the caller in front of the archive; the seal covers it. */
export function zipWrite(entries: readonly ZipEntry[], prefix: Uint8Array): Buffer {
  if (entries.length > 0xffff) throw new ZipError('too many entries');
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  let previous = '';
  for (const { name, data } of sorted) {
    if (!NAME.test(name)) throw new ZipError(`bad entry name: ${JSON.stringify(name)}`);
    if (name === previous) throw new ZipError(`duplicate entry: ${name}`);
    previous = name;
    const raw = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    const deflated = deflateRawSync(raw, { level: 9 });
    const method = deflated.length < raw.length ? DEFLATED : STORED;
    const body = method === DEFLATED ? deflated : raw;
    const nameBytes = Buffer.from(name, 'utf8');
    const crc = crc32(raw) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(LOCAL, 0);
    local.writeUInt16LE(VERSION, 4);
    local.writeUInt16LE(UTF8_NAMES, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(CENTRAL, 0);
    central.writeUInt16LE(VERSION, 4);
    central.writeUInt16LE(VERSION, 6);
    central.writeUInt16LE(UTF8_NAMES, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBytes);

    offset += 30 + nameBytes.length + body.length;
  }
  const body = Buffer.concat([...locals, ...centrals]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(END, 0);
  end.writeUInt16LE(sorted.length, 8);
  end.writeUInt16LE(sorted.length, 10);
  end.writeUInt32LE(body.length - offset, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(SEAL_LENGTH, 20);
  return Buffer.concat([body, end, Buffer.from(seal(prefix, body), 'ascii')]);
}

/** Node returns this shape with `info: true`; it is missing from the typings. */
type InflateWithInfo = (
  data: Uint8Array,
  options: ZlibOptions & { info: true },
) => { buffer: Buffer; engine: { bytesWritten: number } };
const inflateWithInfo = inflateRawSync as unknown as InflateWithInfo;

function inflate(body: Buffer, size: number, name: string): Buffer {
  let result: ReturnType<InflateWithInfo>;
  try {
    result = inflateWithInfo(body, { maxOutputLength: Math.max(1, size), info: true });
  } catch {
    throw new ZipError(`unreadable data in ${name}`);
  }
  if (result.engine.bytesWritten !== body.length) throw new ZipError(`extra bytes after data in ${name}`);
  return result.buffer;
}

export function zipRead(zip: Buffer, prefix: Uint8Array, limits: ZipLimits): Map<string, Buffer> {
  const end = zip.length - 22 - SEAL_LENGTH;
  if (end < 0 || zip.readUInt32LE(end) !== END) throw new ZipError('truncated or not an archive');
  const count = zip.readUInt16LE(end + 10);
  const cdSize = zip.readUInt32LE(end + 12);
  const cdStart = zip.readUInt32LE(end + 16);
  if (
    zip.readUInt32LE(end + 4) !== 0 ||
    zip.readUInt16LE(end + 8) !== count ||
    zip.readUInt16LE(end + 20) !== SEAL_LENGTH ||
    cdStart + cdSize !== end
  ) {
    throw new ZipError('invalid end record');
  }
  if (zip.toString('latin1', end + 22) !== seal(prefix, zip.subarray(0, end))) {
    throw new ZipError('seal mismatch: the file was altered');
  }
  if (count > limits.maxEntries) throw new ZipError('too many entries');

  const entries = new Map<string, Buffer>();
  let pos = cdStart;
  let cursor = 0; // next expected local header: entries are contiguous
  let total = 0;
  let previous = '';
  for (let i = 0; i < count; i++) {
    if (pos + 46 > end || zip.readUInt32LE(pos) !== CENTRAL) throw new ZipError('invalid central directory');
    const method = zip.readUInt16LE(pos + 10);
    const crc = zip.readUInt32LE(pos + 16);
    const csize = zip.readUInt32LE(pos + 20);
    const size = zip.readUInt32LE(pos + 24);
    const nameLength = zip.readUInt16LE(pos + 28);
    if (
      zip.readUInt16LE(pos + 4) !== VERSION ||
      zip.readUInt16LE(pos + 6) !== VERSION ||
      zip.readUInt16LE(pos + 8) !== UTF8_NAMES ||
      (method !== STORED && method !== DEFLATED) ||
      zip.readUInt16LE(pos + 12) !== 0 ||
      zip.readUInt16LE(pos + 14) !== DOS_DATE ||
      zip.readUInt32LE(pos + 30) !== 0 || // extra and comment lengths
      zip.readUInt16LE(pos + 34) !== 0 || // disk number
      zip.readUInt16LE(pos + 36) !== 0 || // internal attributes
      zip.readUInt32LE(pos + 38) !== 0 || // external attributes
      zip.readUInt32LE(pos + 42) !== cursor ||
      pos + 46 + nameLength > end
    ) {
      throw new ZipError('unsupported central directory entry');
    }
    const name = zip.toString('utf8', pos + 46, pos + 46 + nameLength);
    pos += 46 + nameLength;
    if (!NAME.test(name)) throw new ZipError(`bad entry name: ${JSON.stringify(name)}`);
    if (name <= previous) throw new ZipError('entries are duplicated or unsorted');
    previous = name;

    total += size;
    if (size > limits.maxEntryBytes(name) || total > limits.maxTotalBytes) throw new ZipError(`too large: ${name}`);

    const start = cursor + 30 + nameLength;
    if (
      start + csize > cdStart ||
      zip.readUInt32LE(cursor) !== LOCAL ||
      zip.readUInt16LE(cursor + 4) !== VERSION ||
      zip.readUInt16LE(cursor + 6) !== UTF8_NAMES ||
      zip.readUInt16LE(cursor + 8) !== method ||
      zip.readUInt16LE(cursor + 10) !== 0 ||
      zip.readUInt16LE(cursor + 12) !== DOS_DATE ||
      zip.readUInt32LE(cursor + 14) !== crc ||
      zip.readUInt32LE(cursor + 18) !== csize ||
      zip.readUInt32LE(cursor + 22) !== size ||
      zip.readUInt16LE(cursor + 26) !== nameLength ||
      zip.readUInt16LE(cursor + 28) !== 0 ||
      zip.toString('utf8', cursor + 30, start) !== name ||
      (method === STORED && csize !== size)
    ) {
      throw new ZipError(`inconsistent local header: ${name}`);
    }
    const body = zip.subarray(start, start + csize);
    const data = method === STORED ? Buffer.from(body) : inflate(body, size, name);
    if (data.length !== size || crc32(data) >>> 0 !== crc) throw new ZipError(`corrupted data: ${name}`);
    entries.set(name, data);
    cursor = start + csize;
  }
  if (cursor !== cdStart || pos !== end) throw new ZipError('undeclared bytes in the archive');
  return entries;
}
