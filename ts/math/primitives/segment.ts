import type { Point } from './point.js';
import {
  distance,
  normalize,
  subtract,
  dot,
  add,
  scale,
  magnitude,
} from '../utils.js';

export class Segment {
  p1: Point;
  p2: Point;
  oneWay: boolean;
  separated: boolean;
  highwayType?: string;
  name?: string;
  lanes?: number;
  surface?: string;
  maxSpeed?: number;
  ref?: string;
  destination?: string;
  destinationRef?: string;
  bridge?: boolean;
  layer?: number;
  laneMarkings?: boolean;
  roundabout?: boolean;
  nameEn?: string;
  nameHe?: string;
  nameAr?: string;
  nameRu?: string;
  maxspeedType?: string;
  parkingLeft?: boolean;
  parkingRight?: boolean;

  constructor(
    p1: Point,
    p2: Point,
    oneWay = false,
    separated = false,
    metadata?: {
      highwayType?: string;
      name?: string;
      lanes?: number;
      surface?: string;
      maxSpeed?: number;
      ref?: string;
      destination?: string;
      destinationRef?: string;
      bridge?: boolean;
      layer?: number;
      laneMarkings?: boolean;
      roundabout?: boolean;
      nameEn?: string;
      nameHe?: string;
      nameAr?: string;
      nameRu?: string;
      maxspeedType?: string;
      parkingLeft?: boolean;
      parkingRight?: boolean;
    },
  ) {
    this.p1 = p1;
    this.p2 = p2;
    this.oneWay = oneWay;
    this.separated = separated;
    if (metadata) {
      this.highwayType = metadata.highwayType;
      this.name = metadata.name;
      this.lanes = metadata.lanes;
      this.surface = metadata.surface;
      this.maxSpeed = metadata.maxSpeed;
      this.ref = metadata.ref;
      this.destination = metadata.destination;
      this.destinationRef = metadata.destinationRef;
      this.bridge = metadata.bridge;
      this.layer = metadata.layer;
      this.laneMarkings = metadata.laneMarkings;
      this.roundabout = metadata.roundabout;
      this.nameEn = metadata.nameEn;
      this.nameHe = metadata.nameHe;
      this.nameAr = metadata.nameAr;
      this.nameRu = metadata.nameRu;
      this.maxspeedType = metadata.maxspeedType;
      this.parkingLeft = metadata.parkingLeft;
      this.parkingRight = metadata.parkingRight;
    }
  }

  length(): number {
    return distance(this.p1, this.p2);
  }

  directionVector(): Point {
    return normalize(subtract(this.p2, this.p1));
  }

  equals(segment: Segment): boolean {
    return this.includes(segment.p1) && this.includes(segment.p2);
  }

  includes(point: Point): boolean {
    return this.p1.equals(point) || this.p2.equals(point);
  }

  distanceToPoint(point: Point): number {
    const proj = this.projectPoint(point);
    if (proj.offset > 0 && proj.offset < 1) {
      return distance(point, proj.point);
    }
    const distToP1 = distance(point, this.p1);
    const distToP2 = distance(point, this.p2);
    return Math.min(distToP1, distToP2);
  }

  projectPoint(point: Point): { point: Point; offset: number } {
    const a = subtract(point, this.p1);
    const b = subtract(this.p2, this.p1);
    const normB = normalize(b);
    const scaler = dot(a, normB);
    return {
      point: add(this.p1, scale(normB, scaler)),
      offset: scaler / magnitude(b),
    };
  }
}
