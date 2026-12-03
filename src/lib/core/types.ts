import type { Map } from 'maplibre-gl';
import type {
  FilterSpecification,
  CircleLayerSpecification,
  FillLayerSpecification,
  LineLayerSpecification,
} from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';

/**
 * Time granularity used for stepping and axis tick generation.
 */
export type Granularity = 'second' | 'minute' | 'hour' | 'day' | 'month' | 'year';

/**
 * Resolves a date to a URL string. Used as an escape hatch when a simple token
 * template is not expressive enough (for example, an async tile service that
 * returns a different template per date).
 *
 * @param date - The current timeline date
 * @returns A URL string (or a promise resolving to one)
 */
export type UrlResolver = (date: Date) => string | Promise<string>;

/**
 * A url/tiles field that is either a token template string (e.g.
 * `https://.../{YYYY}/{MM}/{DD}.png`) or a {@link UrlResolver} function.
 */
export type UrlInput = string | UrlResolver;

/**
 * Common fields shared by every source specification.
 */
interface BaseSourceSpec {
  /**
   * Stable identifier for the source/layer. Auto-generated when omitted.
   */
  id?: string;

  /**
   * Human-readable name shown in the layers popover.
   */
  name?: string;

  /**
   * Initial layer opacity in the range [0, 1].
   * @default 1
   */
  opacity?: number;

  /**
   * Whether the layer is visible. Toggling this hides/shows the layer without
   * removing it from the map.
   * @default true
   */
  visible?: boolean;

  /**
   * ID of an existing map layer to insert this layer before.
   */
  beforeId?: string;

  /**
   * Geographic extent of the source as `[west, south, east, north]` in
   * longitude/latitude. For raster sources (COG / XYZ / WMS) this is passed to
   * MapLibre so it never requests tiles outside the data footprint, which avoids
   * a flood of 404s for tile servers (such as TiTiler) that error on
   * out-of-bounds tiles. Ignored by non-tiled sources.
   */
  bounds?: [number, number, number, number];
}

/**
 * A Cloud Optimized GeoTIFF rendered through a TiTiler endpoint.
 */
export interface CogSourceSpec extends BaseSourceSpec {
  type: 'cog';

  /**
   * URL of the COG for the current date. Token template or resolver function.
   */
  url: UrlInput;

  /**
   * Rendering engine for the COG.
   *
   * - `'titiler'` (default) — a TiTiler server tiles the COG; nothing is fetched
   *   client-side beyond the tiles. Uses {@link endpoint}.
   * - `'gpu'` — the deck.gl GPU pipeline reads the COG in-browser (forces a
   *   mercator projection, like every deck.gl overlay). Needs the optional peer
   *   `maplibre-gl-raster`.
   * - `'wasm'` — the `cog-tiler-wasm` engine composites tiles in-browser and
   *   serves them as a MapLibre raster source (works in globe too).
   *
   * The `gpu`/`wasm` engines fetch the COG directly, so the COG host must allow
   * cross-origin reads; `titiler` sidesteps that by tiling server-side.
   *
   * @default 'titiler'
   */
  engine?: 'titiler' | 'gpu' | 'wasm';

  /**
   * TiTiler endpoint URL (used by the `titiler` engine).
   * @default 'https://titiler.d2s.org'
   */
  endpoint?: string;

  /**
   * Colormap name applied by TiTiler. When omitted, no colormap is applied,
   * which is the correct behavior for RGB / multi-band imagery.
   */
  colormap?: string;

  /**
   * Min/max values for rescaling the data.
   */
  rescale?: [number, number];

  /**
   * Band indexes to read (1-based).
   */
  bidx?: number[];

  /**
   * NoData value. A number or 'nan'.
   */
  nodata?: number | string;

  /**
   * Raster tile size in pixels.
   * @default 256
   */
  tileSize?: number;
}

/**
 * A mosaic manifest (MosaicJSON or STAC `FeatureCollection`) whose URL changes
 * per date, rendered client-side as a deck.gl mosaic by `maplibre-gl-raster`.
 *
 * Unlike {@link CogSourceSpec} (one COG per date through TiTiler), each date
 * resolves to a whole `.json` manifest listing many COGs, drawn as a single
 * stitched layer — so every timeline step is a full spatial mosaic. This lets
 * the slider step through a series of dated mosaic files (e.g. one per month).
 *
 * Rendering is delegated to `maplibre-gl-raster`, which the consumer must have
 * installed (it is an optional peer dependency); the module is imported lazily
 * the first time a mosaic source is added, so it never enters the base bundle.
 */
export interface MosaicSourceSpec extends BaseSourceSpec {
  type: 'mosaic';

  /**
   * URL of the mosaic manifest (`.json`) for the current date. A token template
   * (e.g. `https://.../{YYYY}/{MM}/mosaic.json`) or a resolver function.
   */
  url: UrlInput;

