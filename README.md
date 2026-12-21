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
| `shapes.js` | Compares the drawing with single islands and lakes, and scores whole views |
| `team.js` | Shares the search between several workers and combines their answers |
| `photo.js` | Turns an uploaded picture into a clean silhouette |
| `shapes-0.json` to `shapes-5.json` | 629,764 island and lake outlines, every one at least about 1 km wide |
| `shapes-6.json` | 87,198 islands that sit inside lakes, used for holes |
| `places.json` | City names used to label results |
| `tiles/` | Land, water and satellite map images |

## Limits

- The match combines how much of the drawn line has a real shoreline beside it with how much of the area overlaps. Points, notches, tips and holes count for more than plain edges, and every separate piece counts.
- Sharp shapes such as stars rarely exist in nature, so their best matches score low.
- The first search downloads about 90 MB of outlines.
- Islands and lakes under about 1 km wide are left out.
- It matches coastlines, islands, lakes and ground brightness, not roads or buildings.

## Credits

- Close satellite views: [Sentinel-2 cloudless](https://s2maps.eu) by [EOX IT Services GmbH](https://eox.at) (contains modified Copernicus Sentinel data 2016 & 2017), CC BY 4.0, loaded live
- Wide satellite views: NASA Blue Marble, from [threejs-earth](https://github.com/franky-adl/threejs-earth)
- Coasts and islands: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) (ODbL), from [roaring-landmask](https://pypi.org/project/roaring-landmask/)
- Lakes: [HydroLAKES](https://www.hydrosheds.org/products/hydrolakes) by Messager et al. 2016 (CC BY 4.0)
- Place names: [Natural Earth](https://www.naturalearthdata.com) (public domain)
