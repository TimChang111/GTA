import type { OsmOverpassResponse } from './types';

/**
 * Real-coordinate Shanghai Lujiazui (31.2397, 121.4998) Overpass JSON fallback dataset.
 * Used ONLY when all 3 live Overpass API endpoints are unreachable or rate-limited,
 * ensuring the user can always verify projection, road hierarchy, buildings, water, and test driving.
 */
export const SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE: OsmOverpassResponse = {
  version: 0.6,
  generator: 'OSM Offline Fallback (Shanghai Lujiazui Real Coordinates)',
  elements: [
    // --- Water: Huangpu River (West side of Lujiazui) ---
    {
      type: 'way',
      id: 900001,
      tags: { natural: 'water', waterway: 'riverbank', name: '黄浦江' },
      geometry: [
        { lat: 31.2452, lon: 121.4943 },
        { lat: 31.2452, lon: 121.4972 },
        { lat: 31.2428, lon: 121.4963 },
        { lat: 31.2402, lon: 121.4956 },
        { lat: 31.2375, lon: 121.4958 },
        { lat: 31.2342, lon: 121.4966 },
        { lat: 31.2342, lon: 121.4943 },
        { lat: 31.2452, lon: 121.4943 },
      ],
    },
    // Lujiazui Central Green Lake
    {
      type: 'way',
      id: 900002,
      tags: { natural: 'water', name: '陆家嘴中心绿地湖' },
      geometry: [
        { lat: 31.2409, lon: 121.5015 },
        { lat: 31.2413, lon: 121.5023 },
        { lat: 31.2407, lon: 121.5029 },
        { lat: 31.2401, lon: 121.5024 },
        { lat: 31.2403, lon: 121.5016 },
        { lat: 31.2409, lon: 121.5015 },
      ],
    },

    // --- Roads: Real Lujiazui Network ---
    // Century Avenue (世纪大道 - Trunk / Primary boulevard running NW-SE through center)
    {
      type: 'way',
      id: 100001,
      tags: { highway: 'trunk', name: '世纪大道' },
      geometry: [
        { lat: 31.2416, lon: 121.4977 },
        { lat: 31.2402, lon: 121.4995 },
        { lat: 31.2392, lon: 121.5008 },
        { lat: 31.2377, lon: 121.5029 },
        { lat: 31.2358, lon: 121.5052 },
      ],
    },
    // Lujiazui Ring Road (陆家嘴环路 - Primary loop)
    {
      type: 'way',
      id: 100002,
      tags: { highway: 'primary', name: '陆家嘴环路' },
      geometry: [
        { lat: 31.2418, lon: 121.4978 },
        { lat: 31.2428, lon: 121.4998 },
        { lat: 31.2424, lon: 121.5026 },
        { lat: 31.2406, lon: 121.5038 },
        { lat: 31.2382, lon: 121.5035 },
        { lat: 31.2367, lon: 121.5018 },
        { lat: 31.2369, lon: 121.4992 },
        { lat: 31.2388, lon: 121.4975 },
        { lat: 31.2418, lon: 121.4978 },
      ],
    },
    // Yincheng Middle Road (银城中路 - Secondary)
    {
      type: 'way',
      id: 100003,
      tags: { highway: 'secondary', name: '银城中路' },
      geometry: [
        { lat: 31.2442, lon: 121.5014 },
        { lat: 31.2422, lon: 121.5012 },
        { lat: 31.2398, lon: 121.5011 },
        { lat: 31.2374, lon: 121.5012 },
        { lat: 31.2348, lon: 121.5015 },
      ],
    },
    // Dongtai Road (东泰路 - Secondary, branching cleanly southeast away from Century Ave)
    {
      type: 'way',
      id: 100004,
      tags: { highway: 'secondary', name: '东泰路' },
      geometry: [
        { lat: 31.2392, lon: 121.5008 },
        { lat: 31.2396, lon: 121.5021 },
        { lat: 31.2395, lon: 121.5034 },
        { lat: 31.2393, lon: 121.5048 },
      ],
    },
    // Huayuanshiqiao Road (花园石桥路 - Secondary)
    {
      type: 'way',
      id: 100005,
      tags: { highway: 'secondary', name: '花园石桥路' },
      geometry: [
        { lat: 31.2375, lon: 121.4968 },
        { lat: 31.2375, lon: 121.4996 },
        { lat: 31.2374, lon: 121.5024 },
        { lat: 31.2373, lon: 121.5050 },
      ],
    },
    // Lujiazui West Road (陆家嘴西路 - Primary)
    {
      type: 'way',
      id: 100006,
      tags: { highway: 'primary', name: '陆家嘴西路' },
      geometry: [
        { lat: 31.2416, lon: 121.4977 },
        { lat: 31.2412, lon: 121.4966 },
        { lat: 31.2400, lon: 121.4962 },
        { lat: 31.2382, lon: 121.4964 },
        { lat: 31.2360, lon: 121.4972 },
      ],
    },
    // Binjiang Avenue (滨江大道 - Tertiary)
    {
      type: 'way',
      id: 100007,
      tags: { highway: 'tertiary', name: '滨江大道' },
      geometry: [
        { lat: 31.2448, lon: 121.4976 },
        { lat: 31.2426, lon: 121.4967 },
        { lat: 31.2402, lon: 121.4960 },
        { lat: 31.2375, lon: 121.4962 },
        { lat: 31.2346, lon: 121.4970 },
      ],
    },
    // Fenghe Road (丰和路 - Tertiary)
    {
      type: 'way',
      id: 100008,
      tags: { highway: 'tertiary', name: '丰和路' },
      geometry: [
        { lat: 31.2442, lon: 121.4985 },
        { lat: 31.2422, lon: 121.4986 },
        { lat: 31.2400, lon: 121.4987 },
        { lat: 31.2380, lon: 121.4986 },
      ],
    },
    // Pudong South Road (浦东南路 - Primary)
    {
      type: 'way',
      id: 100009,
      tags: { highway: 'primary', name: '浦东南路' },
      geometry: [
        { lat: 31.2448, lon: 121.5048 },
        { lat: 31.2415, lon: 121.5049 },
        { lat: 31.2385, lon: 121.5048 },
        { lat: 31.2348, lon: 121.5046 },
      ],
    },
    // Lujiazui East Road (陆家嘴东路 - Secondary)
    {
      type: 'way',
      id: 100010,
      tags: { highway: 'secondary', name: '陆家嘴东路' },
      geometry: [
        { lat: 31.2406, lon: 121.5038 },
        { lat: 31.2404, lon: 121.5051 },
      ],
    },
    // Residential & Service Connectors
    {
      type: 'way',
      id: 100011,
      tags: { highway: 'residential', name: '明珠环岛支路' },
      geometry: [
        { lat: 31.2416, lon: 121.4977 },
        { lat: 31.2422, lon: 121.4986 },
        { lat: 31.2413, lon: 121.4995 },
        { lat: 31.2402, lon: 121.4995 },
      ],
    },
    {
      type: 'way',
      id: 100012,
      tags: { highway: 'residential', name: '金茂广场通道' },
      geometry: [
        { lat: 31.2392, lon: 121.5008 },
        { lat: 31.2386, lon: 121.5002 },
        { lat: 31.2375, lon: 121.5002 },
      ],
    },
    {
      type: 'way',
      id: 100013,
      tags: { highway: 'service', name: '国金中心通道' },
      geometry: [
        { lat: 31.2397, lon: 121.4998 },
        { lat: 31.2389, lon: 121.5001 },
        { lat: 31.2375, lon: 121.4999 },
      ],
    },

    // --- Buildings: Iconic Shanghai Lujiazui Footprints (cleared cleanly off road corridors) ---
    // Shanghai Tower (上海中心大厦 - 632m, east of Yincheng Middle Rd)
    {
      type: 'way',
      id: 200001,
      tags: { building: 'commercial', name: '上海中心大厦', height: '240' },
      geometry: [
        { lat: 31.2361, lon: 121.5016 },
        { lat: 31.2365, lon: 121.5020 },
        { lat: 31.2362, lon: 121.5024 },
        { lat: 31.2356, lon: 121.5023 },
        { lat: 31.2355, lon: 121.5017 },
        { lat: 31.2361, lon: 121.5016 },
      ],
    },
    // Jin Mao Tower (金茂大厦 - positioned cleanly north of Century Ave & south of Dongtai Rd)
    {
      type: 'way',
      id: 200002,
      tags: { building: 'commercial', name: '金茂大厦', height: '195' },
      geometry: [
        { lat: 31.2384, lon: 121.5024 },
        { lat: 31.2390, lon: 121.5024 },
        { lat: 31.2390, lon: 121.5030 },
        { lat: 31.2384, lon: 121.5030 },
        { lat: 31.2384, lon: 121.5024 },
      ],
    },
    // Shanghai World Financial Center (上海环球金融中心 - south of Huayuanshiqiao Rd)
    {
      type: 'way',
      id: 200003,
      tags: { building: 'commercial', name: '上海环球金融中心', height: '215' },
      geometry: [
        { lat: 31.2364, lon: 121.5026 },
        { lat: 31.2370, lon: 121.5026 },
        { lat: 31.2370, lon: 121.5032 },
        { lat: 31.2364, lon: 121.5032 },
        { lat: 31.2364, lon: 121.5026 },
      ],
    },
    // Shanghai IFC North Tower (国金中心北座)
    {
      type: 'way',
      id: 200004,
      tags: { building: 'commercial', name: '国金中心北座', 'building:levels': '53' },
      geometry: [
        { lat: 31.2392, lon: 121.4989 },
        { lat: 31.2397, lon: 121.4995 },
        { lat: 31.2392, lon: 121.4999 },
        { lat: 31.2387, lon: 121.4993 },
        { lat: 31.2392, lon: 121.4989 },
      ],
    },
    // Shanghai IFC South Tower (国金中心南座 - shifted slightly east of Fenghe Rd)
    {
      type: 'way',
      id: 200005,
      tags: { building: 'commercial', name: '国金中心南座', 'building:levels': '46' },
      geometry: [
        { lat: 31.2379, lon: 121.4990 },
        { lat: 31.2384, lon: 121.4990 },
        { lat: 31.2384, lon: 121.4997 },
        { lat: 31.2379, lon: 121.4997 },
        { lat: 31.2379, lon: 121.4990 },
      ],
    },
    // Oriental Pearl Base (东方明珠 - clear north-west of Lujiazui Ring Rd)
    {
      type: 'way',
      id: 200006,
      tags: { building: 'tower', name: '东方明珠广播电视塔', height: '180' },
      geometry: [
        { lat: 31.2430, lon: 121.4972 },
        { lat: 31.2435, lon: 121.4976 },
        { lat: 31.2433, lon: 121.4981 },
        { lat: 31.2428, lon: 121.4979 },
        { lat: 31.2427, lon: 121.4974 },
        { lat: 31.2430, lon: 121.4972 },
      ],
    },
    // Bank of China Tower (中银大厦)
    {
      type: 'way',
      id: 200007,
      tags: { building: 'office', name: '上海中银大厦', 'building:levels': '50' },
      geometry: [
        { lat: 31.2416, lon: 121.5003 },
        { lat: 31.2422, lon: 121.5003 },
        { lat: 31.2422, lon: 121.5009 },
        { lat: 31.2416, lon: 121.5009 },
        { lat: 31.2416, lon: 121.5003 },
      ],
    },
    // Surrounding Financial District Blocks
    {
      type: 'way',
      id: 200008,
      tags: { building: 'office', name: '汇丰银行大楼', 'building:levels': '42' },
      geometry: [
        { lat: 31.2400, lon: 121.5000 },
        { lat: 31.2405, lon: 121.5000 },
        { lat: 31.2405, lon: 121.5007 },
        { lat: 31.2400, lon: 121.5007 },
        { lat: 31.2400, lon: 121.5000 },
      ],
    },
    {
      type: 'way',
      id: 200009,
      tags: { building: 'office', name: '震旦国际大楼', 'building:levels': '38' },
      geometry: [
        { lat: 31.2398, lon: 121.4968 },
        { lat: 31.2404, lon: 121.4968 },
        { lat: 31.2404, lon: 121.4974 },
        { lat: 31.2398, lon: 121.4974 },
        { lat: 31.2398, lon: 121.4968 },
      ],
    },
    {
      type: 'way',
      id: 200010,
      tags: { building: 'commercial', name: '正大广场', 'building:levels': '11' },
      geometry: [
        { lat: 31.2399, lon: 121.4978 },
        { lat: 31.2405, lon: 121.4978 },
        { lat: 31.2405, lon: 121.4984 },
        { lat: 31.2399, lon: 121.4984 },
        { lat: 31.2399, lon: 121.4978 },
      ],
    },
    {
      type: 'way',
      id: 200011,
      tags: { building: 'office', 'building:levels': '32' },
      geometry: [
        { lat: 31.2430, lon: 121.5015 },
        { lat: 31.2436, lon: 121.5015 },
        { lat: 31.2436, lon: 121.5023 },
        { lat: 31.2430, lon: 121.5023 },
        { lat: 31.2430, lon: 121.5015 },
      ],
    },
    {
      type: 'way',
      id: 200012,
      tags: { building: 'office', 'building:levels': '28' },
      geometry: [
        { lat: 31.2414, lon: 121.5038 },
        { lat: 31.2420, lon: 121.5038 },
        { lat: 31.2420, lon: 121.5045 },
        { lat: 31.2414, lon: 121.5045 },
        { lat: 31.2414, lon: 121.5038 },
      ],
    },
    {
      type: 'way',
      id: 200013,
      tags: { building: 'yes' },
      geometry: [
        { lat: 31.2397, lon: 121.50395 },
        { lat: 31.2402, lon: 121.50395 },
        { lat: 31.2402, lon: 121.50455 },
        { lat: 31.2397, lon: 121.50455 },
        { lat: 31.2397, lon: 121.50395 },
      ],
    },
    {
      type: 'way',
      id: 200014,
      tags: { building: 'office', 'building:levels': '24' },
      geometry: [
        { lat: 31.2382, lon: 121.5039 },
        { lat: 31.2388, lon: 121.5039 },
        { lat: 31.2388, lon: 121.5046 },
        { lat: 31.2382, lon: 121.5046 },
        { lat: 31.2382, lon: 121.5039 },
      ],
    },
    {
      type: 'way',
      id: 200015,
      tags: { building: 'commercial', 'building:levels': '18' },
      geometry: [
        { lat: 31.2364, lon: 121.4976 },
        { lat: 31.2371, lon: 121.4976 },
        { lat: 31.2371, lon: 121.4986 },
        { lat: 31.2364, lon: 121.4986 },
        { lat: 31.2364, lon: 121.4976 },
      ],
    },
    {
      type: 'way',
      id: 200016,
      tags: { building: 'yes' },
      geometry: [
        { lat: 31.2356, lon: 121.4992 },
        { lat: 31.2363, lon: 121.4992 },
        { lat: 31.2363, lon: 121.5002 },
        { lat: 31.2356, lon: 121.5002 },
        { lat: 31.2356, lon: 121.4992 },
      ],
    },
    {
      type: 'way',
      id: 200017,
      tags: { building: 'office', 'building:levels': '35' },
      geometry: [
        { lat: 31.2431, lon: 121.4990 },
        { lat: 31.2438, lon: 121.4990 },
        { lat: 31.2438, lon: 121.5002 },
        { lat: 31.2431, lon: 121.5002 },
        { lat: 31.2431, lon: 121.4990 },
      ],
    },
    {
      type: 'way',
      id: 200018,
      tags: { building: 'yes' },
      geometry: [
        { lat: 31.2434, lon: 121.5030 },
        { lat: 31.2442, lon: 121.5030 },
        { lat: 31.2442, lon: 121.5042 },
        { lat: 31.2434, lon: 121.5042 },
        { lat: 31.2434, lon: 121.5030 },
      ],
    },
  ],
};

