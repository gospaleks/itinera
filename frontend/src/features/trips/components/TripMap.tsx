import { useEffect, useRef, useState } from "react"
import {
  Cancel01Icon,
  MapsLocation02Icon,
  Maximize01Icon,
  Minimize01Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import Map, { Layer, Marker, Source, type MapRef } from "react-map-gl/mapbox"

import "mapbox-gl/dist/mapbox-gl.css"

import { MAPBOX_TOKEN } from "@/config/env"
import { cn } from "@/lib/utils"
import { IconButton } from "@/components/common/IconButton"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { useResolvedTheme } from "@/components/theme/ThemeProvider"
import type { Itinerary } from "@/features/trips/api/schemas"
import { dayColor, resolveDayColor } from "@/features/trips/lib/dayColors"
import {
  boundsOf,
  flightDuration,
  placedStops,
  viewStateFor,
  type PlacedStop,
} from "@/features/trips/lib/geo"

/**
 * A saved plan's geography: a pin per stop, a line per day.
 *
 * ## This is a pure client render of a stored document
 *
 * Nothing here asks the agent anything. Mapbox on the *backend* is optional
 * configuration and the agent may never have had it (`CLAUDE.md` §4.7 — "do not
 * assume the agent can read a map"); the coordinates come from the itinerary
 * itself, which the model wrote whether or not it could see a map.
 *
 * ## Selecting a day flies the camera, hovering one does not
 *
 * The two are different questions. Hovering asks *which one is this* and gets a
 * highlight; clicking asks *take me there* and gets the camera. Merging them
 * would move the map under a pointer that was only passing through.
 *
 * ## The two things that are legitimately missing
 *
 * `VITE_MAPBOX_TOKEN` may be absent, which the *caller* handles by not rendering
 * this component at all (conventions §5). And a plan may carry no coordinates at
 * all, which is handled here — an empty grey rectangle reads as a broken map
 * rather than as a plan that has not been placed yet.
 */

/**
 * Mapbox Standard — the v3 default, and the most detailed basemap on offer:
 * 3D buildings, landmarks and far richer geometry than the flat `light-v11` /
 * `dark-v11` pair this screen used first.
 *
 * **The style is constant and only its config changes.** Light and dark are a
 * `lightPreset`, not two styles: swapping `mapStyle` tears down and rebuilds
 * every source and layer, so the day routes would blink out and back on every
 * theme change. Standard exposes 45 such properties; the three set below are the
 * ones that decide whether this is a basemap or a competitor.
 */
const BASEMAP_STYLE = "mapbox://styles/mapbox/standard"

function lightPresetFor(theme: string): string {
  return theme === "dark" ? "night" : "day"
}

interface TripMapProps {
  itinerary: Itinerary
  selectedDay: number | null
  hoveredDay: number | null
  onSelectDay: (day: number | null) => void
  onHoverDay: (day: number | null) => void
}

export function TripMap({
  itinerary,
  selectedDay,
  hoveredDay,
  onSelectDay,
  onHoverDay,
}: TripMapProps) {
  const theme = useResolvedTheme()
  const mapRef = useRef<MapRef>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)

  const stops = placedStops(itinerary)

  // The camera follows the selection. Derived from `itinerary` rather than from
  // the `stops` computed above, so the dependency list stays the two simple
  // expressions the React Compiler infers (conventions §14.8).
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const target = placedStops(itinerary, selectedDay)
    const bounds = boundsOf(target.length > 0 ? target : placedStops(itinerary))
    if (bounds === null) return

    const duration = flightDuration()

    if (target.length === 1) {
      map.flyTo({
        center: [target[0].lon, target[0].lat],
        zoom: 14,
        duration,
      })
      return
    }

    map.fitBounds(bounds, {
      padding: 56,
      maxZoom: selectedDay === null ? 14 : 15,
      duration,
    })
  }, [selectedDay, itinerary])

  // `config` is an *init* option, so it does not re-apply on its own. Nudging
  // the one property that follows the app's theme keeps the style — and every
  // source and layer hanging off it — in place.
  //
  // The guard matters on mount: the style has not loaded yet at that point and
  // configuring one that is still loading throws. Nothing is lost by skipping,
  // because the `config` passed at init already carries the right preset — this
  // effect exists only for the *changes* after it.
  useEffect(() => {
    const map = mapRef.current
    if (!map?.isStyleLoaded()) return

    map.setConfigProperty("basemap", "lightPreset", lightPresetFor(theme))
  }, [theme])

  useEffect(() => {
    const onChange = () => {
      setIsFullscreen(document.fullscreenElement !== null)
    }

    document.addEventListener("fullscreenchange", onChange)
    return () => {
      document.removeEventListener("fullscreenchange", onChange)
    }
  }, [])

  /**
   * Tell the map its container changed size.
   *
   * Without this, dragging the split wider stretches the existing canvas instead
   * of drawing the ground that has just been revealed: the GL viewport and the
   * camera's transform still describe the old width, so the newly exposed strip
   * on the right renders from tiles that were never requested for it. Mapbox's
   * own `trackResize` is meant to cover this and does not do so reliably when
   * the width is animated by a drag, so the resize is ours.
   *
   * Coalesced into an animation frame because a drag emits a resize per pointer
   * move, and `resize()` reallocates the drawing buffer.
   */
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        mapRef.current?.resize()
      })
    })

    observer.observe(container)

    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [])

  if (MAPBOX_TOKEN === undefined) return null

  if (stops.length === 0) {
    return (
      <div className="flex size-full items-center justify-center p-6">
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <HugeiconsIcon icon={MapsLocation02Icon} aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Nothing to place yet</EmptyTitle>
            <EmptyDescription>
              None of this plan&rsquo;s stops carry coordinates, so there is
              nothing to draw on a map.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      </div>
    )
  }

  const days = [...new Set(stops.map((stop) => stop.day))]

  const toggleFullscreen = () => {
    if (document.fullscreenElement !== null) {
      void document.exitFullscreen()
      return
    }

    void containerRef.current?.requestFullscreen()
  }

  return (
    <div ref={containerRef} className="relative size-full bg-muted">
      <Map
        ref={mapRef}
        mapboxAccessToken={MAPBOX_TOKEN}
        initialViewState={viewStateFor(stops)}
        mapStyle={BASEMAP_STYLE}
        config={{
          basemap: {
            // Monochrome, not because grey is prettier, but because this map's
            // job is to carry the day-coloured routes: Standard at its defaults
            // paints land use, water and greenspace in full colour and the
            // routes have to fight it. `faded` is the gentler alternative if
            // this reads as too austere.
            theme: "monochrome",
            lightPreset: lightPresetFor(theme),
            // Standard ships density 3 and every POI labelled, which at city
            // zoom buries the pins under restaurant names.
            densityPointOfInterestLabels: 1,
          },
        }}
        style={{ width: "100%", height: "100%" }}
        // `reuseMaps` is deliberately off. It hands back a pooled instance whose
        // canvas was sized for wherever it last lived, which is the same class
        // of staleness the resize observer above exists to fix — and this map
        // mounts once per trip, so there is nothing for the pool to save.
      >
        {days.map((day) => {
          const points = stops.filter((stop) => stop.day === day)
          if (points.length < 2) return null

          const dimmed = selectedDay !== null && selectedDay !== day
          const raised = selectedDay === day || hoveredDay === day

          return (
            <Source
              key={day}
              id={`day-${String(day)}`}
              type="geojson"
              data={{
                type: "Feature",
                properties: {},
                geometry: {
                  type: "LineString",
                  coordinates: points.map((point) => [point.lon, point.lat]),
                },
              }}
            >
              <Layer
                id={`day-${String(day)}-line`}
                type="line"
                layout={{ "line-cap": "round", "line-join": "round" }}
                paint={{
                  "line-color": resolveDayColor(dayColor(day)),
                  "line-width": raised ? 5 : 3,
                  "line-opacity": dimmed ? 0.15 : 0.8,
                }}
              />
            </Source>
          )
        })}

        {stops.map((stop) => (
          <StopPin
            key={`${String(stop.day)}-${String(stop.position)}`}
            stop={stop}
            dimmed={selectedDay !== null && selectedDay !== stop.day}
            raised={selectedDay === stop.day || hoveredDay === stop.day}
            onSelect={() => {
              onSelectDay(selectedDay === stop.day ? null : stop.day)
            }}
            onHover={onHoverDay}
          />
        ))}
      </Map>

      <div className="pointer-events-none absolute inset-0 flex items-start justify-between p-2.5">
        {selectedDay === null ? (
          <span />
        ) : (
          <Button
            variant="secondary"
            size="sm"
            className="pointer-events-auto shadow-sm"
            onClick={() => {
              onSelectDay(null)
            }}
          >
            <span
              aria-hidden="true"
              className={cn("size-2 rounded-full", dayColor(selectedDay).bg)}
            />
            Day {selectedDay}
            <HugeiconsIcon
              icon={Cancel01Icon}
              data-icon="inline-end"
              aria-hidden="true"
            />
          </Button>
        )}

        <IconButton
          icon={isFullscreen ? Minimize01Icon : Maximize01Icon}
          label={isFullscreen ? "Exit full screen" : "Show map full screen"}
          side="left"
          variant="secondary"
          className="pointer-events-auto shadow-sm"
          onClick={toggleFullscreen}
        />
      </div>
    </div>
  )
}

