#!/usr/bin/env python3
"""Make Kakrat certificates of publication as PDFs.

Reads the register (content/certificates/certificates.json), the author JSON
and the article frontmatter, and writes one A4 landscape PDF per certificate
to the output folder. Each PDF carries its ID and a QR code that opens
https://kakrat.com/verify/<ID>.

Usage (from the repo root):
    pip install reportlab qrcode
    python3 scripts/certificates/make_certificates.py OUT_DIR [--only ID] [--record]

--record writes each PDF's SHA-256 back into the register, so the verify
page can show it. Output is byte-for-byte reproducible (reportlab invariant
mode), so re-running gives the same fingerprint. Do not commit the PDFs.
See content/certificates/README.md.
"""
import argparse
import hashlib
import json
import re
import sys
from datetime import date
from pathlib import Path

from reportlab import rl_config

rl_config.invariant = 1  # fixed timestamps and IDs: same input, same bytes

from reportlab.graphics import renderPDF  # noqa: E402
from reportlab.graphics.barcode.qr import QrCodeWidget  # noqa: E402
from reportlab.graphics.shapes import Drawing  # noqa: E402
from reportlab.lib.colors import HexColor  # noqa: E402
from reportlab.lib.pagesizes import A4, landscape  # noqa: E402
from reportlab.lib.utils import simpleSplit  # noqa: E402
from reportlab.pdfbase import pdfmetrics  # noqa: E402
from reportlab.pdfbase.ttfonts import TTFont  # noqa: E402
from reportlab.pdfgen import canvas  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
REGISTER = ROOT / "content" / "certificates" / "certificates.json"
SITE = "https://kakrat.com"

# Brand colours from src/app/globals.css (light theme).
PAPER = HexColor("#fbfaf8")
INK = HexColor("#17181a")
MUTED = HexColor("#55585e")
LINE = HexColor("#e7e4de")
ACCENT = HexColor("#a8402c")

# Display names from src/lib/content/topics.ts.
TOPIC_NAMES = {
    "science-technology": "Science & Technology",
    "business-innovation": "Business & Innovation",
    "culture-ideas": "Culture & Ideas",
}

for name in ["Fraunces-Regular", "Fraunces-Italic", "Fraunces-SemiBold",
             "Inter-Regular", "Inter-Medium", "Inter-SemiBold"]:
    pdfmetrics.registerFont(TTFont(name, str(HERE / "fonts" / f"{name}.ttf")))


def frontmatter(slug: str) -> dict:
    for f in (ROOT / "content" / "articles").rglob("*.mdx"):
        text = f.read_text(encoding="utf8")
        m = re.match(r"^---\n(.*?)\n---", text, re.S)
        if not m:
            continue
        fm = {}
        for line in m.group(1).splitlines():
            kv = re.match(r'^(\w+):\s*"(.*)"\s*$', line)
            if kv:
                fm[kv.group(1)] = kv.group(2).replace('\\"', '"')
        if fm.get("slug") == slug:
            return fm
    sys.exit(f"Article {slug} not found")


def nice_date(iso: str) -> str:
    d = date.fromisoformat(iso)
    return f"{d.day} {d.strftime('%B %Y')}"


def centred(c, text, font, size, y, colour=INK, width=None):
    c.setFont(font, size)
    c.setFillColor(colour)
    c.drawCentredString(width / 2, y, text)


def spaced(c, text, font, size, x, y, spacing, colour, align="centre"):
    """Letter-spaced small caps line."""
    c.setFont(font, size)
    c.setFillColor(colour)
    w = pdfmetrics.stringWidth(text, font, size) + spacing * (len(text) - 1)
    start = x - w / 2 if align == "centre" else x
    t = c.beginText(start, y)
    t.setFont(font, size)
    t.setCharSpace(spacing)
    t.textOut(text)
    t.setCharSpace(0)  # character spacing persists in the PDF state otherwise
    c.drawText(t)


def seal(c, cx, cy, r):
    """Round editorial seal: two rings, curved legend, crow in the middle."""
    import math
    c.saveState()
    c.setStrokeColor(ACCENT)
    c.setLineWidth(1.4)
    c.circle(cx, cy, r, stroke=1, fill=0)
    c.setLineWidth(0.6)
    c.circle(cx, cy, r - 5, stroke=1, fill=0)
    c.circle(cx, cy, r - 19, stroke=1, fill=0)
    legend = "KAKRAT  ·  EDITORIAL TEAM  ·  "
    font, size = "Inter-SemiBold", 7.2
    tr = r - 14.5  # text baseline radius
    widths = [pdfmetrics.stringWidth(ch, font, size) for ch in legend]
    track = (2 * math.pi * tr - sum(widths)) / len(legend)
    word = sum(widths[:6]) + 5 * track  # "KAKRAT", centred at the top
    angle = math.pi / 2 + (word / 2) / tr  # run clockwise from there
    c.setFillColor(ACCENT)
    c.setFont(font, size)
    for ch, w in zip(legend, widths):
        half = (w / 2) / tr
        a = angle - half
        c.saveState()
        c.translate(cx + tr * math.cos(a), cy + tr * math.sin(a))
        c.rotate(math.degrees(a) - 90)
        c.drawCentredString(0, 0, ch)
        c.restoreState()
        angle -= (w + track) / tr
    mark = ROOT / "scripts" / "brand" / "kakrat-crow-mark.png"
    m = (r - 21) * 2
    c.drawImage(str(mark), cx - m / 2, cy - m / 2, m, m, mask="auto")
    c.restoreState()


