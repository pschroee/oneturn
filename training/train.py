# /// script
# requires-python = ">=3.12"
# dependencies = ["torch", "numpy", "pandas", "pillow"]
# ///
"""Trains the silhouette networks of the app.

  uv run training/train.py <bodym-dir> <work-dir> <nomo-dir> <epochs> <seeds> <weight-noise | none>

  <bodym-dir>  contains bodym/{train,testA,testB} (see README.md)
  <work-dir>   cache of the edge extraction, and the output (height_only.pt or weighed.pt)
  <nomo-dir>   bodies.npz, measurements.csv (both from bodies.py), names.json (from split.py), app*.jsonl (from gap.mjs)
  none         the network never sees the weight. Otherwise: how wrong the stated weight may be (standard deviation, kg)

Three sources: photos (BodyM), registered bodies with garment measurements (NOMO-3d-4K), and the same bodies as the
app's own person detection sees them. The last one matters most: that detection draws the outline differently from a
perfect silhouette, at the hips from the side for example about 1.5 cm narrower.

400 NOMO bodies and the BodyM sets testA and testB are never seen by the networks.
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch
import torch.nn as nn
import torch.nn.functional as F

import edges as E

TARGETS = ['bust', 'waist', 'belly', 'hip', 'thigh', 'knee', 'calf', 'ankle', 'upper_arm', 'wrist', 'underbust',
           'neck', 'shoulder_width', 'inseam', 'waist_height', 'weight']

# Fixed correction in cm (women, men) so that the values match a tape measure.
#
# Both training sources are 3D scans: BodyM measurements come from a scan, NOMO bodies are registered scans whose
# circumferences are cut from the scan surface. A scan does not measure exactly what a tape does (posture, legs
# apart, skin and clothing, definition of the landmark).
# The offsets were found with models that use only height, weight and sex. Their predictions were compared with
# people measured by hand with a tape at 50 to 110 kg, from NHANES (hip, upper arm) and ANSUR II (hip, bust,
# ankle, inseam). The difference is "scan model minus tape", and the offset below removes it.
#   hip:       both sources agree.
#   inseam:    scans have the legs apart, so the scan crotch point sits lower. The offset is positive.
#   bust:      only ANSUR shows it (+4.8 women / +4.5 men). Soldiers are leaner than the general population at the
#              same weight, so only about a third of it is used (-1.5).
#   ankle, upper arm: sizeable offsets, in both sources.
# Targets that are not listed get no correction. export.py writes this table to the app, which adds it to the
# estimate (it is not part of the training).
TAPE_OFFSET = {'hip': (-.6, -2.8), 'upper_arm': (-1.4, -1.0), 'ankle': (-4., -4.6), 'inseam': (3., 4.4),
               'bust': (-1.5, -1.5)}

# Targets that count three times in the NOMO loss.
IMPORTANT = ('bust', 'waist', 'belly', 'hip')

# Targets compared with the tape measurements of the BodyM photos (names as in TARGETS), and the BodyM columns
# they are compared with (the last column is the sex).
PHOTO_TARGETS = ['bust', 'belly', 'hip', 'thigh', 'calf', 'upper_arm']
PHOTO_COLUMNS = ['chest', 'waist', 'hip', 'thigh', 'calf', 'bicep', 'gender']


def pick_device():
    if torch.backends.mps.is_available():
        return 'mps'
    if torch.cuda.is_available():
        return 'cuda'
    return 'cpu'


def load_nomo(nomo_dir):
    """Edges, stature table and tape-style measurements (in cm) of the NOMO bodies."""
    bodies = np.load(nomo_dir / 'bodies.npz')
    table = pd.read_csv(nomo_dir / 'measurements.csv', index_col='id').loc[bodies['name']]
    male = table.m.values

    def cm(column):
        return table[column].values / 10

    targets = np.column_stack([
        np.where(male, cm('CHEST_Circ'), cm('BUST_Circ')), bodies['waist'], bodies['navel'], bodies['hip'],
        cm('Thigh_Circ'), cm('Knee_Circ'), cm('Calf_Circ'), cm('Ankle_Circ'), cm('Bicep_Circ'), cm('Wrist_Circ'),
        cm('Underbust_Circ'), cm('NeckBase_Circ'), cm('Shoulder_to_Shoulder'), cm('Inseam'),
        bodies['waist_t'] * bodies['height_cm']])
    stature = pd.DataFrame({'height_cm': bodies['height_cm'], 'weight_kg': bodies['volume'] * 1.0,
                            'gender': np.where(male, 'male', 'female')})
    return bodies['edges'], stature, targets


def load_app_outlines(nomo_dir, names):
    """What the app's person detection made of the bodies: (bodies, 16, ROWS), NaN where a view is missing."""
    index = {name: i for i, name in enumerate(names)}
    outlines = np.full((len(names), 4 * E.VIEWS, E.ROWS), np.nan, 'float32')
    for path in sorted(nomo_dir.glob('app*.jsonl')):
        for line in path.open():
            body = json.loads(line)
            for view, values in zip((0, 2, 1, 3), body['views']):  # gap.mjs writes 0, 45, 90, 135 degrees
                if values is not None:
                    outlines[index[body['name']], 4 * view:4 * view + 4] = np.array(values).reshape(4, E.ROWS)
    return outlines


