#!/usr/bin/env node
/**
 * Generates deterministic, 100% synthetic European e-invoice test fixtures
 * across FatturaPA (.xml & .xml.p7m DER/BER/Base64 + Windows-1252 + Cassa + SDI _MT_),
 * XRechnung 3.0 UBL (standard, multi-VAT, reverse charge BR-E-10, CreditNote 381),
 * ZUGFeRD 2.x (CII XML + hybrid PDF/A-3), Factur-X (CII XML + hybrid PDF/A-3),
 * Peppol BIS Billing 3.0 (UBL Invoice + CreditNote), and negative QA cases.
 *
 * Zero external dependencies — Node.js built-ins only.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FIXTURES_DIR = path.join(ROOT, 'fixtures');

function writeFixture(relPath, content) {
  const full = path.join(FIXTURES_DIR, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
}

function encodeDerLength(len) {
  if (len < 0x80) return [len];
  if (len <= 0xff) return [0x81, len];
  return [0x82, (len >> 8) & 0xff, len & 0xff];
}

/**
 * Wraps an XML payload in a synthetic PKCS#7 / CAdES SignedData-style ASN.1 envelope.
 * Supports definite-length DER and indefinite-length BER (0x24 0x80 constructed OCTET STRING),
 * matching the two container encodings most commonly produced by Italian QTSP signers.
 */
function buildSyntheticP7m(xml, indefiniteBer = false) {
  const payload = Buffer.from(xml, 'utf8');
  // OID 1.2.840.113549.1.7.1 (pkcs7-data)
  const oid = [0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x01];

  let octetPart;
  if (!indefiniteBer) {
    const hdr = Buffer.from([0x04, ...encodeDerLength(payload.length)]);
    octetPart = Buffer.concat([hdr, payload]);
  } else {
    const mid = Math.floor(payload.length / 2);
    const c1 = payload.subarray(0, mid);
    const c2 = payload.subarray(mid);
    const h1 = Buffer.from([0x04, ...encodeDerLength(c1.length)]);
    const h2 = Buffer.from([0x04, ...encodeDerLength(c2.length)]);
    octetPart = Buffer.concat([
      Buffer.from([0x24, 0x80]),
      h1,
      c1,
      h2,
      c2,
      Buffer.from([0x00, 0x00]),
    ]);
  }

  const ctx = indefiniteBer ? [0xa0, 0x80] : [0xa0, ...encodeDerLength(octetPart.length)];
  const prefix = Buffer.from([0x30, 0x80, ...oid, ...ctx]);
  const suffix = Buffer.from([0x00, 0x00, 0xde, 0xad, 0xbe, 0xef]);
  return Buffer.concat([prefix, octetPart, suffix]);
}

/**
 * Builds a minimal, deterministic PDF/A-3-like container with a FlateDecode-compressed
 * embedded XML stream for testing ZUGFeRD / Factur-X XML extraction.
 */
function buildSyntheticHybridPdf(xml, embeddedFileName) {
  const compressed = zlib.deflateSync(Buffer.from(xml, 'utf8'));
  const head = Buffer.from(
    `%PDF-1.7\n%\xe2\xe3\xcf\xd3\n` +
      `1 0 obj\n<< /Type /Filespec /F (${embeddedFileName}) /UF (${embeddedFileName}) /AFRelationship /Alternative /EF << /F 2 0 R >> >>\nendobj\n` +
      `2 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length ${compressed.length} >>\nstream\n`,
    'binary',
  );
  const tail = Buffer.from('\nendstream\nendobj\n%%EOF\n', 'ascii');
  return Buffer.concat([head, compressed, tail]);
}

/**
 * Encodes an ASCII string with custom placeholder tokens into Windows-1252 bytes.
 */
