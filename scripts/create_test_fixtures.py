"""Generate tiny, original XLSX/PDF fixtures for local browser verification.
Uses only Python's standard library; no source-book content is included.
"""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'tests' / 'fixtures'
OUT.mkdir(parents=True, exist_ok=True)
rows = [
    ['abbr', 'en', 'zh', 'source'],
    ['DFQF', 'Duty-Free and Quota-Free (DFQF) Market Access', '免关税和免配额市场准入', 'S24;S25'],
    ['FVM', 'Focused Value Method', '聚焦价值法', 'S27'],
]
shared = [''.join(f'<si><t>{escape(str(value))}</t></si>' for value in row) for row in rows]
sheet_rows = []
for r, row in enumerate(rows, 1):
    cells = []
    for c, _ in enumerate(row):
        col = chr(ord('A') + c)
        cells.append(f'<c r="{col}{r}" t="s"><v>{sum(len(x) for x in rows[:r-1]) + c}</v></c>')
    sheet_rows.append(f'<row r="{r}">{"".join(cells)}</row>')
parts = {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Fixture" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>',
    'xl/worksheets/sheet1.xml': f'<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{"".join(sheet_rows)}</sheetData></worksheet>',
    'xl/sharedStrings.xml': f'<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="{sum(len(x) for x in rows)}" uniqueCount="{sum(len(x) for x in rows)}">{"".join(shared)}</sst>',
}
with ZipFile(OUT / 'import-fixture.xlsx', 'w', ZIP_DEFLATED) as z:
    for name, content in parts.items():
        z.writestr(name, content)
# Minimal one-page PDF containing only original test text.
objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj\n',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n',
    '5 0 obj << /Length 79 >> stream\nBT /F1 14 Tf 20 90 Td (WTO Terms - PDF upload test fixture) Tj ET\nendstream endobj\n',
]
pdf = bytearray(b'%PDF-1.4\n')
offsets = [0]
for obj in objects:
    offsets.append(len(pdf)); pdf.extend(obj.encode('ascii'))
xref = len(pdf)
pdf.extend(f'xref\n0 {len(objects)+1}\n0000000000 65535 f \n'.encode())
for offset in offsets[1:]: pdf.extend(f'{offset:010d} 00000 n \n'.encode())
pdf.extend(f'trailer << /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
(OUT / 'upload-fixture.pdf').write_bytes(pdf)
print(OUT / 'import-fixture.xlsx')
print(OUT / 'upload-fixture.pdf')
