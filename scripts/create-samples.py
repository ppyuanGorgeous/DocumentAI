#!/usr/bin/env python3
"""Create small, fictional text PDFs for the lesson's upload and viewing lab."""
from pathlib import Path


def pdf(pages):
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'', b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    kids = []
    for lines in pages:
        page_id = len(objects) + 1
        content_id = page_id + 1
        kids.append(str(page_id) + ' 0 R')
        objects.append(('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + str(content_id) + ' 0 R >>').encode())
        commands = ['BT /F1 14 Tf 56 735 Td 22 TL']
        for index, line in enumerate(lines):
            line = line.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
            commands.append(('T* ' if index else '') + '(' + line + ') Tj')
        commands.append('ET')
        stream = '\n'.join(commands).encode('ascii')
        objects.append(('<< /Length ' + str(len(stream)) + ' >>\nstream\n').encode() + stream + b'\nendstream')
    objects[1] = ('<< /Type /Pages /Count ' + str(len(pages)) + ' /Kids [' + ' '.join(kids) + '] >>').encode()
    result = b'%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'
    offsets = [0]
    for number, value in enumerate(objects, 1):
        offsets.append(len(result))
        result += str(number).encode() + b' 0 obj\n' + value + b'\nendobj\n'
    start = len(result)
    result += ('xref\n0 ' + str(len(offsets)) + '\n0000000000 65535 f \n').encode()
    result += b''.join(('%010d 00000 n \n' % offset).encode() for offset in offsets[1:])
    result += ('trailer\n<< /Size ' + str(len(offsets)) + ' /Root 1 0 R >>\nstartxref\n' + str(start) + '\n%%EOF\n').encode()
    return result


if __name__ == '__main__':
    root = Path(__file__).resolve().parent.parent / 'examples'
    root.mkdir(exist_ok=True)
    (root / 'sample-policy.pdf').write_bytes(pdf([
        ['SAMPLE POLICY', 'Fictional demonstration document - not a real policy.', '', 'Policy ID: DEMO-2026', '', 'Orders may be cancelled within 24 hours of purchase.', 'Contact the example service team to request cancellation.', '', 'DocumentAI library lab / Page 1 of 2'],
        ['SAMPLE POLICY - RETURNS', 'Fictional demonstration document - not a real policy.', '', 'Unused items may be returned within 14 days of delivery.', 'Keep the original receipt for this fictional example.', '', 'This sample does not establish any insurance coverage.', '', 'DocumentAI library lab / Page 2 of 2'],
    ]))
    (root / 'library-notes.pdf').write_bytes(pdf([
        ['DOCUMENT LIBRARY NOTES', 'A sample PDF for the Lesson 46 local workflow.', '', '1. Upload a PDF and check its real page count.', '2. Select the document in your browser workspace.', '3. Open the original PDF to inspect its contents.', '4. Refresh: the catalog and original file remain.', '', 'Indexing, retrieval and AI answers are future lessons.', 'This lesson makes no paid API requests.'],
    ]))
    print('Created examples/sample-policy.pdf (2 pages) and library-notes.pdf (1 page).')
