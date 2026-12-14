# /// script
# requires-python = ">=3.12"
# dependencies = ["numpy"]
# ///
"""Decides which 400 bodies are held back for testing: uv run training/split.py <nomo-dir> writes names.json there."""
import json
import sys
from pathlib import Path

import numpy as np

folder = Path(sys.argv[1])
names = np.load(folder / 'bodies.npz')['name'].astype(str)
order = np.random.default_rng(7).permutation(len(names))
(folder / 'names.json').write_text(json.dumps({'test': names[order[:400]].tolist(), 'train': names[order[400:]].tolist()}))
