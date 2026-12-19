import { groups } from "d3-array"
import { createSegments, joinSegments } from "./segments.js"

// TODO: alternatively, make these functions part of a class which has configuration options

function Data({
  baseURL = null,
  debug = false
} = {}) {
  async function fetchData(layer, order, points, cachebust = 0) {
    if(!points) {
      let empty = []
      empty.order = order
      empty.metas = []
      empty.layerStatusByChrom = {}
      return empty
    }
    let chromosomes = groups(points, d => d.chromosome)
    let results = await Promise.all(chromosomes.map(async c => {
      let chromosome = c[0]
      let cpoints = c[1]
      let segments = createSegments(cpoints)
      let joinedSegments = joinSegments(segments)
      if(debug) {
        console.log("cpoints", cpoints)
        console.log("segments", segments)
        console.log("joinedSegments", joinedSegments)
      }
  
      // this seems inefficient but will be cached
      let meta
      try {
         meta = await fetchMeta(layer, order, chromosome, cachebust);
      } catch(e) {
        const status = e?.status === 404 ? "unavailable" : "failed"
        return { chromosome, status, data: [], meta: null };
      }
      if(!meta || meta.available === false) {
        return { chromosome, status: "unavailable", data: [], meta: null };
      }
      if(debug) {
        console.log("meta", meta)
      }
      let fields = meta.fields
      let stride = meta.shape.length === 3 ? meta.shape[1] * meta.shape[2] : meta.shape[1] || 1
      let chromLen = meta.shape[0]
      // Optional integer offset into chromosome `.bytes` indices (e.g. +1 for 1-based FAVOR builds)
      let indexOffset = Number.isInteger(layer.indexOffset) ? layer.indexOffset : 0
      let arrayType = numpyDtypeToTypedArray(meta.dtype)

      let segmentRanges = joinedSegments.map(d => {
        let fetchStart = Math.max(0, Math.min(chromLen, d.start + indexOffset))
        let fetchStop = Math.max(fetchStart, Math.min(chromLen, d.stop + indexOffset))
        return { fetchStart, fetchStop }
      })

      let fetches = segmentRanges.map(async ({ fetchStart, fetchStop }) => {
        if (fetchStop <= fetchStart) {
          return new arrayType(0)
        }
        return fetchOrder(layer, order, chromosome, meta, fetchStart, fetchStop, cachebust)
      })
      
      try {
        let data = (await Promise.all(fetches)).flatMap((data,si) => {
          let jseg = joinedSegments[si]
          let { fetchStart, fetchStop } = segmentRanges[si]
          if(debug) {
            console.log("jseg", jseg, si)
            console.log("fetched data", data)
            console.log("stride", stride)
          }
          return jseg.segments.map(p => {
            let shiftedI = p.i + indexOffset
            if (shiftedI < 0 || shiftedI >= chromLen || shiftedI < fetchStart || shiftedI >= fetchStop) {
              return {
                ...p,
                _status: "clipped",
                bytes: new arrayType(stride),
                data: {}
              }
            }
            let idx = (shiftedI - fetchStart) * stride
            let ret = {
              ...p,
              _status: "ok",
              bytes: data.slice(idx, idx + stride),
              data: {}
            }
            if(fields) {
              // console.log("fields", meta, fields, data)
              if(fields[0] == "top_fields") { // || fields[0] == "max_field") {
                // console.log("got them top fields", fields, data, ret)
                let numFactors = ret.bytes.length / 2
                for(let i = 0; i < numFactors; i++) {
                  let index = data[idx + 2 * i]
                  let value = data[idx + 2 * i + 1]
                  if (value > 0) {
                    ret.data[meta.full_fields[index]] = value
                  }
                }
                // ret.data.top_fields = true
              } else {
                fields.forEach((f,i) => ret.data[f] = data[idx + i])
              }
            }
            return ret
          })
        })
        return { chromosome, status: "ok", data, meta };
      } catch(e) {
        console.log("E", e)
        return { chromosome, status: "failed", data: [], meta: null };
      }
      
    }))

    let layerStatusByChrom = {}
    let okResults = []
    results.forEach(r => {
      if (!r) return
      layerStatusByChrom[r.chromosome] = r.status
      if (r.status === "ok") {
        okResults.push(r)
      }
    })
    let ret = okResults.flatMap(d => d.data)
    ret.order = order
    ret.metas = okResults.map(d => d.meta)
    ret.layerStatusByChrom = layerStatusByChrom
    return ret
  }

  function maybeAuth(layer) {
    if(layer.username) {
      const headers = new Headers({
        "Authorization": "Basic " + btoa(layer.username + ":" + layer.password)
      });
      return { headers }
    }
    return {}
  }
  
  async function fetchMeta(layer, order, chromosome, cachebust=0) {
    const burl = layer.baseURL || baseURL
    const dataset = layer.datasetName
    let url = `${burl}/${dataset}/${order}/${chromosome}.json?cachebust=${cachebust}`
    let options = maybeAuth(layer)
    const response = await fetch(url, options)
    if (!response.ok) {
      const err = new Error(`${response.status} ${response.statusText}`.trim())
      err.status = response.status
      throw err
    }
    if (response.status === 204 || response.status === 205) return undefined
    return response.json()
  }

  function fetchOrder(layer, order, chromosome, meta, from, to, cachebust = 0) {
    const burl = layer.baseURL || baseURL
    const dataset = layer.datasetName
    let url = `${burl}/${dataset}/${order}/${chromosome}.bytes?cachebust=${cachebust}`

    let dtype = meta.dtype
    let arrayType = numpyDtypeToTypedArray(dtype);
    
    let stride = meta.shape.length === 3 ? meta.shape[1] * meta.shape[2] : meta.shape[1] || 1
    let bpv = meta.bytes_per_value

    if(debug) {
      console.log("fetch", dataset, order, chromosome, meta, from, to)
      console.log("byte range", from*bpv*stride, to*bpv*stride - 1)
    }
    
    let options = maybeAuth(layer)
    // and then used to calculate bytes
    // and dtype should be used to choose the type of array
    return fetchBytes(url, from*bpv*stride, to*bpv*stride - 1, options).then(buffer => {
      // console.log("buffer", buffer.byteLength)
      return new arrayType(buffer)
    })
  }

  return {
    fetchMeta,
    fetchData,
    fetchOrder, 
  }
}

