# Data sources and third-party software

This repository contains no dataset, no photos and no measurements of individual people. It contains models that were trained on the following data.

| Source | Used for | Terms |
|---|---|---|
| [BodyM](https://adversarialbodysim.github.io/), Ruiz et al. 2022, [Human Body Measurement Estimation with Adversarial Augmentation](https://arxiv.org/abs/2210.05667) | silhouettes of photographed people | CC BY-NC 4.0 |
| [NOMO-3d-4K](https://zenodo.org/records/5172083), Yan, Wirta and Kämäräinen 2020, Silhouette Body Measurement Benchmarks (ICPR 2020), scans collected by NOMO Technologies Ltd, Finland | fitted body shapes and garment measurements | see below |
| [TEXEL BodyScan](https://github.com/m-krivov/Texel-BodyScan-Dataset), TEXEL LLC and Lomonosov Moscow State University | testing only, 10 people | CC BY-NC 4.0 |
| [ANSUR II](https://ph.health.mil/topics/workplacehealth/ergo/Pages/Anthropometric-Database.aspx), US Army 2012 | lengths, head, offset from scan to tape measure | approved for public release |
| [NHANES](https://www.cdc.gov/nchs/nhanes/), US CDC | offset from scan to tape measure | public domain |

**NOMO-3d-4K:** the Zenodo record is tagged CC BY 4.0. Its description, however, says that the database is "only used for scientific purpose", that it must not be redistributed or modified, that companies need to ask for commercial use, and that including it or parts of it in a proprietary program requires written permission. OneTurn does not redistribute any of the data, only a model trained on it, is non-commercial and publishes its source and training code.

**BodyM:** the AWS registry names the licence "Attribution-Non Commercial 4.0" but links to the text of CC BY 4.0. OneTurn follows the stricter reading.

**What we found out (December 2026, not legal advice):**

- [Creative Commons](https://creativecommons.org/using-cc-licensed-works-for-ai-training-2/) says that licence conditions apply to AI training only where copyright permission is required, that a NonCommercial restriction then covers everything up to sharing the trained model, and that attribution can be a link to the source of the data.
- In Germany, [section 44b of the Copyright Act](https://www.gesetze-im-internet.de/urhg/__44b.html) allows automated analysis of lawfully accessible works unless the rights holder has reserved this. Whether that covers the training itself is disputed, a ruling of the Federal Court of Justice (I ZR 281/25) is pending.
- The terms of NOMO-3d-4K are therefore not fully clear for a project like this one. **Rights holders who object can [open an issue](https://github.com/pschroee/oneturn/issues), and the model will be retrained without their data.**

## Software

| Software | Licence |
|---|---|
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) and its pose landmarker model, Google | Apache 2.0, https://www.apache.org/licenses/LICENSE-2.0 |
| [React](https://react.dev), Meta | MIT |

Not affiliated with any of the projects and companies named here, including FashionCraft and OpenSloper.