def with_empty_obliques(edges):
    """Front and side only: the two oblique views are missing."""
    return np.concatenate([edges, np.full((len(edges), 8, E.ROWS), np.nan, 'float32')], 1)


def typical_weight(height):
    """Stands in for an unknown weight: a body mass index of 24.5"""
    return 24.5 * (height / 100) ** 2


def features(height, weight, male, lib=np):
    """[1, H, male, sqrt(W/H), W, H*male, W*male]"""
    stack = np.column_stack if lib is np else lambda columns: torch.stack(columns, 1)
    return stack([height * 0 + 1, height, male, lib.sqrt(weight / height), weight, height * male, weight * male])


def robust_baseline(x, y):
    """Linear baseline. Measurement errors in the data (above 5 spreads) are ignored. Returns weights and spreads."""
    weights, spreads = [], []
    for j in range(y.shape[1]):
        usable = keep = np.isfinite(y[:, j])
        for _ in range(3):
            w = np.linalg.lstsq(x[keep], y[keep, j], rcond=None)[0]
            residual = y[:, j] - x @ w
            spread = 1.48 * np.nanmedian(abs(residual[keep]))
            keep = usable & (abs(residual) < 5 * spread)
        weights.append(w)
        spreads.append(spread)
    return np.array(weights).T, np.array(spreads)


def person_columns(table):
    return (table.height_cm.values.astype(float), table.weight_kg.values.astype(float),
            (table.gender == 'male').values * 1.)


