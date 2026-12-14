# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "trimesh", "scipy", "networkx", "shapely"]
# ///
"""Builds many avatars with the avatar maker of FashionCraft (headless) and measures them.

  uv run training/avatar_sample.py <work-dir> <count per sex>      writes <work-dir>/avatars.npz

FashionCraft must be installed. Its command line tool is expected at CLI below, or set FASHIONCRAFT_CLI.
"""
import glob
import json
import os
import shutil
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import trimesh
from scipy.spatial import ConvexHull

CLI = os.environ.get('FASHIONCRAFT_CLI', '/Applications/FashionCraft.app/Contents/MacOS/fashioncraft-cli')
SLIDERS = ['ankle-circ', 'bust-circ', 'calf-circ', 'hips-circ', 'knee-circ', 'lowerarm-length', 'lowerleg-height',
           'napetowaist-dist', 'neck-circ', 'shoulder-dist', 'thigh-circ', 'underbust-circ', 'upperarm-circ',
           'upperarm-length', 'upperleg-height', 'waist-circ', 'waisttohip-dist', 'wrist-circ']
PARAMETERS = ['height_cm', 'weight', 'muscle'] + SLIDERS
MEASURES = ['height', 'bust', 'waist', 'navel', 'hip', 'thigh', 'knee', 'calf', 'ankle', 'upper_arm', 'wrist', 'neck',
            'shoulder_joints', 'upper_arm_length', 'forearm_length', 'inseam', 'knee_height', 'waist_height',
            'hip_height', 'neck_height', 'volume']


class FashionCraft:
    """A headless FashionCraft process that is driven over MCP (JSON-RPC on stdin and stdout)."""

    def __init__(self, folder):
        self.process = subprocess.Popen(
            [CLI, 'mcp', '--headless', '--documents', folder, '--sim-seconds', '5'],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, bufsize=1)
        self.request_id = 0
        self.rpc('initialize', {'protocolVersion': '2025-03-26', 'capabilities': {},
                                'clientInfo': {'name': 'avatar-sample', 'version': '1'}})
        self.send({'method': 'notifications/initialized'})

    def send(self, message):
        self.process.stdin.write(json.dumps({'jsonrpc': '2.0', **message}) + '\n')
        self.process.stdin.flush()

    def rpc(self, method, params):
        self.request_id += 1
        self.send({'id': self.request_id, 'method': method, 'params': params})
        while True:
            line = self.process.stdout.readline()
            if not line:
                raise RuntimeError('FashionCraft exited')
            reply = json.loads(line)
            if reply.get('id') == self.request_id:
                if 'error' in reply:
                    raise RuntimeError(reply['error'])
                return reply['result']

    def __call__(self, tool, **arguments):
        result = self.rpc('tools/call', {'name': tool, 'arguments': arguments})
        text = '\n'.join(part.get('text', '') for part in result['content'])
        if result.get('isError'):
            raise RuntimeError(text[:500])
        return text

    def close(self):
        self.process.stdin.close()
        self.process.wait(10)


def build(fc, male, parameters, name):
    """parameters: values in the order of PARAMETERS. Saves the avatar as a project called name."""
    fc('avatar_maker', make=True, start='typical', sex='male' if male else 'female', height_cm=float(parameters[0]),
       weight=float(parameters[1]), muscle=float(parameters[2]),
       measures=dict(zip(SLIDERS, map(float, parameters[3:]))))
    fc('save_project', name=name, overwrite=True)


def read_avatar(folder):
    """Mesh and joint landmarks (in metres) from a saved project's assets folder."""
    mesh = trimesh.load(glob.glob(f'{folder}/*.obj')[0], force='mesh', process=False)
    mesh.merge_vertices()
    with open(glob.glob(f'{folder}/*.measurements.json')[0]) as f:
        landmarks = json.load(f)['landmarks']
    return mesh, {key[6:]: np.array(value) for key, value in landmarks.items()}


def without_arms(mesh, joints):
    """Mask of the faces of the trunk. All avatars share one mesh, so one avatar is enough to assign the arms."""
    centres = mesh.triangles_center.copy()
    centres[:, 0] = abs(centres[:, 0])
    shoulder, elbow, hand = joints['l-shoulder'], joints['l-elbow'], joints['l-hand']
    arm = np.zeros(len(centres), bool)
    for start, end, margin, radius in ((shoulder, elbow, .035, .085), (elbow, hand, -.05, .09)):
        direction = (end - start) / np.linalg.norm(end - start)
        along = (centres - start) @ direction
        distance = np.linalg.norm(centres - start - along[:, None] * direction, axis=1)
        arm |= (along > margin) & (distance < radius)
    return ~(arm | (centres[:, 0] > elbow[0] - .02))


