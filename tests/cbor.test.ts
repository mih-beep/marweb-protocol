import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CborError, decode, encode, type CborValue } from '../src/cbor.js';

/** Examples from RFC 8949, appendix A. */
const VECTORS: [CborValue, string][] = [
  [0, '00'], [1, '01'], [10, '0a'], [23, '17'], [24, '1818'], [25, '1819'], [100, '1864'], [1000, '1903e8'],
  [1000000, '1a000f4240'], [1000000000000, '1b000000e8d4a51000'],
  [-1, '20'], [-10, '29'], [-100, '3863'], [-1000, '3903e7'],
  [false, 'f4'], [true, 'f5'], [null, 'f6'],
  ['', '60'], ['a', '6161'], ['IETF', '6449455446'], ['\u00fc', '62c3bc'], ['\u6c34', '63e6b0b4'],
  [[], '80'], [[1, 2, 3], '83010203'], [[1, [2, 3], [4, 5]], '8301820203820405'],
  [{}, 'a0'], [{ a: 1, b: [2, 3] }, 'a26161016162820203'], [['a', { b: 'c' }], '826161a161626163'],
];

test('encodes and decodes the RFC 8949 examples', () => {
  for (const [value, hex] of VECTORS) {
    assert.equal(encode(value).toString('hex'), hex);
    assert.deepEqual(decode(Buffer.from(hex, 'hex')), value);
  }
});

test('map keys are sorted by their encoded bytes, whatever the insertion order', () => {
  const bytes = encode({ aa: 3, b: 2, a: 1 });
  assert.equal(bytes.toString('hex'), 'a3616101616202626161' + '03');
  assert.deepEqual(bytes, encode({ a: 1, b: 2, aa: 3 }));
});

test('the decoder rejects every non-canonical or unsupported form', () => {
  const bad: Record<string, string> = {
    'non-shortest 1 byte': '1817',
    'non-shortest 2 bytes': '190000',
    'non-shortest 4 bytes': '1a00000001',
    'non-shortest 8 bytes': '1b0000000000000001',
    'indefinite length': '9fff',
    float64: 'fb3ff0000000000000',
    float16: 'f97e00',
    tag: 'c000',
    'byte string': '4101',
    'unsorted keys': 'a2616201616101',
    'duplicate keys': 'a2616101616102',
    'non-text key': 'a10102',
    '__proto__ key': 'a1695f5f70726f746f5f5f01',
    'trailing bytes': '0000',
    truncated: '6201',
    'invalid UTF-8': '62c328',
    'encoded surrogate': '63eda080',
    'huge array': '9a00ffffff',
    'too deep': '81'.repeat(40) + '00',
    empty: '',
  };
  for (const [name, hex] of Object.entries(bad)) {
    assert.throws(() => decode(Buffer.from(hex, 'hex')), CborError, name);
  }
});

test('the encoder rejects values with no canonical form here', () => {
  const bad = [1.5, Number.NaN, 2 ** 60, '\ud800', undefined, new Date(), () => 1];
  for (const value of bad) assert.throws(() => encode(value as CborValue), CborError);
});
