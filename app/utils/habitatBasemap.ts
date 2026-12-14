import { feature } from 'topojson-client'

export type LandResolution = '110m' | '50m'

type TopoArg = Parameters<typeof feature>[0]

const landCache = new Map<LandResolution, Promise<GeoJSON.MultiPolygon>>()

function normalizePrefix(baseUrl: string): string {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
}

function toMultiPolygon(
  decoded: GeoJSON.FeatureCollection | GeoJSON.Feature
): GeoJSON.MultiPolygon {
  const coordinates: GeoJSON.Position[][][] = []

  const pushGeom = (geom: GeoJSON.Geometry | null) => {
    if (!geom) return
    if (geom.type === 'Polygon') {
      coordinates.push(geom.coordinates)
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        coordinates.push(poly)
      }
    }
  }

  if (decoded.type === 'FeatureCollection') {
    for (const f of decoded.features) {
      pushGeom(f.geometry)
    }
  } else {
    pushGeom(decoded.geometry)
  }

  return {
    type: 'MultiPolygon',
    coordinates,
  }
}

export function loadLand(res: LandResolution, baseUrl = '/'): Promise<GeoJSON.MultiPolygon> {
  const cached = landCache.get(res)
  if (cached) return cached

  const url = `${normalizePrefix(baseUrl)}geo/land-${res}.json`
  const promise = globalThis
    .$fetch<TopoArg>(url)
    .then(topo => {
      const landObj = topo.objects.land
      if (!landObj) throw new Error(`Missing land object in ${url}`)
      const decoded = feature(topo, landObj) as unknown as
        | GeoJSON.FeatureCollection
        | GeoJSON.Feature
      return toMultiPolygon(decoded)
    })
    .catch(err => {
      landCache.delete(res)
      throw err
    })

  landCache.set(res, promise)
  return promise
}
