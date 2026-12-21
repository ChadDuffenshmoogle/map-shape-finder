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
| `shapes.json` | About 36,000 island and lake outlines |
| `places.json` | City names used to label results |
| `tiles/` | Land, water and satellite map images |

## Limits

- Small remote lakes can be a few kilometres off their real position.
- It matches coastlines, islands, lakes and ground brightness, not roads or buildings.

## Credits

- Close satellite views: [Sentinel-2 cloudless](https://s2maps.eu) by [EOX IT Services GmbH](https://eox.at) (contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0, loaded live
- Wide satellite views: NASA Blue Marble, from [threejs-earth](https://github.com/franky-adl/threejs-earth)
- Coastlines and lakes: GSHHG (LGPL), from [basemap-data-hires](https://pypi.org/project/basemap-data-hires/), and [Natural Earth](https://www.naturalearthdata.com) (public domain)