interface StopPinProps {
  stop: PlacedStop
  dimmed: boolean
  raised: boolean
  onSelect: () => void
  onHover: (day: number | null) => void
}

/**
 * A classic teardrop pin, numbered with the stop's position in its day.
 *
 * The number is not decoration: it is what lets the route be read off the map
 * without following the line. `anchor="bottom"` is load-bearing — a teardrop
 * points at its coordinate with its tip, and the default `center` would sit the
 * whole pin half a pin above the place it names.
 */
function StopPin({ stop, dimmed, raised, onSelect, onHover }: StopPinProps) {
  const color = resolveDayColor(dayColor(stop.day))
  const size = raised ? 34 : 28

  return (
    <Marker longitude={stop.lon} latitude={stop.lat} anchor="bottom">
      <button
        type="button"
        aria-label={`Day ${String(stop.day)}, stop ${String(stop.position)}: ${stop.title}`}
        onClick={onSelect}
        onMouseEnter={() => {
          onHover(stop.day)
        }}
        onMouseLeave={() => {
          onHover(null)
        }}
        onFocus={() => {
          onHover(stop.day)
        }}
        onBlur={() => {
          onHover(null)
        }}
        style={{ width: size, height: size * 1.28 }}
        className={cn(
          // `drop-shadow()` has no spread parameter, so a ring cannot be faked
          // with it — the focus affordance is a real outline.
          "block cursor-pointer rounded-sm transition-all duration-200",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          dimmed ? "opacity-35" : "drop-shadow-sm",
          raised && "drop-shadow-md"
        )}
      >
        <svg viewBox="0 0 24 32" className="size-full" aria-hidden="true">
          <path
            d="M12 32C12 32 24 19.6 24 12A12 12 0 1 0 0 12c0 7.6 12 20 12 20Z"
            fill={color}
            stroke="var(--color-background)"
            strokeWidth={2}
          />
          <circle cx="12" cy="12" r="6.5" fill="var(--color-background)" />
          <text
            x="12"
            y="12"
            textAnchor="middle"
            dominantBaseline="central"
            fill={color}
            fontSize="9"
            fontWeight="600"
          >
            {stop.position}
          </text>
        </svg>
      </button>
    </Marker>
  )
}
