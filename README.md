# RailWatch

RailWatch reads Copernicus Sentinel-1 radar along railways anywhere in the world and flags stretches where the ground moved differently from its usual behaviour. It is a CASSINI Hackathon prototype built on data from the EU Space Programme.

Live site (Ukrainian and English): https://tey-33.github.io/railwatch/

RailWatch helps engineers decide where to look first. It does not score damage or certify a line as safe.

## How it works for users

1. The world map shows every railway (OpenRailwayMap) and every railway RailWatch already follows.
2. Anyone can click **Add a railway**, click on a track and send a request. No account is needed: the request goes to a public Google Form whose responses are published as CSV.
3. Every 15 minutes a GitHub Actions job (`scripts/rw.py run`) reads new requests, finds the railway in OpenStreetMap, picks the Sentinel-1 track and bursts that cover it from the Copernicus Data Space Ecosystem (CDSE) catalogue, and submits processing jobs on CDSE.
4. Later runs collect finished jobs, mosaic the bursts, apply the RailWatch rule and publish the result. A new railway usually appears within 1–2 hours, and is then updated after every Sentinel-1 pass (6 or 12 days).

Processing uses the free CDSE quota (10,000 units a month; about 10 units per burst per pair). When it runs out, new work waits for the next month; nothing is billed.

The Larissa railways in Thessaly also have an archive mode (COMET LiCSAR interferograms, 2016 to January 2024, read in the browser) and the March 2021 earthquake case from the research.

## The rule

Shared by the website and the pipeline (`js/core.js`):

1. Sample the railway every 100 m.
2. Subtract line-of-sight displacement at points 500 m apart, where coherence is at least 0.30 at both ends.
3. Compare with the same endpoints in the three previous pairs of the same length. Excess = |event difference| − largest |control difference|. A stretch is flagged only when it exceeds all three.
4. Separately, compare each point's coherence with its own history (median − now, minimum − now).

## Pipeline

```
scripts/rw.py            intake requests, create sites, submit and collect CDSE openEO jobs,
                         mosaic bursts onto a 0.001° grid, write data/sites/<id>/pairs/<pair>/{los,coh}.tif
scripts/summarize.mjs    apply the rule to every site and pair; build data/sites/index.json
scripts/validate_sign.py compare a CDSE pair with LiCSAR to confirm phase sign and units
scripts/build-lines.mjs  extract the Thessaly railways from Overpass exports
```

Interferograms come from the ESA APEx openEO service `sentinel1_sar_interferogram` (ESA SNAP) on CDSE. Bursts are aligned to each other by the median phase offset in their overlap.

**Validation.** The CDSE result for 3–9 March 2021 (burst 217175, IW1) was gridded the same way and compared with the COMET LiCSAR interferogram of the same pair over 180,153 cells with coherence ≥ 0.30 in both: correlation 0.993, regression slope 1.003 (same sign and units), median absolute difference 0.17 rad (about 0.08 cm). Coherence correlates at 0.75, since the two chains use different estimation windows.

The workflow needs two repository secrets, `OPENEO_CLIENT_ID` and `OPENEO_CLIENT_SECRET`, from an OAuth client created in the CDSE Sentinel Hub dashboard.

Locally:

```sh
pip install -r requirements.txt
npm ci
python scripts/rw.py add 50.322 30.305 "Kyiv–Fastiv"   # create a site
python scripts/rw.py run                              # interactive CDSE login on first run
node scripts/summarize.mjs
```

## Data and attribution

Contains modified Copernicus Sentinel data 2016–2026, processed on the Copernicus Data Space Ecosystem. Archive interferograms by COMET LiCSAR (CC BY 4.0). Sentinel-2 cloudless 2020 by EOX IT Services GmbH (CC BY-NC-SA 4.0). Railways © OpenStreetMap contributors (ODbL), rendered by OpenRailwayMap. Epicentres from USGS.
