# stefanc-wx.github.io

The personal website of Stefan Cecelski. Plain HTML, CSS, and JavaScript, with no build step: open `index.html` in a browser to see it.

## Changing things

| To change | Edit |
|---|---|
| Words, jobs, skills, publications | `index.html` |
| Which work lights up for each skill | the `data-tags` on each project, role, and publication in `index.html` |
| Colors, light and dark | the top of `assets/css/site.css` |
| The CV | replace `assets/docs/Cecelski_cv.pdf` (use the version without an email address) |

## Model Volatility Index

`.github/workflows/site.yml` runs twice a day, at 08:37 and 20:37 UTC, when every model's 00Z or 12Z run is in. GitHub sometimes drops scheduled runs, so the schedule can list extra times as backups: a run does nothing if the index has already been updated since 08:30 or 20:30 UTC. It collects the newest forecasts from Open-Meteo, works out the index, saves `data/volatility.js`, and publishes the site. Visitors' browsers never call Open-Meteo.

- **Models:** GFS, ECMWF IFS, ECMWF AIFS, and AIGFS. Variables: daily high and low temperature (midnight to midnight, local time), one to five days ahead.
- **Run-to-run change (65%):** the average change in each model's forecast across three runs, each about 24 hours apart.
- **Spread (35%):** the standard deviation between the models' newest forecasts.
- **Usual:** each part is divided by its average over the last 30 days for the same place and lead time, and by at least 1 °F.
- **History:** `tools/history` holds one small file for each of the last 30 days, with that day's change and spread for every place and lead time. The first run of each day adds the day that just finished and deletes the oldest. If runs were missed, the next one fetches the missing days. If you change the models, the history is rebuilt by itself. If you edit `tools/points.json`, delete `tools/history` so it is rebuilt.
- **Cycles and time:** the page shows each model's newest run and when the data was collected. A model whose run changed during collection is left out of the cycle line.
- **Score:** `100 × (1 − 2^−x)`, where `x` is the weighted result. The usual amount scores 50, twice the usual 75, and half 29.

Open-Meteo's `previous_dayK` values are forecasts made K days before the valid time, not K days before today. For a date D days ahead, columns below D all repeat the newest run. `tools/volatility.mjs` accounts for this and `tools/volatility.test.mjs` checks it.

Run it by hand with `node tools/update.mjs` (about four minutes and 900 of the 10,000 free calls a day, so two runs use about 1,700; rebuilding all 30 days of history takes about 2,200 calls). Test it with `node --test tools/volatility.test.mjs`.

## Checks

- **On every branch** (`.github/workflows/check.yml`): tests the index calculation, then `tools/check.mjs` looks for broken links, missing files, incomplete index data, and email addresses on the page. If the index code differs from `master`, it also does a trial update with live data and saves nothing.
- **Before publishing** (`.github/workflows/site.yml`): the same tests and checks. If they fail, the live site stays as it was. If only the daily data fails, the site is published with the previous index and the run is marked as failed.

## Credits

Weather data by [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0), free for non-commercial use. Boundaries from [us-atlas](https://github.com/topojson/us-atlas) (U.S. Census Bureau). Typeface: Archivo (SIL Open Font License).
