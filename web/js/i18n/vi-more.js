// The Vietnamese dictionaries loaded after the first frame (i18n.js loadMore(); ext/index.js waits for them before an
// extension module runs): every extension's dictionary and the strings of the data files the first screen does not read.
import advisors from "./vi-advisors.js";
import communesDict from "./vi-communes.js";
import poiDict from "./vi-poi.js";
import envDict from "./vi-env.js";
import societyDict from "./vi-society.js";
import timelineDict from "./vi-timeline.js";
import geoDict from "./vi-geo.js";
import livingDict from "./vi-living.js";
import storyDict from "./vi-story.js";
import atmosDict from "./vi-atmos.js";
import hexlifeDict from "./vi-hexlife.js";
import exploreDict from "./vi-explore.js";
import bordersDict from "./vi-borders.js";
import tableviewDict from "./vi-tableview.js";
import analysisDict from "./vi-analysis.js";
import nowDict from "./vi-now.js";
import travelDict from "./vi-travel.js";
import npcDict from "./vi-npc.js";
import skyDict from "./vi-sky.js";
import streetDict from "./vi-street.js";
import timelapseDict from "./vi-timelapse.js";
import dataMore from "./vi-data-more.js";

export const FILES = { "vi-data-more": dataMore, "vi-advisors": advisors, "vi-communes": communesDict, "vi-poi": poiDict, "vi-env": envDict, "vi-society": societyDict, "vi-timeline": timelineDict, "vi-geo": geoDict, "vi-living": livingDict, "vi-story": storyDict, "vi-atmos": atmosDict, "vi-hexlife": hexlifeDict, "vi-explore": exploreDict, "vi-borders": bordersDict, "vi-tableview": tableviewDict, "vi-analysis": analysisDict, "vi-now": nowDict, "vi-travel": travelDict, "vi-npc": npcDict, "vi-sky": skyDict, "vi-street": streetDict, "vi-timelapse": timelapseDict };
