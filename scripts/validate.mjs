#!/usr/bin/env node
/**
 * Zero-dependency reference validator for the EU E-Invoice Test Suite.
 * Verifies:
 *  - ASN.1 DER, indefinite-length BER, and Base64 .xml.p7m unwrapping
 *  - PDF/A-3 FlateDecode embedded XML extraction (ZUGFeRD / Factur-X)
 *  - Windows-1252 / ISO-8859-1 XML decoding without U+FFFD replacement corruption
 *  - Format identification (FatturaPA, XRechnung UBL, ZUGFeRD/Factur-X CII, Peppol UBL, SDI _MT_)
 *  - ISO 13616 IBAN Mod-97 checksum validation
 *  - Net + VAT = Gross arithmetic checks & format-specific compliance hints
 *  - Negative test fixtures trigger the exact expected error/warning codes
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.resolve(__dirname, '..', 'fixtures');

function isValidIban(raw) {
  const iban = String(raw || '').replace(/\s+/g, '').toUpperCase();
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let rem = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const c = rearranged.charCodeAt(i);
    if (c >= 48 && c <= 57) rem = (rem * 10 + (c - 48)) % 97;
    else if (c >= 65 && c <= 90) rem = (rem * 100 + (c - 55)) % 97;
    else return false;
  }
  return rem === 1;
}

const WIN1252_80_9F = [
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178,
];

function decodeWin1252(buf) {
  let out = '';
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    out += b >= 0x80 && b <= 0x9f ? String.fromCharCode(WIN1252_80_9F[b - 0x80]) : String.fromCharCode(b);
  }
  return out;
}

function decodeXmlBytes(buf) {
  const asciiHead = buf.subarray(0, 128).toString('latin1');
  const encMatch = asciiHead.match(/encoding=["']([^"']+)["']/i);
  const declared = encMatch ? encMatch[1].toLowerCase() : 'utf-8';
  if (declared === 'iso-8859-1' || declared === 'windows-1252' || declared === 'latin1') {
    return decodeWin1252(buf);
  }
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buf);
  if (utf8.includes('\uFFFD')) {
    return decodeWin1252(buf);
  }
  return utf8;
}

function unwrapSyntheticP7m(buf) {
  let raw = buf;
  const textHead = buf.subarray(0, 64).toString('ascii').trim();
  if (/^[A-Za-z0-9+/=\r\n]+$/.test(textHead) && textHead.startsWith('MI')) {
    raw = Buffer.from(buf.toString('ascii').replace(/\s+/g, ''), 'base64');
  }
  const oid = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01]);
  const oidPos = raw.indexOf(oid);
  assert.ok(oidPos >= 0, 'PKCS#7 data OID not found in .p7m');
  let pos = oidPos + oid.length;
  // Skip [0] EXPLICIT wrapper (0xA0)
  assert.equal(raw[pos], 0xa0, 'Expected [0] EXPLICIT tag after pkcs7-data OID');
  pos += 1;
  if (raw[pos] === 0x80) {
    pos += 1;
  } else if (raw[pos] & 0x80) {
    pos += 1 + (raw[pos] & 0x7f);
  } else {
    pos += 1;
  }

  const readLen = () => {
    const first = raw[pos++];
    if ((first & 0x80) === 0) return first;
    const n = first & 0x7f;
    let val = 0;
    for (let i = 0; i < n; i++) val = (val << 8) | raw[pos++];
    return val;
  };

  if (raw[pos] === 0x04) {
    pos += 1;
    const len = readLen();
    return decodeXmlBytes(raw.subarray(pos, pos + len));
  }
  if (raw[pos] === 0x24 && raw[pos + 1] === 0x80) {
    pos += 2;
    const chunks = [];
    while (pos < raw.length - 1 && !(raw[pos] === 0x00 && raw[pos + 1] === 0x00)) {
      assert.equal(raw[pos], 0x04, 'Expected primitive OCTET STRING chunk inside constructed BER');
      pos += 1;
      const len = readLen();
      chunks.push(raw.subarray(pos, pos + len));
      pos += len;
    }
    return decodeXmlBytes(Buffer.concat(chunks));
  }
  throw new Error(`Unsupported ASN.1 tag 0x${raw[pos]?.toString(16)} inside .p7m`);
}

function extractXmlFromHybridPdf(buf) {
  const markerStream = Buffer.from('stream\n', 'ascii');
  const markerEnd = Buffer.from('\nendstream', 'ascii');
  let searchFrom = 0;
  while (searchFrom < buf.length) {
    const start = buf.indexOf(markerStream, searchFrom);
    if (start < 0) break;
    const dataStart = start + markerStream.length;
    const end = buf.indexOf(markerEnd, dataStart);
    if (end < 0) break;
    try {
      const inflated = zlib.inflateSync(buf.subarray(dataStart, end));
      const text = decodeXmlBytes(inflated);
      if (text.includes('CrossIndustryInvoice') || text.includes('<ubl:Invoice')) {
        return text;
      }
    } catch {
      // ignore non-Flate streams
    }
    searchFrom = end + markerEnd.length;
  }
  throw new Error('No embedded e-invoice XML stream found in PDF');
}

function tagText(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`));
  return m ? m[1].trim() : '';
}

function allTagNumbers(xml, tag) {
  return [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'))]
    .map((m) => Number(m[1].trim()))
    .filter((n) => Number.isFinite(n));
}

function validateXmlInvoice(xml, relPath) {
  const issues = [];
  if (xml.includes('FileMetadati')) {
    return { format: 'SDI_METADATA', issues };
  }

  let format = 'UNKNOWN';
  let net = 0;
  let tax = 0;
  let gross = 0;
  let iban = '';

  if (xml.includes('FatturaElettronica')) {
    format = 'FATTURAPA';
    net = allTagNumbers(xml, 'ImponibileImporto').reduce((a, b) => a + b, 0);
    tax = allTagNumbers(xml, 'Imposta').reduce((a, b) => a + b, 0);
    gross = Number(tagText(xml, 'ImportoTotaleDocumento'));
    iban = tagText(xml, 'IBAN');
    // Exempt > 77.47 without DatiBollo hint
    const hasExemptNature = /<Natura>N[234]/.test(xml);
    const hasBollo = /<DatiBollo>/.test(xml);
    if (hasExemptNature && net > 77.47 && !hasBollo) {
      issues.push({ severity: 'warning', code: 'FATTURAPA_BOLLO_HINT' });
    }
  } else if (xml.includes('CrossIndustryInvoice')) {
    format = xml.includes('factur-x') ? 'FACTUR_X' : 'ZUGFERD_CII';
    net = Number(tagText(xml, 'ram:TaxBasisTotalAmount'));
    tax = Number(tagText(xml, 'ram:TaxTotalAmount'));
    gross = Number(tagText(xml, 'ram:GrandTotalAmount'));
    iban = tagText(xml, 'ram:IBANID');
  } else if (xml.includes('ubl:Invoice') || xml.includes('ubl:CreditNote')) {
    format = xml.includes('xrechnung') ? 'XRECHNUNG_UBL' : 'PEPPOL_UBL';
    net = Number(tagText(xml, 'cbc:TaxExclusiveAmount'));
    tax = Number(tagText(xml, 'cbc:TaxAmount'));
    gross = Number(tagText(xml, 'cbc:TaxInclusiveAmount'));
    const acctBlock = xml.match(/<cac:PayeeFinancialAccount>[\s\S]*?<\/cac:PayeeFinancialAccount>/);
    iban = acctBlock ? tagText(acctBlock[0], 'cbc:ID') : '';
    if (format === 'XRECHNUNG_UBL' && !tagText(xml, 'cbc:BuyerReference')) {
      issues.push({ severity: 'warning', code: 'XRECHNUNG_NO_BUYER_REF' });
    }
  } else {
    throw new Error(`Unrecognized e-invoice XML format in ${relPath}`);
  }

  if (Math.abs(net + tax - gross) > 0.05) {
    issues.push({ severity: 'error', code: 'TOTAL_MISMATCH' });
  }
  if (iban && !isValidIban(iban)) {
    issues.push({ severity: 'error', code: 'INVALID_IBAN' });
  }

  return { format, net, tax, gross, iban, issues };
}

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files.sort();
}

const files = walk(FIXTURES_DIR);
assert.ok(files.length >= 23, `Expected at least 23 fixtures, found ${files.length}`);

let validCount = 0;
let negativeCount = 0;

for (const file of files) {
  const rel = path.relative(FIXTURES_DIR, file);
  const buf = fs.readFileSync(file);
  let xml;
  if (rel.endsWith('.p7m')) {
    xml = unwrapSyntheticP7m(buf);
  } else if (rel.endsWith('.pdf')) {
    xml = extractXmlFromHybridPdf(buf);
  } else {
    xml = decodeXmlBytes(buf);
  }

  assert.ok(!xml.includes('\uFFFD'), `Mojibake / U+FFFD found in ${rel}`);
  const result = validateXmlInvoice(xml, rel);

  if (rel.startsWith('invalid/')) {
    negativeCount += 1;
    const codes = result.issues.map((i) => i.code);
    if (rel.includes('iban')) assert.ok(codes.includes('INVALID_IBAN'), `${rel} must fail INVALID_IBAN`);
    if (rel.includes('total_mismatch')) assert.ok(codes.includes('TOTAL_MISMATCH'), `${rel} must fail TOTAL_MISMATCH`);
    if (rel.includes('leitweg')) assert.ok(codes.includes('XRECHNUNG_NO_BUYER_REF'), `${rel} must warn XRECHNUNG_NO_BUYER_REF`);
    if (rel.includes('bollo')) assert.ok(codes.includes('FATTURAPA_BOLLO_HINT'), `${rel} must warn FATTURAPA_BOLLO_HINT`);
    console.log(`PASS [negative] ${rel} -> ${codes.join(', ')}`);
  } else {
    validCount += 1;
    assert.equal(
      result.issues.length,
      0,
      `Expected zero issues for valid fixture ${rel}, got: ${JSON.stringify(result.issues)}`,
    );
    if (rel.includes('windows1252')) {
      assert.ok(xml.includes('Attività caffè € München'), 'Windows-1252 euro & umlaut decode failed');
    }
    console.log(`PASS [${result.format}] ${rel}`);
  }
}

console.log(`\nAll ${validCount} valid fixtures and ${negativeCount} negative QA fixtures passed.`);
