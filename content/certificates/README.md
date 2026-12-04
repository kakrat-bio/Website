# Certificates of publication

Every certificate Kakrat issues is listed in `certificates.json`. Each entry
gets a public page at `https://kakrat.com/verify/<ID>`, which is what the QR
code on the PDF opens. That page is the proof: the site is built from this
repo, so only the Kakrat team can add or change a record. A PDF someone edits
will no longer match its page.

## Issue a certificate

1. Add an entry to `certificates.json` with the next ID (`KKR-C-<year>-<4 digits>`,
   never reused), the author id (`content/authors/`), the article slug and
   today's date as `issuedAt`. The build fails if the author or article does
   not exist or the author did not write that article.
2. From the repo root, make the PDF and record its fingerprint:
   `pip install reportlab==5.0.1 qrcode` then
   `python3 scripts/certificates/make_certificates.py ~/kakrat-certificates --only <ID> --record`
3. Open a PR with the updated `certificates.json`. Once it is merged and
   deployed, check the verify page, then email the PDF to the writer.

Do not commit the PDFs. The output is reproducible (same script, same
reportlab version, same data, same bytes), so a lost PDF can be made again
with the same fingerprint.

## Withdraw a certificate

Never delete an entry. Add `"revoked": "<short reason>"` and the verify page
will say the certificate has been withdrawn.

## Privacy

The register and the verify pages hold only what is already public on the
site: the byline name and the published article. No emails, addresses or
other personal details. The pages are marked `noindex` and kept out of search.
