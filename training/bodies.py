# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "pandas", "scipy", "pillow"]
# ///
"""Silhouettes and tape-style circumferences from the registered bodies of NOMO-3d-4K (Zenodo 5172083).

Two steps:

  uv run training/bodies.py bodies <nomo-dir> <out.npz> [limit]
      <nomo-dir> must contain nicp.zip (caesar6449v_nicp_fits.zip from Zenodo, renamed).
      Per body: front and side edges as in edges.py, weight from the volume, and circumferences as a taut tape
      measures them (convex hull of horizontal slices, arms left out).

  uv run training/bodies.py measurements <mat-dir> <out.csv>
      <mat-dir> is the unpacked bodymeasurement_mat.zip (folders male/ and female/ with one .mat file per body).
      Writes the garment measurements (in mm) as one table, indexed by body name, with a boolean column m for male.
"""
import argparse
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.io
from PIL import Image, ImageDraw
from scipy.spatial import ConvexHull

RENDER_HEIGHT = 720  # pixel height of the rendered silhouette
ROWS = 120  # rows per view, as in edges.py


def read_obj(data):
    """Vertices (n, 3) and triangle indices (m, 3, zero based) from the bytes of an OBJ file."""
    vertices, faces = [], []
    for line in data.decode().splitlines():
        if line.startswith('v '):
            vertices.append(line.split()[1:4])
        elif line.startswith('f '):
            faces.append([int(token.split('/')[0]) - 1 for token in line.split()[1:4]])
    return np.array(vertices, float), np.array(faces)


def render_mask(vertices, faces, angle, distance=2.6, camera_height=.95):
    """Pinhole camera at hip height, body turned about the vertical axis. +90 degrees: face to the right."""
    cos, sin = np.cos(angle), np.sin(angle)
    x = vertices[:, 0] * cos + vertices[:, 2] * sin
    y = vertices[:, 1]
    z = -vertices[:, 0] * sin + vertices[:, 2] * cos
    depth = distance - z
    px, py = x / depth, (camera_height - y) / depth
    scale = RENDER_HEIGHT / np.ptp(py)
    points = np.c_[(px - px.min()) * scale + 6, (py - py.min()) * scale + 6]
    image = Image.new('L', (int(np.ptp(px) * scale) + 12, RENDER_HEIGHT + 12))
    draw = ImageDraw.Draw(image)
    for triangle in points[faces]:
        draw.polygon([tuple(point) for point in triangle], fill=255)
    return np.array(image) > 127


def run_bounds(row):
    change = np.diff(np.r_[0, row.astype(int), 0])
    return np.flatnonzero(change == 1), np.flatnonzero(change == -1)


def edges_from_mask(mask):
    """Edge profile (4, ROWS) of a rendered mask. Same four channels as edges.extract_edges.

    The rows are averaged with plain differences of the cumulative sums, which is enough for rendered masks.
    """
    occupied = np.flatnonzero(mask.any(1))
    top, bottom = occupied[0], occupied[-1] + 1
    height = bottom - top
    centres = []
    for row in mask[top + int(.4 * height):top + int(.5 * height)]:
        starts, ends = run_bounds(row)
        widest = np.argmax(ends - starts)
        centres.append((starts[widest] + ends[widest]) / 2)
    axis = np.median(centres)

    per_row = []
    for row in mask[top:bottom]:
        starts, ends = run_bounds(row)
        widths = ends - starts
        around_axis = np.flatnonzero((starts <= axis) & (axis < ends))
        if len(around_axis):
            left = axis - starts[around_axis[0]]
            right = ends[around_axis[0]] - axis
        else:
            left, right = 0, 0
        near_axis = widths[abs((starts + ends) / 2 - axis) < .16 * height].sum()
        per_row.append([left, right, near_axis, widths.sum()])
    cumulative = np.vstack([np.zeros(4), np.cumsum(np.array(per_row) / height, 0)])
    pixel = np.arange(height + 1)
    grid = np.linspace(0, height, ROWS + 1)
    channels = [np.diff(np.interp(grid, pixel, cumulative[:, j])) / np.diff(grid) for j in range(4)]
    return np.stack(channels).astype('float32')


def horizontal_slice(vertices, faces, height):
    """Points (x, z) where the triangle edges cross the horizontal plane at the given height."""
    offset = vertices[:, 1] - height
    points = []
    for first, second in ((0, 1), (1, 2), (2, 0)):
        p, q = faces[:, first], faces[:, second]
        crossing = offset[p] * offset[q] < 0
        t = offset[p[crossing]] / (offset[p[crossing]] - offset[q[crossing]])
        point = vertices[p[crossing]] + t[:, None] * (vertices[q[crossing]] - vertices[p[crossing]])
        points.append(point[:, [0, 2]])
    return np.vstack(points)


def tape_circumference(points):
    """Perimeter of the convex hull in cm (a taut tape), NaN if the slice has too few points."""
    return ConvexHull(points).area * 100 if len(points) > 8 else np.nan


