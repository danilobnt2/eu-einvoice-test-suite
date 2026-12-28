# EU E-Invoice Test Suite (FatturaPA, XRechnung, ZUGFeRD, Factur-X, Peppol)

[![Validate EU E-Invoice Fixtures](https://github.com/danilobnt2/eu-einvoice-test-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/danilobnt2/eu-einvoice-test-suite/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A clean, MIT-licensed, **100% synthetic** test fixture suite and zero-dependency Node.js validator covering all five major European electronic invoicing standards — including the binary, encoding, and accounting edge cases that break real-world parsers.

> **Need to inspect, validate, batch-export these fixtures to Excel (`.xlsx`), DATEV, Prima Nota, French CSV, or generate local XRechnung 3.0 XML & ZUGFeRD 2.2 / Factur-X 1.0 Hybrid PDFs without uploading files to a server?**  
> Try **[FolioXML](https://folioxml.com)** (100% browser-local web workbench — zero uploads) or install the **[FolioXML Chrome Extension](https://chromewebstore.google.com/detail/fdhfofpiphjjbjiefdjmihabollppiac)**.

---

## Supported European Standards & Reference Matrix

| Standard | Primary Markets | Syntax / Container | Accounting / ERP Focus | Format Guide |
| :--- | :--- | :--- | :--- | :--- |
| **FatturaPA 1.2** (`FPR12` / `FPA12`) | Italy | `.xml`, signed `.xml.p7m` (DER / BER / Base64), *Cassetto Fiscale* `.zip` | Prima Nota CSV, multi-installment payments, `DatiCassaPrevidenziale`, SDI codes | [FatturaPA `.p7m` → Excel](https://folioxml.com/fatturapa-p7m-excel/) · [SDI Error Codes](https://folioxml.com/codici-errore-sdi-fatturapa/) · [Cassetto Fiscale ZIP](https://folioxml.com/fatturapa-zip-cassetto-fiscale/) |
| **XRechnung 3.0** | Germany (`DE`), Austria | UBL 2.1 (`Invoice` / `CreditNote`) & UN/CEFACT CII | Leitweg-ID (`BT-10`), KoSIT `BR-DE-2` / `BR-E-10`, DATEV multi-VAT CSV | [XRechnung & DATEV](https://folioxml.com/xrechnung-zugferd-datev/) · [XRechnung 3.0 Generator](https://folioxml.com/xrechnung-erstellen-generator/) · [E-Rechnung 2027 & Leitweg-ID](https://folioxml.com/e-rechnung-2027-leitweg-id/) · [SEPA GiroCode QR](https://folioxml.com/sepa-epc-girocode-qr-rechnung/) |
| **ZUGFeRD 2.x** | Germany, DACH | Hybrid PDF/A-3 with embedded UN/CEFACT CII XML (`FlateDecode`) | Embedded XML extraction, Hybrid PDF creation, DATEV CSV, A4 PDF view | [Create ZUGFeRD 2.2 Hybrid PDF](https://folioxml.com/zugferd-rechnung-erstellen/) · [Extract ZUGFeRD XML from PDF](https://folioxml.com/zugferd-xml-extrahieren/) |
| **Factur-X 1.0** (`EN 16931`) | France (`FR`), Belgium | Hybrid PDF/A-3 with embedded UN/CEFACT CII XML (`factur-x.xml`) | French accounting CSV (`Facture` / `Avoir`), Hybrid PDF creation, TVA breakdown | [Factur-X → Excel & CSV](https://folioxml.com/factur-x-excel/) · [Create Factur-X PDF](https://folioxml.com/creer-facture-factur-x-pdf/) · [Extract Factur-X XML](https://folioxml.com/factur-x-xml-extraire-pdf/) |
| **Peppol BIS Billing 3.0** | EU, Belgium, Netherlands, Nordics | UBL 2.1 (`Invoice` `380` / `CreditNote` `381`) | Cross-border B2B VAT, EndpointID schemes (`0208`, `0106`) | [Peppol UBL → Excel](https://folioxml.com/peppol-ubl-excel/) |

---

## Real-World Parser Edge Cases Covered

Most official example folders only include happy-path UTF-8 XML. This suite specifically tests the production edge cases that trip up real bookkeeping & ERP integrations:

1. **Indefinite-length BER `.xml.p7m` (`0x24 0x80` constructed OCTET STRING):** Produced by many Italian qualified signature providers; breaks naive DER-only ASN.1 extractors.
2. **Base64-encoded `.xml.p7m` envelopes:** Frequently exported by web portals and mail gateways.
3. **SDI Metadata files (`_MT_`):** Included inside *Cassetto Fiscale* ZIP exports and must be skipped cleanly without aborting batch ingestion.
4. **FatturaPA `DatiCassaPrevidenziale` (`TC01`):** Professional pension contributions (e.g., 4%) that enter the VAT taxable base and otherwise trigger false `LINE_SUM_MISMATCH` errors.
5. **Multi-installment `DettaglioPagamento`:** Split payment schedules summing to `ImportoTotaleDocumento`.
6. **Windows-1252 / `ISO-8859-1` with Euro sign (`0x80`) & accents (`à`, `è`, `ü`):** Still emitted by legacy ERPs; breaks UTF-8-only decoders (`U+FFFD` corruption).
7. **Multi-VAT invoices (19% + 7%):** Must split into separate rows per tax rate for German DATEV and French FEC-style accounting exports.
8. **KoSIT XRechnung 3.0 rules (`BR-DE-2` & `BR-E-10`):** Seller contact details (`Telephone` + `ElectronicMail`) and mandatory `TaxExemptionReason` on `0%` exempt/reverse-charge category `E`.
9. **Credit Notes (`TD04` in FatturaPA, `CreditNote` `381` in UBL):** Must net negatively in batch totals and flag `H` (Haben) / `Avoir` in accounting CSVs.
10. **Hybrid PDF/A-3 (`FlateDecode`) XML streams:** Tests binary extraction of embedded CII XML from ZUGFeRD and Factur-X PDFs.
11. **Negative QA fixtures (`fixtures/invalid/`):** Invalid ISO 13616 Mod-97 IBAN checksum, Net + VAT ≠ Gross arithmetic error, missing XRechnung `BuyerReference` / Leitweg-ID, and FatturaPA exempt amount `> €77.47` missing `DatiBollo` (€2.00 stamp duty).

---

## Quick Start

Requires **Node.js ≥ 18** (zero `npm install` needed — built-in Node modules only):

```bash
git clone https://github.com/danilobnt2/eu-einvoice-test-suite.git
cd eu-einvoice-test-suite

# Run the reference validator across all 23 valid + negative fixtures
npm test

# Deterministically regenerate all XML, .xml.p7m, and hybrid .pdf fixtures
npm run generate
```

---

## Fixture Directory Index

```text
fixtures/
├── fatturapa/
│   ├── 01_fatturapa_td01_standard.xml
│   ├── 02_fatturapa_td04_credit_note.xml
│   ├── 03_fatturapa_cassa_previdenziale_tc01.xml
│   ├── 04_fatturapa_multi_installment.xml
│   ├── 05_fatturapa_windows1252.xml
│   ├── 06_fatturapa_signed_der.xml.p7m
│   ├── 07_fatturapa_signed_ber_indefinite.xml.p7m
│   ├── 08_fatturapa_signed_base64.xml.p7m
│   └── 09_fatturapa_sdi_metadata_MT.xml
├── xrechnung/
│   ├── 01_xrechnung_30_ubl_standard.xml
│   ├── 02_xrechnung_30_ubl_multi_vat_19_7.xml
│   ├── 03_xrechnung_30_ubl_reverse_charge_0.xml
│   └── 04_xrechnung_30_ubl_credit_note_381.xml
├── zugferd/
│   ├── 01_zugferd_2x_en16931_cii.xml
│   └── 02_zugferd_2x_hybrid_pdfa3.pdf
├── factur-x/
│   ├── 01_facturx_en16931_cii.xml
│   └── 02_facturx_hybrid_pdfa3.pdf
├── peppol/
│   ├── 01_peppol_bis3_ubl_invoice.xml
│   └── 02_peppol_bis3_ubl_credit_note.xml
└── invalid/
    ├── 01_invalid_iban_checksum.xml
    ├── 02_invalid_total_mismatch.xml
    ├── 03_warning_xrechnung_missing_leitweg_id.xml
    └── 04_warning_fatturapa_missing_bollo.xml
```

---

## Disclaimer & License

All companies, VAT IDs, addresses, and IBANs in this repository are **100% synthetic test data**. These fixtures are provided **"AS IS"** without warranty of any kind for software testing and QA purposes only; they are **not** official tax-authority validation suites and do not constitute tax, legal, or accounting advice. Always verify production invoices against official Schematron/XSD validators (e.g., Agenzia delle Entrate SdI, KoSIT XRechnung validator, FNFE-MPE Factur-X).

Released under the [MIT License](LICENSE).
