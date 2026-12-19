import { scaleOrdinal } from "d3-scale";
import Badge from "../components/Tooltips/Badge";

const decoder = new TextDecoder('ascii');

import nucleotides from "./nucleotides"
import variants_apc from "./variants_apc"
import variants_ukbb_94 from "./variants_ukbb_94"
import variants_categorical from "./variants_categorical"

let layers = [
  nucleotides,
  variants_categorical,
  variants_apc,
  variants_ukbb_94,
]

function getProteinFunction(d) {
  if(d["SIFT: deleterious"]) return 3
  if(d["PolyPhen: probably damaging"]) return 2
  if(d["PolyPhen: possibly damaging"]) return 1
  return 0
}
function getClinVarSig(d) {
  let keys = Object.keys(d)
  for(let i = 0; i < keys.length; i++) {
    let k = keys[i]
    if((k.indexOf("ClinVar Sig") >= 0) && d[k]) {
      return d[k]
    }
  }
  return 0
}
function getConservation(d) {
  return d["apc_conservation_v2"]
}
function getGWAS(d) {
  return d["max_value"]
}



const SUBLAYER_STATUS_KEY = {
  variants_favor_categorical: "favor_categorical",
  variants_favor_apc: "favor_apc",
  ukbb_94_traits: "ukbb_94",
};

export default {
  name: "Nucleotide Badges",
  datasetName: "badges",
  labelName: "Nucleotide Badges",
  orders: [14,14],
  renderer: "CanvasOrder14",    
  tooltip: Badge,
  // this is a combination layer that will fetch data from multiple layers
  layers,
  // combine the data we want into a single data element
  combiner: (datasets) => {
    let base = datasets[0] || []
    let combined = base.map(d => ({
      ...d,
      data: {
        ...d.data,
        nucleotide: decoder.decode(d.bytes)[0],
        _layerStatus: {
          favor_categorical: "unavailable",
          favor_apc: "unavailable",
          ukbb_94: "unavailable",
        },
      }
    }))
    // Index by (chromosome, i) so partial or autosome-only sub-layers (e.g. chrX/chrY
    // returning empty when available=false) never misalign across chromosomes.
    let combinedByKey = new Map()
    combined.forEach(d => {
      combinedByKey.set(`${d.chromosome}:${d.i}`, d)
    })
    datasets.slice(1).forEach((dataset, l) => {
      let layer = layers[l+1]
      let statusKey = SUBLAYER_STATUS_KEY[layer.datasetName]
      if (statusKey) {
        const statusByChrom = dataset?.layerStatusByChrom
        combined.forEach(target => {
          if (!dataset) {
            target.data._layerStatus[statusKey] = "failed"
          } else if (statusByChrom && Object.prototype.hasOwnProperty.call(statusByChrom, target.chromosome)) {
            target.data._layerStatus[statusKey] = statusByChrom[target.chromosome]
          } else {
            target.data._layerStatus[statusKey] = "unavailable"
          }
        })
      }
      if (!dataset) return
      dataset.forEach((d) => {
        let target = combinedByKey.get(`${d.chromosome}:${d.i}`)
        if (!target) return
        const pointStatus = d._status || dataset.layerStatusByChrom?.[d.chromosome] || "ok"
        if (statusKey) {
          target.data._layerStatus[statusKey] = pointStatus
        }
        // Only populate numeric variant values when the sublayer read succeeded in-bounds.
        // Failed, unavailable, and clipped reads remain undefined so UI never fabricates 0.00.
        if (pointStatus !== "ok") return
        let retdata = Object.assign(target.data, d.data)
        if(layer.datasetName == "variants_favor_categorical") {
          retdata.protein_function = getProteinFunction(d.data)
          retdata.clinvar_sig =  getClinVarSig(d.data)
        } else if(layer.datasetName == "variants_favor_apc"){
          retdata.conservation = getConservation(d.data)
        } else if(layer.datasetName == "ukbb_94_traits"){
          retdata.gwas = getGWAS(d.data)
        }
        target.data = retdata
      })
    })
    combined.order = base.order
    combined.metas = base.metas
    combined.layerStatusByChrom = base.layerStatusByChrom
    return combined
  },
  fieldChoice: d => ({ field: "badge", value: true }),
  nucleotideColor: scaleOrdinal()
    .domain(['A', 'C', 'G', 'T'])
    .range([
      "#ddd", // "steelblue", 
      "#ccc", // "orange", 
      "#ccc", // "darkorange", 
      "#ddd" // "cornflowerblue"
    ])
    .unknown("gray"),
  fieldColor: scaleOrdinal()
    .domain([
      "Protein Function", 
      "ClinVar Sig", 
      "Conservation", 
      "GWAS"
    ])
    .range([
      "#D34747",
      "#D38647",
      "#2B7E7E",
      "#39A939"
    ])
    .unknown("gray"),
  // used for the base canvas rendering
  strokeWidthMultiplier: 0.05,
  stroke: "gray",
  fill: "white",
}