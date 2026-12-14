# /// script
# requires-python = ">=3.12"
# dependencies = ["torch", "numpy", "pandas", "pillow"]
# ///
"""Shared building blocks for the silhouette network: BodyM loading, edge extraction and the conv net.

Not run directly. train.py imports it.

Per view the network sees 120 rows over the body height. Each row has 4 values, given as a fraction of the body
height and measured from the body axis:
  0. distance from the axis to the left edge of the run around the axis
  1. distance from the axis to the right edge of that run
  2. sum of all runs close to the axis
  3. sum of all runs
The same rules are implemented in the browser app (src/outline.ts). Keep both in sync.
"""
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
import torch.nn.functional as F
from PIL import Image

ROWS = 120  # rows per view
VIEWS = 4  # front, oblique from the front, side, oblique from the back, in this order: 0, 90, 45, 135 degrees
BODYM_TARGETS = ['chest', 'waist', 'hip', 'thigh', 'calf', 'ankle', 'bicep', 'forearm', 'wrist', 'arm-length',
                 'leg-length', 'shoulder-breadth', 'shoulder-to-crotch']


def run_bounds(row):
    """Start and end index of every run of True values in a boolean row."""
    change = np.diff(np.r_[0, row.astype(int), 0])
    return np.flatnonzero(change == 1), np.flatnonzero(change == -1)


def extract_edges(mask_path):
    """Edge profile (4, ROWS) of one silhouette mask, or None if the mask is unusable (cut-off feet, no body)."""
    mask = np.array(Image.open(mask_path).convert('L')) > 127
    occupied = np.flatnonzero(mask.any(1))
    top, bottom = occupied[0], occupied[-1] + 1
    height = bottom - top
    if height < 200 or bottom >= mask.shape[0] - 1:
        return None

    # Body axis: median centre of the widest run in the rows between 40 % and 50 % of the height.
    centres = []
    for row in mask[top + int(.4 * height):top + int(.5 * height)]:
        starts, ends = run_bounds(row)
        if len(starts):
            widest = np.argmax(ends - starts)
            centres.append((starts[widest] + ends[widest]) / 2)
    if not centres:
        return None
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
    per_row = np.array(per_row) / height

    # Average over the height of one output row, against pixel steps.
    centre = (np.arange(ROWS) + .5) / ROWS * height - .5
    row_height = height / ROWS
    cumulative = np.vstack([np.zeros(4), np.cumsum(per_row, 0)])
    pixel = np.arange(height + 1)
    lower = np.clip(centre + .5 - row_height / 2, 0, height)
    upper = np.clip(centre + .5 + row_height / 2, 0, height)
    channels = []
    for j in range(4):
        channels.append((np.interp(upper, pixel, cumulative[:, j]) - np.interp(lower, pixel, cumulative[:, j]))
                        / (upper - lower))
    return np.stack(channels).astype('float32')


def extract_pair(job):
    """Front and side edges (8, ROWS) of one photo. A missing view becomes NaN. None if both are missing."""
    split, photo_id, data_dir = job
    front = extract_edges(Path(data_dir) / f'bodym/{split}/mask/{photo_id}.png')
    side = extract_edges(Path(data_dir) / f'bodym/{split}/mask_left/{photo_id}.png')
    if front is None and side is None:
        return None
    if front is None:
        front = np.full((4, ROWS), np.nan)
    if side is None:
        side = np.full((4, ROWS), np.nan)
    return np.concatenate([front, side]).astype('float32')


def load_split(split, data_dir, cache_dir):
    """Edge profiles and metadata of one BodyM split ('train', 'testA' or 'testB').

    Returns (edges, table). edges has shape (photos, 8, ROWS), front then side. The extraction is cached in
    cache_dir/<split>_edges.npz.
    """
    data_dir, cache_dir = Path(data_dir), Path(cache_dir)
    cache = cache_dir / f'{split}_edges.npz'
    photos = pd.read_csv(data_dir / f'bodym/{split}/subject_to_photo_map.csv')
    if not cache.exists():
        jobs = [(split, photo_id, str(data_dir)) for photo_id in photos.photo_id]
        with ProcessPoolExecutor(6) as pool:
            pairs = list(pool.map(extract_pair, jobs, chunksize=40))
        kept = [i for i, pair in enumerate(pairs) if pair is not None]
        np.savez(cache, edges=np.stack([pairs[i] for i in kept]), kept=kept)
    stored = np.load(cache)
    edges, kept = stored['edges'], stored['kept']
    if split != 'train':
        # The app always sees both views completely.
        complete = np.isfinite(edges).all((1, 2))
        edges, kept = edges[complete], kept[complete]
    table = (photos.iloc[kept]
             .merge(pd.read_csv(data_dir / f'bodym/{split}/hwg_metadata.csv'), on='subject_id')
             .merge(pd.read_csv(data_dir / f'bodym/{split}/measurements.csv'), on='subject_id'))
    return edges, table


