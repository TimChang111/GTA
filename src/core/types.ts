export interface LatLon {
  lat: number;
  lon: number;
}

export interface Point2D {
  x: number;
  z: number;
}

export interface CityPreset {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
}

export interface OsmGeomPoint {
  lat: number;
  lon: number;
}

export interface OsmElement {
  type: 'way' | 'node' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  nodes?: number[];
  tags?: Record<string, string>;
  geometry?: OsmGeomPoint[];
}

export interface OsmOverpassResponse {
  version?: number;
  generator?: string;
  elements: OsmElement[];
}

export type RoadTier =
  | 'motorway'
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'residential'
  | 'service';

export interface RoadTierStyle {
  tier: RoadTier;
  labelZh: string;
  width: number;
  y: number;
  color: number;
  dashColor: 'yellow' | 'white' | 'none';
  dashLength: number;
  gapLength: number;
  dashWidth: number;
  isMainRoad: boolean;
}

export interface ParsedRoad {
  id: number;
  name: string;
  highway: string;
  tier: RoadTier;
  width: number;
  y: number;
  points: Point2D[];
  oneway: boolean;
}

export interface RoadSegment {
  roadId: number;
  name: string;
  tier: RoadTier;
  tierLabelZh: string;
  width: number;
  isMainRoad: boolean;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  dx: number;
  dz: number;
  lengthSq: number;
  length: number;
}

export interface ParsedBuilding {
  id: number;
  name: string;
  footprint: Point2D[];
  height: number;
  areaSqm: number;
  levels?: number;
}

export interface ParsedWater {
  id: number;
  name: string;
  polygon: Point2D[];
}

export interface SpawnPose {
  x: number;
  z: number;
  heading: number; // Radians around +Y axis; forward vector is (sin(heading), 0, cos(heading))
  roadName: string;
  tierLabelZh: string;
}

export interface NearestRoadInfo {
  name: string;
  tier: RoadTier;
  tierLabelZh: string;
  distance: number;
}

export interface ParsedCityData {
  origin: LatLon;
  roads: ParsedRoad[];
  buildings: ParsedBuilding[];
  waters: ParsedWater[];
  roadSegments: RoadSegment[];
  spawn: SpawnPose;
  stats: {
    roadCount: number;
    buildingCount: number;
    waterCount: number;
    namedRoadCount: number;
  };
}

export interface GeoBounds {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface TeleportHub {
  id: string;
  name: string;
  subtitle: string;
  lat: number;
  lon: number;
}

export type CameraMode = 'chase' | 'hood' | 'god';
export type GamePhase = 'title' | 'playing' | 'paused';
export type DataSourceKind = 'live' | 'cache' | 'imported' | 'offline-sample';

export interface LoadCityResult {
  cityData: ParsedCityData;
  source: DataSourceKind;
  endpointUsed?: string;
  notice?: string;
}
