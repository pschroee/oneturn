# Training

Python scripts that produce the files the browser app ships with: the silhouette network
(`src/network-data/edges.json`, `edges.bin`, `tests/network-sample.json`), the avatar model (`src/avatar.json`)
and the stature models (`src/stature.json`). Run every script from the repository root, for example
`uv run training/train.py ...`. Each script declares its own dependencies (PEP 723), so `uv` is all you need.

**No dataset is included.** You have to download the data yourself and accept each licence.

## Datasets

| Data | Used for | Where | Licence |
| --- | --- | --- | --- |
| BodyM | real silhouettes (front and side), height, weight, scan measurements | Amazon, `s3://amazon-bodym` | CC BY-NC 4.0, non-commercial only |
| NOMO-3d-4K | registered bodies and garment measurements | Zenodo record 5172083 | tagged CC BY 4.0, description limits it to scientific purposes, see [NOTICE.md](../NOTICE.md) |
| ANSUR II | body proportions measured by hand | US Army anthropometric survey, public release | released for public use |
| NHANES | only used to derive the tape offsets in `train.py` (no script reads it) | US CDC | public domain |

Layout the scripts expect:

```
bodym/{train,testA,testB}/       mask/, mask_left/, subject_to_photo_map.csv, hwg_metadata.csv, measurements.csv
nomo/nicp.zip                    caesar6449v_nicp_fits.zip from Zenodo, renamed
nomo/bodymeasurement_mat/        bodymeasurement_mat.zip from Zenodo, unpacked (male/ and female/)
ansur/MALE.csv, FEMALE.csv       the two ANSUR II files, renamed
```

Only the fits of the NOMO scans are on Zenodo, not the scans themselves.

## Order

1. `bodies.py bodies <nomo-dir> <nomo-dir>/bodies.npz`: front and side edges, weight and tape-style
   circumferences of every NOMO body. Slow (about 4,000 bodies).
2. `bodies.py measurements <mat-dir> <nomo-dir>/measurements.csv`: the NOMO garment measurements as one table.
   `train.py` reads `bodies.npz` and `measurements.csv` from the NOMO folder, so put both there.
3. `split.py <nomo-dir>`: holds back 400 bodies for testing (`names.json`).
4. `node training/gap.mjs <nomo-dir>/nicp.zip <nomo-dir>/names.json <nomo-dir>/app0.jsonl`: sends every body through the app's
   own person detection, four views each, with varied cameras, light and surroundings. Needs `npm install` and Chrome,
   takes about an hour. Can run in parallel: append `<part> <parts>` and write to `app0.jsonl`, `app1.jsonl`, ...
5. `train.py <bodym-dir> <work-dir> <nomo-dir> 100 4 none` and the same with `4` instead of `none`: trains the network for
   height only (`height_only.pt`) and the one for height and an imprecise weight (`weighed.pt`).
6. `export.py <work-dir>`: writes `src/network-data/` and `tests/network-sample.json`.
7. `stature.py <ansur-dir>`: writes `src/stature.json`.
8. Avatar model, needs FashionCraft installed (set `FASHIONCRAFT_CLI` if the command line tool is not at its
   default macOS path):
   1. `avatar_sample.py <work-dir> <count per sex>`: builds random avatars and measures them (`avatars.npz`).
   2. `avatar_fit.py <work-dir>`: fits slider to centimetres, writes `src/avatar.json`.
   3. `avatar_check.py <work-dir> <cases.json>`: builds the avatars the app would compute and measures them again.
   The format of `cases.json` is described at the top of the script.

`edges.py` is a library (BodyM loading, edge extraction, the conv net, augmentation) and is not run directly.

## Tape offsets

Both the BodyM measurements and the NOMO bodies come from 3D scans, which do not measure exactly what a tape
measure does. `TAPE_OFFSET` in `train.py` is a fixed correction per target and sex that the app adds to its
estimate. How it was found is written next to the constant: models that only know height, weight and sex were
compared with people measured by hand with a tape (NHANES for hip and upper arm, ANSUR II for hip, bust, ankle and
inseam).

## Licence of the result

BodyM is licensed CC BY-NC 4.0. A model trained on it, including the files written by `export.py`, is for
**non-commercial use only**. Credit the datasets as their licences require.
