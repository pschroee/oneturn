# /// script
# requires-python = ">=3.12"
# dependencies = ["torch", "numpy", "pandas", "pillow"]
# ///
"""Writes the trained networks for the app.

  uv run training/export.py <work-dir> [output-root]      expects height_only.pt and weighed.pt in <work-dir>

Writes below output-root (default: the current directory):
  src/network-data/edges.json   layout, scales and constants
  src/network-data/edges.bin    all weights as int16, little endian
  tests/network-sample.json     random inputs and the PyTorch results, so the TypeScript test demands the same numbers

Batch normalisation is folded into the convolutions. Every weight array is stored with its own scale: the value is
int16 * scale. The layers are named a, b0..b2, c0..c2 (convolutions), f (hidden layer) and h (output).
The app orders its views 0, 45, 90, 135 degrees, the training 0, 90, 45, 135. Exporting reorders the channels.
"""
import json
import sys
from pathlib import Path

import numpy as np
import torch

import edges as E

# Layer name in the app, convolution in Net, batch norm in Net.
CONV_LAYERS = ([('a', 'stem', 'norms.0')]
               + [(f'b{i}', f'down.{i}', f'norms.{1 + i}') for i in range(3)]
               + [(f'c{i}', f'res.{i}', f'norms.{4 + i}') for i in range(3)])


def as_list(a):
    return [float(x) for x in np.asarray(a).ravel()]


APP_ORDER = [c for view in (0, 2, 1, 3) for c in range(4 * view, 4 * view + 4)]


def main():
    work_dir, root = Path(sys.argv[1]), Path(sys.argv[2] if len(sys.argv) > 2 else '.')
    checkpoints = {name: torch.load(work_dir / f'{file}.pt', weights_only=False)
                   for name, file in (('heightOnly', 'height_only'), ('weighed', 'weighed'))}
    first = checkpoints['weighed']
    targets, tape = first['targets'], [list(first['tape'].get(t, (0, 0))) for t in first['targets']]
    chunks = []

    def add(array):
        """Appends an array to the weight file and returns where it is."""
        array = np.asarray(array, 'float32')
        scale = float(abs(array).max() / 32767)
        entry = {'at': sum(len(c) for c in chunks), 'shape': list(array.shape), 'scale': scale}
        chunks.append(np.round(array.ravel() / scale).astype('<i2'))
        return entry

    def layout(net):
        layers = {}
        for name, conv, norm in CONV_LAYERS:
            factor = net[norm + '.weight'] / torch.sqrt(net[norm + '.running_var'] + 1e-5)
            weight = net[conv + '.weight'] * factor[:, None, None]
            layers[name] = [add(weight[:, APP_ORDER] if name == 'a' else weight),
                            add((net[conv + '.bias'] - net[norm + '.running_mean']) * factor + net[norm + '.bias'])]
        for name, linear in (('f', 'hidden'), ('h', 'nomo_head')):
            layers[name] = [add(net[linear + '.weight']), add(net[linear + '.bias'])]
        return layers

    def rounded(errors):
        return {t: round(errors[t], 1) for t in targets}

    spec = {
        'targets': targets,
        'edgeMean': as_list(first['edge_mean'][:, APP_ORDER]), 'edgeStd': as_list(first['edge_std'][:, APP_ORDER]),
        'tape': tape,
        'models': {name: {'nets': [layout(net) for net in c['nets']], 'base': as_list(c['base']), 'spread': as_list(c['spread']),
                          'mean': as_list(c['mean']), 'std': as_list(c['std']), 'error': rounded(c['error'])}
                   for name, c in checkpoints.items()},
        'stature': {'base': as_list(first['stature_base']), 'error': rounded(first['stature_error'])},
    }
    folder = root / 'src/network-data'
    folder.mkdir(parents=True, exist_ok=True)
    np.concatenate(chunks).tofile(folder / 'edges.bin')
    (folder / 'edges.json').write_text(json.dumps(spec))

    # Samples: random outlines and a made-up man of 180 cm and 80 kg, once without his weight
    noise = np.random.default_rng(0).normal(0, 1, (1, 4 * E.VIEWS, E.ROWS))
    x = np.clip(first['edge_mean'] + first['edge_std'] * noise, 0, None).round(6).astype('float32')
    male_tape = np.array(tape)[:, 1]
    samples = []
    for name, c in checkpoints.items():
        weight = 80 if name == 'weighed' else 24.5 * 1.8 ** 2
        person = np.array([1, 180, 1, np.sqrt(weight / 180), weight, 180, weight])
        outputs = []
        for state in c['nets']:
            net = E.Net(len(targets))
            net.load_state_dict(state)
            net.eval()
            with torch.no_grad():
                outputs.append(net(torch.tensor((x - c['edge_mean']) / c['edge_std'], dtype=torch.float32),
                                   torch.tensor(((person[1:] - c['mean']) / c['std'])[None], dtype=torch.float32))[1].numpy()[0])
        expected = person @ c['base'] + np.mean(outputs, 0) * c['spread'] + male_tape
        samples.append({'person': {'height': 180, 'male': True, **({'weight': 80} if name == 'weighed' else {})},
                        'expected': dict(zip(targets, as_list(expected)))})
    man = np.array([1, 180, 1, np.sqrt(80 / 180), 80, 180, 80.])
    views = x[0, APP_ORDER].reshape(E.VIEWS, -1)
    (root / 'tests').mkdir(exist_ok=True)
    (root / 'tests/network-sample.json').write_text(json.dumps({
        'views': [[round(float(v), 6) for v in view] for view in views], 'samples': samples,
        'stature': dict(zip(targets, as_list(man @ first['stature_base'] + male_tape)))}))
    print({name: len(c['nets']) for name, c in checkpoints.items()}, (folder / 'edges.bin').stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
