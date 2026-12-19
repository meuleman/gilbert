import { rollups, extent } from "d3-array"
import { HilbertChromosome, hilbertPosToOrder } from "./HilbertChromosome" 

// gencode.v38.annotation.gtf.higlass-transcripts.hgnc.112322.canonical.forceHGNC.longestIsoform.txt
// Canonical full source: ../data/gencode.json
// Regenerate projected protein-coding subset with: npm run project:gencode
import gencodeProteinCoding from "../data/gencode.protein_coding.json"
// by default we use protein_coding genes
export const gencode = gencodeProteinCoding



// get all the genes that fall within this cell and are smaller than a single hilbert cell
export function getGenesInCell(hit, order) {
  // filter the genes to where the hilbert cell is overlaping with the gene
  let threshold = hilbertPosToOrder(1, {from: order, to: 14 })
  let filteredGencode = gencode.filter(d => {
    return hit.chromosome == d.chromosome 
      && d.length < threshold // gene is smaller than a single hilbert cell
      && (
        // the start of gene falls within this cell
        (d.start > hit.start && d.start < hit.end) ||
        // the end of the gene falls within this cell
        (d.end > hit.start && d.end < hit.end)
      )
  })
  return filteredGencode
}
// get all the genes that overlap with this cell and are larger than a single hilbert cell
export function getGenesOverCell(hit, order) {
  let threshold = hilbertPosToOrder(1, {from: order, to: 14 })
  // filter the genes to where the hilbert cell is overlaping with the gene
  let filteredGencode = gencode.filter(d => {
    return hit.chromosome == d.chromosome 
      && d.length > threshold // gene is bigger than a single hilbert cell
      && (
        // hilbert cell starts within the gene
        (hit.start > d.start && hit.start < d.end) ||
        // hilbert cell ends within the gene
        (hit.end > d.start && hit.end < d.end)
      )
  })
  return filteredGencode 
}
export function getRangesOverCell(hit, order, limit = 2500) {
  const genes = getGenesOverCell(hit, order)
  let hilbert = new HilbertChromosome(order)
  let threshold = hilbertPosToOrder(1, {from: order, to: 14 })
  // console.log("threshold", threshold)
  // we don't want to include the gene if its more than 1500 times the threshold
  // this is a rough heuristic to avoid rendering genes that are too large for current view
  // think of it as limiting the number of hilbert cells of a gene we can render to 1500 (similar to how many points we render usually)
  const ranges = genes.filter(d => d.length < limit * threshold )
    .map(o => {
      // console.log("length", o.length, "limit x threshold", limit * threshold, "length/threshold", o.length / threshold)
      let range = hilbert.fromRegion(o.chromosome, o.start, o.end)
      if(o.posneg == '-') range.reverse()
      return range
    })
  return ranges
}

// given a set of points, get all the genes that are within view and that are larger than a single hilbert cell
// but smaller than the threshold limit
export function getGenesInView(points, order, limit = 2500) {
  // Calculate the extents of the points in view
  let pointConstraints = rollups(points, v => extent(v, d => d.start), d => d.chromosome)
  let pointConstraintsChrs = pointConstraints.map(d => d[0])
  let pointConstraintsExtents = pointConstraints.map(d => d[1])
  let threshold = hilbertPosToOrder(1, {from: order, to: 14 })
  // filter the genes to only those that can be in view
  let filteredGencode = gencode.filter(d => {
    if(d.length < threshold) return false;
    if(d.length > limit * threshold) return false;
    let pi = pointConstraintsChrs.indexOf(d.chromosome)
    if(pi < 0) return false;
    return (d.start > pointConstraintsExtents[pi][0] && d.start < pointConstraintsExtents[pi][1])
      || (d.end > pointConstraintsExtents[pi][0] && d.end < pointConstraintsExtents[pi][1])
  })
  let hilbert = new HilbertChromosome(order)
  // filter the genes that are bigger than a single hilbert cell
  return filteredGencode.map(o => {
    let range = hilbert.fromRegion(o.chromosome, o.start, o.end)
    if(o.posneg == '-') range.reverse()
    return range
  })
}

function buildMergedIntervalsByChromosome(points, fallbackWidth) {
  const byChr = new Map()
  for (const p of points) {
    if (!p || !p.chromosome || !Number.isFinite(p.start)) continue
    const start = p.start
    const end = Number.isFinite(p.end) && p.end > start
      ? p.end
      : start + fallbackWidth
    if (end <= start) continue
    let list = byChr.get(p.chromosome)
    if (!list) {
      list = []
      byChr.set(p.chromosome, list)
    }
    list.push([start, end])
  }

  for (const [chr, intervals] of byChr) {
    intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1])
    const merged = [intervals[0]]
    for (let i = 1; i < intervals.length; i++) {
      const [s, e] = intervals[i]
      const last = merged[merged.length - 1]
      if (s <= last[1]) {
        if (e > last[1]) last[1] = e
      } else {
        merged.push([s, e])
      }
    }
    byChr.set(chr, merged)
  }

  return byChr
}

export function getGencodesInView(points, order, limit = 2500) {
  if (!Array.isArray(points) || points.length === 0) return []
  const threshold = Number.isFinite(order)
    ? hilbertPosToOrder(1, { from: order, to: 14 })
    : 1
  const intervalsByChr = buildMergedIntervalsByChromosome(points, threshold)
  if (intervalsByChr.size === 0) return []

  const maxLength = limit * threshold
  // filter the genes to only those whose half-open [start, end) overlaps any point interval [ivStart, ivEnd)
  return gencode.filter(d => {
    if (d.length > maxLength) return false
    const intervals = intervalsByChr.get(d.chromosome)
    if (!intervals) return false
    return intervals.some(([ivStart, ivEnd]) => d.start < ivEnd && d.end > ivStart)
  })
}

