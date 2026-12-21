# Map shape finder

Draw or upload a black-and-white picture and find the place on Earth that looks most like it from above.

## Run it

- **Online:** in this repository, open Settings, then Pages. Under "Branch" choose `main` and `/ (root)`, then Save. The page appears at `https://chadduffenshmoogle.github.io/map-shape-finder/`.
- **On a computer:** run `python3 -m http.server` in this folder and open `http://localhost:8000`. Opening `index.html` by double-clicking does not work, because browsers block it from reading the map files.

## Files

| File | What it does |
| --- | --- |
| `index.html` | The page: drawing, uploading and showing results |
| `worker.js` | Runs the search and compares large stretches of coast |
| `shapes.js` | Compares the drawing with single islands and lakes |
| `shapes.json` | About 8,300 island and lake outlines, with positions checked |
| `places.json` | City names used to label results |
| `tiles/` | Land, water and satellite map images |

## Limits

- The percentage is how much of the drawn line has a real shoreline right beside it (within 5.5% of the drawing's size).
- Sharp shapes such as stars rarely exist in nature, so their best matches score low.
- Some small islands can sit up to about 1 km off their real position.
- It matches coastlines, islands, lakes and ground brightness, not roads or buildings.

## Credits

- Close satellite views: [Sentinel-2 cloudless](https://s2maps.eu) by [EOX IT Services GmbH](https://eox.at) (contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0, loaded live
- Wide satellite views: NASA Blue Marble, from [threejs-earth](https://github.com/franky-adl/threejs-earth)
- Coastlines and lakes: GSHHG (LGPL), from [basemap-data-hires](https://pypi.org/project/basemap-data-hires/), and [Natural Earth](https://www.naturalearthdata.com) (public domain)
- Position checks: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), from [geo-maps](https://github.com/simonepri/geo-maps)
