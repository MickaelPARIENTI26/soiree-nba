// Extraits fictifs au format exact des fichiers SportsDataverse.
export const LOGS = `season_id,player_id,player_name,team_id,team_abbreviation,game_id,game_date,wl,min,fgm,fg3m,fg3a,reb,ast,stl,blk,pts,season,season_type
22026,201,Élan Test,11,CHI,0022600001,2026-12-20,W,31,9,2,8,7,5,3,1,25,2027,regular-season
22026,202,Bref Test,11,CHI,0022600001,2026-12-20,W,0,0,0,0,0,0,0,,0,2027,regular-season
22026,301,Miami Test,12,MIA,0022600001,2026-12-20,L,28,4,1,5,3,2,0,0,9,2027,regular-season`;

export const SCHEDULE = `game_id,season,season_type,game_date,matchup,home_team_id,home_team_abbreviation,home_team_name,home_pts,home_wl,away_team_id,away_team_abbreviation,away_team_name,away_pts,away_wl
0012600001,2027,preseason,2026-10-05,x,11,CHI,Chicago Test,1,W,12,MIA,Miami Test,0,L
0022600001,2027,regular-season,2026-12-20,x,11,CHI,Chicago Test,1,W,12,MIA,Miami Test,0,L
0022600002,2027,regular-season,2026-12-25,x,11,CHI,Chicago Test,,,13,NYK,New York Test,,
0062600001,2027,nba-cup,2026-12-11,x,12,MIA,Miami Test,1,W,13,NYK,New York Test,0,L
0032600001,2027,all-star,2027-02-14,x,11,CHI,Chicago Test,,,12,MIA,Miami Test,,
0052600001,2027,play-in,2027-04-14,x,11,CHI,Chicago Test,,,12,MIA,Miami Test,,
0042600001,2027,playoffs,2027-04-18,x,11,CHI,Chicago Test,,,12,MIA,Miami Test,,`;

export const ROSTERS = `team_id,season,league_id,player,player_id
11,2027,00,Élan Test,201
11,2027,00,Bref Test,202
12,2027,00,Miami Test,301`;

export const TIMES = `id,date,time_valid,status_type_name,home_abbreviation,away_abbreviation
1,2026-12-26T01:00Z,true,STATUS_SCHEDULED,CHI,NY
2,2026-12-21T01:00Z,true,STATUS_POSTPONED,CHI,MIA
3,2027-04-18T04:00Z,false,STATUS_SCHEDULED,CHI,MIA`;

export const INJURIES = `season,report_datetime,game_date,game_id,team_id,person_id,report_player_name,current_status,reason
2027,2026-12-25T13:00:00.000000,2026-12-25,0022600002,11,201,"Test, Élan",Out,Genou
2027,2026-12-25T13:00:00.000000,2026-12-25,0022600002,11,202,"Test, Bref",Out,Dos
2027,2026-12-25T13:00:00.000000,2026-12-25,0022600002,13,301,"Test, Miami",Out,Repos
2027,2026-12-25T17:30:00.000000,2026-12-25,0022600002,11,201,"Test, Élan",Questionable,Genou
2027,2026-12-25T17:30:00.000000,2026-12-25,0022600002,11,,,,NOT YET SUBMITTED`;