def trunk_faces(archive, names):
    """Boolean mask of the faces that do not belong to an arm.

    All bodies share one mesh. It is enough to decide once, on the average of 40 bodies, which faces are arm.
    """
    normalised = []
    for name in names[:40]:
        vertices, faces = read_obj(archive.read(name))
        vertices[:, 1] -= vertices[:, 1].min()
        vertices[:, 0] -= np.median(vertices[:, 0])
        normalised.append(vertices / vertices[:, 1].max())
    mean = np.mean(normalised, 0)
    centres = mean[faces].mean(1)  # faces of the last body: identical topology for all
    centres[:, 0] = abs(centres[:, 0])
    hand = mean[abs(mean[:, 0]) > np.quantile(abs(mean[:, 0]), .99)]
    hand_point = np.array([abs(hand[:, 0]).mean(), hand[:, 1].mean(), hand[:, 2].mean()])
    shoulder_z = np.median(mean[(abs(mean[:, 0]) < .12) & (mean[:, 1] > .78) & (mean[:, 1] < .82), 2])
    shoulder = np.array([.105, .80, shoulder_z])
    direction = (hand_point - shoulder) / np.linalg.norm(hand_point - shoulder)
    along = (centres - shoulder) @ direction
    radius = np.linalg.norm(centres - shoulder - along[:, None] * direction, axis=1)
    is_arm = (along > .03) & (radius < .055 + .05 * np.clip(along, 0, 1)) & (centres[:, 0] > .115)
    return ~is_arm


_worker = {}  # per worker process: open archive and the trunk face mask


def measure_body(job):
    """All values of one body (a dict). job is (obj name inside nicp.zip, nomo dir)."""
    name, nomo_dir = job
    if 'trunk' not in _worker:
        _worker['archive'] = zipfile.ZipFile(Path(nomo_dir) / 'nicp.zip')
        _worker['trunk'] = trunk_faces(_worker['archive'], [n for n in _worker['archive'].namelist()
                                                            if n.endswith('.obj')])
    vertices, faces = read_obj(_worker['archive'].read(name))
    vertices[:, 1] -= vertices[:, 1].min()
    height = vertices[:, 1].max()
    vertices[:, 0] -= np.median(vertices[:, 0])
    trunk = faces[_worker['trunk']]

    a, b, c = vertices[faces[:, 0]], vertices[faces[:, 1]], vertices[faces[:, 2]]
    volume = abs(np.einsum('ij,ij->i', a, np.cross(b, c)).sum() / 6) * 1000  # litres, about kg

    fractions = np.arange(.46, .775, .005)  # slice heights as a fraction of the body height
    girth = np.array([tape_circumference(horizontal_slice(vertices, trunk, t * height)) for t in fractions])

    def between(low, high):
        return np.flatnonzero((fractions >= low) & (fractions <= high))

    waist_range, hip_range, bust_range = between(.57, .68), between(.50, .56), between(.69, .76)
    edges = np.concatenate([edges_from_mask(render_mask(vertices, faces, 0)),
                            edges_from_mask(render_mask(vertices, faces, np.pi / 2))])
    return dict(name=Path(name).stem, height_cm=height * 100, volume=volume, edges=edges,
                waist=girth[waist_range].min(), waist_t=fractions[waist_range][girth[waist_range].argmin()],
                navel=np.interp(.602, fractions, girth),
                hip=girth[hip_range].max(), hip_t=fractions[hip_range][girth[hip_range].argmax()],
                bust=girth[bust_range].max(), bust_t=fractions[bust_range][girth[bust_range].argmax()])


def run_bodies(nomo_dir, out_path, limit):
    names = [n for n in zipfile.ZipFile(Path(nomo_dir) / 'nicp.zip').namelist() if n.endswith('.obj')]
    if limit is not None:
        names = names[:limit]
    with ProcessPoolExecutor(7) as pool:
        results = list(pool.map(measure_body, [(name, str(nomo_dir)) for name in names], chunksize=20))
    np.savez(out_path, **{key: np.array([r[key] for r in results]) for key in results[0]})
    print(len(results))
    for key in results[0]:
        if key not in ('name', 'edges'):
            values = [r[key] for r in results]
            print(key, np.nanmedian(values).round(2), 'missing', int(np.isnan(values).sum()))


def run_measurements(mat_dir, out_path):
    """One row per .mat file. Scalar fields only (the joints and landmarks tables are skipped)."""
    rows = {}
    for path in sorted(Path(mat_dir).rglob('*.mat')):
        content = scipy.io.loadmat(path, squeeze_me=True, struct_as_record=False)
        record = [value for key, value in content.items() if not key.startswith('_')][0]
        row = {field: getattr(record, field) for field in record._fieldnames
               if np.ndim(getattr(record, field)) == 0}
        row['m'] = path.parent.name == 'male'
        rows[path.stem] = row
    table = pd.DataFrame.from_dict(rows, orient='index')
    table.index.name = 'id'
    table.to_csv(out_path)
    print(len(table), 'bodies,', table.shape[1] - 1, 'measurements')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(dest='command', required=True)
    bodies = commands.add_parser('bodies')
    bodies.add_argument('nomo_dir')
    bodies.add_argument('out')
    bodies.add_argument('limit', nargs='?', type=int)
    measurements = commands.add_parser('measurements')
    measurements.add_argument('mat_dir')
    measurements.add_argument('out')
    args = parser.parse_args()
    if args.command == 'bodies':
        run_bodies(args.nomo_dir, args.out, args.limit)
    else:
        run_measurements(args.mat_dir, args.out)
