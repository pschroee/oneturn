# /// script
# requires-python = ">=3.12"
# dependencies = ["torch", "numpy", "pandas", "pillow"]
# ///
"""Writes the trained network for the app.

  uv run training/export.py <combined.pt> <errors.json> [output-root]

Writes below output-root (default: the current directory):
  src/network-data/edges.json   layout, scales and constants
  src/network-data/edges.bin    all weights as int16, little endian
  tests/network-sample.json   an input and the PyTorch result, so the TypeScript test demands the same numbers

Batch normalisation is folded into the convolutions. Every weight array is stored with its own scale: the value is
int16 * scale. The layers are named a, b0..b2, c0..c2 (convolutions), f (hidden layer) and h (output).
"""
import json
import sys
from pathlib import Path

import numpy as np
import torch

import edges as E
from train import Net

# Layer name in the app, convolution in Net, batch norm in Net.
CONV_LAYERS = ([('a', 'stem', 'norms.0')]
               + [(f'b{i}', f'down.{i}', f'norms.{1 + i}') for i in range(3)]
               + [(f'c{i}', f'res.{i}', f'norms.{4 + i}') for i in range(3)])


def as_list(a):
    return [float(x) for x in np.asarray(a).ravel()]


def main():
    checkpoint_path, errors_path = sys.argv[1], sys.argv[2]
    root = Path(sys.argv[3]) if len(sys.argv) > 3 else Path('.')
    checkpoint = torch.load(checkpoint_path, weights_only=False)
    errors = json.loads(Path(errors_path).read_text())
    nets, targets = checkpoint['nets'], checkpoint['targets']
    tape = checkpoint['tape']

    chunks = []

    def add(array):
        """Appends an array to the weight file and returns where it is."""
        array = np.asarray(array, 'float32')
        chunks.append(array.ravel())
        return {'at': sum(len(c) for c in chunks) - array.size, 'shape': list(array.shape)}

    layouts = []
    for net in nets:
        layout = {}
        for name, conv, norm in CONV_LAYERS:
            factor = net[norm + '.weight'] / torch.sqrt(net[norm + '.running_var'] + 1e-5)
            layout[name] = [add(net[conv + '.weight'] * factor[:, None, None]),
                            add((net[conv + '.bias'] - net[norm + '.running_mean']) * factor + net[norm + '.bias'])]
        for name, linear in (('f', 'hidden'), ('h', 'nomo_head')):
            layout[name] = [add(net[linear + '.weight']), add(net[linear + '.bias'])]
        layouts.append(layout)

    weights = np.concatenate(chunks)
    quantised = np.zeros(len(weights), 'int16')
    for layout in layouts:
        for pair in layout.values():
            for entry in pair:
                part = slice(entry['at'], entry['at'] + int(np.prod(entry['shape'])))
                entry['scale'] = float(abs(weights[part]).max() / 32767)
                quantised[part] = np.round(weights[part] / entry['scale'])

    network_dir = root / 'src/network-data'
    network_dir.mkdir(parents=True, exist_ok=True)
    quantised.astype('<i2').tofile(network_dir / 'edges.bin')
    (network_dir / 'edges.json').write_text(json.dumps({
        'targets': targets,
        'nets': layouts,
        'base': as_list(checkpoint['base']),
        'spread': as_list(checkpoint['spread']),
        'mean': as_list(checkpoint['mean']),
        'std': as_list(checkpoint['std']),
        'edgeMean': as_list(checkpoint['edge_mean']),
        'edgeStd': as_list(checkpoint['edge_std']),
        'tape': [list(tape.get(t, (0, 0))) for t in targets],
        'error': {'silhouette': errors['silhouette'], 'stature': errors['stature']},
    }))

    # Sample: random edges, a 180 cm, 80 kg man. Expected values from PyTorch for the TypeScript test.
    edge_mean, edge_std = checkpoint['edge_mean'], checkpoint['edge_std']
    x = np.clip(edge_mean + edge_std * np.random.default_rng(0).normal(0, 1, (1, 8, E.ROWS)), 0, None)
    x = x.astype('float32')
    stature = np.array([1, 180, 1, np.sqrt(80 / 180), 80, 180, 80.])
    outputs = []
    for state in nets:
        net = Net()
        net.load_state_dict(state)
        net.eval()
        inputs = torch.tensor((x - edge_mean) / edge_std, dtype=torch.float32)
        meta = torch.tensor(((stature[1:] - checkpoint['mean']) / checkpoint['std'])[None], dtype=torch.float32)
        outputs.append(net(inputs, meta)[1].detach().numpy()[0])
    male_tape = np.array([tape.get(t, (0, 0))[1] for t in targets])  # the sample is a man
    stature_only = stature @ checkpoint['base'] + male_tape
    sample_dir = root / 'tests'
    sample_dir.mkdir(parents=True, exist_ok=True)
    (sample_dir / 'network-sample.json').write_text(json.dumps({
        'x': [round(float(v), 6) for v in x.ravel()],
        'height': 180,
        'weight': 80,
        'male': True,
        'expected': dict(zip(targets, as_list(stature @ checkpoint['base']
                                              + np.mean(outputs, 0) * checkpoint['spread'] + male_tape))),
        'stature': dict(zip(targets, as_list(stature_only))),
    }))
    print(len(nets), 'nets', len(weights), 'weights', (network_dir / 'edges.bin').stat().st_size // 1024, 'KB')


if __name__ == '__main__':
    main()