  /**
   * Rendering engine.
   *
   * - `'gpu'` (default) — the deck.gl mosaic engine. Fast, GPU-composited, but
   *   cannot render under MapLibre's globe view, so adding the mosaic forces a
   *   mercator projection.
   * - `'wasm'` — the `cog-tiler-wasm` engine (an additional optional peer of
   *   `maplibre-gl-raster`). Composites each tile on the CPU and serves it as a
   *   normal MapLibre raster source, so it renders in **globe** as well as
   *   mercator (the projection is left untouched). Slower than the GPU engine.
   *
   * @default 'gpu'
   */
  engine?: 'gpu' | 'wasm';

  /**
   * Colormap name applied to a single-band mosaic. Ignored for RGB / multi-band
   * imagery, which is the common case and needs no colormap.
   */
  colormap?: string;

  /**
   * Min/max window used to rescale the data. Applied to every rendered channel.
   * Only honoured when the channel count is known — i.e. when {@link bidx} is
   * given (one window per band) or {@link colormap} implies a single band;
   * otherwise the mosaic auto-stretches from its first asset's statistics.
   */
  rescale?: [number, number];

  /**
   * Band indexes to read (1-based). Three or more selects an RGB composite;
   * one selects single-band rendering.
   */
  bidx?: number[];

  /**
   * NoData handling, passed through to `maplibre-gl-raster`.
   *
   * - `'auto'` (default) — use the value each COG declares, and treat NaN as
   *   nodata for float data.
   * - `'off'` — render every pixel, including the declared nodata.
   * - a number — override the declared value, in source units.
   *
   * Note this is *not* the same vocabulary as {@link CogSourceSpec.nodata},
   * which is a TiTiler query parameter (a number or `'nan'`). A mosaic is
   * rendered client-side rather than by TiTiler, so it takes the renderer's
   * own spelling.
   */
  nodata?: number | 'off' | 'auto';
}

/**
 * A pre-tiled XYZ/WMTS raster source whose tile URL embeds the date.
 */
export interface XyzSourceSpec extends BaseSourceSpec {
  type: 'xyz';

  /**
   * Tile URL template with `{z}/{x}/{y}` placeholders plus date tokens
   * (e.g. `?date={YYYY}-{MM}-{DD}`), or a resolver function.
   */
  tiles: UrlInput;

  /**
   * Raster tile size in pixels.
   * @default 256
   */
  tileSize?: number;

  /**
   * Optional attribution string for the source.
   */
  attribution?: string;
}

/**
 * An OGC WMS source driven by the standard `TIME` parameter.
 */
export interface WmsSourceSpec extends BaseSourceSpec {
  type: 'wms';

  /**
   * Base WMS GetMap URL (without the `TIME` parameter). May already contain
   * other query parameters such as `layers`, `format`, etc.
   */
  baseUrl: string;

  /**
   * Comma-separated layer names. Appended as `layers=` when provided.
   */
  layers?: string;

  /**
   * Date format for the `TIME` parameter (token string).
   * @default 'YYYY-MM-DD'
   */
  timeFormat?: string;

  /**
   * Raster tile size in pixels.
   * @default 256
   */
  tileSize?: number;
}

/**
 * Time window applied around the current date for GeoJSON filtering.
 */
export interface GeoJsonTimeWindow {
  /**
   * The unit of the window bounds.
   */
  unit: Granularity;

  /**
   * Units to include before the current date.
   * @default 0
   */
  before?: number;

  /**
   * Units to include after the current date.
   * @default 1
   */
  after?: number;
}

/**
 * Paint properties accepted by the GeoJSON adapter, keyed by geometry kind.
 */
export interface GeoJsonPaint {
  circle?: CircleLayerSpecification['paint'];
  fill?: FillLayerSpecification['paint'];
  line?: LineLayerSpecification['paint'];
}

/**
 * A GeoJSON source filtered by a time property on each feature.
 */
export interface GeoJsonSourceSpec extends BaseSourceSpec {
  type: 'geojson';

  /**
   * GeoJSON data: a URL string or an inline FeatureCollection.
   */
  data: string | FeatureCollection;

  /**
   * Name of the feature property holding the timestamp (ISO string or epoch ms).
   */
  timeProperty: string;

  /**
   * Window of time to display around the current date.
   * @default { unit: granularity, before: 0, after: 1 }
   */
  window?: GeoJsonTimeWindow;

  /**
   * Accumulate features over time instead of showing only the current window.
   * When true, every feature up to the current window's end stays visible (the
   * lower bound is dropped), so past time steps are kept rather than removed.
   * @default false
   */
  cumulative?: boolean;

