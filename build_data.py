"""
Data for "Wyoming's parks and public lands", a scrolling story map.

Downloads and prepares:
  * Who manages Wyoming's land: USGS PAD-US 4.1, fee-owned land only, acres by manager.
  * National Park Service units in Wyoming: boundaries from the NPS Land Resources Division.
  * NPS recreation visits by month, 2000 to the latest complete year: NPS IRMA visitor use statistics.
  * Wyoming state parks, historic sites and recreation areas: PAD-US, manager "SPR".

Run:  python build_data.py   -> writes data/*.geojson and data/*.json
"""
from pathlib import Path
import io
import json
import time

import geopandas as gpd
import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
OUT = HERE / 'data'
OUT.mkdir(exist_ok=True)
PADUS = 'https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/'
NPS_BND = ('https://services1.arcgis.com/fBc8EJBxQRMcHlei/arcgis/rest/services/'
           'NPS_Land_Resources_Division_Boundary_and_Tract_Data_Service/FeatureServer/2/query')
IRMA = 'https://irmaservices.nps.gov/v3/rest/stats/visitation'
WY_ACRES = 62_603_000      # land and water area of Wyoming, rounded (Census: 97,813 sq mi x 640)
MANAGER_TYPES = {'FED': 'Federal', 'STAT': 'State', 'TRIB': 'Tribal', 'LOC': 'Local government',
                 'NGO': 'Nonprofit', 'DIST': 'Special district', 'JNT': 'Joint', 'PVT': 'Private', 'UNK': 'Unknown'}
FED_NAMES = {'BLM': 'Bureau of Land Management', 'USFS': 'U.S. Forest Service', 'NPS': 'National Park Service',
             'FWS': 'U.S. Fish and Wildlife Service', 'USBR': 'Bureau of Reclamation', 'DOD': 'Department of Defense',
             'DOE': 'Department of Energy', 'OTHF': 'Other federal', 'USACE': 'Army Corps of Engineers'}


def get(url, params, tries=5, as_json=True):
    for i in range(tries):
        try:
            r = requests.get(url, params=params, timeout=300, headers={'Accept': 'application/json'})
            r.raise_for_status()
            return r.json() if as_json else r.text
        except requests.RequestException as e:
            if i == tries - 1:
                raise
            print('  retrying after error:', e)
            time.sleep(5 * (i + 1))


def stats(layer, where, group):
    js = get(PADUS + layer + '/FeatureServer/0/query', {
        'where': where, 'groupByFieldsForStatistics': group, 'f': 'json',
        'outStatistics': json.dumps([{'statisticType': 'sum', 'onStatisticField': 'GIS_Acres', 'outStatisticFieldName': 'acres'}])})
    return {f['attributes'][group]: f['attributes']['acres'] for f in js['features']}


def land_managers():
    by_type = stats('Manager_Type_PADUS', "State_Nm='WY' AND Category='Fee'", 'Mang_Type')
    by_fed = stats('Manager_Name_PADUS', "State_Nm='WY' AND Category='Fee' AND Mang_Type='FED'", 'Mang_Name')
    total_public = sum(v for k, v in by_type.items() if k != 'PVT')
    out = {
        'source': 'USGS Protected Areas Database of the United States (PAD-US) 4.1, Category = Fee, State_Nm = WY',
        'wyoming_total_acres_reference': WY_ACRES,
        'by_manager_type': sorted([{'code': k, 'name': MANAGER_TYPES.get(k, k), 'acres': round(v),
                                    'pct_of_wyoming': round(100 * v / WY_ACRES, 1)} for k, v in by_type.items()],
                                  key=lambda d: -d['acres']),
        'federal_by_agency': sorted([{'code': k, 'name': FED_NAMES.get(k, k), 'acres': round(v),
                                      'pct_of_wyoming': round(100 * v / WY_ACRES, 1)} for k, v in by_fed.items()],
                                    key=lambda d: -d['acres']),
        'public_and_nonprofit_fee_acres': round(total_public),
    }
    (OUT / 'land_managers.json').write_text(json.dumps(out, indent=1))
    print('Land managers (fee):', {d['code']: d['acres'] for d in out['by_manager_type']})
    print('  federal by agency:', {d['code']: d['acres'] for d in out['federal_by_agency']})
    return out