export const BEIJING_GUOMAO_OFFLINE_SAMPLE: OsmOverpassResponse = {
  version: 0.6,
  generator: 'OSM Offline Fallback (Beijing Guomao CBD Real Coordinates)',
  elements: [
    {
      type: 'way',
      id: 310001,
      tags: { highway: 'trunk', name: '建国门外大街' },
      geometry: [
        { lat: 39.9086, lon: 116.4552 },
        { lat: 39.9086, lon: 116.4605 },
        { lat: 39.9086, lon: 116.4658 },
      ],
    },
    {
      type: 'way',
      id: 310002,
      tags: { highway: 'trunk', name: '东三环中路' },
      geometry: [
        { lat: 39.9140, lon: 116.4614 },
        { lat: 39.9086, lon: 116.4614 },
        { lat: 39.9034, lon: 116.4614 },
      ],
    },
    {
      type: 'way',
      id: 310003,
      tags: { highway: 'primary', name: '光华路' },
      geometry: [
        { lat: 39.9122, lon: 116.4555 },
        { lat: 39.9122, lon: 116.4614 },
        { lat: 39.9122, lon: 116.4656 },
      ],
    },
    {
      type: 'way',
      id: 310004,
      tags: { highway: 'secondary', name: '景辉街' },
      geometry: [
        { lat: 39.9104, lon: 116.4614 },
        { lat: 39.9104, lon: 116.4655 },
      ],
    },
    {
      type: 'way',
      id: 310005,
      tags: { highway: 'secondary', name: '金桐东路' },
      geometry: [
        { lat: 39.9136, lon: 116.4638 },
        { lat: 39.9086, lon: 116.4638 },
        { lat: 39.9045, lon: 116.4638 },
      ],
    },
    {
      type: 'way',
      id: 310006,
      tags: { highway: 'tertiary', name: '东大桥路' },
      geometry: [
        { lat: 39.9138, lon: 116.4574 },
        { lat: 39.9086, lon: 116.4574 },
        { lat: 39.9042, lon: 116.4574 },
      ],
    },
    {
      type: 'way',
      id: 310007,
      tags: { highway: 'residential', name: '国贸南路' },
      geometry: [
        { lat: 39.9064, lon: 116.4574 },
        { lat: 39.9064, lon: 116.4638 },
      ],
    },
    {
      type: 'way',
      id: 320001,
      tags: { building: 'commercial', name: '中国尊 (中信大厦)', height: '230' },
      geometry: [
        { lat: 39.9110, lon: 116.4622 },
        { lat: 39.9117, lon: 116.4622 },
        { lat: 39.9117, lon: 116.4631 },
        { lat: 39.9110, lon: 116.4631 },
        { lat: 39.9110, lon: 116.4622 },
      ],
    },
    {
      type: 'way',
      id: 320002,
      tags: { building: 'commercial', name: '国贸大厦 A 座', height: '190' },
      geometry: [
        { lat: 39.9094, lon: 116.4588 },
        { lat: 39.9102, lon: 116.4588 },
        { lat: 39.9102, lon: 116.4602 },
        { lat: 39.9094, lon: 116.4602 },
        { lat: 39.9094, lon: 116.4588 },
      ],
    },
    {
      type: 'way',
      id: 320003,
      tags: { building: 'commercial', name: '北京银泰中心', height: '150' },
      geometry: [
        { lat: 39.9069, lon: 116.4589 },
        { lat: 39.9078, lon: 116.4589 },
        { lat: 39.9078, lon: 116.4604 },
        { lat: 39.9069, lon: 116.4604 },
        { lat: 39.9069, lon: 116.4589 },
      ],
    },
    {
      type: 'way',
      id: 320004,
      tags: { building: 'office', name: '央视总部大楼', height: '165' },
      geometry: [
        { lat: 39.9128, lon: 116.4621 },
        { lat: 39.9136, lon: 116.4621 },
        { lat: 39.9136, lon: 116.4633 },
        { lat: 39.9128, lon: 116.4633 },
        { lat: 39.9128, lon: 116.4621 },
      ],
    },
    {
      type: 'way',
      id: 320005,
      tags: { building: 'office', 'building:levels': '36' },
      geometry: [
        { lat: 39.9093, lon: 116.4623 },
        { lat: 39.9100, lon: 116.4623 },
        { lat: 39.9100, lon: 116.4633 },
        { lat: 39.9093, lon: 116.4633 },
        { lat: 39.9093, lon: 116.4623 },
      ],
    },
    {
      type: 'way',
      id: 320006,
      tags: { building: 'office', 'building:levels': '28' },
      geometry: [
        { lat: 39.9070, lon: 116.4622 },
        { lat: 39.9078, lon: 116.4622 },
        { lat: 39.9078, lon: 116.4633 },
        { lat: 39.9070, lon: 116.4633 },
        { lat: 39.9070, lon: 116.4622 },
      ],
    },
    {
      type: 'way',
      id: 320007,
      tags: { building: 'office', 'building:levels': '32' },
      geometry: [
        { lat: 39.9108, lon: 116.4586 },
        { lat: 39.9116, lon: 116.4586 },
        { lat: 39.9116, lon: 116.4602 },
        { lat: 39.9108, lon: 116.4602 },
        { lat: 39.9108, lon: 116.4586 },
      ],
    },
  ],
};