function encodeWin1252(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    if (str.startsWith('__a_grave__', i)) {
      bytes.push(0xe0); // à
      i += '__a_grave__'.length - 1;
    } else if (str.startsWith('__e_grave__', i)) {
      bytes.push(0xe8); // è
      i += '__e_grave__'.length - 1;
    } else if (str.startsWith('__euro__', i)) {
      bytes.push(0x80); // € in Windows-1252 (not ISO-8859-1!)
      i += '__euro__'.length - 1;
    } else if (str.startsWith('__u_uml__', i)) {
      bytes.push(0xfc); // ü
      i += '__u_uml__'.length - 1;
    } else {
      bytes.push(str.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

// ---------------------------------------------------------------------------
// 1. Italian FatturaPA 1.2 (FPR12)
// ---------------------------------------------------------------------------
const FATTURAPA_STANDARD = `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">
  <FatturaElettronicaHeader>
    <DatiTrasmissione>
      <IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdTrasmittente>
      <ProgressivoInvio>00042</ProgressivoInvio>
      <FormatoTrasmissione>FPR12</FormatoTrasmissione>
      <CodiceDestinatario>M5UXCR1</CodiceDestinatario>
    </DatiTrasmissione>
    <CedentePrestatore>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>08451290963</IdCodice></IdFiscaleIVA>
        <CodiceFiscale>08451290963</CodiceFiscale>
        <Anagrafica><Denominazione>Studio Tecnico Rossi S.r.l.</Denominazione></Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>Via Tortona 31</Indirizzo>
        <CAP>20144</CAP>
        <Comune>Milano</Comune>
        <Provincia>MI</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CedentePrestatore>
    <CessionarioCommittente>
      <DatiAnagrafici>
        <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>10928374651</IdCodice></IdFiscaleIVA>
        <Anagrafica><Denominazione>Officina Digitale Bianchi S.p.A.</Denominazione></Anagrafica>
      </DatiAnagrafici>
      <Sede>
        <Indirizzo>Corso Vittorio Emanuele 18</Indirizzo>
        <CAP>10123</CAP>
        <Comune>Torino</Comune>
        <Provincia>TO</Provincia>
        <Nazione>IT</Nazione>
      </Sede>
    </CessionarioCommittente>
  </FatturaElettronicaHeader>
  <FatturaElettronicaBody>
    <DatiGenerali>
      <DatiGeneraliDocumento>
        <TipoDocumento>TD01</TipoDocumento>
        <Divisa>EUR</Divisa>
        <Data>2026-12-15</Data>
        <Numero>FT-2026/084</Numero>
        <ImportoTotaleDocumento>2928.00</ImportoTotaleDocumento>
        <Causale>Consulenza architettura cloud e audit sicurezza Q4 2026</Causale>
      </DatiGeneraliDocumento>
    </DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>Audit infrastruttura cloud &amp; compliance NIS2</Descrizione>
        <Quantita>20.00</Quantita>
        <UnitaMisura>ORE</UnitaMisura>
        <PrezzoUnitario>95.00</PrezzoUnitario>
        <PrezzoTotale>1900.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DettaglioLinee>
        <NumeroLinea>2</NumeroLinea>
        <Descrizione>Report tecnico di remediation e formazione team</Descrizione>
        <Quantita>1.00</Quantita>
        <UnitaMisura>NR</UnitaMisura>
        <PrezzoUnitario>500.00</PrezzoUnitario>
        <PrezzoTotale>500.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DatiRiepilogo>
        <AliquotaIVA>22.00</AliquotaIVA>
        <ImponibileImporto>2400.00</ImponibileImporto>
        <Imposta>528.00</Imposta>
      </DatiRiepilogo>
    </DatiBeniServizi>
    <DatiPagamento>
      <CondizioniPagamento>TP02</CondizioniPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <DataScadenzaPagamento>2027-01-15</DataScadenzaPagamento>
        <ImportoPagamento>2928.00</ImportoPagamento>
        <IstitutoFinanziario>Intesa Sanpaolo</IstitutoFinanziario>
        <IBAN>IT60X0542811101000000123456</IBAN>
      </DettaglioPagamento>
    </DatiPagamento>
  </FatturaElettronicaBody>
</p:FatturaElettronica>
`;

const FATTURAPA_CREDIT_NOTE_TD04 = FATTURAPA_STANDARD
  .replace('<TipoDocumento>TD01</TipoDocumento>', '<TipoDocumento>TD04</TipoDocumento>')
  .replace('<Numero>FT-2026/084</Numero>', '<Numero>NC-2026/012</Numero>')
  .replace('<ImportoTotaleDocumento>2928.00</ImportoTotaleDocumento>', '<ImportoTotaleDocumento>610.00</ImportoTotaleDocumento>')
  .replace('<Causale>Consulenza architettura cloud e audit sicurezza Q4 2026</Causale>', '<Causale>Storno parziale fattura FT-2026/084</Causale>')
  .replace(
    `      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>Audit infrastruttura cloud &amp; compliance NIS2</Descrizione>
        <Quantita>20.00</Quantita>
        <UnitaMisura>ORE</UnitaMisura>
        <PrezzoUnitario>95.00</PrezzoUnitario>
        <PrezzoTotale>1900.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>
      <DettaglioLinee>
        <NumeroLinea>2</NumeroLinea>
        <Descrizione>Report tecnico di remediation e formazione team</Descrizione>
        <Quantita>1.00</Quantita>
        <UnitaMisura>NR</UnitaMisura>
        <PrezzoUnitario>500.00</PrezzoUnitario>
        <PrezzoTotale>500.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>`,
    `      <DettaglioLinee>
        <NumeroLinea>1</NumeroLinea>
        <Descrizione>Storno voce formazione team (rif. FT-2026/084)</Descrizione>
        <Quantita>1.00</Quantita>
        <UnitaMisura>NR</UnitaMisura>
        <PrezzoUnitario>500.00</PrezzoUnitario>
        <PrezzoTotale>500.00</PrezzoTotale>
        <AliquotaIVA>22.00</AliquotaIVA>
      </DettaglioLinee>`,
  )
  .replace('<ImponibileImporto>2400.00</ImponibileImporto>', '<ImponibileImporto>500.00</ImponibileImporto>')
  .replace('<Imposta>528.00</Imposta>', '<Imposta>110.00</Imposta>')
  .replace('<ImportoPagamento>2928.00</ImportoPagamento>', '<ImportoPagamento>610.00</ImportoPagamento>');

const FATTURAPA_CASSA_TC01 = FATTURAPA_STANDARD
  .replace('<Numero>FT-2026/084</Numero>', '<Numero>FT-2026/085</Numero>')
  .replace(
    '<ImportoTotaleDocumento>2928.00</ImportoTotaleDocumento>',
    `<ImportoTotaleDocumento>3045.12</ImportoTotaleDocumento>
        <DatiCassaPrevidenziale>
          <TipoCassa>TC01</TipoCassa>
          <AlCassa>4.00</AlCassa>
          <ImportoContributoCassa>96.00</ImportoContributoCassa>
          <ImponibileCassa>2400.00</ImponibileCassa>
          <AliquotaIVA>22.00</AliquotaIVA>
        </DatiCassaPrevidenziale>`,
  )
  .replace('<ImponibileImporto>2400.00</ImponibileImporto>', '<ImponibileImporto>2496.00</ImponibileImporto>')
  .replace('<Imposta>528.00</Imposta>', '<Imposta>549.12</Imposta>')
  .replace('<ImportoPagamento>2928.00</ImportoPagamento>', '<ImportoPagamento>3045.12</ImportoPagamento>');

const FATTURAPA_MULTI_INSTALLMENT = FATTURAPA_STANDARD
  .replace('<Numero>FT-2026/084</Numero>', '<Numero>FT-2026/086</Numero>')
  .replace('<CondizioniPagamento>TP02</CondizioniPagamento>', '<CondizioniPagamento>TP01</CondizioniPagamento>')
  .replace(
    `      <DettaglioPagamento>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <DataScadenzaPagamento>2027-01-15</DataScadenzaPagamento>
        <ImportoPagamento>2928.00</ImportoPagamento>
        <IstitutoFinanziario>Intesa Sanpaolo</IstitutoFinanziario>
        <IBAN>IT60X0542811101000000123456</IBAN>
      </DettaglioPagamento>`,
    `      <DettaglioPagamento>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <DataScadenzaPagamento>2027-01-15</DataScadenzaPagamento>
        <ImportoPagamento>1000.00</ImportoPagamento>
        <IstitutoFinanziario>Intesa Sanpaolo</IstitutoFinanziario>
        <IBAN>IT60X0542811101000000123456</IBAN>
      </DettaglioPagamento>
      <DettaglioPagamento>
        <ModalitaPagamento>MP05</ModalitaPagamento>
        <DataScadenzaPagamento>2027-02-15</DataScadenzaPagamento>
        <ImportoPagamento>1928.00</ImportoPagamento>
        <IstitutoFinanziario>Intesa Sanpaolo</IstitutoFinanziario>
        <IBAN>IT60X0542811101000000123456</IBAN>
      </DettaglioPagamento>`,
  );

const FATTURAPA_WIN1252_TEMPLATE = FATTURAPA_STANDARD
  .replace('encoding="UTF-8"', 'encoding="ISO-8859-1"')
  .replace('<Numero>FT-2026/084</Numero>', '<Numero>FT-2026/087</Numero>')
  .replace(
    'Audit infrastruttura cloud &amp; compliance NIS2',
    'Attivit__a_grave__ caff__e_grave__ __euro__ M__u_uml__nchen',
  );

const FATTURAPA_SDI_METADATA = `<?xml version="1.0" encoding="UTF-8"?>
<ns3:FileMetadati versione="1.0" xmlns:ns3="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fattura/messaggi/v1.0">
  <IdentificativoSdI>12345678901</IdentificativoSdI>
  <NomeFile>IT08451290963_FT084.xml.p7m</NomeFile>
  <CodiceDestinatario>M5UXCR1</CodiceDestinatario>
  <Formato>FPR12</Formato>
  <TentativiInvio>1</TentativiInvio>
  <MessageId>987654321</MessageId>
</ns3:FileMetadati>
`;

// ---------------------------------------------------------------------------
// 2. German XRechnung 3.0 UBL (KoSIT EN 16931)
// ---------------------------------------------------------------------------
const XRECHNUNG_STANDARD = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>RE-2027-1042</cbc:ID>
  <cbc:IssueDate>2027-01-05</cbc:IssueDate>
  <cbc:DueDate>2027-02-04</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>991-12345-67</cbc:BuyerReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cbc:EndpointID schemeID="EM">billing@nordwerk-demo.example</cbc:EndpointID>
      <cac:PartyName><cbc:Name>Nordwerk Software GmbH</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>Friedrichstraße 114</cbc:StreetName>
        <cbc:CityName>Berlin</cbc:CityName>
        <cbc:PostalZone>10117</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE298341205</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>Nordwerk Software GmbH</cbc:RegistrationName></cac:PartyLegalEntity>
      <cac:Contact>
        <cbc:Name>Buchhaltung Nordwerk</cbc:Name>
        <cbc:Telephone>+49 30 5550199</cbc:Telephone>
        <cbc:ElectronicMail>billing@nordwerk-demo.example</cbc:ElectronicMail>
      </cac:Contact>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cbc:EndpointID schemeID="EM">rechnung@mittelstand-demo.example</cbc:EndpointID>
      <cac:PartyName><cbc:Name>Mittelstand Logistik AG</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>Hafenstraße 22</cbc:StreetName>
        <cbc:CityName>Hamburg</cbc:CityName>
        <cbc:PostalZone>20359</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>DE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>DE118293847</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>Mittelstand Logistik AG</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cbc:PaymentID>RE-2027-1042</cbc:PaymentID>
    <cac:PayeeFinancialAccount>
      <cbc:ID>DE89370400440532013000</cbc:ID>
      <cac:FinancialInstitutionBranch><cbc:ID>COBADEFFXXX</cbc:ID></cac:FinancialInstitutionBranch>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">285.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1500.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">285.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">1500.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">1500.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1785.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1785.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="MON">3</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">1500.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>ERP Schnittstelle Wartung &amp; Support (Q1 2027)</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">500.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</ubl:Invoice>
`;

const XRECHNUNG_MULTI_VAT = XRECHNUNG_STANDARD
  .replace('<cbc:ID>RE-2027-1042</cbc:ID>', '<cbc:ID>RE-2027-1043</cbc:ID>')
  .replace('<cbc:PaymentID>RE-2027-1042</cbc:PaymentID>', '<cbc:PaymentID>RE-2027-1043</cbc:PaymentID>')
  .replace(
    `  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">285.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1500.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">285.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">1500.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">1500.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1785.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1785.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="MON">3</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">1500.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>ERP Schnittstelle Wartung &amp; Support (Q1 2027)</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">500.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`,
    `  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">197.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1000.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">190.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">100.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">7.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>7.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">1100.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">1100.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1297.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1297.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="EA">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>IT-Beratung E-Rechnung Migration (19% USt)</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">1000.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
  <cac:InvoiceLine>
    <cbc:ID>2</cbc:ID>
    <cbc:InvoicedQuantity unitCode="EA">1</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>Fachhandbuch EN 16931 Druckausgabe (7% USt)</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>7.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>`,
  );

const XRECHNUNG_REVERSE_CHARGE = XRECHNUNG_STANDARD
  .replace('<cbc:ID>RE-2027-1042</cbc:ID>', '<cbc:ID>RE-2027-1044</cbc:ID>')
  .replace('<cbc:PaymentID>RE-2027-1042</cbc:PaymentID>', '<cbc:PaymentID>RE-2027-1044</cbc:PaymentID>')
  .replace(
    `  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">285.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1500.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">285.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">1500.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">1500.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1785.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1785.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>`,
    `  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1500.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">0.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>E</cbc:ID>
        <cbc:Percent>0.00</cbc:Percent>
        <cbc:TaxExemptionReason>Tax exempt / Reverse charge</cbc:TaxExemptionReason>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">1500.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">1500.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1500.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1500.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>`,
  )
  .replace(
    `      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>19.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>`,
    `      <cac:ClassifiedTaxCategory>
        <cbc:ID>E</cbc:ID>
        <cbc:Percent>0.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>`,
  );

const XRECHNUNG_CREDIT_NOTE_381 = XRECHNUNG_STANDARD
  .replace(/ubl:Invoice/g, 'ubl:CreditNote')
  .replace('Invoice-2', 'CreditNote-2')
  .replace('<cbc:ID>RE-2027-1042</cbc:ID>', '<cbc:ID>GS-2027-0019</cbc:ID>')
  .replace('<cbc:PaymentID>RE-2027-1042</cbc:PaymentID>', '<cbc:PaymentID>GS-2027-0019</cbc:PaymentID>')
  .replace('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>', '<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>')
  .replace(/cac:InvoiceLine/g, 'cac:CreditNoteLine')
  .replace(/cbc:InvoicedQuantity/g, 'cbc:CreditedQuantity');

// ---------------------------------------------------------------------------
// 3. German ZUGFeRD 2.x (UN/CEFACT CII + Hybrid PDF/A-3)
// ---------------------------------------------------------------------------
const ZUGFERD_CII = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:cen.eu:en16931:2017#conformant#urn:zugferd.de:2p1:extended</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>ZF-2027-0412</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20270108</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>DATEV Buchhaltungs-Export Modul (Jahreslizenz)</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>600.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">2</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>1200.00</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>BEST-2027-881</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>Alpenblick Systeme GmbH</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>80331</ram:PostcodeCode>
          <ram:LineOne>Marienplatz 10</ram:LineOne>
          <ram:CityName>München</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE314159265</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Rheinwerk Handel KG</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>50667</ram:PostcodeCode>
          <ram:LineOne>Hohe Straße 44</ram:LineOne>
          <ram:CityName>Köln</ram:CityName>
          <ram:CountryID>DE</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE271828182</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>ZF-2027-0412</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>DE89370400440532013000</ram:IBANID>
        </ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>228.00</ram:CalculatedAmount>
        <ram:BasisAmount>1200.00</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>19.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradePaymentTerms>
        <ram:DueDateDateTime><udt:DateTimeString format="102">20270207</udt:DateTimeString></ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>1200.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>1200.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount>228.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>1428.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>1428.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;

// ---------------------------------------------------------------------------
// 4. French Factur-X 1.0 EN 16931 (UN/CEFACT CII + Hybrid PDF/A-3)
// ---------------------------------------------------------------------------
const FACTURX_CII = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100"
  xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100"
  xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">
  <rsm:ExchangedDocumentContext>
    <ram:GuidelineSpecifiedDocumentContextParameter>
      <ram:ID>urn:factur-x.eu:1p0:en16931</ram:ID>
    </ram:GuidelineSpecifiedDocumentContextParameter>
  </rsm:ExchangedDocumentContext>
  <rsm:ExchangedDocument>
    <ram:ID>FA-2026-0319</ram:ID>
    <ram:TypeCode>380</ram:TypeCode>
    <ram:IssueDateTime><udt:DateTimeString format="102">20261220</udt:DateTimeString></ram:IssueDateTime>
  </rsm:ExchangedDocument>
  <rsm:SupplyChainTradeTransaction>
    <ram:IncludedSupplyChainTradeLineItem>
      <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
      <ram:SpecifiedTradeProduct><ram:Name>Atelier Design Produit &amp; UX (Décembre)</ram:Name></ram:SpecifiedTradeProduct>
      <ram:SpecifiedLineTradeAgreement>
        <ram:NetPriceProductTradePrice><ram:ChargeAmount>850.00</ram:ChargeAmount></ram:NetPriceProductTradePrice>
      </ram:SpecifiedLineTradeAgreement>
      <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="DAY">2</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
      <ram:SpecifiedLineTradeSettlement>
        <ram:ApplicableTradeTax>
          <ram:CategoryCode>S</ram:CategoryCode>
          <ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>
        </ram:ApplicableTradeTax>
        <ram:SpecifiedTradeSettlementLineMonetarySummation>
          <ram:LineTotalAmount>1700.00</ram:LineTotalAmount>
        </ram:SpecifiedTradeSettlementLineMonetarySummation>
      </ram:SpecifiedLineTradeSettlement>
    </ram:IncludedSupplyChainTradeLineItem>
    <ram:ApplicableHeaderTradeAgreement>
      <ram:BuyerReference>PO-FR-9921</ram:BuyerReference>
      <ram:SellerTradeParty>
        <ram:Name>Atelier Lumière SAS</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>75011</ram:PostcodeCode>
          <ram:LineOne>14 Rue Oberkampf</ram:LineOne>
          <ram:CityName>Paris</ram:CityName>
          <ram:CountryID>FR</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">FR40303265045</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:SellerTradeParty>
      <ram:BuyerTradeParty>
        <ram:Name>Hexagone Retail SARL</ram:Name>
        <ram:PostalTradeAddress>
          <ram:PostcodeCode>69002</ram:PostcodeCode>
          <ram:LineOne>8 Place Bellecour</ram:LineOne>
          <ram:CityName>Lyon</ram:CityName>
          <ram:CountryID>FR</ram:CountryID>
        </ram:PostalTradeAddress>
        <ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">FR82512345678</ram:ID></ram:SpecifiedTaxRegistration>
      </ram:BuyerTradeParty>
    </ram:ApplicableHeaderTradeAgreement>
    <ram:ApplicableHeaderTradeSettlement>
      <ram:PaymentReference>FA-2026-0319</ram:PaymentReference>
      <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>
      <ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:TypeCode>58</ram:TypeCode>
        <ram:PayeePartyCreditorFinancialAccount>
          <ram:IBANID>FR7630006000011234567890189</ram:IBANID>
        </ram:PayeePartyCreditorFinancialAccount>
      </ram:SpecifiedTradeSettlementPaymentMeans>
      <ram:ApplicableTradeTax>
        <ram:CalculatedAmount>340.00</ram:CalculatedAmount>
        <ram:BasisAmount>1700.00</ram:BasisAmount>
        <ram:CategoryCode>S</ram:CategoryCode>
        <ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>
      </ram:ApplicableTradeTax>
      <ram:SpecifiedTradePaymentTerms>
        <ram:DueDateDateTime><udt:DateTimeString format="102">20270119</udt:DateTimeString></ram:DueDateDateTime>
      </ram:SpecifiedTradePaymentTerms>
      <ram:SpecifiedTradeSettlementHeaderMonetarySummation>
        <ram:LineTotalAmount>1700.00</ram:LineTotalAmount>
        <ram:TaxBasisTotalAmount>1700.00</ram:TaxBasisTotalAmount>
        <ram:TaxTotalAmount>340.00</ram:TaxTotalAmount>
        <ram:GrandTotalAmount>2040.00</ram:GrandTotalAmount>
        <ram:DuePayableAmount>2040.00</ram:DuePayableAmount>
      </ram:SpecifiedTradeSettlementHeaderMonetarySummation>
    </ram:ApplicableHeaderTradeSettlement>
  </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>
`;

// ---------------------------------------------------------------------------
// 5. Peppol BIS Billing 3.0 (EU / Benelux UBL Invoice & CreditNote)
// ---------------------------------------------------------------------------
const PEPPOL_INVOICE = `<?xml version="1.0" encoding="UTF-8"?>
<ubl:Invoice xmlns:ubl="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
  xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
  xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0</cbc:CustomizationID>
  <cbc:ProfileID>urn:fdc:peppol.eu:2017:poacc:billing:01:1.0</cbc:ProfileID>
  <cbc:ID>PEP-2027-0088</cbc:ID>
  <cbc:IssueDate>2027-01-10</cbc:IssueDate>
  <cbc:DueDate>2027-02-09</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>PO-BE-4410</cbc:BuyerReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cbc:EndpointID schemeID="0208">0403123456</cbc:EndpointID>
      <cac:PartyName><cbc:Name>Brussel Cloud BV</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>Louizalaan 65</cbc:StreetName>
        <cbc:CityName>Bruxelles</cbc:CityName>
        <cbc:PostalZone>1050</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>BE</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>BE0403123456</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>Brussel Cloud BV</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cbc:EndpointID schemeID="0106">12345678</cbc:EndpointID>
      <cac:PartyName><cbc:Name>Delta Logistics B.V.</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>Coolsingel 104</cbc:StreetName>
        <cbc:CityName>Rotterdam</cbc:CityName>
        <cbc:PostalZone>3011 AG</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>NL</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>NL123456789B01</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>Delta Logistics B.V.</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cbc:PaymentID>PEP-2027-0088</cbc:PaymentID>
    <cac:PayeeFinancialAccount>
      <cbc:ID>BE68539007547034</cbc:ID>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="EUR">210.00</cbc:TaxAmount>
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="EUR">1000.00</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="EUR">210.00</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>21.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="EUR">1000.00</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="EUR">1210.00</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="EUR">1210.00</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID>
    <cbc:InvoicedQuantity unitCode="HUR">10</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="EUR">1000.00</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>Peppol Access Point Integration Support</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>S</cbc:ID>
        <cbc:Percent>21.00</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
</ubl:Invoice>
`;

const PEPPOL_CREDIT_NOTE = PEPPOL_INVOICE
  .replace(/ubl:Invoice/g, 'ubl:CreditNote')
  .replace('Invoice-2', 'CreditNote-2')
  .replace('<cbc:ID>PEP-2027-0088</cbc:ID>', '<cbc:ID>PEP-CN-2027-0004</cbc:ID>')
  .replace('<cbc:PaymentID>PEP-2027-0088</cbc:PaymentID>', '<cbc:PaymentID>PEP-CN-2027-0004</cbc:PaymentID>')
  .replace('<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>', '<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>')
  .replace(/cac:InvoiceLine/g, 'cac:CreditNoteLine')
  .replace(/cbc:InvoicedQuantity/g, 'cbc:CreditedQuantity');

// ---------------------------------------------------------------------------
// 6. Negative / Edge-Case Validation Fixtures
// ---------------------------------------------------------------------------
const INVALID_IBAN = XRECHNUNG_STANDARD
  .replace('<cbc:ID>RE-2027-1042</cbc:ID>', '<cbc:ID>ERR-IBAN-01</cbc:ID>')
  .replace('DE89370400440532013000', 'DE00370400440532013000');

const INVALID_TOTAL_MISMATCH = XRECHNUNG_STANDARD
  .replace('<cbc:ID>RE-2027-1042</cbc:ID>', '<cbc:ID>ERR-TOTAL-02</cbc:ID>')
  .replace('<cbc:TaxInclusiveAmount currencyID="EUR">1785.00</cbc:TaxInclusiveAmount>', '<cbc:TaxInclusiveAmount currencyID="EUR">1999.00</cbc:TaxInclusiveAmount>')
  .replace('<cbc:PayableAmount currencyID="EUR">1785.00</cbc:PayableAmount>', '<cbc:PayableAmount currencyID="EUR">1999.00</cbc:PayableAmount>');

const WARNING_XRECHNUNG_NO_BUYER_REF = XRECHNUNG_STANDARD
  .replace('<cbc:ID>RE-2027-1042</cbc:ID>', '<cbc:ID>WARN-LEITWEG-03</cbc:ID>')
  .replace('  <cbc:BuyerReference>991-12345-67</cbc:BuyerReference>\n', '');

const WARNING_FATTURAPA_MISSING_BOLLO = FATTURAPA_STANDARD
  .replace('<Numero>FT-2026/084</Numero>', '<Numero>WARN-BOLLO-04</Numero>')
  .replace('<ImportoTotaleDocumento>2928.00</ImportoTotaleDocumento>', '<ImportoTotaleDocumento>2400.00</ImportoTotaleDocumento>')
  .replace(/<AliquotaIVA>22\.00<\/AliquotaIVA>/g, '<AliquotaIVA>0.00</AliquotaIVA>\n        <Natura>N2.2</Natura>')
  .replace('<Imposta>528.00</Imposta>', '<Imposta>0.00</Imposta>')
  .replace('<ImportoPagamento>2928.00</ImportoPagamento>', '<ImportoPagamento>2400.00</ImportoPagamento>');

// ---------------------------------------------------------------------------
// Write all 22 fixtures
// ---------------------------------------------------------------------------
const derP7m = buildSyntheticP7m(FATTURAPA_STANDARD, false);
const berP7m = buildSyntheticP7m(FATTURAPA_STANDARD, true);
const b64P7m = Buffer.from(derP7m.toString('base64'), 'ascii');

writeFixture('fatturapa/01_fatturapa_td01_standard.xml', FATTURAPA_STANDARD);
writeFixture('fatturapa/02_fatturapa_td04_credit_note.xml', FATTURAPA_CREDIT_NOTE_TD04);
writeFixture('fatturapa/03_fatturapa_cassa_previdenziale_tc01.xml', FATTURAPA_CASSA_TC01);
writeFixture('fatturapa/04_fatturapa_multi_installment.xml', FATTURAPA_MULTI_INSTALLMENT);
writeFixture('fatturapa/05_fatturapa_windows1252.xml', encodeWin1252(FATTURAPA_WIN1252_TEMPLATE));
writeFixture('fatturapa/06_fatturapa_signed_der.xml.p7m', derP7m);
writeFixture('fatturapa/07_fatturapa_signed_ber_indefinite.xml.p7m', berP7m);
writeFixture('fatturapa/08_fatturapa_signed_base64.xml.p7m', b64P7m);
writeFixture('fatturapa/09_fatturapa_sdi_metadata_MT.xml', FATTURAPA_SDI_METADATA);

writeFixture('xrechnung/01_xrechnung_30_ubl_standard.xml', XRECHNUNG_STANDARD);
writeFixture('xrechnung/02_xrechnung_30_ubl_multi_vat_19_7.xml', XRECHNUNG_MULTI_VAT);
writeFixture('xrechnung/03_xrechnung_30_ubl_reverse_charge_0.xml', XRECHNUNG_REVERSE_CHARGE);
writeFixture('xrechnung/04_xrechnung_30_ubl_credit_note_381.xml', XRECHNUNG_CREDIT_NOTE_381);

writeFixture('zugferd/01_zugferd_2x_en16931_cii.xml', ZUGFERD_CII);
writeFixture('zugferd/02_zugferd_2x_hybrid_pdfa3.pdf', buildSyntheticHybridPdf(ZUGFERD_CII, 'factur-x.xml'));

writeFixture('factur-x/01_facturx_en16931_cii.xml', FACTURX_CII);
writeFixture('factur-x/02_facturx_hybrid_pdfa3.pdf', buildSyntheticHybridPdf(FACTURX_CII, 'factur-x.xml'));

writeFixture('peppol/01_peppol_bis3_ubl_invoice.xml', PEPPOL_INVOICE);
writeFixture('peppol/02_peppol_bis3_ubl_credit_note.xml', PEPPOL_CREDIT_NOTE);

writeFixture('invalid/01_invalid_iban_checksum.xml', INVALID_IBAN);
writeFixture('invalid/02_invalid_total_mismatch.xml', INVALID_TOTAL_MISMATCH);
writeFixture('invalid/03_warning_xrechnung_missing_leitweg_id.xml', WARNING_XRECHNUNG_NO_BUYER_REF);
writeFixture('invalid/04_warning_fatturapa_missing_bollo.xml', WARNING_FATTURAPA_MISSING_BOLLO);

console.log('Generated 23 synthetic EU e-invoice fixtures in fixtures/.');