def nps_units():
    txt = get(NPS_BND, {'where': "STATE='WY' OR UNIT_CODE IN ('YELL','BICA')", 'outFields': 'UNIT_CODE,UNIT_NAME,UNIT_TYPE,STATE',
                        'outSR': 4326, 'maxAllowableOffset': 0.002, 'geometryPrecision': 5, 'f': 'geojson'}, as_json=False)
    g = gpd.read_file(io.StringIO(txt))
    g = g.dissolve('UNIT_CODE', as_index=False, aggfunc='first')
    g['acres_total'] = (g.to_crs(5070).area / 4046.856).round()
    wy = gpd.read_file('https://www2.census.gov/geo/tiger/GENZ2023/shp/cb_2023_us_state_20m.zip')
    wy = wy[wy.STUSPS == 'WY'].to_crs(5070)
    g['acres_in_wy'] = (gpd.clip(g.to_crs(5070), wy).area.reindex(g.index).fillna(0) / 4046.856).round()
    g[['UNIT_CODE', 'UNIT_NAME', 'UNIT_TYPE', 'acres_total', 'acres_in_wy', 'geometry']].to_file(OUT / 'nps_units.geojson', driver='GeoJSON')
    print('NPS units:', g[['UNIT_CODE', 'UNIT_NAME', 'acres_total', 'acres_in_wy']].to_string(index=False))
    return g


def visitation(codes):
    rows = []
    end_year = time.gmtime().tm_year
    for start in range(2000, end_year + 1, 5):
        js = get(IRMA, {'unitCodes': ','.join(codes), 'startMonth': 1, 'startYear': start, 'endMonth': 12, 'endYear': min(start + 4, end_year)})
        rows += js
    df = pd.DataFrame(rows)[['UnitCode', 'UnitName', 'Year', 'Month', 'RecreationVisitors']]
    df = df.drop_duplicates(['UnitCode', 'Year', 'Month'])
    months = df.groupby('Year').Month.nunique()
    complete = [int(y) for y, n in months.items() if n == 12]
    last_full = max(y for y in complete if df[df.Year == y].groupby('UnitCode').Month.nunique().min() == 12)
    df = df[df.Year <= last_full]
    out = {'source': 'NPS Visitor Use Statistics (IRMA), recreation visits', 'first_year': int(df.Year.min()),
           'last_complete_year': int(last_full),
           'units': {c: {'name': g.UnitName.iloc[0],
                         'monthly': g.sort_values(['Year', 'Month'])[['Year', 'Month', 'RecreationVisitors']].values.tolist()}
                     for c, g in df.groupby('UnitCode')}}
    (OUT / 'nps_visitation.json').write_text(json.dumps(out, separators=(',', ':')))
    annual = df.groupby(['UnitCode', 'Year']).RecreationVisitors.sum().unstack()
    print('NPS visits (last 3 complete years):\n', annual.iloc[:, -3:].to_string())
    return out


def state_parks():
    txt = get(PADUS + 'Manager_Name_PADUS/FeatureServer/0/query',
              {'where': "State_Nm='WY' AND Mang_Name='SPR'", 'outFields': 'Unit_Nm,Des_Tp,GIS_Acres,Category',
               'outSR': 4326, 'maxAllowableOffset': 0.0005, 'geometryPrecision': 5, 'f': 'geojson'}, as_json=False)
    g = gpd.read_file(io.StringIO(txt))
    g['Unit_Nm'] = g.Unit_Nm.str.strip().replace({'Lander Cemetary': 'Lander Cemetery'})
    g['geometry'] = g.geometry.make_valid().buffer(0)        # some PAD-US polygons are invalid; repair before merging
    kind = {'SP': 'State park', 'SHCA': 'State historic site', 'SREC': 'State recreation area',
            'SRMA': 'State recreation area', 'SOTH': 'Other state site'}
    d = g.dissolve('Unit_Nm', aggfunc={'GIS_Acres': 'sum', 'Des_Tp': 'first'}, as_index=False)
    d['kind'] = d.Des_Tp.map(kind).fillna('Other state site')
    d['acres'] = d.GIS_Acres.round()
    d['geometry'] = d.geometry.make_valid()
    d[['Unit_Nm', 'kind', 'acres', 'geometry']].rename(columns={'Unit_Nm': 'name'}).to_file(OUT / 'state_parks.geojson', driver='GeoJSON')
    print(f'State sites: {len(d)} units, {d.acres.sum():,.0f} acres')
    print(d.sort_values('acres', ascending=False)[['Unit_Nm', 'kind', 'acres']].head(10).to_string(index=False))
    return d


if __name__ == '__main__':
    import sys
    only = sys.argv[1:]                       # e.g. `python build_data.py state_parks` to rebuild one part
    if not only or 'land' in only:
        land_managers()
    if not only or 'nps' in only:
        units = nps_units()
        visitation(units.UNIT_CODE.tolist())
    if not only or 'state_parks' in only:
        state_parks()
    (OUT / 'built.json').write_text(json.dumps({'built_utc': time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime())}))
