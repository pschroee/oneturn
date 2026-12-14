# /// script
# requires-python = ">=3.12"
# dependencies = ["pandas", "numpy", "scikit-learn"]
# ///
"""Learns body proportions from height, weight and sex on ANSUR II and writes src/stature.json.

  uv run training/stature.py <ansur-dir>      expects MALE.csv and FEMALE.csv in <ansur-dir>

ANSUR II (US Army, approved for public release): people measured by hand. Linear models on purpose. The hold-out
error (two out of three people below this value, in cm) is stored with each model as "error".
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge

# Output name -> ANSUR II column (lower case). Lengths are in mm there.
#   head:        head circumference
#   arm_length:  sleeve outseam
#   back_length: nape of the neck to the waist
#   navel_height, hip_height (buttock height), knee_height (middle of the kneecap)
ANSUR_COLUMNS = {'head': 'headcircumference', 'arm_length': 'sleeveoutseam', 'back_length': 'waistbacklength',
                 'navel_height': 'waistheightomphalion', 'hip_height': 'buttockheight',
                 'knee_height': 'kneeheightmidpatella'}


def stature_features(height, weight, male):
    """[H, male, sqrt(W/H), W, H*male, W*male]"""
    return np.column_stack([height, male, np.sqrt(weight / height), weight, height * male, weight * male])


def fit(x, y):
    """Ridge regression on standardised inputs. Returns weights and constant for the raw inputs."""
    mean, std = x.mean(0), x.std(0)
    model = Ridge(30, solver='cholesky').fit((x - mean) / std, y)
    weights = model.coef_ / std
    return weights, model.intercept_ - weights @ mean


def main():
    ansur_dir = Path(sys.argv[1])
    rng = np.random.default_rng(1)
    people = pd.concat([
        pd.read_csv(ansur_dir / f'{sex}.csv', encoding='latin1')
        .rename(columns=str.lower)
        .assign(m=float(sex == 'MALE'))
        for sex in ('MALE', 'FEMALE')])
    # Weight is in 0.1 kg in some releases of the file.
    weight = people.weightkg.values / (10 if people.weightkg.mean() > 200 else 1)
    features = stature_features(people.stature.values / 10, weight, people.m.values)
    targets = people[list(ANSUR_COLUMNS.values())].values / 10
    train = rng.random(len(people)) < .8

    out = {}
    for i, name in enumerate(ANSUR_COLUMNS):
        weights, constant = fit(features[train], targets[train, i])
        error = np.quantile(abs(features[~train] @ weights + constant - targets[~train, i]), .68)
        out[name] = {'w': [float(f'{x:.5g}') for x in weights], 'b': round(float(constant), 4),
                     'error': round(float(error), 1)}
        print(f'ansur  {name:15} 2/3 below {error:.1f}')
    path = Path('src/stature.json')
    path.write_text(json.dumps(out, separators=(',', ':')))
    print(path.stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
