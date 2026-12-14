# OneTurn

**One turn, all your measurements.** Body measurements for sewing, taken with the camera of your phone or laptop.

**[Open the app](https://pschroee.github.io/oneturn/)** · [Deutsch](README.de.md)

- **Easy:** enter height and weight, prop up the phone, turn once. The app tells you out loud what to do.
- **Private:** everything is calculated on your device. No picture and no measurement is stored or sent, and connections to other servers are blocked.
- **Useful:** 23 measurements, each with its precision and definition. Copy them as text, download a PDF, or copy a message that an AI agent or pattern software can work with.
- **Two languages:** English and German, for texts, voice and exports.

For non-commercial use only, see [Licence](#licence). OneTurn is not a medical device.

## Measuring

1. Wear close-fitting underwear or tight sportswear, barefoot, hair tied back flat. The camera cannot see your body under loose clothing.
2. Set up the camera:
   - **Phone, alone:** upright at hip height, almost vertical, 2 to 3 m away.
   - **Phone, with a helper:** they hold it at hip height and stay in place.
   - **Laptop:** on a table with the lid almost vertical, 3 to 4 m away.
3. Stand with your arms held away from your body, then turn once slowly. A ring shows which sides are still missing.

If something essential was not recorded, the app asks for that part once more by itself.

## Accuracy

The ± in the app means: for two out of three people the true value lies within it. All numbers below are from people the network had never seen, in cm.

**Clean outlines:** mean error on 400 bodies held back from training. In brackets: 97% of people are below this.

| | Women | Men |
|---|---|---|
| Bust / chest | 1.8 (5.3) | 1.5 (4.0) |
| Waist | 0.7 (2.3) | 0.8 (2.2) |
| Waist at navel | 0.7 (2.2) | 0.8 (2.3) |
| Hips | 0.6 (1.7) | 0.8 (2.3) |
| Thigh | 1.2 | 0.9 |
| Inseam | 1.0 | 1.2 |

**Real photos:** mean error on the BodyM test sets, after removing a fixed offset, because that dataset defines its measurements differently.

| | Laboratory | Everyday surroundings |
|---|---|---|
| Bust / chest | 2.0 | 2.7 |
| Waist at navel | 1.7 | 2.9 |
| Hips | 1.2 | 1.8 |

For comparison: two trained people with a tape measure differ by roughly 1.5 cm at waist and hips ([WHO](https://iris.who.int/server/api/core/bitstreams/ca408ade-05c9-4b7c-8967-6ee5b5e0ccd8/content)).

**What is not proven yet:** there is no larger comparison of the finished app on real phones with a tape measure. Before cutting a close-fitting garment, sew a test garment or check bust, waist and hips. If you compare your own values, an issue with the differences (no pictures, no personal data) is very welcome.

Weight matters: entering 1 kg too much adds roughly half a centimetre to the circumferences.

## How it works

1. **Outline:** [MediaPipe](https://github.com/google-ai-edge/mediapipe) finds joints and silhouette in every video frame. Your height sets the scale, the motion sensor corrects a tilted phone.
2. **Network:** the left and right edges of the outline from the front and from the side, together with height, weight and sex, go into five small neural networks (1.5 MB, `src/network.ts`, no library needed).
3. **Tape measure:** body scans and tape measures differ systematically, for example at the hips. A fixed offset derived from over 20,000 people measured by hand corrects this.
4. **Independent check:** from the whole turn, the app also calculates circumferences by pure geometry (circumference = π × mean width, Cauchy). If both disagree strongly, the ± grows.
5. **Lengths and head:** partly from the joints, partly from the usual proportions for this height, weight and sex. Marked as an estimate where the camera does not see them.

In normal or loose clothing only height, weight and sex count, and the app says so.

## For AI agents and pattern software

"Copy message for AI" contains all measurements with key, precision, source and definition, and instructions that apply to any program: keep ease separate, match by definition instead of name, and what was not measured. Two optional sections follow:

- **[FashionCraft](https://github.com/opopina/fashioncraft):** a ready-made avatar, calculated back from the measurements, plus a smaller and a larger one at the edges of the precision.
- **OpenSloper:** the measurement file.

## Run it yourself

Requires Node.js 22 or newer.

```bash
npm install            # also downloads the pose model once (9 MB)
npm run phone          # HTTPS in your Wi-Fi, with a QR code for the phone
npm run phone:tunnel   # if the phone rejects the certificate, uses cloudflared
npm run build          # static files in dist/ for any web server with HTTPS
```

| Folder | Content |
|---|---|
| `src/` | the app. `geometry.ts` and `estimate.ts` do the measuring, `i18n/` contains all texts |
| `src/network-data/` | the trained network |
| `training/` | scripts to train everything again, see [training/README.md](training/README.md) |
| `tests/` | unit tests and a test of the complete app with a fake camera |

**Tests:** `npm test` checks geometry, network, exports and translations. `tests/e2e.mjs` sends a rendered 3D body through the whole app, `tests/quit.mjs` checks that camera and voice really stop. Both need Chrome and ffmpeg, and your own body as `tests/figures/<name>.obj` (metres, y up, facing z) with `<name>.json` containing the joints `shoulder`, `elbow` and `hand` of the left arm as `[x, y, z]`.

**Another language:** copy `src/i18n/en.ts`, translate it and add it to `src/i18n/index.ts`. The compiler and a test report anything missing.

## Licence

**Non-commercial use only.** The code is under the PolyForm Noncommercial License 1.0.0, the trained models under CC BY-NC 4.0, see [LICENSE.md](LICENSE.md). Data sources and third-party software are listed in [NOTICE.md](NOTICE.md).
