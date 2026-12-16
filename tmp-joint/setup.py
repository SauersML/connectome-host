"""Makes the builds side by side and a disk whose copies share their blocks. Nothing is deleted: what is replaced is moved aside.
A = connectome-host 0.32.0 from npm with the packages it installs; B = A with the source of the joined PRs of three repos; C = B with the chronicle built here; D = B with the unchanged release's source of chronicle, built here in the same way."""
import hashlib, json, os, shutil, subprocess, sys

TOP = os.getcwd()
OUT = TOP + '/builds'
PK = 'node_modules/@animalabs/'


def sh(*a, cwd=None):
    print('$', ' '.join(a), flush=True)
    subprocess.run(a, cwd=cwd, check=True)


def head(d):
    return subprocess.run(['git', '-C', d, 'log', '-1', '--format=%H %s'], capture_output=True, text=True).stdout.strip()


def swap(build, name, source, parts):
    """Puts parts of a checkout in the place of the released package's."""
    p, aside = f'{OUT}/{build}/{PK}{name}', f'{OUT}/aside/{build}-{name}'
    old, new = (json.load(open(f + '/package.json')) for f in (p, source))
    if old.get('dependencies') != new.get('dependencies'):
        sys.exit(f"{name}: other dependencies than the release: {old.get('dependencies')} {new.get('dependencies')}")
    os.makedirs(aside)
    for one in parts:
        if os.path.lexists(f'{p}/{one}'):
            os.rename(f'{p}/{one}', f'{aside}/{one}')
        (shutil.copytree if os.path.isdir(f'{source}/{one}') else shutil.copy)(f'{source}/{one}', f'{p}/{one}')
    if os.path.isdir(p + '/dist') and name != 'connectome-host':  # nothing may fall back to the released code
        os.rename(p + '/dist', aside + '/dist')
    print(f'{build}: {name} from', head(source))


# The joined PRs of two repos, as patches on their main; the whole tree must be the one that was merged and tested.
for d, tree in (('af', '54aa4706a4fffbae61c76d11f63a49f9fab5eb40'), ('cm', 'da66e846e75b7f9b7e659f4a1161c395ca7d7ec2')):
    sh('git', 'apply', '--index', f'{TOP}/host/tmp-joint/{d}.patch', cwd=f'{TOP}/{d}')
    got = subprocess.run(['git', 'write-tree'], cwd=f'{TOP}/{d}', capture_output=True, text=True, check=True).stdout.strip()
    if got != tree:
        sys.exit(f'{d}: tree {got}, expected {tree}')
    print(d, 'tree as merged:', got)
os.makedirs(OUT + '/A')
json.dump({'name': 'a', 'private': True, 'dependencies': {'@animalabs/connectome-host': '0.32.0'}}, open(OUT + '/A/package.json', 'w'))
sh('bun', 'install', '--linker', 'hoisted', cwd=OUT + '/A')
for b, source in (('B', 'A'), ('D', 'B'), ('C', 'B')):
    sh('cp', '-a', f'{OUT}/{source}', f'{OUT}/{b}')
    if b == 'B':
        swap(b, 'agent-framework', TOP + '/af', ['src', 'package.json'])
        swap(b, 'context-manager', TOP + '/cm', ['src', 'package.json'])
        swap(b, 'connectome-host', TOP + '/host', ['src', 'scripts', 'recipes', 'docs', 'tsconfig.json', 'package.json'])
    else:
        swap(b, 'chronicle', TOP + ('/chronicle' if b == 'C' else '/chronicle-base'), ['index.js', 'index.d.ts', 'package.json', 'chronicle.linux-x64-gnu.node'])
for b in 'ABCD':
    found = {}
    for r, ds, fs in os.walk(f'{OUT}/{b}/node_modules'):
        if os.path.basename(r) == '@animalabs':
            for d in ds:
                found.setdefault(d, []).append(json.load(open(f'{r}/{d}/package.json'))['version'])
    if any(len(v) != 1 for v in found.values()):
        sys.exit(f'{b}: a package is there twice: {found}')
    n = f'{OUT}/{b}/{PK}chronicle/chronicle.linux-x64-gnu.node'
    print(b, {k: v[0] for k, v in sorted(found.items())}, 'binary', hashlib.sha256(open(n, 'rb').read()).hexdigest()[:12])

where = max(('/', '/mnt'), key=lambda p: shutil.disk_usage(p).free if os.path.isdir(p) else 0)
free = shutil.disk_usage(where).free // 2**30
size = free - 8
print(f'{free} GB free on {where}, {size} GB for the stores; memory {os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30:.1f} GB, {os.cpu_count()} processors')
img = where.rstrip('/') + '/stores.img'
if not shutil.which('mkfs.xfs'):
    sh('sudo', 'apt-get', 'install', '-y', 'xfsprogs')
sh('sudo', 'truncate', '-s', f'{size}G', img)
sh('sudo', 'mkfs.xfs', '-q', '-m', 'reflink=1', img)
sh('sudo', 'mkdir', '-p', '/stores')
sh('sudo', 'mount', '-o', 'loop', img, '/stores')
sh('sudo', 'chown', str(os.getuid()), '/stores')