export const CHENGDU_CHUNXI_OFFLINE_SAMPLE: OsmOverpassResponse = {
  version: 0.6,
  generator: 'OSM Offline Fallback (Chengdu Chunxi / Taikoo Li Real Coordinates)',
  elements: [
    {
      type: 'way',
      id: 410001,
      tags: { highway: 'primary', name: '红星路三段' },
      geometry: [
        { lat: 30.6608, lon: 104.0812 },
        { lat: 30.6562, lon: 104.0813 },
        { lat: 30.6515, lon: 104.0816 },
      ],
    },
    {
      type: 'way',
      id: 410002,
      tags: { highway: 'primary', name: '总府路' },
      geometry: [
        { lat: 30.6584, lon: 104.0764 },
        { lat: 30.6582, lon: 104.0813 },
        { lat: 30.6580, lon: 104.0865 },
      ],
    },
    {
      type: 'way',
      id: 410003,
      tags: { highway: 'secondary', name: '东大街下东大街段' },
      geometry: [
        { lat: 30.6538, lon: 104.0764 },
        { lat: 30.6536, lon: 104.0815 },
        { lat: 30.6534, lon: 104.0864 },
      ],
    },
    {
      type: 'way',
      id: 410004,
      tags: { highway: 'secondary', name: '纱帽街' },
      geometry: [
        { lat: 30.6580, lon: 104.0846 },
        { lat: 30.6556, lon: 104.0845 },
        { lat: 30.6534, lon: 104.0844 },
      ],
    },
    {
      type: 'way',
      id: 410005,
      tags: { highway: 'tertiary', name: '中纱帽街' },
      geometry: [
        { lat: 30.6561, lon: 104.0813 },
        { lat: 30.6560, lon: 104.0845 },
      ],
    },
    {
      type: 'way',
      id: 410006,
      tags: { highway: 'pedestrian', name: '春熙路步行街' },
      geometry: [
        { lat: 30.6582, lon: 104.0792 },
        { lat: 30.6562, lon: 104.0793 },
        { lat: 30.6538, lon: 104.0794 },
      ],
    },
    {
      type: 'way',
      id: 420001,
      tags: { building: 'commercial', name: '成都国际金融中心 IFS', height: '165' },
      geometry: [
        { lat: 30.6553, lon: 104.0799 },
        { lat: 30.6572, lon: 104.0799 },
        { lat: 30.6572, lon: 104.0810 },
        { lat: 30.6553, lon: 104.0810 },
        { lat: 30.6553, lon: 104.0799 },
      ],
    },
    {
      type: 'way',
      id: 420002,
      tags: { building: 'commercial', name: '成都远洋太古里', 'building:levels': '5' },
      geometry: [
        { lat: 30.6546, lon: 104.0819 },
        { lat: 30.6558, lon: 104.0819 },
        { lat: 30.6558, lon: 104.0840 },
        { lat: 30.6546, lon: 104.0840 },
        { lat: 30.6546, lon: 104.0819 },
      ],
    },
    {
      type: 'way',
      id: 420003,
      tags: { building: 'commercial', 'building:levels': '4' },
      geometry: [
        { lat: 30.6563, lon: 104.0819 },
        { lat: 30.6575, lon: 104.0819 },
        { lat: 30.6575, lon: 104.0839 },
        { lat: 30.6563, lon: 104.0839 },
        { lat: 30.6563, lon: 104.0819 },
      ],
    },
    {
      type: 'way',
      id: 420004,
      tags: { building: 'commercial', 'building:levels': '24' },
      geometry: [
        { lat: 30.6544, lon: 104.0774 },
        { lat: 30.6558, lon: 104.0774 },
        { lat: 30.6558, lon: 104.0788 },
        { lat: 30.6544, lon: 104.0788 },
        { lat: 30.6544, lon: 104.0774 },
      ],
    },
    {
      type: 'way',
      id: 420005,
      tags: { building: 'office', 'building:levels': '30' },
      geometry: [
        { lat: 30.6587, lon: 104.0818 },
        { lat: 30.6598, lon: 104.0818 },
        { lat: 30.6598, lon: 104.0834 },
        { lat: 30.6587, lon: 104.0834 },
        { lat: 30.6587, lon: 104.0818 },
      ],
    },
  ],
};

