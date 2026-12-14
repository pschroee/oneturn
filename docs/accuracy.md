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

## Plan

| Step | Idea | Status |
|---|---|---|
| 1 | One network for all cases: weight known, wrong or missing | in training |
| 2 | More bodies by blending two real ones of the same sex | in training |
| 3 | Use oblique views of the turn, not only front and side | data being rendered |
| 4 | Sharper outline: 3 mm of error at every edge already change a circumference by about 2 cm | research |
| 5 | Compare with tape measurements of real people, then remove fixed offsets | needs volunteers |

A step is adopted only if it improves the results on people the network has never seen and does not make any of the important measurements clearly worse.
