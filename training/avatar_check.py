# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy", "trimesh", "scipy", "networkx", "shapely"]
# ///
"""Cross-check in FashionCraft: builds the avatars that the app computes and measures them again.

  uv run training/avatar_check.py <work-dir> <cases.json>

cases.json is a list of {name, male, targets: {measure: {cm}}, command, previous, effect, show}:
  targets    wanted measurements in cm, by name from MEASURES
  command    arguments of the avatar_maker call that the app computed (including measures: slider values)
  previous   measurements_cm for the older set_avatar approach, for comparison
  effect     per slider, centimetres of change per unit of slider (used for the adjustment step)
  show       optional, prints this case in detail
"""
import glob
import json
import shutil
import sys

import numpy as np

from avatar_sample import FashionCraft, MEASURES, base_avatar, measure, read_avatar

work_dir = sys.argv[1] + '/check'
cases = json.load(open(sys.argv[2]))
shutil.rmtree(work_dir, ignore_errors=True)
fc = FashionCraft(work_dir)
trunk = base_avatar(fc, work_dir)
errors = {'raw': [], 'adjusted': [], 'previous': []}
male_flags = []


def build_and_measure(name):
    fc('save_project', name=name, overwrite=True)
    assets = glob.glob(f'{work_dir}/{name}.json.assets')[0]
    values = measure(*read_avatar(assets), trunk)
    shutil.rmtree(assets)
    return np.array(values)


for case in cases:
    wanted = np.array([case['targets'].get(m, {}).get('cm', np.nan) for m in MEASURES])
    male_flags.append(case['male'])
    fc('avatar_maker', **case['command'])
    measured = build_and_measure('n')
    errors['raw'].append(measured - wanted)
    # Adjust as the app's message asks: measure, then move the sliders by error / effect.
    for _ in range(2):
        for slider, measure_name in (('bust-circ', 'bust'), ('waist-circ', 'navel'), ('hips-circ', 'hip')):
            error = wanted[MEASURES.index(measure_name)] - measured[MEASURES.index(measure_name)]
            effect = case['effect'][slider]
            if abs(error) > .5 and effect > .05:
                current = case['command']['measures'][slider]
                case['command']['measures'][slider] = float(np.clip(current + .1 * error / effect, -1, 1))
        fc('avatar_maker', **case['command'])
        measured = build_and_measure('n')
    errors['adjusted'].append(measured - wanted)
    fc('set_avatar', preset='man-medium' if case['male'] else 'woman-medium')
    fc('set_avatar', measurements_cm=case['previous'])
    errors['previous'].append(build_and_measure('a') - wanted)
    if case.get('show'):
        print(case['name'])
        for m, w, a, p in zip(MEASURES, wanted, errors['adjusted'][-1], errors['previous'][-1]):
            if np.isfinite(w):
                print(f'   {m:17} wanted {w:6.1f}   adjusted {w + a:6.1f}   previous {w + p:6.1f}')
fc.close()

male_flags = np.array(male_flags)
for label, group in (('men', male_flags), ('women', ~male_flags)):
    print(f'{label}: {group.sum()} people, mean deviation of the avatar from the target in cm (90 % below)')
    for i, m in enumerate(MEASURES):
        adjusted, previous, raw = (abs(np.array(errors[k])[group, i]) for k in ('adjusted', 'previous', 'raw'))
        if np.isfinite(adjusted).any():
            print(f'   {m:17} direct {np.nanmean(raw):5.1f}   adjusted {np.nanmean(adjusted):5.1f}'
                  f' ({np.nanquantile(adjusted, .9):4.1f})   previous {np.nanmean(previous):5.1f}'
                  f' ({np.nanquantile(previous, .9):4.1f})')
