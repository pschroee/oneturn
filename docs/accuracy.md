# Accuracy: working document

Living document: goal, current state, history of every experiment with its result, and what is still to try. Newest findings are added at the end of the history. Last update: 14 December 2026.

**Contents:** [Goal](#goal) · [Current state](#current-state) · [History](#history) · [Lessons](#lessons) · [Still to try](#still-to-try) · [How experiments are judged](#how-experiments-are-judged)

## Goal

- Better than measuring by hand, repeatable, and **no large outliers**: at most 1 cm mean error at waist, navel and hips, none above 3 cm.
- Body height and sex are the only mandatory inputs. Weight is optional and must not do harm if it is wrong.
- No measuring by hand, no app installation, everything on the device.

**What "by hand" means.** Studies disagree, partly because they use different protocols. All figures describe the scatter of repeated measurements, not whether they are right:

| Source | Measuring oneself | Trained staff |
|---|---|---|
| [MeasureNet study 2023](https://pmc.ncbi.nlm.nih.gov/articles/PMC10495406/), standard deviation | waist 2.4 to 3.5 cm, hips 1.9 to 2.5 cm | waist 1.3 to 1.5 cm, hips 1.2 to 1.4 cm |
| [41 women, 2016](https://pmc.ncbi.nlm.nih.gov/articles/PMC4855335/), technical error | at home: waist 1.9 cm, hips 1.0 cm. With guidance: 0.7 and 0.6 cm | waist 0.6 cm, hips 0.5 cm |

**What others reach.** The closest published comparison, one turn in front of a phone against a tape measure, found a mean error of 3.4 cm at the waist and 1.7 cm at the hips ([44 people, 2024](https://pmc.ncbi.nlm.nih.gov/articles/PMC11606355/)).

## Current state

Version online since 14 December 2026, height only, mean error in cm:

| Test on people the network has never seen | Bust | Waist | Navel | Hips |
|---|---|---|---|---|
| 317 NOMO bodies, same source as the training | 2.2 | 1.1 | 1.1 | 1.2 |
| BodyM laboratory photos, fixed offset removed | 2.4 | – | 2.0 | 1.6 |
| BodyM laboratory photos, **raw**, with the offsets the app uses | 2.4 | – | 2.8 | 2.3 |
| BodyM everyday photos, **raw**, with the offsets the app uses | 3.3 | – | 3.7 | 3.2 |
| 10 TEXEL scans from another scanner, **raw**, without offsets | 2.5 | **3.8** | – | 2.2 |

**The last line matters most.** The network is good on people from the source it has learned from and clearly worse on people from another one. The goal is not reached yet. Part of the raw error comes from different definitions: BodyM and TEXEL values are scan measurements, the app aims at a tape measure.

## History

### 1. Linear model, then a neural network on outline edges

- **What:** a linear model on silhouette widths, replaced by a small 1D convolutional network on the left and right outline edges of the front and side view plus height, weight and sex. Trained on BodyM photos and on 4,132 NOMO bodies.
- **Result:** clearly better than the linear model. A fixed offset from scan to tape was derived from NHANES and ANSUR II.
- **Decision:** adopted.

### 2. How much does the weight matter?

- **What:** the same network trained with exact weight, with a weight that may be 6 kg off, and without weight.
- **Result:** the network trusted the weight too much: 5 kg too much added about 3 cm. Trained with an unreliable weight the same mistake costs about 0.5 to 0.8 cm. Without any weight the error rises by 0.5 to 0.7 cm, similar to [Ruiz et al. 2022, table 2](https://arxiv.org/abs/2210.05667). From outline and height alone the weight is found within 2.3 to 2.7 kg.
- **Decision:** weight became optional.

### 3. Waist height in men

- **What:** two measurements of one person differed by 3 cm in waist height, because the app switched between two methods.
- **Result:** a fixed share of body height (median of 1,457 men) is repeatable.
- **Decision:** adopted, with a wider ±.

### 4. Blending two bodies into a new one

- **Result:** no gain (waist 1.48 without, 1.62 with blending).
- **Decision:** dropped.

### 5. One network for all cases

- **Result:** worse than two specialised ones (hips 1.72 against 1.48 without weight, 1.49 against 1.12 with an imprecise weight).
- **Decision:** one network for height only, one for height and weight.

### 6. Learning from the app's own person detection

- **What:** the detection in the app draws outlines differently from perfect silhouettes. All bodies were rendered with varied cameras, light, skin and surroundings and sent through it (`training/gap.mjs`).
- **Result**, height only, tested on such outlines:

| Training | Bust | Waist | Navel | Hips |
|---|---|---|---|---|
| perfect silhouettes only | 3.0 | 2.2 | 2.4 | 2.3 |
| plus app outlines, front and side | 2.7 | 1.8 | 1.9 | 1.9 |
| plus oblique views at 45 and 135 degrees | 2.6 | 1.7 | 1.6 | 1.7 |
| plus less artificial noise | 2.5 | 1.6 | 1.5 | 1.6 |
| all bodies, longer training, four networks | 2.2 | 1.1 | 1.1 | 1.2 |

- **Decision:** adopted, this is the version online. The largest single step so far.

### 7. Twins in the data

- **What:** 32 of the 400 test bodies have a near-identical twin among the training bodies.
- **Result:** leaving out all suspicious ones (317 remain) does not change the errors.
- **Decision:** they are left out of all published numbers.

### 8. Public photos with tape measurements

- **What:** a small [public sample](https://huggingface.co/datasets/UniqueData/body-measurements-dataset), 19 adults, used locally only.
- **Result:** no fair test, nearly all wear loose clothes and the phone stands on the floor. It shows the damage if someone selects "underwear" but wears a T-shirt: 6.2 cm at the waist, against 2.7 cm from height and weight alone (previous network).
- **Decision:** a warning for loose clothing is planned.

### 9. Giving rare body shapes more weight in training

- **What:** very slim and very heavy people drawn two to five times as often.
- **Result:** waist 1.29 instead of 1.18. No gain for heavy people worth mentioning.
- **Decision:** dropped.

### 10. Wrong reference values

- **What:** about one in eleven listed chest values in NOMO does not fit the body it belongs to.
- **Result:** without them the largest bust errors fall from 7.7 to 6.1 cm, partly because the test became cleaner as well.
- **Decision:** adopted for the next version.

### 11. Sharper person detection

- **What:** [MODNet](https://github.com/ZHKKKe/MODNet) at two resolutions against MediaPipe, on rendered bodies with known outline.
- **Result:** no better, and considerably slower. The small quantised version fails completely.
- **Decision:** dropped. The outline itself is not the bottleneck, arms and hands are.

### 12. Several frames per direction

- **What:** one, two or all frames (3 to 10) per direction of one turn, short training.
- **Result:** waist 1.7 / 1.6 / 1.4 cm, hips 1.6 / 1.9 / 1.4 cm. More frames help a little. Further turns would mostly average out scatter that is already small.
- **Decision:** use all frames of one turn. No second turn for now.

### 13. External review

- **What:** an independent literature review of this project (by another AI model, checked against the sources).
- **Useful points:** the photo results had only been published after removing the offset of the very same test set, so the raw errors are now listed above. Mark hidden edges per height instead of discarding whole frames. Show unreliable results as unreliable. The scatter of hand measurement had been quoted from one study only.

### 14. Scans from another scanner

- **What:** 10 people in underwear from the [TEXEL dataset](https://github.com/m-krivov/Texel-BodyScan-Dataset) (CC BY-NC 4.0), real scans with ISO 8559-1 measurements. They went through the complete simulated turn.
- **Result:** waist 3.8 cm off on average, once 11 cm. The reference was measured again on the scans and is right. Two causes:
  - **Feet at the edge of the picture.** The 11 cm case. The app refuses such pictures, the training pictures had no such check, so the network had partly learned from broken examples.
  - **Elbows.** In slim people the elbow sticks out behind the back and makes the body about 3 cm too deep in the side view.
- **Decision:** the training pictures now pass the same checks as in the app. Two new inputs per view tell the network at which height an arm covers the left or the right edge. All pictures are being created again.

## Lessons

1. **Test on people from a different source.** Good numbers on held-out people from the same source hid a threefold error at the waist.
2. **Training pictures must pass exactly the checks of the app,** otherwise the network learns from pictures it will never see.
3. **Realistic outlines helped more than any change to the network.**
4. **Look at every outlier.** The causes were concrete and different: merged arms, cut-off feet, wrong reference values.
5. Plausible ideas often fail: blending bodies, weighting rare shapes and a sharper detection all brought nothing.

## Still to try

| Priority | Idea | Why | Status |
|---|---|---|---|
| 1 | Training pictures with the app's checks and the arm inputs | removes both causes found in experiment 14 | pictures are being created |
| 2 | 4,308 more bodies from [MPII Human Shape](https://www.mpi-inf.mpg.de/departments/computer-vision-and-machine-learning/software-and-datasets/humanshape) | another source and more athletic and heavy people. Free for non-commercial use | measured, pictures follow |
| 3 | TEXEL as a fixed test from a foreign source | never used for training | adopted |
| 4 | Combine the network with the plain geometry of the outline | the geometry does not pull unusual bodies towards the average | first test: 1.05 instead of 1.13 cm at the waist |
| 5 | Recognise unreliable results: disagreement between networks, geometry and both halves of the turn. Then ask for another turn | no outlier should look like a certain value | planned |
| 6 | Larger network, with and without BodyM, half the data | shows whether size, source or amount is the limit | planned |
| 7 | Predict the complete body shape as well | the network learns what belongs together | planned |
| 8 | Warn about loose clothing although "underwear" was selected | see experiment 8 | planned |
| 9 | Body part detection (BodyPix, about 1 MB) | only if the arm inputs are not enough | idea |
| 10 | Prefer frames without motion | motion is a known source of error | idea |

Not possible: tape measurements of own volunteers. Progress is therefore judged on public data, repeatability and population statistics.

## How experiments are judged

- People in a test are never used for training. Near-identical twins are removed.
- Mean error, 97% limit and fixed offset are reported, on the same source and on a foreign one.
- A change is adopted only if it helps on unseen people and does not make an important measurement clearly worse.
- Rendered bodies are easier than real recordings. Numbers from both are never mixed.
