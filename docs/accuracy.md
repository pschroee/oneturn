# Accuracy: goal, findings and plan

Working document. Every experiment is listed, including those that did not help.

## Goal

- At least as good as measuring by hand, repeatable and without large outliers.
- Body height is the only mandatory number. Weight is optional and must not do harm if it is wrong.
- No additional measuring by hand, no app installation, everything on the device.

**What "by hand" means.** Repeated tape measurements scatter (standard deviation, [MeasureNet study, npj Digital Medicine 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10495406/)):

| | Waist | Hips |
|---|---|---|
| Measuring oneself | 2.4 to 3.5 cm | 1.9 to 2.5 cm |
| Trained staff | 1.3 to 1.5 cm | 1.2 to 1.4 cm |

This describes repeatability. Being right on average is a separate question and needs tape measurements of real people.

## Experiments, December 2026

Mean error in cm on people the network has never seen. "Clean" = 400 rendered bodies, "lab" and "everyday" = BodyM photos after removing a fixed offset per sex. Networks of the same size, shorter training than the published one, two random starts averaged.

### 1. How much does the weight matter?

| Training | Data | Bust | Navel | Hips |
|---|---|---|---|---|
| Exact weight (as published) | clean | 1.8 | 0.9 | 0.8 |
| | lab | 2.0 | 1.6 | 1.3 |
| | everyday | 2.7 | 2.8 | 1.8 |
| **same, weight entered 5 kg too high** | clean | 2.8 | 3.0 | 2.6 |
| | lab | 3.2 | 3.1 | 2.7 |
| Weight may be wrong (± 6 kg in training) | clean | 2.1 | 1.1 | 1.1 |
| | lab | 2.3 | 1.9 | 1.6 |
| **same, weight entered 5 kg too high** | clean | 2.0 | 1.2 | 1.1 |
| | lab | 2.4 | 2.1 | 1.7 |
| No weight at all | clean | 2.3 | 1.5 | 1.5 |
| | lab | 2.6 | 2.0 | 1.8 |
| | everyday | 3.5 | 3.3 | 2.8 |

- The published network trusts the weight too much: 5 kg too much add about 3 cm.
- From the outline and height alone, the network finds the weight with a mean error of 2.3 kg (clean) to 2.7 kg (lab).
- Going without the weight costs 0.4 to 0.7 cm, about as much as in [Ruiz et al. 2022, table 2](https://arxiv.org/abs/2210.05667) (hips 0.97 with weight, 1.60 without).

### 2. Waist height in men

The app switched between two methods depending on how clearly a waist was visible. Two measurements of the same person differed by 3 cm. Now a fixed share of body height (median of 1,457 men) is used, with a wider ±.

### 3. Blending two bodies into a new one

No gain (waist 1.48 without, 1.62 with blending, no weight given). Dropped.

### 4. One network for all cases

Worse than two specialised ones (hips 1.72 against 1.48 without weight, 1.49 against 1.12 with an imprecise weight). The app now carries one network for height only and one for height and weight.

### 5. Outlines from the app's own person detection

The network had learned from perfect silhouettes. The detection in the app draws them differently: at the hips from the side about 1.5 cm narrower, and with a lot of scatter. All 4,132 bodies were therefore rendered with varied cameras, light, skin and surroundings and sent through the detection (`training/gap.mjs`).

Mean error on such outlines, no weight given, one network each:

| Training | Bust | Waist | Navel | Hips |
|---|---|---|---|---|
| perfect silhouettes only | 3.0 | 2.2 | 2.4 | 2.3 |
| plus app outlines, front and side | 2.7 | 1.8 | 1.9 | 1.9 |
| plus oblique views at 45 and 135 degrees | 2.6 | 1.7 | 1.6 | 1.7 |
| plus less artificial noise | 2.5 | 1.6 | 1.5 | 1.6 |
| **final: all bodies, longer training, four networks** | **2.2** | **1.1** | **1.1** | **1.2** |

The previously published network on the same outlines: 1.0 / 1.1 / 0.9 (waist, navel, hips) with the exact weight, but about 3 cm if the weight was 5 kg off. The new one reaches about the same from the height alone.

**Checked for leaks:** 32 of the 400 test bodies have a near-identical twin among the training bodies. Without all suspicious ones (317 left) the errors are the same. The README quotes the numbers without them.

### 6. Real photos from the web

A small public sample with photos and tape measurements ([Unidata](https://huggingface.co/datasets/UniqueData/body-measurements-dataset), 19 adults, used locally only) is no fair test: nearly all wear loose clothes and the phone stands on the floor. It shows what happens when someone selects "underwear" but wears a T-shirt: 6.2 cm mean error at the waist, against 2.7 cm from height and weight alone (tested with the previous network).

## Where it stands

- Repeatability at home looks better than measuring oneself, but this has been tried with one person only.
- On rendered bodies, waist, navel and hips are within the goal. On real photos they are not yet: 1.6 to 2.0 cm in the laboratory, 2.6 to 3.4 cm in everyday surroundings, height only, front and side view only.
- The network needs no weight in underwear. An imprecise weight helps a little and does no harm.

## Plan

| Step | Idea | Status |
|---|---|---|
| 1 | Compare with careful tape measurements of real people in underwear, then remove fixed offsets | needs volunteers |
| 2 | Sharper outline: 3 mm of error at every edge already change a circumference by about 2 cm. Candidates: RobustVideoMatting, MODNet | to be tested |
| 3 | Detect loose clothing although "underwear" was selected, and warn | idea |
| 4 | More real bodies: ask for access to 3DPatBody (299 people, scan and tape) and the NOMO photos with tape measurements | needs a request |

A step is adopted only if it improves the results on people the network has never seen and does not make any of the important measurements clearly worse.
