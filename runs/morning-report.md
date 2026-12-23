# Gridnight / Morning report

LIVE · Closed · ### Morning Update: Connectivity Issues Persist as Multiple Data Fetches Fail – Red Flags Highlighted Ahead of Further Probes

Start 12/23/2026, 12:56:26 AM EST / 2026-12-23T05:56:26.195Z

Last event 12/23/2026, 6:57:56 AM EST / 2026-12-23T11:57:56.631Z

6.025 h elapsed · 0 restarts · 21690 s in latest session · 0 repeated finished probes · 0 interrupted retries · 573 committed checkpoints

77 datasets checked across 68 publishers · 573 probes · 0 unchecked

66/77 healthy now · 175 failed observations, including recovered incidents.

13 of 77 latest probes supplied a freshness timestamp.

## Three moves before the second cup
1. Recheck HTTP status and provider uptime for IA Legislature / County — fetch failed
2. Recheck HTTP status and provider uptime for AL ADEM / Counties — fetch failed
3. Recheck HTTP status and provider uptime for SD BIT / County Boundaries — HTTP 523

## Overnight connectivity
8 network blips
- network_blip · probe/ia-legislature · fetch failed · 2026-12-23T06:19:03.748Z → recovery unconfirmed
- network_blip · probe/al-adem · fetch failed · 2026-12-23T06:22:23.373Z → recovery unconfirmed
- network_blip · probe/sd-bit · 523 · 2026-12-23T06:23:58.938Z → recovery unconfirmed
- network_blip · probe/mt-dnrc · 500 · 2026-12-23T06:25:00.620Z → recovery unconfirmed
- network_blip · probe/nv-dep · fetch failed · 2026-12-23T06:27:04.132Z → recovery unconfirmed
- network_blip · probe/nm-environment · TimeoutError · 2026-12-23T07:08:23.155Z → resumed 2026-12-23T09:04:27.235Z
- network_blip · probe/me-dep · TimeoutError · 2026-12-23T10:17:33.284Z → resumed 2026-12-23T11:12:15.876Z
- network_blip · probe/nm-environment · TimeoutError · 2026-12-23T11:08:33.377Z → recovery unconfirmed

## Coverage / first observation vs latest
~~~
protocol                     Start   Now   Delta
ArcGIS                       59/69 60/69      1
Census                         3/3   3/3      0
GeoJSON                        0/1   0/1      0
PMTiles                        2/2   2/2      0
Socrata                        1/2   1/2      0
~~~

## What broke and what came back
- 6× or-forestry · ArcGIS error 400 · human queue
- 6× tx-parks · ArcGIS error 400 · human queue
- 24× ia-legislature · fetch failed · human queue
- 6× mo-highway-patrol · ArcGIS error 400 · human queue
- 24× al-adem · fetch failed · human queue
- 24× sd-bit · HTTP 523 · human queue
- 24× mt-dnrc · HTTP 500 · human queue
- 24× nv-dep · fetch failed · human queue
- 1× wa-seattle · TimeoutError · recovered
- 4× us-noaa · TimeoutError · recovered
- 6× nyc · schema expected ["boro_name"] received [] / geometry expected "Polygon" received "missing" · human queue
- 1× quakes · catalog expected "2026-12-22T01:27:24.000Z" received "2026-12-23T06:54:38.000Z" · human queue
- 13× nm-environment · TimeoutError · human queue
- 1× nh-dot · fetch failed · recovered
- 1× vt-vcgi · TimeoutError · recovered
- 1× quakes · catalog expected "2026-12-22T01:27:24.000Z" received "2026-12-23T07:55:38.000Z" · human queue
- 1× quakes · catalog expected "2026-12-22T01:27:24.000Z" received "2026-12-23T08:55:38.000Z" · human queue
- 1× quakes · catalog expected "2026-12-22T01:27:24.000Z" received "2026-12-23T09:55:24.000Z" · human queue
- 4× me-dep · TimeoutError · recovered
- 1× quakes · catalog expected "2026-12-22T01:27:24.000Z" received "2026-12-23T10:55:38.000Z" · human queue
- 1× tx-parks · HTTP 500 · human queue
- 1× quakes · catalog expected "2026-12-22T01:27:24.000Z" received "2026-12-23T11:55:38.000Z" · human queue

