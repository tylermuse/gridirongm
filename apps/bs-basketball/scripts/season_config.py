"""Single source of truth for the season the BBGM NBA roster files are on.

BBGM names a season by the year it ENDS: 2025-26 is "2026" and 2026-27 is
"2027". Every roster script (weekly_roster_update.py, build_vanilla_bbgm.py,
season_consistency.py, validate_roster.py) derives its years from
CURRENT_SEASON, so rolling to 2027-28 is a one-line change here.
"""
import os

CURRENT_SEASON = 2027                 # 2026-27
PREV_SEASON = CURRENT_SEASON - 1      # 2025-26: last completed season, last draft held
START_YEAR = CURRENT_SEASON - 1       # calendar year the current season tips off in

APP = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
ROSTER_DIR = os.path.join(APP, 'public', 'rosters')
ROSTER = os.path.join(ROSTER_DIR, 'BBGM_NBA_Roster_2026_Updated.json')
VANILLA = os.path.join(ROSTER_DIR, 'BBGM_NBA_Roster_2026_Vanilla.json')
OPENING_NIGHT = os.path.join(ROSTER_DIR, 'BBGM_NBA_Roster_2026_OpeningNight.json')
ALL_ROSTERS = [ROSTER, VANILLA, OPENING_NIGHT]

# Length of a rookie-scale deal by draft round (seasons after the draft year):
# a 2025 first-rounder's deal runs through BBGM season 2029.
ROOKIE_SCALE_YEARS = {1: 4}