def make(cert: dict, out_dir: Path) -> Path:
    author = json.loads((ROOT / "content" / "authors" / f"{cert['author']}.json").read_text("utf8"))
    art = frontmatter(cert["article"])
    W, H = landscape(A4)
    safe_name = re.sub(r"[^A-Za-z0-9]+", "-", author["name"]).strip("-")
    path = out_dir / f"Kakrat-Certificate-{cert['id']}-{safe_name}.pdf"
    url = f"{SITE}/verify/{cert['id']}"

    c = canvas.Canvas(str(path), pagesize=(W, H))
    c.setTitle(f"Kakrat certificate of publication {cert['id']}")
    c.setAuthor("Kakrat")
    c.setSubject(f"Awarded to {author['name']} for \"{art['title']}\". Verify at {url}")
    c.setCreator("Kakrat (scripts/certificates/make_certificates.py)")

    # Paper and frame.
    c.setFillColor(PAPER)
    c.rect(0, 0, W, H, stroke=0, fill=1)
    c.setStrokeColor(ACCENT)
    c.setLineWidth(1.4)
    c.rect(28, 28, W - 56, H - 56, stroke=1, fill=0)
    c.setStrokeColor(LINE)
    c.setLineWidth(0.6)
    c.rect(36, 36, W - 72, H - 72, stroke=1, fill=0)

    # Mark and masthead.
    mark = ROOT / "scripts" / "brand" / "kakrat-crow-mark.png"
    c.drawImage(str(mark), W / 2 - 26, H - 118, 52, 52, mask="auto")
    spaced(c, "KAKRAT", "Inter-SemiBold", 10, W / 2, H - 136, 4, INK)

    centred(c, "Certificate of Publication", "Fraunces-Regular", 34, H - 190, INK, W)
    c.setStrokeColor(ACCENT)
    c.setLineWidth(1)
    c.line(W / 2 - 30, H - 206, W / 2 + 30, H - 206)

    centred(c, "This is to certify that", "Inter-Regular", 12, H - 238, MUTED, W)
    centred(c, author["name"], "Fraunces-SemiBold", 32, H - 280, INK, W)
    centred(c, "wrote the article", "Inter-Regular", 12, H - 312, MUTED, W)

    title = f"“{art['title']}”"
    lines = simpleSplit(title, "Fraunces-Italic", 20, W - 240)
    y = H - 344
    for ln in lines:
        centred(c, ln, "Fraunces-Italic", 20, y, INK, W)
        y -= 26
    topic = TOPIC_NAMES.get(art.get("topic", ""), "")
    where = f"published in the {topic} section of Kakrat on {nice_date(art['publishedAt'])}."
    centred(c, where, "Inter-Regular", 12, y - 4, MUTED, W)
    centred(c, "Thank you for the care, thought and voice you brought to it.",
            "Fraunces-Italic", 12.5, y - 30, INK, W)

    # Seal and issuer, bottom left. No personal signature: the certificate's
    # authority is the record at /verify/<ID>, stated in the footer.
    seal(c, 118, 112, 46)
    ix = 184
    c.setFont("Inter-Regular", 9.5)
    c.setFillColor(MUTED)
    c.drawString(ix, 128, "Issued by the editorial team of")
    c.setFont("Fraunces-SemiBold", 14)
    c.setFillColor(INK)
    c.drawString(ix, 111, "Kakrat")
    c.setFont("Inter-Regular", 9.5)
    c.setFillColor(MUTED)
    c.drawString(ix, 96, f"kakrat.com  ·  {nice_date(cert['issuedAt'])}")

    # Verification block, bottom right.
    qs = 82
    qx, qy = W - 84 - qs, 70
    qr = QrCodeWidget(url, barLevel="M")
    b = qr.getBounds()
    d = Drawing(qs, qs, transform=[qs / (b[2] - b[0]), 0, 0, qs / (b[3] - b[1]), 0, 0])
    qr.barFillColor = INK
    d.add(qr)
    renderPDF.draw(d, c, qx, qy)
    tx = qx - 12
    c.setFont("Inter-Medium", 9.5)
    c.setFillColor(INK)
    c.drawRightString(tx, qy + 58, f"Certificate ID  {cert['id']}")
    c.setFont("Inter-Regular", 9)
    c.setFillColor(MUTED)
    c.drawRightString(tx, qy + 42, "Scan the code, or check this certificate at")
    c.setFillColor(ACCENT)
    c.drawRightString(tx, qy + 29, f"kakrat.com/verify/{cert['id']}")
    c.linkURL(url, (qx - 220, qy + 24, qx + qs, qy + qs), relative=0)

    c.setFont("Inter-Regular", 8)
    c.setFillColor(MUTED)
    c.drawCentredString(
        W / 2, 46,
        f"This certificate is valid only if its details match our record at kakrat.com/verify/{cert['id']}.",
    )

    c.showPage()
    c.save()
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("out_dir")
    ap.add_argument("--only", help="make just this certificate ID")
    ap.add_argument("--record", action="store_true", help="write SHA-256 into the register")
    a = ap.parse_args()
    out = Path(a.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    register = json.loads(REGISTER.read_text("utf8"))
    for cert in register:
        if a.only and cert["id"] != a.only:
            continue
        p = make(cert, out)
        digest = hashlib.sha256(p.read_bytes()).hexdigest()
        print(f"{cert['id']}  {p.name}  sha256 {digest}")
        if a.record:
            cert["sha256"] = digest
    if a.record:
        REGISTER.write_text(json.dumps(register, indent=2, ensure_ascii=False) + "\n", "utf8")


if __name__ == "__main__":
    main()
