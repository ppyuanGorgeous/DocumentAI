#!/usr/bin/env python3
"""Test the live Next.js -> FastAPI -> SQLite/files path using isolated cookies."""
import argparse
from http.cookiejar import CookieJar
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, build_opener, HTTPCookieProcessor
import uuid

parser = argparse.ArgumentParser()
parser.add_argument('--url', default='http://127.0.0.1:3001')
args = parser.parse_args()
origin = args.url.rstrip('/')
root = Path(__file__).resolve().parent.parent
checks = []


class Session:
    def __init__(self):
        self.cookies = CookieJar()
        self.opener = build_opener(HTTPCookieProcessor(self.cookies))

    def request(self, path, method='GET', body=None, content_type=None, headers=None):
        values = dict(headers or {})
        if method != 'GET':
            values.setdefault('Origin', origin)
        if content_type:
            values['Content-Type'] = content_type
        req = Request(origin + '/api/service/' + path, data=body, headers=values, method=method)
        try:
            with self.opener.open(req, timeout=20) as response:
                return response.status, response.read(), response.headers
        except HTTPError as error:
            return error.code, error.read(), error.headers

    def upload(self, name, payload):
        boundary = 'documentai' + uuid.uuid4().hex
        body = ('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="' + name + '"\r\nContent-Type: application/pdf\r\n\r\n').encode() + payload + ('\r\n--' + boundary + '--\r\n').encode()
        return self.request('documents', 'POST', body, 'multipart/form-data; boundary=' + boundary)


def check(condition, label):
    if not condition:
        raise AssertionError(label)
    checks.append(label)


first, second = Session(), Session()
created = []
try:
    status, payload, headers = first.request('documents')
    check(status == 200 and isinstance(json.loads(payload), list), 'catalog loads through the same-origin proxy')
    check(any(cookie.name == 'documentai_course' for cookie in first.cookies), 'signed workspace cookie is issued')
    check('HttpOnly' in headers.get('Set-Cookie', ''), 'workspace cookie is not readable by browser scripts')
    for name, pages in [('sample-policy.pdf', 2), ('library-notes.pdf', 1)]:
        content = (root / 'examples' / name).read_bytes()
        status, payload, _ = first.upload('smoke-' + uuid.uuid4().hex[:8] + '-' + name, content)
        check(status == 201, name + ': upload returns Created')
        doc = json.loads(payload)
        created.append(doc['id'])
        check(doc['pages'] == pages and doc['status'] == 'uploaded', name + ': actual page count and uploaded status')
        status, original, headers = first.request('documents/' + doc['id'])
        check(status == 200 and original == content, name + ': original PDF bytes are preserved')
        check(headers.get_content_type() == 'application/pdf' and 'sandbox' in headers.get('Content-Security-Policy', ''), name + ': original is served as a sandboxed PDF')
    status, payload, _ = first.request('documents')
    check(status == 200 and set(created) <= {doc['id'] for doc in json.loads(payload)}, 'a new catalog request preserves both documents')
    status, payload, _ = second.request('documents')
    check(status == 200 and json.loads(payload) == [], 'an independent workspace has an empty library')
    status, _, _ = second.request('documents/' + created[0])
    check(status == 404, 'a second workspace cannot open another workspace PDF')
    status, _, _ = second.request('documents/' + created[0], 'DELETE')
    check(status == 404, 'a second workspace cannot delete another workspace PDF')
    owner = next(cookie.value.split('.')[0] for cookie in first.cookies if cookie.name == 'documentai_course')
    status, _, _ = second.request('documents/' + created[0], headers={'x-documentai-owner': 'session:' + owner})
    check(status == 404, 'browser-supplied internal identity headers cannot override ownership')
    status, _, _ = first.request('documents/' + created[0], 'DELETE', headers={'Origin': 'https://example.invalid'})
    check(status == 403, 'a foreign origin cannot mutate the library')
    status, _, _ = first.upload('renamed.pdf', b'This is not a PDF.')
    check(status == 400, 'a renamed non-PDF is rejected')
    status, _, _ = first.upload('oversized.pdf', b'%PDF-' + b'x' * (5 * 1024 * 1024))
    check(status == 413, 'a file larger than 5 MiB is rejected')
    for path in ('search', 'documents/' + created[0] + '/index'):
        status, _, _ = first.request(path, 'POST', b'{}', 'application/json')
        check(status == 404, 'future lesson route is unavailable: ' + path)
    for document_id in list(created):
        status, _, _ = first.request('documents/' + document_id, 'DELETE')
        check(status == 200, 'the owner can delete a test PDF')
        created.remove(document_id)
        status, _, _ = first.request('documents/' + document_id)
        check(status == 404, 'a deleted original can no longer be opened')
    status, payload, _ = first.request('documents')
    check(status == 200 and json.loads(payload) == [], 'test documents are removed from the catalog')
finally:
    for document_id in created:
        first.request('documents/' + document_id, 'DELETE')

print(json.dumps({'result': 'passed', 'checks': len(checks), 'details': checks}, indent=2))
