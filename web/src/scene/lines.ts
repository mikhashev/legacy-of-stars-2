/**
 * Batched screen-space lines. Every line of one style (width, colour, opacity, dash) is a
 * segment in one `LineSegments2`, so the whole map draws its lines in a handful of calls
 * however many transmissions and fleets are in flight (DEMO_PLAN 4.6, "lines batched").
 *
 * The buffers are allocated once at a fixed capacity and rewritten in place: moving a beam
 * during the handover glide allocates nothing and uploads a few dozen floats.
 */
import {
  AdditiveBlending,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  type Vector3,
} from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";

export interface LineStyle {
  color: number;
  /** Width in reference pixels (1080p); `setPixelScale` turns it into CSS pixels. */
  width: number;
  opacity: number;
  /** Dash and gap in light-years at the Neighbourhood zoom; omitted for a solid line. */
  dash?: readonly [dash: number, gap: number];
}

export class SegmentBatch {
  readonly object: LineSegments2;
  private readonly material: LineMaterial;
  private readonly geometry: LineSegmentsGeometry;
  private readonly positions: Float32Array;
  private readonly distances: Float32Array;
  private readonly positionBuffer: InstancedInterleavedBuffer;
  private readonly distanceBuffer: InstancedInterleavedBuffer;
  private readonly capacity: number;
  private readonly width: number;
  private count = 0;
  /** Running length of the segments written this frame, so dashes run on across a polyline. */
  private run = 0;

  constructor(name: string, style: LineStyle, capacity: number) {
    this.capacity = capacity;
    this.width = style.width;
    this.positions = new Float32Array(capacity * 6);
    this.distances = new Float32Array(capacity * 2);

    this.geometry = new LineSegmentsGeometry();
    this.positionBuffer = new InstancedInterleavedBuffer(this.positions, 6, 1);
    this.geometry.setAttribute("instanceStart", new InterleavedBufferAttribute(this.positionBuffer, 3, 0));
    this.geometry.setAttribute("instanceEnd", new InterleavedBufferAttribute(this.positionBuffer, 3, 3));
    this.distanceBuffer = new InstancedInterleavedBuffer(this.distances, 2, 1);
    this.geometry.setAttribute("instanceDistanceStart", new InterleavedBufferAttribute(this.distanceBuffer, 1, 0));
    this.geometry.setAttribute("instanceDistanceEnd", new InterleavedBufferAttribute(this.distanceBuffer, 1, 1));
    this.geometry.instanceCount = 0;

    this.material = new LineMaterial({
      color: style.color,
      linewidth: style.width,
      transparent: true,
      opacity: style.opacity,
      dashed: style.dash !== undefined,
      dashSize: style.dash?.[0] ?? 1,
      gapSize: style.dash?.[1] ?? 1,
      depthTest: false,
      depthWrite: false,
      blending: AdditiveBlending,
    });

    this.object = new LineSegments2(this.geometry, this.material);
    this.object.name = name;
    this.object.frustumCulled = false;
    this.object.visible = false;
  }

  /** Forgets every segment; the caller then adds this frame's. */
  begin(): void {
    this.count = 0;
    this.run = 0;
  }

  /** One segment. `restart` begins a new dash run (the first segment of a new line). */
  add(from: Vector3, to: Vector3, restart = true): void {
    if (this.count >= this.capacity) return;
    const at = this.count * 6;
    this.positions[at] = from.x;
    this.positions[at + 1] = from.y;
    this.positions[at + 2] = from.z;
    this.positions[at + 3] = to.x;
    this.positions[at + 4] = to.y;
    this.positions[at + 5] = to.z;
    if (restart) this.run = 0;
    this.distances[this.count * 2] = this.run;
    this.run += from.distanceTo(to);
    this.distances[this.count * 2 + 1] = this.run;
    this.count += 1;
  }

  /** Uploads what `add` wrote since `begin`. */
  end(): void {
    this.geometry.instanceCount = this.count;
    this.object.visible = this.count > 0;
    if (this.count === 0) return;
    this.positionBuffer.needsUpdate = true;
    this.distanceBuffer.needsUpdate = true;
  }

  /** Line widths follow the interface scale; `dashScale` keeps dashes a steady size on screen. */
  setPixelScale(unit: number, dashScale: number): void {
    this.material.linewidth = this.width * unit;
    this.material.dashScale = dashScale;
  }

  get segments(): number {
    return this.count;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
