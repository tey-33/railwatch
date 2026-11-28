# RailWatch

RailWatch reads Copernicus Sentinel-1 radar along the railways of Thessaly, Greece, and flags stretches where the ground moved differently from its usual behaviour. It is a CASSINI Hackathon prototype built on data from the EU Space Programme.

Live site (Ukrainian and English): https://tey-33.github.io/railwatch/

RailWatch helps engineers decide where to look first. It does not score damage or certify a line as safe.

## What it shows

- **Recent passes**: every 6-day Sentinel-1 pair on ascending track 102 since August 2026, processed on Copernicus Data Space Ecosystem (CDSE) with the ESA APEx openEO service `sentinel1_sar_interferogram` (ESA SNAP). A GitHub Actions job checks the CDSE catalogue twice a day and processes each new pass.
- **Archive**: any COMET LiCSAR interferogram of the same track from 2016 to January 2024, read directly in the browser.
- **Thessaly 2021**: the March 2021 earthquake sequence with the February controls used in the research.
- Three railways from OpenStreetMap: the Athens–Thessaloniki main line (Ε 85), Palaiofarsalos–Kalambaka (Ε 856) and Larissa–Volos (Ε 853, under reconstruction after Storm Daniel).

## The rule

Shared by the website and the data job (`js/core.js`):

1. Sample the railway every 100 m.
2. Subtract line-of-sight displacement at points 500 m apart, where coherence is at least 0.30 at both ends.
3. Compare with the same endpoints in the three previous pairs of the same length. Excess = |event difference| − largest |control difference|. A stretch is flagged only when it exceeds all three.
4. Separately, compare each point's coherence with its own history (median − now, minimum − now).

## Processing pipeline

```
scripts/live_update.py      find new passes (CDSE OData), run openEO jobs for IW1 bursts 217172–217176,
                            mosaic onto a 0.001° grid, write data/live/<pair>/los.tif and coh.tif
scripts/summarize-live.mjs  apply the rule to every railway and pair, update data/live/catalog.json
scripts/build-lines.mjs     extract the railways from Overpass exports into data/lines.json
scripts/validate_sign.py    compare a CDSE pair with LiCSAR to confirm phase sign and units
```

**Validation.** The CDSE openEO result for 3–9 March 2021 (burst 217175, IW1) was gridded the same way and compared with the COMET LiCSAR interferogram of the same pair over 180,153 cells with coherence ≥ 0.30 in both: correlation 0.993, regression slope 1.003 (same sign and units), median absolute difference 0.17 rad (about 0.08 cm). Coherence correlates at 0.75, since the two chains use different estimation windows.

Automatic updates need two repository secrets, `OPENEO_CLIENT_ID` and `OPENEO_CLIENT_SECRET`, from an OAuth client created in the CDSE Sentinel Hub dashboard. Each burst pair costs about 10 CDSE processing units; the free tier gives 10,000 per month.

Locally:

```sh
pip install openeo rasterio numpy
npm ci
python scripts/live_update.py --start 2026-08-01   # interactive CDSE login on first run
node scripts/summarize-live.mjs
```

The site is static: `index.html`, `styles.css`, `js/` and `data/` are served by GitHub Pages.

## Data and attribution

Contains modified Copernicus Sentinel data 2016–2026. Recent pairs processed on the Copernicus Data Space Ecosystem. Archive interferograms by COMET LiCSAR (CC BY 4.0). Sentinel-2 cloudless 2020 by EOX IT Services GmbH (CC BY-NC-SA 4.0). Railways © OpenStreetMap contributors (ODbL). Epicentres from USGS.
