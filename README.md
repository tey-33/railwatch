# RailWatch

Website for RailWatch, a CASSINI hackathon research prototype that uses Copernicus Sentinel-1 radar interferometry to show where ground beside a railway moved differently during an earthquake than it usually does.

Live site: https://tey-33.github.io/railwatch/

RailWatch helps an engineer decide where more information or an inspection would be useful. It does not score damage or certify a line as safe.

## What the site shows

- **Map**: Copernicus Sentinel-1 interferograms of the March 2021 Thessaly earthquake sequence (COMET LiCSAR, ascending track 102, frame 102A_04971_141314) over the Copernicus Sentinel-2 cloudless basemap: wrapped phase, line-of-sight displacement and coherence for each event interval, with railways and USGS epicentres.
- **Railway explorer**: the Athens–Thessaloniki main line (Ε 85) and the Palaiofarsalos–Kalambaka line (Ε 856) sampled every 100 m. For each 500 m comparison it shows the event difference, its excess over three same-duration February controls, and each point's coherence drop below its own history.
- **Research results**: numbers from the frozen research run (handoff of 27 November 2026), which used a January 2021 railway extract.

## Rebuilding the data

`scripts/build-data.mjs` reads LiCSAR GeoTIFFs (`*.geo.unw.tif`, `*.geo.cc.tif`, `*.geo.diff_pha.tif`) for the three event pairs and six February controls, plus an Overpass export of `railway=rail` ways, and writes `data/layers/*.png` and `data/railwatch.json`.

```sh
npm ci
npm run build-data   # expects ../railwatch-data/licsar and ../railwatch-data/osm/rail.json
```

Products are downloaded from `https://gws-access.jasmin.ac.uk/public/nceo_geohazards/LiCSAR_products.public/102/102A_04971_141314/interferograms/<pair>/`.

The site itself has no build step: `index.html`, `styles.css`, `main.js` and `data/` are served as static files by GitHub Pages.

## Data and attribution

LiCSAR contains modified Copernicus Sentinel data 2021 analysed by COMET (CC BY 4.0). Sentinel-2 cloudless 2020 by EOX IT Services GmbH, contains modified Copernicus Sentinel data 2020 (CC BY-NC-SA 4.0). Railways © OpenStreetMap contributors (ODbL). Epicentres from USGS.