def measure(mesh, joints, trunk_faces):
    """Measurements of an avatar in cm, with the same definitions as in the app. Order as MEASURES."""
    trunk = trimesh.Trimesh(mesh.vertices, mesh.faces[trunk_faces], process=False)
    up = np.array([0, 1., 0])

    def girth(shape, origin, normal, radius, select):
        section = shape.section(plane_origin=origin, plane_normal=normal)
        if section is None:
            return np.nan
        normal = normal / np.linalg.norm(normal)
        a = np.cross(normal, [0, 0, 1.]) if abs(normal[2]) < .9 else np.array([1., 0, 0])
        a /= np.linalg.norm(a)
        b = np.cross(normal, a)
        if select == 'all':
            # Open at the arm holes, so all points of the section are used.
            points = np.array(section.vertices) - origin
            rings = [np.c_[points @ a, points @ b]]
        else:
            rings = [np.c_[(e - origin) @ a, (e - origin) @ b] for e in section.discrete if len(e) > 3]
            rings = [q for q in rings if np.hypot(*q.T).max() < radius and q[:, 0].min() < 0 < q[:, 0].max()]
        return max((ConvexHull(q).area * 100 for q in rings), default=np.nan)

    height = np.ptp(mesh.vertices[:, 1])
    floor = mesh.vertices[:, 1].min()
    fractions = np.arange(.48, .775, .005)
    girths = np.array([girth(trunk, np.array([0, floor + t * height, 0]), up, 1, 'all') for t in fractions])

    def extreme(low, high, pick):
        inside = np.flatnonzero((fractions >= low) & (fractions <= high))
        i = inside[pick(girths[inside])]
        return girths[i], fractions[i] * height * 100

    waist, waist_height = extreme(.57, .69, np.argmin)
    hip, hip_height = extreme(.48, .56, np.argmax)
    bust, _ = extreme(.69, .755, np.argmax)
    navel = np.interp(.602, fractions, girths)

    def has_crossing(t):
        section = trunk.section(plane_origin=[0, floor + t * height, 0], plane_normal=up)
        return section is not None and any(e[:, 0].min() < -.004 and e[:, 0].max() > .004 for e in section.discrete)

    inseam = next((t for t in np.arange(.40, .56, .0025) if has_crossing(t)), np.nan) * height * 100

    def distance(a, b):
        return np.linalg.norm(joints[a] - joints[b]) * 100

    def limb(a, b, ts, pick, radius):
        values = [girth(mesh, joints[a] + t * (joints[b] - joints[a]), joints[b] - joints[a], radius, 'ring')
                  for t in ts]
        return pick([v for v in values if np.isfinite(v)] or [np.nan])

    neck_axis = joints['head'] - joints['neck']
    return [height * 100, bust, waist, navel, hip,
            limb('l-upper-leg', 'l-knee', [.25, .3], max, .16),
            limb('l-upper-leg', 'l-knee', [1], max, .12),
            limb('l-knee', 'l-ankle', np.linspace(.15, .5, 6), max, .12),
            limb('l-knee', 'l-ankle', np.linspace(.65, .95, 6), min, .1),
            limb('l-shoulder', 'l-elbow', [.5, .6], max, .12),
            limb('l-elbow', 'l-hand', [.92, .97], min, .07),
            girth(trunk, joints['neck'] + .3 * neck_axis, neck_axis, .17, 'ring'),
            distance('l-shoulder', 'r-shoulder'), distance('l-shoulder', 'l-elbow'), distance('l-elbow', 'l-hand'),
            inseam, (joints['l-knee'][1] - floor) * 100, waist_height, hip_height,
            (joints['neck'][1] - floor) * 100, abs(mesh.volume) * 1000]


def base_avatar(fc, folder):
    """Slim avatar with arms held out, on which the arm faces are unambiguous."""
    build(fc, True, np.r_[178, .3, .37, np.zeros(len(SLIDERS))], 'base')
    assets = glob.glob(f'{folder}/base.json.assets')[0]
    trunk = without_arms(*read_avatar(assets))
    shutil.rmtree(f'{folder}/base.json.assets')
    return trunk


def run(job):
    """One worker: builds and measures count avatars. job is (worker number, count, work dir)."""
    number, count, work_dir = job
    rng = np.random.default_rng(number)
    folder = f'{work_dir}/p{number}'
    shutil.rmtree(folder, ignore_errors=True)
    os.makedirs(folder)
    fc = FashionCraft(folder)
    trunk = base_avatar(fc, folder)
    inputs, measures = [], []
    for i in range(count):
        male = (number + i) % 2 == 0
        parameters = np.r_[rng.normal(178 if male else 165, 9), rng.uniform(.05, 1), rng.uniform(.2, .75),
                           np.clip(rng.normal(0, .5, len(SLIDERS)), -1, 1)]
        parameters[0] = np.clip(parameters[0], 145, 208)
        try:
            build(fc, male, parameters, 'x')
            measures.append(measure(*read_avatar(glob.glob(f'{folder}/x.json.assets')[0]), trunk))
            inputs.append(np.r_[male, parameters])
        except Exception as error:
            print(number, i, str(error)[:200], flush=True)
        shutil.rmtree(f'{folder}/x.json.assets', ignore_errors=True)
    fc.close()
    shutil.rmtree(folder, ignore_errors=True)
    return inputs, measures


if __name__ == '__main__':
    work_dir, count = sys.argv[1], int(sys.argv[2]) * 2
    workers = 6
    lock = Path(work_dir) / 'running.lock'  # two runs in the same folder would overwrite each other's avatars
    if lock.exists():
        sys.exit(f'{lock} exists: another run is active, or one was aborted. Check the processes, then delete it.')
    lock.touch()
    with ProcessPoolExecutor(workers) as pool:
        results = list(pool.map(run, [(i, count // workers, work_dir) for i in range(workers)]))
    X = np.array([x for r in results for x in r[0]])
    Y = np.array([y for r in results for y in r[1]])
    np.savez(f'{work_dir}/avatars.npz', X=X, Y=Y)
    lock.unlink()
    print(len(X), 'avatars')
    for i, name in enumerate(MEASURES):
        print(f'{name:17} missing {np.isnan(Y[:, i]).sum():4}  mean m {np.nanmean(Y[X[:, 0] == 1, i]):6.1f}'
              f'  f {np.nanmean(Y[X[:, 0] == 0, i]):6.1f}')