## Tirion / gate receipts
- quakes · tirion/gridnight-quakes-d1a7d207d9-overnight-20261223 · 55afb5eb21fc1c1087f32dd1b4b5babc24c74a3a · https://sonarqube.us gate BLOCKED (rejected or scanner unavailable) · BLOCKED (rejected or scanner unavailable) · live re-probe: unverified

## Publisher health
~~~
publisher                    Start   Now   Delta
AK Commerce                    1/1   1/1      0
AL ADEM                        0/1   0/1      0
AR GIS                         1/1   1/1      0
AZ Geo                         1/1   1/1      0
AZ Phoenix                     1/1   1/1      0
CA Conservation                1/1   1/1      0
CA LA County                   1/1   1/1      0
CA San Diego                   1/1   1/1      0
City of Chicago                1/1   1/1      0
CO Denver                      1/1   1/1      0
CO Public Health               1/1   1/1      0
Cook County                    1/1   1/1      0
DC OCTO                        1/1   1/1      0
GA GIO                         1/1   1/1      0
HI Geodata                     1/1   1/1      0
IA Legislature                 0/1   0/1      0
ID Water Resources             1/1   1/1      0
IL DNR                         1/1   1/1      0
KY Water                       1/1   1/1      0
Lee County                     1/1   1/1      0
MA DOT                         1/1   1/1      0
Marion County                  1/1   1/1      0
Maryland iMap                  1/1   1/1      0
MassGIS                        1/1   1/1      0
MD SHA                         1/1   1/1      0
ME DEP                         1/1   1/1      0
MI Imagery                     1/1   1/1      0
Milwaukee County               1/1   1/1      0
MN Education                   1/1   1/1      0
MO Highway Patrol              0/1   0/1      0
Montana State Library          1/1   1/1      0
MT DNRC                        0/1   0/1      0
Napa County                    1/1   1/1      0
NC Center for Geographic Information and Analysis   1/1   1/1      0
NC Charlotte                   1/1   1/1      0
NC Raleigh                     1/1   1/1      0
NH DOT                         1/1   1/1      0
NJ OGIS                        2/2   2/2      0
NM Environment                 1/1   0/1     -1
NV DEP                         0/1   0/1      0
NY ITS                         2/2   2/2      0
NYC Planning                   0/1   0/1      0
OH OSIP                        1/1   1/1      0
OR Forestry                    0/1   0/1      0
PA DEP                         1/1   1/1      0
Protomaps                      2/2   2/2      0
SC North Charleston Sewer      1/1   1/1      0
SD BIT                         0/1   0/1      0
TX Austin                      1/1   1/1      0
TX Parks                       0/1   0/1      0
US BLM                         1/1   1/1      0
US Census Bureau               5/5   5/5      0
US EPA                         1/1   1/1      0
US FEMA                        2/2   2/2      0
US FWS                         1/1   1/1      0
US NOAA                        0/1   1/1      1
US NPS                         1/1   1/1      0
US USDA                        1/1   1/1      0
USGS                           0/1   0/1      0
UT Washington County           1/1   1/1      0
VA Fairfax County              1/1   1/1      0
Vermont Center for Geographic Information   1/1   1/1      0
VT ANR                         1/1   1/1      0
WA DNR                         1/1   1/1      0
WA King County                 2/2   2/2      0
WA Seattle                     0/1   1/1      1
Washington Technology Solutions   1/1   1/1      0
Wisconsin State Cartographer's Office   1/1   1/1      0
~~~

No timestamp means freshness is unknown. Elapsed time includes downtime. A checkpoint counts once per sweep, dataset and attempt.