export const CHONGQING_JIEFANGBEI_OFFLINE_SAMPLE: OsmOverpassResponse = {
  version: 0.6,
  generator: 'OSM Offline Fallback (Chongqing Jiefangbei Real Coordinates)',
  elements: [
    {
      type: 'way',
      id: 500001,
      tags: { natural: 'water', waterway: 'riverbank', name: '嘉陵江' },
      geometry: [
        { lat: 29.5625, lon: 106.5718 },
        { lat: 29.5625, lon: 106.5822 },
        { lat: 29.5608, lon: 106.5822 },
        { lat: 29.5604, lon: 106.5768 },
        { lat: 29.5610, lon: 106.5718 },
        { lat: 29.5625, lon: 106.5718 },
      ],
    },
    {
      type: 'way',
      id: 510001,
      tags: { highway: 'primary', name: '民族路' },
      geometry: [
        { lat: 29.5596, lon: 106.5812 },
        { lat: 29.5582, lon: 106.5784 },
        { lat: 29.5572, lon: 106.5770 },
        { lat: 29.5558, lon: 106.5742 },
      ],
    },
    {
      type: 'way',
      id: 510002,
      tags: { highway: 'primary', name: '民权路' },
      geometry: [
        { lat: 29.5572, lon: 106.5770 },
        { lat: 29.5561, lon: 106.5754 },
        { lat: 29.5542, lon: 106.5732 },
      ],
    },
    {
      type: 'way',
      id: 510003,
      tags: { highway: 'secondary', name: '新华路' },
      geometry: [
        { lat: 29.5582, lon: 106.5815 },
        { lat: 29.5562, lon: 106.5784 },
        { lat: 29.5546, lon: 106.5762 },
      ],
    },
    {
      type: 'way',
      id: 510004,
      tags: { highway: 'secondary', name: '沧白路' },
      geometry: [
        { lat: 29.5602, lon: 106.5764 },
        { lat: 29.5596, lon: 106.5790 },
        { lat: 29.5596, lon: 106.5812 },
      ],
    },
    {
      type: 'way',
      id: 510005,
      tags: { highway: 'tertiary', name: '邹容路' },
      geometry: [
        { lat: 29.5594, lon: 106.5758 },
        { lat: 29.5572, lon: 106.5770 },
        { lat: 29.5554, lon: 106.5782 },
      ],
    },
    {
      type: 'way',
      id: 520001,
      tags: { building: 'commercial', name: '重庆环球金融中心 WFC', height: '190' },
      geometry: [
        { lat: 29.5572, lon: 106.5784 },
        { lat: 29.5578, lon: 106.5784 },
        { lat: 29.5578, lon: 106.5791 },
        { lat: 29.5572, lon: 106.5791 },
        { lat: 29.5572, lon: 106.5784 },
      ],
    },
    {
      type: 'way',
      id: 520002,
      tags: { building: 'commercial', name: '重庆国泰艺术中心', 'building:levels': '9' },
      geometry: [
        { lat: 29.5586, lon: 106.5768 },
        { lat: 29.5592, lon: 106.5768 },
        { lat: 29.5592, lon: 106.5776 },
        { lat: 29.5586, lon: 106.5776 },
        { lat: 29.5586, lon: 106.5768 },
      ],
    },
    {
      type: 'way',
      id: 520003,
      tags: { building: 'commercial', name: '重百大楼', 'building:levels': '28' },
      geometry: [
        { lat: 29.5567, lon: 106.5742 },
        { lat: 29.5573, lon: 106.5742 },
        { lat: 29.5573, lon: 106.5750 },
        { lat: 29.5567, lon: 106.5750 },
        { lat: 29.5567, lon: 106.5742 },
      ],
    },
    {
      type: 'way',
      id: 520004,
      tags: { building: 'office', 'building:levels': '42' },
      geometry: [
        { lat: 29.5566, lon: 106.5778 },
        { lat: 29.5573, lon: 106.5778 },
        { lat: 29.5573, lon: 106.5788 },
        { lat: 29.5566, lon: 106.5788 },
        { lat: 29.5566, lon: 106.5778 },
      ],
    },
  ],
};

export function getOfflineFallbackForCoords(
  lat: number,
  lon: number,
): { name: string; data: OsmOverpassResponse; lat: number; lon: number } | null {
  const presets = [
    { name: '上海陸家嘴', lat: 31.2397, lon: 121.4998, data: SHANGHAI_LUJIAZUI_OFFLINE_SAMPLE },
    { name: '北京國貿 CBD', lat: 39.9087, lon: 116.4605, data: BEIJING_GUOMAO_OFFLINE_SAMPLE },
    { name: '成都春熙路 / 太古里', lat: 30.6562, lon: 104.0815, data: CHENGDU_CHUNXI_OFFLINE_SAMPLE },
    { name: '重慶解放碑', lat: 29.5572, lon: 106.577, data: CHONGQING_JIEFANGBEI_OFFLINE_SAMPLE },
  ];
  for (const p of presets) {
    if (Math.abs(lat - p.lat) < 0.01 && Math.abs(lon - p.lon) < 0.01) {
      return p;
    }
  }
  return null;
}

