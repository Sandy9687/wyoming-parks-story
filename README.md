# Wyoming's parks and public lands: story map and visitation dashboard

A scrolling story map, like an ArcGIS StoryMap but built with open tools. As the reader scrolls,
the map moves and switches layers to tell the story of who owns Wyoming's land, how its
national parks are visited, and what the state park system protects. A dashboard at the end
lets readers explore monthly visits for each National Park Service unit.

## Files

| File | What it does |
|---|---|
| `build_data.ipynb` | Jupyter notebook, in explained sections, that pulls the public data and writes small files to `data/` |
| `index.html`, `story.css`, `story.js` | The story map (Leaflet, IntersectionObserver) and dashboard (inline SVG charts) |
| `data/land_managers.json` | Fee-owned acres in Wyoming by manager type and federal agency |
| `data/nps_units.geojson` | Boundaries of the seven NPS units in Wyoming, simplified for the web |
| `data/nps_visitation.json` | Monthly recreation visits for each unit, 2000 to the last complete year |
| `data/state_parks.geojson` | Wyoming State Parks, Historic Sites and Trails lands, dissolved by site |

## Data sources (all public, no account needed)

- USGS Protected Areas Database of the United States (PAD-US 4.1), Esri-hosted feature services.
  Only `Category = 'Fee'` records are counted, because easements and overlapping designations
  would otherwise count the same acre more than once.
- National Park Service Land Resources Division boundaries.
- NPS Visitor Use Statistics (IRMA) REST service for monthly recreation visits.
- Basemap: USGS The National Map shaded relief; county outlines from the U.S. Census Bureau.

## Notes and limits

- Tribal trust land, such as the Wind River Reservation, is recorded differently in PAD-US and is not part of the ownership shares.
- Acres of NPS units are measured in an equal-area projection (EPSG:5070). Acres of state sites are the PAD-US GIS acres.
- PAD-US geometries for state lands needed `make_valid` before dissolving.
- Yellowstone and Bighorn Canyon visit counts cover the whole unit, including the parts in Montana and Idaho.
- Map colors for state sites follow the PAD-US designation type, which lists several forts and trail sites as state parks.
- Deep links: `#step=yell` (any step name) or `#dashboard`.

## Run it

```
pip install -r requirements.txt
jupyter nbconvert --to notebook --execute --inplace build_data.ipynb   # or run the cells in VS Code
python -m http.server 8000      # then open http://localhost:8000/
```

The page must be served over HTTP (not opened as a file) because it loads the JSON files with `fetch`.
