#!/usr/bin/env python3
"""Manage the two loopback-only services without requiring two open terminals."""
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import socket
import subprocess
import sys
import time
from urllib.parse import urlparse
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
STATE = ROOT / '.local' / 'run'
STATE.mkdir(parents=True, exist_ok=True)
ENV = ROOT / '.env.local'
PYTHON = ROOT / '.venv' / 'bin' / 'python'
NEXT = ROOT / 'node_modules' / 'next' / 'dist' / 'bin' / 'next'
os.environ['PATH'] = '/usr/local/bin:/opt/homebrew/bin:' + os.environ.get('PATH', '')
NODE = shutil.which('node')
UV = shutil.which('uv') or str(ROOT / '.local' / 'bin' / 'uv')


def configure():
    if not ENV.exists():
        content = '\n'.join([
            'APP_ORIGIN=http://127.0.0.1:3001',
            'AGENT_SERVICE_URL=http://127.0.0.1:8000',
            'AUTH_SECRET=' + secrets.token_hex(32),
            'AGENT_SERVICE_TOKEN=' + secrets.token_hex(32),
            'DOCUMENTAI_DATA_DIR=.data', 'OPENAI_API_KEY=', '',
        ])
        fd = os.open(ENV, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w') as stream:
            stream.write(content)
    ENV.chmod(0o600)
    settings = {}
    for line in ENV.read_text().splitlines():
        if '=' in line and not line.lstrip().startswith('#'):
            key, value = line.split('=', 1)
            settings[key.strip()] = value.strip().strip('"\'')
    for name in ('AUTH_SECRET', 'AGENT_SERVICE_TOKEN'):
        if len(settings.get(name, '')) < 32:
            raise RuntimeError('Set two different server secrets of at least 32 characters in .env.local.')
    if settings['AUTH_SECRET'] == settings['AGENT_SERVICE_TOKEN']:
        raise RuntimeError('Use different AUTH_SECRET and AGENT_SERVICE_TOKEN values.')
    for name in ('APP_ORIGIN', 'AGENT_SERVICE_URL'):
        parsed = urlparse(settings.get(name, ''))
        if parsed.scheme != 'http' or parsed.hostname not in ('127.0.0.1', 'localhost') or not parsed.port or parsed.path not in ('', '/') or parsed.username or parsed.password or parsed.query or parsed.fragment:
            raise RuntimeError('Use a loopback http URL with an explicit port for ' + name + '.')
    data = ROOT / settings.get('DOCUMENTAI_DATA_DIR', '.data')
    existed = data.exists()
    data.mkdir(parents=True, exist_ok=True, mode=0o700)
    if not existed or data.resolve() == (ROOT / '.data').resolve():
        data.chmod(0o700)
    for name in ('Start DocumentAI.command', 'Stop DocumentAI.command'):
        (ROOT / name).chmod(0o755)
    return settings


def healthy(url):
    try:
        with urlopen(url, timeout=2) as response:
            return response.status == 200
    except Exception:
        return False


def owned_pid(name):
    path = STATE / (name + '.json')
    if not path.exists():
        return None
    try:
        record = json.loads(path.read_text())
        pid = int(record['pid'])
        command = subprocess.check_output(['ps', '-p', str(pid), '-o', 'command='], stderr=subprocess.DEVNULL, text=True)
        started = subprocess.check_output(['ps', '-p', str(pid), '-o', 'lstart='], stderr=subprocess.DEVNULL, text=True).strip()
        expected = str(ROOT / 'scripts' / 'local.py') + ' service ' + name
        return pid if expected in command and started == record.get('started') else None
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError):
        return None


