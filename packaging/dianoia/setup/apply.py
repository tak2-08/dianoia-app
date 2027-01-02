"""Lay Dianoia over a copy of Hermes Agent 1.0.7. Run by the Python inside that copy:
apply.py <copy> <files> <home> <ko|en> [home to take chats and settings from]"""
import json, os, py_compile, shutil, sqlite3, struct, subprocess, sys

app, files, home, lang = (os.path.abspath(p) if i < 3 else p for i, p in enumerate(sys.argv[1:5]))
old_home = os.path.abspath(sys.argv[5]) if len(sys.argv) > 5 and sys.argv[5] else None
res = os.path.join(app, 'resources'); agent = os.path.join(res, 'agent-payload', 'hermes-agent')


def say(done, text):
    print(json.dumps({'percent': done, 'step': text}), flush=True)


def put(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    shutil.copyfile(src, dst)


def swap(src, dst, keep=None):
    """Replace a folder in one step, so that a stop half way leaves the old one. keep(name): what stays of the old one."""
    new, old = dst + '.new', dst + '.old'
    for p in (new, old):
        shutil.rmtree(p, ignore_errors=True)
    if keep:
        shutil.copytree(dst, new, ignore=lambda at, names: [n for n in names if at == dst and not keep(n)])
    shutil.copytree(src, new, dirs_exist_ok=True)
    if os.path.isdir(dst):
        os.rename(dst, old)
    os.rename(new, dst)
    shutil.rmtree(old, ignore_errors=True)


def unpack_asar():
    """resources/app.asar -> resources/app, which Electron loads the same way."""
    asar, out = os.path.join(res, 'app.asar'), os.path.join(res, 'app')
    if os.path.isdir(out) and not os.path.exists(asar):
        return
    shutil.rmtree(out, ignore_errors=True)
    with open(asar, 'rb') as f:
        _, size, _, n = struct.unpack('<4I', f.read(16)); head = json.loads(f.read(n)); base = 8 + size

        def walk(node, rel):
            for name, entry in node['files'].items():
                path = os.path.join(rel, name); to = os.path.join(out, path)
                if 'files' in entry:
                    os.makedirs(to, exist_ok=True); walk(entry, path)
                elif entry.get('unpacked'):
                    put(os.path.join(asar + '.unpacked', path), to)
                elif 'link' not in entry:
                    os.makedirs(os.path.dirname(to), exist_ok=True); f.seek(base + int(entry['offset']))
                    with open(to, 'wb') as o:
                        o.write(f.read(entry['size']))
        walk(head, '')
    os.replace(asar, asar + '.orig')


def copy_db(src, dst):
    a = sqlite3.connect(f'file:{src.replace(os.sep, "/")}?mode=ro', uri=True); b = sqlite3.connect(dst)
    with b:
        a.backup(b)
    a.close(); b.close()


def bring(old):
    """Chats, settings, memory and skills of the Hermes Agent on this PC. Its own folder is only read."""
    for name in os.listdir(old):
        src, dst = os.path.join(old, name), os.path.join(home, name)
        if os.path.exists(dst):
            continue
        if name in ('config.yaml', '.env', 'SOUL.md'):
            put(src, dst)
        elif name in ('memories', 'skills', 'sessions', 'cron', 'image_cache', 'profiles', 'desktop-plugins'):
            shutil.copytree(src, dst, ignore=shutil.ignore_patterns('*.lock', '*.pid', 'logs', 'auth.json', '__pycache__'), ignore_dangling_symlinks=True)
        elif name in ('state.db', 'projects.db', 'kanban.db'):
            copy_db(src, dst)


say(70, 'window')
unpack_asar()
# the shipped window code keeps its native parts; pages and start-up code are ours
swap(os.path.join(files, 'dist'), os.path.join(res, 'app', 'dist'), keep=lambda name: name != 'assets' and not name.startswith('electron-chunk-'))
say(76, 'web')
swap(os.path.join(files, 'dist-webapp'), os.path.join(agent, 'apps', 'desktop', 'dist-webapp'))
say(80, 'agent')
overlay = os.path.join(files, 'agent')
for folder, _, names in os.walk(overlay):
    for name in names:
        src = os.path.join(folder, name); dst = os.path.join(agent, os.path.relpath(src, overlay)); put(src, dst)
        if name.endswith('.py'):  # the shipped caches are never checked against their source
            py_compile.compile(dst, invalidation_mode=py_compile.PycInvalidationMode.UNCHECKED_HASH, doraise=True)
say(86, 'catalog')
env = {**os.environ, 'PYTHONPATH': os.pathsep.join([agent, os.path.join(res, 'agent-payload', 'venv', 'Lib', 'site-packages')]), 'HERMES_HOME': os.path.join(res, 'agent-payload', 'tmp-home'), 'PYTHONIOENCODING': 'utf-8'}
subprocess.run([sys.executable, '-B', '-c', 'from hermes_cli.plugin_catalog import write_catalog_index as w; w()'], cwd=agent, env=env, check=True, stdout=subprocess.DEVNULL, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
shutil.rmtree(env['HERMES_HOME'], ignore_errors=True)
say(92, 'name')
put(os.path.join(files, 'icon.ico'), os.path.join(res, 'icon.ico'))
exe, part = os.path.join(app, 'Dianoia.exe'), os.path.join(app, 'Dianoia.part.exe')
shutil.copyfile(os.path.join(app, 'Hermes Agent.exe'), part)
names = [x for k in ('FileDescription', 'ProductName', 'InternalName') for x in ('--set-version-string', k, 'Dianoia')]
subprocess.run([os.path.join(files, 'rcedit-x64.exe'), part, '--set-icon', os.path.join(files, 'icon.ico'), *names, '--set-version-string', 'OriginalFilename', 'Dianoia.exe'], check=True, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
os.replace(part, exe)
say(95, 'home')
os.makedirs(home, exist_ok=True)
if old_home:
    bring(old_home)
if not os.path.exists(os.path.join(home, 'config.yaml')):
    with open(os.path.join(files, 'config.yaml'), encoding='utf-8') as f:
        text = f.read().replace('{language}', lang)
    with open(os.path.join(home, 'config.yaml'), 'w', encoding='utf-8') as f:
        f.write(text)
put(os.path.join(files, 'ko.desktop.yaml'), os.path.join(home, 'locales', 'ko.desktop.yaml'))
with open(os.path.join(res, 'dianoia-install.json'), 'w', encoding='utf-8') as f:
    json.dump({'home': home, 'window': os.path.join(home, 'window'), 'version': open(os.path.join(files, 'version.txt')).read().strip()}, f)
say(99, 'done')