def consistent(table):
    """True where stated height and height in the 3D scan agree.

    Otherwise photo, stated values and measurements do not belong to the same person (for example 155.5 against
    185.9 cm).
    """
    return (abs(table.height - table.height_cm - 1.) < 6).values


def stature_features(table):
    """Features from height, weight and sex: [1, H, male, sqrt(W/H), W, H*male, W*male]."""
    height = table.height_cm.values
    weight = table.weight_kg.values
    male = (table.gender == 'male').values * 1.
    return np.column_stack([np.ones(len(table)), height, male, np.sqrt(weight / height), weight, height * male,
                            weight * male])


class Net(nn.Module):
    """1D conv net over 16 edge channels (views at 0, 45, 90 and 135 degrees, 4 each) plus 6 stature inputs.

    Two heads: BodyM scan measurements and NOMO tape-style measurements. The app uses the NOMO head.
    """

    def __init__(self, nomo_outputs, width=48):
        super().__init__()
        self.stem = nn.Conv1d(4 * VIEWS, width, 7, padding=3)
        self.down = nn.ModuleList(nn.Conv1d(width, width, 5, stride=2, padding=2) for _ in range(3))
        self.res = nn.ModuleList(nn.Conv1d(width, width, 3, padding=1) for _ in range(3))
        self.norms = nn.ModuleList(nn.BatchNorm1d(width) for _ in range(7))
        self.hidden = nn.Linear(width * 15 + 6, 128)
        self.dropout = nn.Dropout(.3)
        self.bodym_head = nn.Linear(134, len(BODYM_TARGETS))
        self.nomo_head = nn.Linear(134, nomo_outputs)

    def features(self, x, stature):
        """Shared trunk. Returns the 134 values (128 hidden + 6 stature inputs) that feed the heads."""
        x = F.relu(self.norms[0](self.stem(x)))
        for i, (down, res) in enumerate(zip(self.down, self.res)):
            x = F.relu(self.norms[1 + i](down(x)))
            x = F.relu(x + self.norms[4 + i](res(x)))
        hidden = F.relu(self.hidden(self.dropout(torch.cat([x.flatten(1), stature], 1))))
        return torch.cat([hidden, stature], 1)

    def forward(self, x, stature):
        features = self.features(x, stature)
        return self.bodym_head(features), self.nomo_head(features)


def perturb(x, strength):
    """Training augmentation for another camera and another segmentation model, for a pair of views.

    Width and height squeezed, edge further out or in, uneven edge, person leaning, mirrored (front view only).
    x has shape (batch, 8, ROWS). strength scales all noise.
    """
    count, device = len(x), x.device

    def normal(*shape):
        return torch.randn(*shape, device=device)

    views = []
    for view in range(2):
        q = x[:, 4 * view:4 * view + 4]
        position = (torch.linspace(-1, 1, ROWS, device=device)[None] * (1 + normal(count, 1) * .012 * strength)
                    + normal(count, 1) * .01 * strength)
        grid = torch.stack([position, torch.zeros_like(position)], 2)[:, None]
        q = F.grid_sample(q[:, :, None], grid, align_corners=True, padding_mode='border')[:, :, 0]
        present = (q[:, :2] > .004).float()
        shift = normal(count, 1, 1) * .0025 * strength
        rough = F.avg_pool1d(normal(count, 2, ROWS), 5, 1, 2) * .004 * strength
        lean = (normal(count, 1, 1) * .006 * strength) * torch.linspace(-1, 1, ROWS, device=device)
        lean_both = torch.cat([lean.expand(count, 1, ROWS), -lean.expand(count, 1, ROWS)], 1)
        left_right = (q[:, :2] + (shift + rough + lean_both) * present) * (1 + normal(count, 1, 1) * .02 * strength)
        if view == 0:
            left_right = torch.where(torch.rand(count, 1, 1, device=device) < .5, left_right.flip(1), left_right)
        sums = (q[:, 2:] + 2 * shift).clamp(min=0) * (1 + normal(count, 1, 1) * .02 * strength)
        views += [left_right.clamp(min=0), sums]
    return torch.cat(views, 1)


def handle_missing_views(x, raw):
    """A view that was not recorded or has its feet cut off is missing (NaN in raw).

    It is set to the average, which is 0 after normalising. x is the normalised batch, raw the batch before NaNs
    were removed.
    """
    present = (~torch.isnan(raw[:, ::4, 0])).float()
    return x * present.repeat_interleave(4, 1)[:, :, None]
