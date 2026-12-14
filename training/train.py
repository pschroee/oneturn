# /// script
# requires-python = ">=3.12"
# dependencies = ["torch", "numpy", "pandas", "pillow"]
# ///
"""Trains the silhouette network of the app from two sources: real photos (BodyM) and registered bodies with
garment measurements (NOMO-3d-4K).

  uv run training/train.py <bodym-dir> <work-dir> <nomo-dir> <epochs> <seeds>

  <bodym-dir>  contains bodym/{train,testA,testB} (see README.md)
  <work-dir>   cache of the edge extraction, and all outputs (combined.pt, errors.json, nomo_errors.npy)
  <nomo-dir>   contains bodies.npz (from bodies.py bodies) and measurements.csv (from bodies.py measurements)

One shared trunk, two heads. BodyM has real silhouettes, but scan measurements with another definition (hip, thigh
and upper arm differ clearly from a tape measure). NOMO has the measurements that are needed for sewing. The app uses
the NOMO head. 400 NOMO bodies and the BodyM sets testA and testB are never seen by the network.
Several seeds are trained. The app averages the resulting nets.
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
           'neck', 'shoulder_width', 'inseam', 'waist_height']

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


class Net(E.ConvNet):
    """Shared trunk with two heads: BodyM scan measurements and NOMO tape-style measurements."""

    def __init__(self):
        super().__init__()
        # The head of the base class is created again, as in all earlier runs, so that seeded runs initialise
        # the weights identically.
        self.bodym_head = nn.Linear(134, len(E.BODYM_TARGETS))
        self.nomo_head = nn.Linear(134, len(TARGETS))

    def forward(self, x, stature):
        features = self.features(x, stature)
        return self.bodym_head(features), self.nomo_head(features)


def robust_baseline(features, targets):
    """Baseline from height, weight and sex. Measurement errors in the data (above 5 spreads) are ignored.

    Returns weights (features x targets), spread per target and a mask of the values that were used.
    """
    weights, spreads, usable = [], [], np.isfinite(targets)
    for j in range(targets.shape[1]):
        keep = usable[:, j].copy()
        for _ in range(3):
            w = np.linalg.lstsq(features[keep], targets[keep, j], rcond=None)[0]
            residual = targets[:, j] - features @ w
            spread = 1.48 * np.nanmedian(abs(residual[keep]))
            keep = usable[:, j] & (abs(residual) < 5 * spread)
        weights.append(w)
        spreads.append(spread)
        usable[:, j] = keep
    return np.array(weights).T, np.array(spreads), usable


def report(name, errors, names, male=None):
    """Prints mean(median)/90 %/97 % of the absolute error per target, for women and men separately if given."""
    groups = [('', np.ones(len(errors), bool))] if male is None else [('women', ~male), ('men', male)]
    for group_name, selected in groups:
        parts = []
        for j, target in enumerate(names):
            e = errors[selected, j]
            e = e[np.isfinite(e)]
            if len(e) > 20:
                parts.append(f'{target} {abs(e).mean():.2f}({np.median(e):+.1f})/{np.quantile(abs(e), .9):.1f}'
                             f'/{np.quantile(abs(e), .97):.1f}')
        print(f'{name:7}{group_name:7}', '  '.join(parts), flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('bodym_dir', type=Path)
    parser.add_argument('work_dir', type=Path)
    parser.add_argument('nomo_dir', type=Path)
    parser.add_argument('epochs', type=int)
    parser.add_argument('seeds', type=int)
    args = parser.parse_args()
    work_dir, epochs, seeds = args.work_dir, args.epochs, args.seeds
    device = pick_device()

    def tensor(a):
        return torch.tensor(np.asarray(a), dtype=torch.float32, device=device)

    # BodyM training photos, only those whose stated and scanned height agree.
    bodym_edges, bodym = E.load_split('train', args.bodym_dir, work_dir)
    consistent = E.consistent(bodym)
    bodym_edges, bodym = bodym_edges[consistent], bodym[consistent].reset_index(drop=True)

    # NOMO bodies. 400 random ones are held out.
    nomo_edges, nomo, nomo_targets = load_nomo(args.nomo_dir)
    held_out = np.zeros(len(nomo), bool)
    held_out[np.random.default_rng(7).permutation(len(nomo))[:400]] = True
    nomo_male = (nomo.gender == 'male').values

    bodym_stature, nomo_stature = E.stature_features(bodym), E.stature_features(nomo)
    bodym_targets = bodym[E.BODYM_TARGETS].values
    stature_mean, stature_std = bodym_stature[:, 1:].mean(0), bodym_stature[:, 1:].std(0)

    def normalise_stature(features):
        return tensor((features[:, 1:] - stature_mean) / stature_std)

    edge_mean = np.nanmean(bodym_edges, (0, 2), keepdims=True)
    edge_std = np.nanstd(bodym_edges, (0, 2), keepdims=True)
    edge_mean_t, edge_std_t = tensor(edge_mean), tensor(edge_std)

    bodym_base, bodym_spread, bodym_usable = robust_baseline(bodym_stature, bodym_targets)
    base, spread, _ = robust_baseline(nomo_stature[~held_out], nomo_targets[~held_out])
    bodym_residual = np.where(bodym_usable, (bodym_targets - bodym_stature @ bodym_base) / bodym_spread, 0)
    nomo_residual = (nomo_targets - nomo_stature @ base) / spread
    nomo_usable = np.isfinite(nomo_targets) & (abs(nomo_residual) < 5)
    nomo_residual = np.where(nomo_usable, nomo_residual, 0)

    b_edges, b_stature, b_target, b_mask = (tensor(bodym_edges), normalise_stature(bodym_stature),
                                            tensor(bodym_residual), tensor(bodym_usable))
    n_edges, n_stature, n_target, n_mask = (tensor(nomo_edges), normalise_stature(nomo_stature),
                                            tensor(nomo_residual), tensor(nomo_usable))
    train_nomo = np.flatnonzero(~held_out)
    bodym_weight = tensor([3, 3, 3] + [1] * 10)
    nomo_weight = tensor([3 if target in IMPORTANT else 1 for target in TARGETS])

    photo_tests = {split: E.load_split(split, args.bodym_dir, work_dir) for split in ('testA', 'testB')}
    photo_predictions = {split: [] for split in photo_tests}
    nets, nomo_predictions = [], []

    def jitter_stature(stature):
        """Scale weight +-1.5 kg and height +-0.6 cm (noise in the normalised inputs)."""
        weight_noise = torch.randn(len(stature), 1, device=device) * tensor([0, 0, .07, .07, 0, .07])
        height_noise = torch.randn(len(stature), 1, device=device) * tensor([.06, 0, 0, 0, .0, 0])
        return stature + weight_noise + height_noise

    for seed in range(seeds):
        torch.manual_seed(seed)
        rng = np.random.default_rng(seed)
        net = Net().to(device)
        batch = 96
        steps = len(train_nomo) // batch
        optimizer = torch.optim.AdamW(net.parameters(), 1e-3, weight_decay=.08)
        schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, total_steps=epochs * steps)
        ema = torch.optim.swa_utils.AveragedModel(
            net, multi_avg_fn=torch.optim.swa_utils.get_ema_multi_avg_fn(.998), use_buffers=True)
        start = time.time()

        def predict(edges, stature, head):
            """Residual prediction of the averaged model. head 0: BodyM, head 1: NOMO."""
            ema.eval()
            return np.concatenate([
                ema((tensor(edges[i:i + 512]) - edge_mean_t) / edge_std_t, stature[i:i + 512])[head]
                .detach().cpu().numpy() for i in range(0, len(edges), 512)])

        for epoch in range(epochs):
            net.train()
            nomo_order = torch.tensor(rng.permutation(train_nomo), device=device)
            bodym_order = torch.tensor(rng.integers(0, len(b_edges), steps * batch), device=device)
            for step in range(steps):
                bi = bodym_order[step * batch:(step + 1) * batch]
                ni = nomo_order[step * batch:(step + 1) * batch]
                raw = torch.cat([b_edges[bi], n_edges[ni]])
                x = (E.perturb(raw.nan_to_num(0), 1.5) - edge_mean_t) / edge_std_t
                x = E.handle_missing_view(x, raw)
                bodym_out, nomo_out = net(x, jitter_stature(torch.cat([b_stature[bi], n_stature[ni]])))
                bodym_loss = F.smooth_l1_loss(bodym_out[:batch], b_target[bi], reduction='none', beta=.5)
                nomo_loss = F.smooth_l1_loss(nomo_out[batch:], n_target[ni], reduction='none', beta=.5)
                loss = (bodym_loss * bodym_weight * b_mask[bi]).mean() + (nomo_loss * nomo_weight * n_mask[ni]).mean()
                optimizer.zero_grad()
                loss.backward()
                nn.utils.clip_grad_norm_(net.parameters(), 5.)
                optimizer.step()
                schedule.step()
                ema.update_parameters(net)

        held_out_mask = tensor(held_out).bool()
        network_part = predict(nomo_edges[held_out], n_stature[held_out_mask], 1) * spread
        prediction = nomo_stature[held_out] @ base + network_part
        nomo_predictions.append(prediction)
        print(seed, f'{time.time() - start:.0f} s', end=' ')
        report('NOMO', prediction - nomo_targets[held_out], TARGETS[:4])

        nets.append({k.removeprefix('module.'): v.cpu() for k, v in ema.state_dict().items()
                     if 'n_averaged' not in k})
        for split, (split_edges, split_table) in photo_tests.items():
            features = E.stature_features(split_table)
            photo_predictions[split].append(
                features @ base + predict(split_edges, normalise_stature(features), 1) * spread)
        # Saved after every seed, so an interrupted run keeps the finished nets.
        torch.save({'nets': nets, 'base': base, 'spread': spread, 'mean': stature_mean, 'std': stature_std,
                    'edge_mean': edge_mean, 'edge_std': edge_std, 'targets': TARGETS, 'tape': TAPE_OFFSET},
                   work_dir / 'combined.pt')

    print('\nbodies never seen (mean(bias)/90 %/97 % in cm)')
    nomo_errors = np.mean(nomo_predictions, 0) - nomo_targets[held_out]
    report('NOMO', nomo_errors, TARGETS, nomo_male[held_out])
    np.save(work_dir / 'nomo_errors.npy', nomo_errors)
    report('stature only', nomo_stature[held_out] @ base - nomo_targets[held_out], TARGETS[:4], nomo_male[held_out])

    print('\nreal photographed people, tape measure against scan measurement, fixed offset per sex removed')
    photo_quantiles = []
    for split, (split_edges, split_table) in photo_tests.items():
        keep = E.consistent(split_table)
        split_table = split_table[keep]
        mean_prediction = np.mean(photo_predictions[split], 0)[keep]
        predicted = pd.DataFrame(mean_prediction, columns=TARGETS).groupby(split_table.subject_id.values).mean()
        truth = split_table.groupby('subject_id')[PHOTO_COLUMNS].first()
        male = (truth.gender == 'male').values
        errors = predicted[PHOTO_TARGETS].values - truth.iloc[:, :6].values
        for label, selected in (('men', male), ('women', ~male)):
            print(split, label, 'fixed:', np.median(errors[selected], 0).round(1))
            errors[selected] -= np.median(errors[selected], 0)
        report(split, errors, PHOTO_TARGETS)
        photo_quantiles.append(np.quantile(abs(errors), .68, axis=0))

    # The app's +- is the error for two out of three people: the mean of the lab and everyday photos, but at least
    # the error on the unseen NOMO bodies.
    nomo_error = dict(zip(TARGETS, np.nanquantile(abs(np.mean(nomo_predictions, 0) - nomo_targets[held_out]), .68,
                                                  axis=0)))
    photo_error = dict(zip(PHOTO_TARGETS, np.mean(photo_quantiles, 0)))
    photo_error['waist'] = photo_error['belly']
    stature_error = dict(zip(TARGETS, np.nanquantile(abs(nomo_stature[held_out] @ base - nomo_targets[held_out]),
                                                     .68, axis=0)))
    # People measured by tape (ANSUR II) have thighs 2.5 to 3 cm larger at the same stature. Soldiers may simply have
    # stronger legs, so the value is not corrected, but the stated precision has to cover the difference.
    nomo_error['thigh'] = max(nomo_error['thigh'], 2.5)
    stature_error['thigh'] = max(stature_error['thigh'], 2.5)
    errors = {'silhouette': {t: round(float(max(nomo_error[t], photo_error.get(t, 0))), 1) for t in TARGETS},
              'stature': {t: round(float(stature_error[t]), 1) for t in TARGETS}}
    (work_dir / 'errors.json').write_text(json.dumps(errors))
    print(errors)


if __name__ == '__main__':
    main()