  /**
   * Geometry kind to render.
   * @default 'circle'
   */
  geometry?: 'circle' | 'fill' | 'line';

  /**
   * Paint properties for the rendered layer.
   */
  paint?: GeoJsonPaint;
}

/**
 * A fully custom source. The resolver returns a concrete spec for a given date,
 * giving callers complete control over how data maps onto the timeline.
 */
export interface CustomSourceSpec extends BaseSourceSpec {
  type: 'custom';

  /**
   * Returns a concrete (non-custom) source spec for the given date.
   */
  resolve: (date: Date) => ResolvedSourceSpec | Promise<ResolvedSourceSpec>;
}

/**
 * Any built-in (non-custom) source specification.
 */
export type ResolvedSourceSpec =
  | CogSourceSpec
  | MosaicSourceSpec
  | XyzSourceSpec
  | WmsSourceSpec
  | GeoJsonSourceSpec;

/**
 * Any source specification accepted by the control.
 */
export type SourceSpec = ResolvedSourceSpec | CustomSourceSpec;

/**
 * Options for configuring the TimeSliderControl.
 */
export interface TimeSliderOptions {
  /**
   * Inclusive start of the timeline range. Required unless {@link dates} is
   * given, in which case it is optional and acts as a lower clip on that list.
   */
  startDate?: Date | string;

  /**
   * Inclusive end of the timeline range. When omitted, defaults to the current
   * date so the timeline always reaches the latest available data. An end that
   * is defaulted this way is treated as "open": {@link TimeSliderControl.getConfig}
   * omits it, so a persisted config re-resolves to the then-current date on load.
   *
   * With {@link dates}, this acts as an upper clip on that list instead.
   * @default the current date
   */
  endDate?: Date | string;

  /**
   * Explicit dates the timeline steps through, for data that exists only at
   * irregular times (a satellite series with cloudy days missing, an event
   * archive, occasional survey dates). Supplying it switches the timeline from
   * continuous to **ordinal**: only these dates get a tick, each occupies an
   * equal slice of the axis, and scrubbing and playback can never land on a
   * date that has no data. Without it, a daily timeline spanning a sparse
   * three-year archive draws a tick for all ~1,100 days.
   *
   * The list is normalized on the way in (parsed, sorted, de-duplicated, then
   * collapsed so at most one step falls in each {@link granularity} unit), so
   * order does not matter and duplicates are harmless. Where the dates come
   * from is up to the caller — a hardcoded array, a bucket listing, a STAC
   * search, or your own API. Use {@link TimeSliderControl.setDates} to supply
   * them after an async lookup, or {@link TimeSliderControl.loadDates} to fetch
   * them from a JSON / CSV / text URL.
   *
   * {@link startDate} / {@link endDate} become optional clips on the list, and
   * {@link interval} steps N entries at a time. {@link granularity} no longer
   * controls the step size (the list does), only the tick label format.
   *
   * @example
   * ```typescript
   * new TimeSliderControl({
   *   dates: ['2023-01-28', '2023-02-20', '2023-03-27', '2025-10-03'],
   *   sources: [{ type: 'cog', url: 'https://example.com/{date:YYYYMMDD}.tif' }],
   * });
   * ```
   */
  dates?: Array<Date | string | number>;

  /**
   * Number of {@link granularity} units between consecutive steps.
   * @default 1
   */
  interval?: number;

  /**
   * Active time granularity.
   * @default 'day'
   */
  granularity?: Granularity;

  /**
   * Granularities offered as zoom pills.
   * @default ['hour', 'day', 'month', 'year'], plus the active granularity
   *   when it is `'minute'` or `'second'`
   */
  granularities?: Granularity[];

  /**
   * Date the marker starts at.
   * @default startDate
   */
  initialDate?: Date | string;

  /**
   * Playback speed in milliseconds per step.
   * @default 1000
   */
  speed?: number;

  /**
   * Whether playback loops back to the start when it reaches the end.
   * @default true
   */
  loop?: boolean;

  /**
   * Whether playback starts automatically once the control is added to the map.
   * @default false
   */
  autoPlay?: boolean;

  /**
   * Color theme. `'auto'` follows the system preference.
   * @default 'auto'
   */
  theme?: 'auto' | 'light' | 'dark';

  /**
   * Token format for the current-date label. When omitted, a format is derived
   * from the active granularity (hour -> `YYYY MMM DD HH:00`, day ->
   * `YYYY MMM DD`, month -> `MMM YYYY`, year -> `YYYY`).
   */
  dateFormat?: string;

  /**
   * Custom CSS class name added to the dock container.
   */
  className?: string;

  /**
   * Whether to show a corner toggle button that collapses/expands the dock.
   * @default true
   */
  collapsible?: boolean;