def stop():
    for name in ('web', 'backend'):
        pid = owned_pid(name)
        if pid:
            try:
                os.killpg(pid, signal.SIGTERM)
                deadline = time.monotonic() + 8
                while owned_pid(name) and time.monotonic() < deadline:
                    time.sleep(0.1)
                if owned_pid(name):
                    os.killpg(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
        (STATE / (name + '.json')).unlink(missing_ok=True)
    print('DocumentAI stopped. PDFs and the catalog are preserved.')


def setup():
    if not NODE or int(subprocess.check_output([NODE, '--version'], text=True).lstrip('v').split('.')[0]) != 24:
        raise RuntimeError('Install Node.js 24 from nodejs.org first.')
    if not Path(UV).is_file() and not shutil.which(UV):
        raise RuntimeError('Install uv from docs.astral.sh/uv/getting-started/installation first.')
    if not PYTHON.exists():
        subprocess.run([UV, 'venv', '--python', '3.12'], cwd=ROOT, check=True)
    subprocess.run([UV, 'pip', 'install', '--python', str(PYTHON), '-r', 'api/requirements.txt'], cwd=ROOT, check=True)
    if not NEXT.exists():
        subprocess.run(['npm', 'ci'], cwd=ROOT, check=True)


def up():
    settings = configure()
    web = settings['APP_ORIGIN'].rstrip('/')
    backend = settings['AGENT_SERVICE_URL'].rstrip('/')
    if owned_pid('web') and owned_pid('backend') and healthy(web) and healthy(backend + '/health'):
        print('DocumentAI is already running at ' + web)
        return
    if owned_pid('web') or owned_pid('backend'):
        stop()
    for url in (web, backend):
        port = urlparse(url).port
        with socket.socket() as sock:
            if sock.connect_ex(('127.0.0.1', port)) == 0:
                raise RuntimeError('Port ' + str(port) + ' is occupied. No existing process was stopped.')
    setup()
    env = {**os.environ, **settings, 'NEXT_TELEMETRY_DISABLED': '1'}
    subprocess.run(['npm', 'run', 'build'], cwd=ROOT, env=env, check=True)
    commands = {
        'backend': [str(PYTHON), '-m', 'uvicorn', 'api.main:app', '--host', '127.0.0.1', '--port', str(urlparse(backend).port)],
        'web': [NODE, str(NEXT), 'start', '--hostname', '127.0.0.1', '--port', str(urlparse(web).port)],
    }
    try:
        for name, command in commands.items():
            with (STATE / (name + '.log')).open('ab') as log:
                wrapper = [str(PYTHON), str(ROOT / 'scripts' / 'local.py'), 'service', name, *command]
                process = subprocess.Popen(wrapper, cwd=ROOT, env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT, start_new_session=True)
            started = subprocess.check_output(['ps', '-p', str(process.pid), '-o', 'lstart='], text=True).strip()
            (STATE / (name + '.json')).write_text(json.dumps({'pid': process.pid, 'started': started}))
        deadline = time.monotonic() + 40
        while time.monotonic() < deadline:
            if healthy(backend + '/health') and healthy(web):
                print('DocumentAI is running at ' + web)
                return
            if not owned_pid('web') or not owned_pid('backend'):
                break
            time.sleep(0.3)
        raise RuntimeError('Startup did not finish. Read .local/run/web.log and backend.log.')
    except Exception:
        stop()
        raise


def main():
    action = sys.argv[1] if len(sys.argv) > 1 else 'up'
    if action == 'service':
        # Keep a stable parent command: Next.js renames its own process title.
        # The process group also signals the child; wait for it to release its port.
        signal.signal(signal.SIGTERM, lambda _signum, _frame: None)
        raise SystemExit(subprocess.call(sys.argv[3:], cwd=ROOT))
    elif action == 'up':
        up()
    elif action == 'stop':
        stop()
    elif action == 'restart':
        stop()
        up()
    elif action == 'setup':
        configure()
        setup()
    elif action == 'status':
        settings = configure()
        for name, url in [('backend', settings['AGENT_SERVICE_URL'] + '/health'), ('web', settings['APP_ORIGIN'])]:
            print(name + ': ' + ('healthy' if owned_pid(name) and healthy(url) else 'stopped') + ' (' + url + ')')
    elif action == 'logs':
        for name in ('backend', 'web'):
            path = STATE / (name + '.log')
            print(name + ':')
            print('\n'.join(path.read_text(errors='replace').splitlines()[-35:]) if path.exists() else 'No log yet.')
    else:
        raise RuntimeError('Usage: sh scripts/local.sh [up|stop|restart|setup|status|logs]')


if __name__ == '__main__':
    try:
        main()
    except (RuntimeError, subprocess.CalledProcessError) as error:
        print(str(error), file=sys.stderr)
        raise SystemExit(1)