def summary(errors, targets):
    """Mean / 97 % of the absolute error and the median error per target"""
    parts = []
    for j, target in enumerate(targets):
        e = errors[np.isfinite(errors[:, j]), j]
        parts.append(f'{target} {abs(e).mean():.2f}/{np.quantile(abs(e), .97):.1f}({np.median(e):+.1f})')
    return '  '.join(parts)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    for name in ('bodym_dir', 'work_dir', 'nomo_dir'):
        parser.add_argument(name, type=Path)
    parser.add_argument('epochs', type=int)
    parser.add_argument('seeds', type=int)
    parser.add_argument('weight_noise')
    args = parser.parse_args()
    unknown_weight = args.weight_noise == 'none'
    noise = 0 if unknown_weight else float(args.weight_noise)
    device = pick_device()

    def tensor(a):
        return torch.tensor(np.asarray(a), dtype=torch.float32, device=device)

    bodym_edges, bodym = E.load_split('train', args.bodym_dir, args.work_dir)
    consistent = E.consistent(bodym)
    bodym_edges, bodym = with_empty_obliques(bodym_edges[consistent]), bodym[consistent].reset_index(drop=True)
    nomo_edges, nomo, nomo_y = load_nomo(args.nomo_dir)
    nomo_edges, nomo_y = with_empty_obliques(nomo_edges), np.column_stack([nomo_y, nomo.weight_kg])
    names = np.load(args.nomo_dir / 'bodies.npz')['name'].astype(str)
    app_edges = load_app_outlines(args.nomo_dir, names)
    seen_by_app = np.isfinite(app_edges[:, 0, 0]) | np.isfinite(app_edges[:, 4, 0])
    held_out = np.isin(names, json.loads((args.nomo_dir / 'names.json').read_text())['test'])
    train_nomo = np.flatnonzero(~held_out)
    bodym_y = bodym[E.BODYM_TARGETS].values

    # Baselines from height, weight and sex, fitted with the same uncertainty about the weight as the network
    rng = np.random.default_rng(0)

    def stated_weight(height, weight):
        return typical_weight(height) if unknown_weight else np.clip(weight + rng.normal(0, noise, len(weight)), 35, None)

    def baseline(table, y):
        height, weight, male = person_columns(table)
        x = np.concatenate([features(height, stated_weight(height, weight), male) for _ in range(6)])
        x = x[:, :3] if unknown_weight else x  # without the weight, only height and sex carry information
        weights, spreads = robust_baseline(x, np.tile(y, (6, 1)))
        return np.vstack([weights, np.zeros((7 - len(weights), y.shape[1]))]), spreads

    bodym_base, bodym_spread = baseline(bodym, bodym_y)
    base, spread = baseline(nomo[~held_out], nomo_y[~held_out])
    stature_base, _ = robust_baseline(features(*person_columns(nomo))[~held_out], nomo_y[~held_out])
    stature = features(*person_columns(nomo))[:, 1:]
    mean, std = stature.mean(0), stature.std(0)
    edge_mean, edge_std = np.nanmean(app_edges, (0, 2), keepdims=True), np.nanstd(app_edges, (0, 2), keepdims=True)

    b_edges, n_edges, a_edges = tensor(bodym_edges), tensor(nomo_edges), tensor(app_edges)
    b_person, n_person = [tensor(c) for c in person_columns(bodym)], [tensor(c) for c in person_columns(nomo)]
    b_y, n_y = tensor(np.nan_to_num(bodym_y)), tensor(np.nan_to_num(nomo_y))
    b_known, n_known = tensor(np.isfinite(bodym_y)), tensor(np.isfinite(nomo_y))
    b_base, n_base, b_spread, n_spread = tensor(bodym_base), tensor(base), tensor(bodym_spread), tensor(spread)
    t_mean, t_std, e_mean, e_std = tensor(mean), tensor(std), tensor(edge_mean), tensor(edge_std)
    app_mask = torch.tensor(seen_by_app, device=device)
    b_weight = tensor([3, 3, 3] + [1] * 10)
    n_weight = tensor([3 if target in IMPORTANT else 1 for target in TARGETS])
    photo_tests = {split: E.load_split(split, args.bodym_dir, args.work_dir) for split in ('testA', 'testB')}
    nets, predictions = [], {}

    def perturb(x, strength):
        return torch.cat([E.perturb(x[:, :8], strength), E.perturb(x[:, 8:], strength)], 1)

    batch, steps = 96, len(train_nomo) // 96
    for seed in range(args.seeds):
        torch.manual_seed(seed)
        rng_seed = np.random.default_rng(seed)
        net = E.Net(len(TARGETS)).to(device)
        optimizer = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=.08)
        schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, total_steps=args.epochs * steps)
        ema = torch.optim.swa_utils.AveragedModel(
            net, multi_avg_fn=torch.optim.swa_utils.get_ema_multi_avg_fn(.998), use_buffers=True)
        for _ in range(args.epochs):
            net.train()
            nomo_order = torch.tensor(rng_seed.permutation(train_nomo), device=device)
            bodym_order = torch.tensor(rng_seed.integers(0, len(b_edges), steps * batch), device=device)
            for step in range(steps):
                bi = bodym_order[step * batch:(step + 1) * batch]
                ni = nomo_order[step * batch:(step + 1) * batch]
                as_app = app_mask[ni] & (torch.rand(batch, device=device) < .7)
                raw = torch.cat([b_edges[bi], torch.where(as_app[:, None, None], a_edges[ni], n_edges[ni])])
                clean = raw.nan_to_num(0)
                # The network also has to cope without the oblique views
                raw[torch.rand(len(raw), device=device) < .15, 8:] = float('nan')
                real = torch.cat([torch.zeros_like(as_app), as_app])[:, None, None]
                x = torch.where(real, perturb(clean, .1), perturb(clean, .4))
                x = E.handle_missing_views((x - e_mean) / e_std, raw)

                height, weight, male = [torch.cat([b[bi], n[ni]]) for b, n in zip(b_person, n_person)]
                height = height + torch.randn_like(height) * .6
                weight = (typical_weight(height) if unknown_weight
                          else (weight + torch.randn_like(weight) * noise).clamp(min=35))
                person = features(height, weight, male, torch)
                b_out, n_out = net(x, (person[:, 1:] - t_mean) / t_std)
                b_goal = (b_y[bi] - person[:batch] @ b_base) / b_spread
                n_goal = (n_y[ni] - person[batch:] @ n_base) / n_spread
                b_loss = F.smooth_l1_loss(b_out[:batch], b_goal, reduction='none', beta=.5)
                n_loss = F.smooth_l1_loss(n_out[batch:], n_goal, reduction='none', beta=.5)
                loss = ((b_loss * b_weight * b_known[bi] * (b_goal.abs() < 5)).mean()
                        + (n_loss * n_weight * n_known[ni] * (n_goal.abs() < 5)).mean())
                optimizer.zero_grad()
                loss.backward()
                nn.utils.clip_grad_norm_(net.parameters(), 5.)
                optimizer.step()
                schedule.step()
                ema.update_parameters(net)
        ema.eval()

        def predict(edges, table, error=0):
            height, weight, male = person_columns(table)
            person = features(height, typical_weight(height) if unknown_weight else weight + error, male)
            stature_in = tensor((person[:, 1:] - mean) / std)
            with torch.no_grad():
                parts = [ema(E.handle_missing_views((raw.nan_to_num(0) - e_mean) / e_std, raw), p)[1].cpu().numpy()
                         for raw, p in zip(tensor(edges).split(512), stature_in.split(512))]
            return person @ base + np.concatenate(parts) * spread

        app_test = held_out & seen_by_app
        for error in ((0,) if unknown_weight else (0, 5, -5)):
            predictions.setdefault(('app', error), []).append(predict(app_edges[app_test], nomo[app_test], error))
        for split, (edges, table) in photo_tests.items():
            predictions.setdefault((split, 0), []).append(predict(with_empty_obliques(edges), table))
        nets.append({k.removeprefix('module.'): v.cpu() for k, v in ema.state_dict().items() if 'n_averaged' not in k})
        print('seed', seed, 'done', flush=True)

    # The app's +-: error for two out of three people, as seen by the app, but at least the mean of both photo sets
    app_errors = np.mean(predictions['app', 0], 0) - nomo_y[app_test]
    error = dict(zip(TARGETS, np.nanquantile(abs(app_errors), .68, axis=0)))
    photo = []
    for split, (_, table) in photo_tests.items():
        keep = E.consistent(table)
        predicted = pd.DataFrame(np.mean(predictions[split, 0], 0)[keep], columns=TARGETS)
        predicted = predicted.groupby(table[keep].subject_id.values).mean()[PHOTO_TARGETS].values
        truth = table[keep].groupby('subject_id')[PHOTO_COLUMNS].first()
        e, male = predicted - truth.iloc[:, :6].values.astype(float), (truth.gender == 'male').values
        for selected in (male, ~male):  # BodyM defines its measurements differently: remove the fixed offset
            e[selected] -= np.median(e[selected], 0)
        print(split, summary(e, PHOTO_TARGETS))
        photo.append(np.quantile(abs(e), .68, axis=0))
    for target, value in zip(PHOTO_TARGETS, np.mean(photo, 0)):
        error[target] = max(error[target], value)
    error['waist'] = max(error['waist'], error['belly'])
    # People measured by tape (ANSUR II) have thighs 2.5 to 3 cm larger at the same stature. Soldiers may simply have
    # stronger legs, so the value is not corrected, but the stated precision has to cover the difference.
    error['thigh'] = max(error['thigh'], 2.5)
    for (kind, wrong), p in predictions.items():
        if kind == 'app':
            print(f'as seen by the app, weight {wrong:+}', summary(np.mean(p, 0) - nomo_y[app_test], TARGETS))
    stature_error = np.nanquantile(abs(features(*person_columns(nomo))[held_out] @ stature_base - nomo_y[held_out]), .68, axis=0)
    torch.save({'nets': nets, 'base': base, 'spread': spread, 'mean': mean, 'std': std, 'edge_mean': edge_mean,
                'edge_std': edge_std, 'targets': TARGETS, 'tape': TAPE_OFFSET, 'error': {k: float(v) for k, v in error.items()},
                'stature_base': stature_base, 'stature_error': dict(zip(TARGETS, map(float, stature_error)))},
               args.work_dir / ('height_only.pt' if unknown_weight else 'weighed.pt'))


if __name__ == '__main__':
    main()