function numpyDtypeToTypedArray(dtype) {
  switch (dtype) {
    case 'int8':
      return Int8Array;
    case 'int16':
      return Int16Array;
    case 'int32':
      return Int32Array;
    case 'uint8':
      return Uint8Array;
    case 'uint16':
      return Uint16Array;
    case 'uint32':
      return Uint32Array;
    case 'float32':
      return Float32Array;
    case 'float64':
      return Float64Array;
    default:
      throw new Error(`Unsupported dtype: ${dtype}`);
  }
}

async function fetchBytes(url, from, to, options = {}) {
  // the way this works, "to" is inclusive
  const expectedLen = to - from + 1
  if (expectedLen <= 0) {
    return new ArrayBuffer(0)
  }
  let headers = options.headers instanceof Headers
    ? Object.fromEntries(options.headers.entries())
    : { ...(options.headers || {}) }
  headers["range"] = `bytes=${from}-${to}`

  const response = await fetch(url, { headers })
  if (!response.ok) {
    const err = new Error(`Byte range fetch failed (${response.status} ${response.statusText})`.trim())
    err.status = response.status
    throw err
  }

  if (response.status === 206) {
    const contentRange = response.headers?.get?.("content-range")
    if (contentRange) {
      const match = contentRange.match(/^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i)
      if (!match || Number(match[1]) !== from || Number(match[2]) !== to) {
        throw new Error(`Unexpected Content-Range "${contentRange}" for bytes=${from}-${to}`)
      }
    }
  } else if (response.status === 200) {
    if (from > 0) {
      throw new Error(`Server returned full 200 response for non-zero byte range bytes=${from}-${to}`)
    }
    const contentLength = response.headers?.get?.("content-length")
    if (contentLength !== null && contentLength !== undefined && Number(contentLength) !== expectedLen) {
      throw new Error(`Unexpected Content-Length ${contentLength} for bytes=${from}-${to}`)
    }
  } else {
    throw new Error(`Unexpected HTTP status ${response.status} for byte range bytes=${from}-${to}`)
  }

  const buffer = await response.arrayBuffer()
  if (buffer.byteLength !== expectedLen) {
    throw new Error(
      `Byte range length mismatch for bytes=${from}-${to}: expected ${expectedLen}, got ${buffer.byteLength}`
    )
  }
  return buffer
}

Data.fetchBytes = fetchBytes

function getDataBounds(meta) {
  if(!meta) return { min: null, max: null, fields: null }
  let nonzero_min = meta["nonzero_min"]
  let fields, max, min
  if (meta["fields"] && (meta["fields"].length == 2) && (meta["fields"][0] == "max_field") && (meta["fields"][1] == "max_value")) {
    fields = meta["full_fields"]
    max = meta["full_max"]
    min = nonzero_min ? nonzero_min : meta["full_min"]
  } else {
    fields = meta["fields"]
    max = meta["max"]
    min = nonzero_min ? nonzero_min : meta["min"]
  }
  if(!min?.length && min < 0) min = 0;
  return { min, max, fields }
}
Data.getDataBounds = getDataBounds

export default Data

