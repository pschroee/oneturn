# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "trimesh", "scipy", "networkx", "shapely"]
# ///
"""Learns from avatars.npz which slider positions of the avatar maker give which measurements.

  uv run training/avatar_fit.py <work-dir>      writes src/avatar.json (relative to the current directory)

Quadratic models per sex. The app inverts them: from measurements to sliders.
"""
import json
import sys
from pathlib import Path

import numpy as np

from avatar_sample import MEASURES, PARAMETERS

# The avatar maker blends two shapes per input, one below and one above the middle. So the model has one bend
# per input (at 0.5 for weight and muscle, at 0 for height and the sliders), and for weight also in the
# interactions.
KNOTS = np.r_[0, .5, .5, np.zeros(len(PARAMETERS) - 3)]
RIDGE = .3


def features(x):
    bent = np.maximum(0, x - KNOTS)
    weight_bent = bent[:, 1:2]
    return np.column_stack([np.ones(len(x)), x]
                           + [x[:, i] * x[:, j] for i in range(x.shape[1]) for j in range(i, x.shape[1])]
                           + [bent, weight_bent * x])


def fit(a, y):
    """Ridge regression, the constant is not penalised."""
    penalty = np.eye(a.shape[1]) * RIDGE
    penalty[0, 0] = 0
    return np.linalg.solve(a.T @ a + penalty, a.T @ y)


def main():
    data = np.load(f'{sys.argv[1]}/avatars.npz')
    X, Y = data['X'], data['Y']
    out = {'knots': KNOTS.tolist(), 'parameters': PARAMETERS, 'measures': MEASURES, 'models': {}}
    for sex, name in ((1, 'male'), (0, 'female')):
        selected = X[:, 0] == sex
        x = X[selected, 1:].copy()
        y = Y[selected]
        x[:, 0] = (x[:, 0] - 170) / 10
        weights, errors = [], []
        for k, measure in enumerate(MEASURES):
            finite = np.isfinite(y[:, k])
            a, b = features(x[finite]), y[finite, k]
            w = fit(a, b)
            residual = abs(a @ w - b)
            keep = residual < 6 * np.median(residual) + .3  # measurement outliers, e.g. a slice that hits the arm
            a, b = a[keep], b[keep]
            test = np.arange(len(b)) % 5 == 0
            error = abs(a[test] @ fit(a[~test], b[~test]) - b[test]).mean()  # every fifth avatar held out
            errors.append(f'{measure} {error:.2f}')
            weights.append([float(f'{v:.4g}') for v in fit(a, b)])
        out['models'][name] = weights
        print(name, selected.sum(), 'avatars, mean error in cm:', ' '.join(errors))
    path = Path('src/avatar.json')
    path.write_text(json.dumps(out, separators=(',', ':')))
    print(path.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