  /**
   * Whether the dock starts collapsed (hidden, with only the toggle showing).
   * @default false
   */
  collapsed?: boolean;

  /**
   * Data sources added to the map when the control is added.
   */
  sources?: SourceSpec[];

  /**
   * ID of an existing map layer to insert managed layers before.
   */
  beforeId?: string;

  /**
   * Callback fired (in addition to managed adapters) whenever the date changes.
   *
   * @param date - The new current date
   */
  onChange?: (date: Date) => void;
}

/**
 * Public, observable state of the time slider control.
 */
export interface TimeSliderState {
  /**
   * Whether the dock is currently collapsed (hidden).
   */
  collapsed: boolean;

  /**
   * The current marker date.
   */
  currentDate: Date;

  /**
   * Inclusive start of the range.
   */
  startDate: Date;

  /**
   * Inclusive end of the range.
   */
  endDate: Date;

  /**
   * Whether {@link endDate} was defaulted to the current date because no end was
   * specified (rather than set explicitly). When true the end is treated as
   * "open": it is omitted from {@link TimeSliderControl.getConfig} so a persisted
   * config re-resolves to the then-current date on load.
   */
  endDateAuto: boolean;

  /**
   * The explicit dates this timeline steps through, when it is ordinal (see
   * {@link TimeSliderOptions.dates}), already clipped to
   * {@link startDate}/{@link endDate}. Undefined for a continuous timeline.
   */
  dates?: Date[];

  /**
   * Steps between marker positions: granularity units on a continuous timeline,
   * entries of {@link dates} on an ordinal one.
   */
  interval: number;

  /**
   * Active granularity.
   */
  granularity: Granularity;

  /**
   * Whether playback is active.
   */
  isPlaying: boolean;

  /**
   * Playback speed in milliseconds per step.
   */
  speed: number;

  /**
   * Whether playback loops.
   */
  loop: boolean;
}

/**
 * Fully serializable configuration for the control, including layers. Returned
 * by {@link TimeSliderControl.getConfig} and accepted by
 * {@link TimeSliderControl.setConfig}.
 *
 * Sources are only serializable when their url/tiles fields are token strings;
 * `custom` sources and function-valued url/tiles cannot be JSON-serialized
 * (they survive a structured clone / in-memory round-trip but not `JSON.stringify`).
 */
export interface TimeSliderConfig {
  startDate: string;
  /**
   * Inclusive end of the range. Omitted when the end is "open" (defaulted to the
   * current date because none was specified), so a restored config re-resolves
   * the end to the then-current date instead of pinning it to the save time.
   */
  endDate?: string;
  /**
   * ISO dates for an ordinal timeline (see {@link TimeSliderOptions.dates}),
   * unclipped: `startDate`/`endDate` re-apply as clips when restored. Omitted
   * for a continuous timeline.
   */
  dates?: string[];
  /**
   * URL the {@link dates} were loaded from, when they came from one. Kept for
   * display; the resolved dates above are what drive the timeline, so restoring
   * a config never refetches.
   */
  datesUrl?: string;
  interval: number;
  granularity: Granularity;
  currentDate: string;
  speed: number;
  loop: boolean;
  /** Whether playback starts automatically when the control is added. */
  autoPlay?: boolean;
  sources: SourceSpec[];
  /** Granularities offered as pills. */
  granularities?: Granularity[];
  /** Whether the dock is collapsed. */
  collapsed?: boolean;
  /** Color theme. */
  theme?: 'auto' | 'light' | 'dark';
  /** Date-label token format (undefined = granularity default). */
  dateFormat?: string;
  /** Layer to insert managed layers before. */
  beforeId?: string;
}

/**
 * Props for the React wrapper component.
 */
export interface TimeSliderControlReactProps extends TimeSliderOptions {
  /**
   * MapLibre GL map instance.
   */
  map: Map;

  /**
   * Callback fired when the control state changes.
   */
  onStateChange?: (state: TimeSliderState) => void;

  /**
   * Callback fired when playback starts.
   */
  onPlay?: () => void;

  /**
   * Callback fired when playback pauses.
   */
  onPause?: () => void;
}

/**
 * Event types emitted by the time slider control.
 */
export type TimeSliderEvent =
  | 'change'
  | 'play'
  | 'pause'
  | 'granularitychange'
  | 'rangechange'
  | 'sourceadd'
  | 'sourceremove'
  | 'collapse'
  | 'expand'
  | 'statechange';

/**
 * Event payload passed to handlers.
 */
export interface TimeSliderEventData {
  type: TimeSliderEvent;
  state: TimeSliderState;
}

/**
 * Event handler function type.
 */
export type TimeSliderEventHandler = (event: TimeSliderEventData) => void;

/**
 * Re-exported MapLibre filter type for adapter implementations.
 */
export type { FilterSpecification };
